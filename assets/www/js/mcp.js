/* Flow as an MCP server: lets AI assistants (Claude, ChatGPT, Gemini, Cursor…) read, build and run workflows.
 * Transport lives in the app (WebhookServer: POST /mcp with a token). This file is the whole protocol and every tool.
 * Safety model: three access levels, drafts only (never enabled by the AI unless the owner allows it), approvals on the phone,
 * secrets are never readable, every call is logged. */
(function () {
  'use strict';
  const F = (globalThis.Flow = globalThis.Flow || {});
  const { store, N } = F;

  const SERVER_VERSION = '1.0.0';
  const PROTOCOLS = ['2025-06-18', '2025-03-26', '2024-11-05'];
  const LEVELS = ['read', 'build', 'run'];

  /* ---------------- small storage helpers (same localStorage as the engine) ---------------- */
  const LS = (() => { try { const l = globalThis.localStorage; l.setItem('__m', '1'); l.removeItem('__m'); return l; } catch (e) { return null; } })();
  const memo = {};
  const get = (k, d) => { try { const s = LS ? LS.getItem(k) : memo[k]; return s ? JSON.parse(s) : d; } catch (e) { return d; } };
  const put = (k, v) => { try { const s = JSON.stringify(v); if (LS) LS.setItem(k, s); else memo[k] = s; } catch (e) { /* storage full: logging is best effort */ } };
  const K = { log: 'flow.mcp.log', approvals: 'flow.mcp.approvals', marked: 'flow.mcp.marked', created: 'flow.mcp.created' };
  const rid = () => Math.random().toString(36).slice(2, 8);

  /* ---------------- policy ---------------- */
  function policy() {
    const s = store.settings();
    return {
      enabled: !!s.mcpEnabled,
      level: LEVELS.includes(s.mcpLevel) ? s.mcpLevel : 'build', // read: look only · build: also draft workflows · run: also run them
      run: ['ask', 'marked', 'any'].includes(s.mcpRun) ? s.mcpRun : 'ask',
      enable: s.mcpEnable === 'allow' ? 'allow' : 'ask',
    };
  }
  const LEVEL_TEXT = { read: 'Look only', build: 'Look and build drafts', run: 'Look, build and run' };
  const rank = (l) => LEVELS.indexOf(l);

  /* ---------------- audit log ---------------- */
  function audit(tool, ok, summary) {
    const l = get(K.log, []); l.unshift({ t: Date.now(), tool, ok, summary: String(summary || '').slice(0, 160) });
    while (l.length > 100) l.pop(); put(K.log, l); F.emit && F.emit('mcp');
  }

  /* ---------------- approvals (the owner decides on the phone) ---------------- */
  const approvals = () => get(K.approvals, []);
  function expire(list) { const old = Date.now() - 24 * 3600000; return list.filter((a) => a.createdAt > old).slice(0, 40); }
  function ask(kind, wfId, extra) {
    let list = expire(approvals());
    const name = (store.index().find((x) => x.id === wfId) || {}).name || wfId;
    const dup = list.find((a) => a.status === 'pending' && a.kind === kind && a.workflowId === wfId);
    if (dup) return dup;
    const a = Object.assign({ id: 'ap_' + Date.now().toString(36) + rid(), kind, workflowId: wfId, name, createdAt: Date.now(), status: 'pending' }, extra || {});
    list.unshift(a); put(K.approvals, list);
    const what = { run: 'run', enable: 'turn on', delete: 'delete' }[kind];
    try { if (N && N.available) N.notify('An AI assistant needs your OK', 'It wants to ' + what + ' “' + name + '”. Open Flow → Settings → AI assistants.'); } catch (e) { /* ignore */ }
    F.emit && F.emit('mcp'); if (F.mcp && F.mcp.onApproval) { try { F.mcp.onApproval(a); } catch (e) { /* UI only */ } }
    return a;
  }
  function decide(id, verdict, mode) {
    const list = approvals(); const a = list.find((x) => x.id === id); if (!a || a.status !== 'pending') return null;
    if (verdict === 'deny') a.status = 'denied';
    else if (a.kind === 'run') { a.status = 'approved'; a.until = mode === '15min' ? Date.now() + 15 * 60000 : null; a.uses = mode === '15min' ? 9999 : 1; a.expires = Date.now() + 30 * 60000; }
    else if (a.kind === 'enable') { if (store.getWorkflow(a.workflowId)) store.setEnabled(a.workflowId, true); a.status = 'done'; }
    else if (a.kind === 'delete') { store.deleteWorkflow(a.workflowId); a.status = 'done'; }
    a.decidedAt = Date.now(); put(K.approvals, list); audit('approval', true, (verdict === 'deny' ? 'Denied ' : 'Approved ') + a.kind + ' “' + a.name + '”');
    return a;
  }
  /* A granted run is used up (once) or lasts 15 minutes. */
  function takeRunGrant(wfId) {
    const list = approvals(); const now = Date.now();
    const a = list.find((x) => x.kind === 'run' && x.workflowId === wfId && x.status === 'approved' && x.uses > 0 && now < (x.until || x.expires));
    if (!a) return false;
    if (!a.until) { a.uses = 0; a.status = 'used'; } put(K.approvals, list); return true;
  }
  const marked = () => get(K.marked, {});
  const createdByAI = () => get(K.created, {});
  function markCreated(id) { const c = createdByAI(); c[id] = Date.now(); put(K.created, c); }

  /* ---------------- helpers for tools ---------------- */
  const text = (obj) => ({ content: [{ type: 'text', text: typeof obj === 'string' ? obj : JSON.stringify(obj, null, 1) }] });
  const okRes = (obj) => text(obj);
  const failRes = (msg, extra) => Object.assign(text(Object.assign({ error: msg }, extra || {})), { isError: true });
  const clip = (s, n) => { s = String(s == null ? '' : s); return s.length > n ? s.slice(0, n) + '… (' + (s.length - n) + ' more characters)' : s; };

  function wfInfo(id) {
    const ir = store.getWorkflow(id); if (!ir) return null;
    const trig = ir.nodes.find((n) => n.kind === 'trigger'); const m = trig && F.MANIFESTS[trig.type];
    const last = store.execIndex().find((x) => x.workflowId === id);
    return {
      id, name: ir.workflow.name, revision: ir.workflow.revision, enabled: store.isEnabled(id),
      trigger: trig ? (m ? m.label : trig.type) + (m && m.summary ? ' · ' + safeSummary(m, trig.config) : '') : 'none',
      steps: ir.nodes.filter((n) => n.kind !== 'trigger').length,
      lastRun: last ? { runId: last.id, status: last.status, at: new Date(last.startedAt || last.createdAt).toISOString() } : null,
      createdByAI: !!createdByAI()[id], aiMayRun: !!marked()[id],
    };
  }
  function safeSummary(m, c) { try { return String(m.summary(c || {})); } catch (e) { return ''; } }
  const diagList = (ds) => (ds || []).map((d) => ({ severity: d.severity, line: d.line, column: d.col, message: d.message, hint: d.hint || undefined }));

  function execInfo(e, full) {
    const o = { runId: e.id, workflowId: e.workflowId, workflow: e.workflowName, status: e.status, startedAt: e.startedAt ? new Date(e.startedAt).toISOString() : null, endedAt: e.endedAt ? new Date(e.endedAt).toISOString() : null, trigger: e.trigger && e.trigger.type };
    if (e.error) o.error = e.error;
    if (full) {
      o.log = (e.logs || []).slice(-80).map((l) => (l.node ? '[' + l.node + '] ' : '') + l.level + ': ' + l.msg);
      o.steps = {}; Object.keys(e.nodes || {}).slice(0, 60).forEach((k) => { const n = e.nodes[k]; o.steps[k] = { status: n.status, output: n.output === undefined ? undefined : clip(JSON.stringify(n.output), 1500), error: n.error || undefined }; });
    }
    return o;
  }

  function exampleCall(type) {
    try {
      const ir = F.newIR('x'); const t = F.makeNode(ir, 'trigger.manual'); ir.nodes.push(t); const n = F.makeNode(ir, type, {}); ir.nodes.push(n); F.connect(ir, t.id, 'next', n.id);
      const d = F.decompile(ir); const lines = (d.source || '').split('\n').slice(2, -1).join('\n').trim();
      return lines && !/unsupported step/.test(lines) ? lines : null;
    } catch (e) { return null; }
  }
  const advanced = (type) => !!(F.isAdvanced && F.isAdvanced(type));

  function nodeBrief(m) { return { type: m.type, label: m.label, category: m.category, kind: m.kind, advanced: advanced(m.type) || undefined, about: clip(String(m.doc || '').replace(/\s+/g, ' '), 140) }; }

  /* ---------------- the guide the assistant reads first ---------------- */
  const GUIDE_EXAMPLES = {
    basic: 'workflow "Low battery nudge" {\n    when battery.level < 20\n    notify "Battery is low"\n}',
    daily: 'workflow "Morning weather" {\n    at "07:30" on weekdays\n    set r = http.get("https://api.open-meteo.com/v1/forecast?latitude=24.86&longitude=67.0&current_weather=true")\n    if r.ok {\n        notify "Now: ${r.json.current_weather.temperature} C"\n    } else {\n        log "weather failed: ${r.status}"\n    }\n}',
    photo: 'workflow "Photo to a number" {\n    when manual\n    set number = "923001234567"\n    set photo = phone.photo(camera: "back", flash: "off", maxSize: "2560", exists: "number", where: "flow")\n    whatsapp.open(to: "${number}", text: "Photo from my phone", where: "flow", path: "${photo.path}", autoSend: "true")\n}',
    together: 'workflow "Panic" {\n    when manual\n    together {\n        vibrate 500\n    } and {\n        notify "Help"\n    }\n}',
    loops: 'workflow "Loops" {\n    when manual\n    set items = [1, 2, 3]\n    for each item in items {\n        log "item ${item}"\n    }\n    repeat 2 times {\n        wait 1 seconds\n    }\n    try {\n        fail "boom"\n    } catch error {\n        log "caught ${error.message}"\n    }\n}',
  };
  function guide() {
    return [
      '# Flow and FlowScript: guide for AI assistants',
      '',
      'Flow is an offline Android app that automates the phone. A workflow is ONE trigger followed by steps. You write workflows as FlowScript (below). The app compiles it to the same steps the owner sees on the canvas.',
      '',
      '## How to work',
      '1. flow_status to see the access you have and what the phone allows.',
      '2. flow_search_nodes / flow_describe_node to find the right steps and their exact argument names. Do not guess argument names.',
      '3. Write the FlowScript and call flow_validate until there are no errors. Fix errors using their line, column and hint.',
      '4. flow_create_workflow saves a DISABLED draft. The owner reviews it in the app. flow_set_enabled may need the owner’s approval on the phone.',
      '5. flow_run_workflow runs it (policy and approval apply). Read the result with flow_get_run (log, step outputs, error).',
      '6. Use flow_update_workflow to fix problems. Editing an enabled workflow switches it off until it is enabled again.',
      'Never ask the owner for passwords or tokens in chat. Secrets are stored in the app (Settings → Secrets); flow_list_secrets shows their NAMES only. Workflows use them by name.',
      '',
      '## Shape',
      '```',
      GUIDE_EXAMPLES.basic,
      '```',
      '',
      '## Triggers (exactly one, first)',
      '```',
      'when manual',
      'every 15 minutes            // seconds (30+), minutes, hours, days',
      'at "08:30" on weekdays      // or weekends, or mon, tue …',
      'when battery.level < 20     // or >',
      'when network.connects       // disconnects, changes',
      '```',
      'There are many more triggers (SMS, notifications, shake, location, email, Telegram, share, webhook, app opened …). Find them with flow_search_nodes {kind: "trigger"}; flow_describe_node shows the FlowScript call.',
      '',
      '## Values and variables',
      'Strings use double quotes and ${…} inserts values: "Hi ${name}". Numbers, true/false, lists [1, 2], maps { a: 1 }. Types are strict: "5" + 1 is an error; use str() and num(). Results of steps are stored with set: `set photo = phone.photo(...)` then ${photo.path}.',
      '',
      '## Calling any step',
      'Every step is a call `type(name: value, …)` using the field keys from flow_describe_node. Some steps have shorthand (notify, log, toast, vibrate, wait, open, stop, fail). flow_describe_node returns the exact call form for a step. Example:',
      '```',
      GUIDE_EXAMPLES.photo,
      '```',
      '',
      '## Logic',
      '```',
      GUIDE_EXAMPLES.daily,
      '',
      GUIDE_EXAMPLES.loops,
      '',
      GUIDE_EXAMPLES.together,
      '```',
      '`together { … } and { … }` runs branches at the same moment (up to 6). if / else, repeat N times, for each x in list, try / catch are the control flow. Functions: str num len upper lower trim contains startsWith endsWith replace split join round floor ceil abs min max keys get append range type now timestamp hour minute weekday random json.parse json.stringify md5 sha1 sha256 sha512 hmac(algo,key,msg) randomHex uuid totp(secret) formatDate(date,pattern,zone) dateAdd dateStart dateEnd dateParts dateParse dateDiff.',
      '',
      '## Safety rules of this server',
      '- Access levels set by the owner: read (look only), build (also drafts), run (also run). If a tool says it is not allowed, tell the owner which setting to change; do not retry.',
      '- Running a workflow can send messages, take photos, call numbers: tell the owner what a workflow does before asking to run it. Prefer a harmless test run (for example notify or log) first.',
      '- Needs approval: results contain status "needs_approval" and an approvalId. Ask the owner to approve in Flow → Settings → AI assistants, then call flow_check_approval or retry.',
      '- Steps that open other apps (WhatsApp chat, SMS draft, share) need the phone awake and unlocked. Steps that press buttons need Screen control (Accessibility) switched on.',
    ].join('\n');
  }

  /* ---------------- tools ---------------- */
  const S = (props, req) => ({ type: 'object', properties: props, required: req || [], additionalProperties: false });
  const str = (d) => ({ type: 'string', description: d });
  const TOOLS = [];
  const tool = (name, level, title, description, schema, handler, hints) => TOOLS.push({ name, level, title, description, inputSchema: schema, annotations: Object.assign({ title, readOnlyHint: level === 'read', openWorldHint: false }, hints || {}), handler });

  tool('flow_status', 'read', 'Flow status', 'Start here. Shows the Flow app version, how many workflows exist, what access the owner gave you, pending approvals and which phone permissions are on.', S({}), () => {
    const p = policy(); const idx = store.index(); const perm = N && N.available ? (N.permissions() || {}) : {}; const info = N && N.available && N.info ? (N.info() || {}) : {};
    return okRes({
      app: 'Flow', version: info.versionName || 'preview', android: info.sdk || undefined, nativeApp: !!(N && N.available),
      workflows: idx.length, enabled: idx.filter((x) => store.isEnabled(x.id)).length,
      yourAccess: { level: p.level, meaning: LEVEL_TEXT[p.level], runPolicy: { ask: 'each run needs the owner’s approval', marked: 'only workflows the owner marked “AI may run”; others need approval', any: 'any workflow may be run' }[p.run], enablePolicy: p.enable === 'allow' ? 'you may turn workflows on' : 'turning a workflow on needs the owner’s approval' },
      pendingApprovals: approvals().filter((a) => a.status === 'pending').length,
      phonePermissions: perm, phoneSwitchesOff: F.ui && F.ui.accessOff ? F.ui.accessOff() : undefined, secretNames: (N && N.available ? N.secretList() : []).length, now: new Date().toISOString(),
      tip: 'Read the resource flow://guide/flowscript (or call flow_guide) before writing workflows.',
    });
  });
  tool('flow_guide', 'read', 'FlowScript guide', 'Returns the FlowScript language guide and the rules of this server. Read it before writing a workflow.', S({}), () => text(guide()));
  tool('flow_list_workflows', 'read', 'List workflows', 'Lists every workflow with its trigger, whether it is on, its last run, and whether you created it.', S({}), () => okRes(store.index().map((x) => wfInfo(x.id)).filter(Boolean)));
  tool('flow_get_workflow', 'read', 'Get a workflow', 'Returns a workflow as FlowScript source with its problems, what it can do on the phone (safety summary), trigger state and last runs.', S({ id: str('Workflow id from flow_list_workflows') }, ['id']), (a) => {
    const ir = store.getWorkflow(a.id); if (!ir) return failRes('No workflow with id ' + a.id);
    const v = F.validate(ir); const dec = F.decompile(ir);
    return okRes(Object.assign(wfInfo(a.id), { source: dec.source, problems: (v.errors || []).map((e) => ({ code: e.code, message: e.message, step: e.nodeId })), safety: F.safety ? F.safety.summarize(ir) : undefined, triggerStatus: (F.triggers.status || {})[a.id] || null, recentRuns: store.execIndex().filter((x) => x.workflowId === a.id).slice(0, 5).map((x) => ({ runId: x.id, status: x.status, at: new Date(x.startedAt || x.createdAt).toISOString() })) }));
  });
  tool('flow_list_runs', 'read', 'List runs', 'Recent runs (newest first), optionally for one workflow or status (SUCCEEDED, FAILED, CANCELLED, RUNNING).', S({ workflowId: str('Only this workflow'), status: str('Only this status'), limit: { type: 'integer', minimum: 1, maximum: 50, description: 'Default 15' } }), (a) => {
    let l = store.execIndex(); if (a.workflowId) l = l.filter((x) => x.workflowId === a.workflowId); if (a.status) l = l.filter((x) => String(x.status).toUpperCase() === String(a.status).toUpperCase());
    return okRes(l.slice(0, a.limit || 15).map((x) => ({ runId: x.id, workflowId: x.workflowId, workflow: x.workflowName, status: x.status, at: new Date(x.startedAt || x.createdAt).toISOString(), trigger: x.trigger })));
  });
  tool('flow_get_run', 'read', 'Get a run', 'Full result of one run: status, error, the log lines and the output of each step. Use it to debug.', S({ runId: str('Run id') }, ['runId']), (a) => { const e = store.getExec(a.runId); return e ? okRes(execInfo(e, true)) : failRes('No run with id ' + a.runId); });
  tool('flow_search_nodes', 'read', 'Search steps', 'Finds steps (triggers and actions) by words, category or kind. Flow has 200+ steps: phone, messages, files, web, AI, logic. Advanced ones (shell, intents, screen control) are included and marked.', S({ query: str('Words such as "photo", "send email"'), category: str('Category name, e.g. Messaging'), kind: { type: 'string', enum: ['trigger', 'action'] }, limit: { type: 'integer', minimum: 1, maximum: 60 } }), (a) => {
    const words = String(a.query || '').toLowerCase().split(/\s+/).filter(Boolean);
    const score = (m) => { const hay = (m.label + ' ' + m.type + ' ' + m.category + ' ' + (m.doc || '')).toLowerCase(); let s = 0; for (const w of words) { if (m.label.toLowerCase().includes(w)) s += 5; else if (m.type.toLowerCase().includes(w)) s += 4; else if (hay.includes(w)) s += 1; else return -1; } return s; };
    const list = Object.values(F.MANIFESTS).filter((m) => !m.hidden && (!a.kind || m.kind === a.kind) && (!a.category || String(m.category).toLowerCase() === String(a.category).toLowerCase())).map((m) => [score(m), m]).filter((x) => x[0] >= 0).sort((x, y) => y[0] - x[0]).slice(0, a.limit || 25);
    return okRes({ count: list.length, steps: list.map((x) => nodeBrief(x[1])), categories: a.query ? undefined : Array.from(new Set(Object.values(F.MANIFESTS).filter((m) => !m.hidden).map((m) => m.category))) });
  });
  tool('flow_describe_node', 'read', 'Describe a step', 'Everything about one step: what it does, its fields (FlowScript argument names, types, options, defaults), what phone permissions it needs, its outputs, and the FlowScript call to copy.', S({ type: str('Step type from flow_search_nodes, e.g. phone.camera_photo') }, ['type']), (a) => {
    const m = F.MANIFESTS[a.type]; if (!m) return failRes('Unknown step type ' + a.type + '. Use flow_search_nodes.');
    return okRes({
      type: m.type, label: m.label, category: m.category, kind: m.kind, advanced: advanced(m.type), about: m.doc, needsPermissions: m.requires, ports: m.ports.map((p) => p.id),
      fields: (m.fields || []).map((f) => ({ name: f.k, label: f.label, type: f.t, required: !!f.req || undefined, default: f.def, options: f.opts ? f.opts.map((o) => (Array.isArray(o) ? o[0] + ' = ' + o[1] : o)) : undefined, help: f.help, onlyWhen: f.when })),
      flowscript: exampleCall(m.type), note: 'Result fields of a step are read after `set x = call(...)` as ${x.field}.',
    });
  });
  tool('flow_list_templates', 'read', 'List examples', 'The app’s 90 ready-made example workflows, with what each needs. Good starting points to copy.', S({ query: str('Filter by words') }), (a) => {
    const w = String(a.query || '').toLowerCase().split(/\s+/).filter(Boolean);
    return okRes((F.TEMPLATES || []).filter((t) => w.every((x) => (t.title + ' ' + t.desc + ' ' + t.group).toLowerCase().includes(x))).slice(0, 40).map((t) => { const i = F.templateInfo(t); return { id: t.id, title: t.title, group: t.group, about: t.desc, setup: i.setup, needs: i.why }; }));
  });
  tool('flow_get_template', 'read', 'Get an example', 'The FlowScript source of one example workflow.', S({ id: str('Example id') }, ['id']), (a) => { const t = (F.TEMPLATES || []).find((x) => x.id === a.id); if (!t) return failRes('No example ' + a.id); return okRes({ id: t.id, title: t.title, source: t.src }); });
  tool('flow_list_secrets', 'read', 'List secret names', 'Names of the secrets stored in the app (API keys, passwords). Values are never shown to you. Workflows refer to them by name.', S({}), () => okRes({ names: N && N.available ? N.secretList() : [], note: 'The owner adds secrets in Flow → Settings → Secrets.' }));
  tool('flow_validate', 'read', 'Check FlowScript', 'Compiles FlowScript without saving. Returns errors and warnings with line, column and hints, plus what the workflow could do on the phone. Call this until it is clean.', S({ source: str('FlowScript source') }, ['source']), (a) => {
    const r = F.compile(String(a.source || '')); const errors = (r.diagnostics || []).filter((d) => d.severity === 'error').length;
    let ownerMustTurnOn;
    if (r.ir && F.ui && F.ui.accessOff) { const v = F.validate(r.ir); const kinds = (v.permissions || []).filter((p) => p.startsWith('android.access.')).map((p) => p.slice(15)); const off = F.ui.accessOff(kinds); if (off.length) ownerMustTurnOn = off; }
    return okRes({ valid: !!r.ir && errors === 0, diagnostics: diagList(r.diagnostics), safety: r.ir && F.safety ? F.safety.summarize(r.ir) : undefined, ownerMustTurnOn });
  });
  tool('flow_check_approval', 'read', 'Check an approval', 'Status of an approval you asked for: pending, approved, denied, used or done.', S({ approvalId: str('From a needs_approval result') }, ['approvalId']), (a) => { const x = approvals().find((y) => y.id === a.approvalId); return x ? okRes({ approvalId: x.id, kind: x.kind, workflow: x.name, status: x.status }) : failRes('No such approval (they expire after a day).'); });

  tool('flow_create_workflow', 'build', 'Create a workflow', 'Saves FlowScript as a new workflow. It is created OFF (a draft) and the owner reviews it in the app. Fix any errors first (flow_validate).', S({ source: str('FlowScript source'), name: str('Optional name that replaces the one in the source') }, ['source']), (a) => {
    const r = F.compile(String(a.source || '')); const errors = (r.diagnostics || []).filter((d) => d.severity === 'error');
    if (!r.ir || errors.length) return failRes('The FlowScript has errors; nothing was saved.', { diagnostics: diagList(r.diagnostics) });
    if (a.name) r.ir.workflow.name = String(a.name).slice(0, 80);
    r.ir.ui.layout = F.autoLayout(r.ir); store.saveWorkflow(r.ir); const saved = store.commitRevision(r.ir) || r.ir; markCreated(saved.workflow.id);
    return okRes({ id: saved.workflow.id, name: saved.workflow.name, enabled: false, warnings: diagList((r.diagnostics || []).filter((d) => d.severity !== 'error')), safety: F.safety ? F.safety.summarize(saved) : undefined, next: 'Saved as a draft. Tell the owner what it does. To turn it on use flow_set_enabled (may need their approval), to test it use flow_run_workflow.' });
  }, { destructiveHint: false });
  tool('flow_update_workflow', 'build', 'Update a workflow', 'Replaces a workflow’s steps with new FlowScript (keeps its id and history). If it was on, it is switched off until enabled again, because its behaviour changed.', S({ id: str('Workflow id'), source: str('Complete new FlowScript source') }, ['id', 'source']), (a) => {
    const old = store.getWorkflow(a.id); if (!old) return failRes('No workflow with id ' + a.id);
    const r = F.compile(String(a.source || '')); const errors = (r.diagnostics || []).filter((d) => d.severity === 'error');
    if (!r.ir || errors.length) return failRes('The FlowScript has errors; nothing was changed.', { diagnostics: diagList(r.diagnostics) });
    const nir = r.ir; const wasOn = store.isEnabled(a.id);
    Object.assign(nir.workflow, { id: a.id, revision: old.workflow.revision }); if (old.workflow.createdAt) nir.workflow.createdAt = old.workflow.createdAt;
    nir.ui.layout = F.autoLayout(nir); if (wasOn) store.setEnabled(a.id, false); store.saveWorkflow(nir); const saved = store.commitRevision(nir) || nir;
    return okRes({ id: a.id, name: saved.workflow.name, revision: saved.workflow.revision, enabled: false, switchedOff: wasOn || undefined, safety: F.safety ? F.safety.summarize(saved) : undefined, warnings: diagList((r.diagnostics || []).filter((d) => d.severity !== 'error')) });
  });
  tool('flow_set_enabled', 'build', 'Turn a workflow on or off', 'Turning ON makes the workflow react to its trigger on its own (schedules, messages…). That needs the owner’s approval unless they allowed you to. Turning OFF is always allowed.', S({ id: str('Workflow id'), enabled: { type: 'boolean' } }, ['id', 'enabled']), (a) => {
    const ir = store.getWorkflow(a.id); if (!ir) return failRes('No workflow with id ' + a.id);
    if (!a.enabled) { store.setEnabled(a.id, false); return okRes({ id: a.id, enabled: false }); }
    const v = F.validate(ir); if (!v.ok) return failRes('It has problems and cannot be turned on: ' + v.errors[0].message);
    if (policy().enable === 'allow') { store.setEnabled(a.id, true); return okRes({ id: a.id, enabled: true, safety: F.safety ? F.safety.summarize(ir) : undefined }); }
    const ap = ask('enable', a.id); return okRes({ status: 'needs_approval', approvalId: ap.id, message: 'Ask the owner to open Flow → Settings → AI assistants and approve turning on “' + ir.workflow.name + '”.' });
  });
  tool('flow_delete_workflow', 'build', 'Delete a workflow', 'Deletes a workflow and its history. You may delete drafts you created; anything else needs the owner’s approval.', S({ id: str('Workflow id') }, ['id']), (a) => {
    const ir = store.getWorkflow(a.id); if (!ir) return failRes('No workflow with id ' + a.id);
    if (createdByAI()[a.id] && !store.isEnabled(a.id)) { store.deleteWorkflow(a.id); return okRes({ deleted: true }); }
    const ap = ask('delete', a.id); return okRes({ status: 'needs_approval', approvalId: ap.id, message: 'Ask the owner to approve deleting “' + ir.workflow.name + '” in Flow → Settings → AI assistants.' });
  }, { destructiveHint: true });

  tool('flow_run_workflow', 'run', 'Run a workflow', 'Runs a workflow now. Depending on the owner’s setting this may need their approval first (you get status needs_approval). It can wait up to 40 seconds for the result; longer runs continue and you read them with flow_get_run. Optional input becomes trigger.input.', S({ id: str('Workflow id'), input: { type: 'object', description: 'Optional values; readable as trigger.input.name' }, wait_seconds: { type: 'integer', minimum: 0, maximum: 40, description: 'How long to wait for the result. Default 20.' } }, ['id']), async (a) => {
    const ir = store.getWorkflow(a.id); if (!ir) return failRes('No workflow with id ' + a.id);
    const v = F.validate(ir); if (!v.ok) return failRes('It has problems and cannot run: ' + v.errors[0].message);
    const p = policy(); let allowed = p.run === 'any' || (p.run === 'marked' && !!marked()[a.id]) || takeRunGrant(a.id);
    if (!allowed) { const ap = ask('run', a.id, { input: a.input ? clip(JSON.stringify(a.input), 300) : undefined }); return okRes({ status: 'needs_approval', approvalId: ap.id, message: 'Ask the owner to open Flow → Settings → AI assistants and allow running “' + ir.workflow.name + '”, then call this again.', whatItCanDo: F.safety ? F.safety.summarize(ir).can : undefined }); }
    const input = a.input && typeof a.input === 'object' ? a.input : {};
    const done = F.engine.run(ir, { trigger: Object.assign({}, input, { type: 'manual', via: 'ai', input }) });
    const running = F.engine.runningExec(a.id); const wait = Math.max(0, Math.min(40, a.wait_seconds == null ? 20 : a.wait_seconds)) * 1000;
    const winner = await Promise.race([done, new Promise((r) => setTimeout(() => r(null), wait))]);
    if (winner) return okRes(execInfo(winner, true));
    return okRes(Object.assign(execInfo(running || store.execIndex()[0], false), { note: 'Still running. Call flow_get_run with this runId later.' }));
  }, { destructiveHint: true });
  tool('flow_test_step', 'run', 'Test one step', 'Runs ONE step of a workflow with made-up values for the variables it needs, then stops (the following steps do not run). Good for checking a step before running the whole workflow. The step really does its job (a message step really sends), so the same approval rules as running the workflow apply. Result: the step output and any error.', S({ id: str('Workflow id'), node: str('Step id (from flow_get_workflow)'), vars: { type: 'object', description: 'Test values for variables the step reads, e.g. {"rows":[1,2,3]}' } }, ['id', 'node']), async (a) => {
    const ir = store.getWorkflow(a.id); if (!ir) return failRes('No workflow with id ' + a.id);
    if (!F.nodeById(ir, a.node)) return failRes('No step ' + a.node + ' in this workflow.');
    const p = policy(); const allowed = p.run === 'any' || (p.run === 'marked' && !!marked()[a.id]) || takeRunGrant(a.id);
    if (!allowed) { const ap = ask('run', a.id, { step: a.node }); return okRes({ status: 'needs_approval', approvalId: ap.id, message: 'Ask the owner to allow running “' + ir.workflow.name + '” in Flow → Settings → AI assistants, then call this again.' }); }
    const x = await F.engine.testStep(ir, a.node, a.vars && typeof a.vars === 'object' ? a.vars : {});
    const st = x.nodes[a.node] || {};
    return okRes({ status: x.status, step: { status: st.status, output: st.output, error: st.error }, error: x.error || undefined, logs: (x.logs || []).slice(-10).map((l) => l.msg) });
  }, { destructiveHint: true });
  tool('flow_stop_run', 'run', 'Stop a run', 'Cancels a run that is in progress.', S({ runId: str('Run id') }, ['runId']), (a) => okRes({ stopped: !!F.engine.cancel(a.runId) }));

  /* ---------------- resources and prompts ---------------- */
  const RESOURCES = [
    { uri: 'flow://guide/flowscript', name: 'FlowScript guide', description: 'How to write workflows, and the rules of this server.', mimeType: 'text/markdown', read: () => guide() },
    { uri: 'flow://workflows', name: 'Workflows', description: 'All workflows on this phone.', mimeType: 'application/json', read: () => JSON.stringify(store.index().map((x) => wfInfo(x.id)).filter(Boolean), null, 1) },
    { uri: 'flow://nodes', name: 'All steps', description: 'Every trigger and action Flow can use.', mimeType: 'application/json', read: () => JSON.stringify(Object.values(F.MANIFESTS).filter((m) => !m.hidden).map(nodeBrief), null, 1) },
  ];
  const PROMPTS = [
    { name: 'build_workflow', title: 'Build a Flow workflow', description: 'Plan, write, check and save a workflow for a goal.', arguments: [{ name: 'goal', description: 'What the workflow should do', required: true }],
      get: (args) => [{ role: 'user', content: { type: 'text', text: 'Build a Flow workflow for this goal: ' + (args.goal || '(ask me)') + '\n\nFirst read the FlowScript guide (resource flow://guide/flowscript). Find the right steps with flow_search_nodes and flow_describe_node, write FlowScript, run flow_validate until it is clean, then flow_create_workflow. Explain in plain words what it does and what it can do on my phone, and say which permissions or secrets I need. Do not run or enable it until I say so.' } }] },
    { name: 'debug_workflow', title: 'Debug a Flow workflow', description: 'Find out why a workflow fails and fix it.', arguments: [{ name: 'workflow', description: 'Workflow name or id', required: true }],
      get: (args) => [{ role: 'user', content: { type: 'text', text: 'Debug the Flow workflow “' + (args.workflow || '') + '”. Use flow_list_workflows, flow_get_workflow and flow_list_runs / flow_get_run to find the failing step and its error, explain the cause, then propose a fix with flow_update_workflow after validating it with flow_validate.' } }] },
  ];

  /* ---------------- JSON-RPC ---------------- */
  const rpcErr = (id, code, message) => ({ jsonrpc: '2.0', id: id == null ? null : id, error: { code, message } });
  const rpcOk = (id, result) => ({ jsonrpc: '2.0', id, result });
  const hits = []; // timestamps for the rate limit

  async function callTool(name, args) {
    const t = TOOLS.find((x) => x.name === name); if (!t) return failRes('Unknown tool ' + name);
    const p = policy();
    if (rank(p.level) < rank(t.level)) { audit(name, false, 'blocked by access level'); return failRes('Not allowed: the owner set your access to “' + LEVEL_TEXT[p.level] + '”, and this tool needs “' + LEVEL_TEXT[t.level] + '”. Tell them to change it in Flow → Settings → AI assistants. Do not retry.'); }
    try {
      const res = await t.handler(args || {});
      let summary = (args && (args.id || args.workflowId || args.type || args.query)) || ''; if (res && res.isError) { try { summary += ' → ' + JSON.parse(res.content[0].text).error; } catch (e) { /* ignore */ } }
      audit(name, !(res && res.isError), summary); return res;
    } catch (e) { audit(name, false, e.message); return failRes('The tool failed: ' + (e && e.message ? e.message : e)); }
  }

  async function one(m) {
    if (!m || typeof m !== 'object' || m.jsonrpc !== '2.0' || typeof m.method !== 'string') return rpcErr(m && m.id, -32600, 'Invalid request');
    const isNote = m.id === undefined || m.id === null && m.method.startsWith('notifications/');
    if (m.method.startsWith('notifications/')) return null;
    const id = m.id, pr = m.params || {};
    switch (m.method) {
      case 'initialize': {
        const want = pr.protocolVersion; const v = PROTOCOLS.includes(want) ? want : PROTOCOLS[0];
        return rpcOk(id, { protocolVersion: v, capabilities: { tools: { listChanged: false }, resources: { listChanged: false }, prompts: { listChanged: false } }, serverInfo: { name: 'flow', title: 'Flow (phone automation)', version: SERVER_VERSION }, instructions: 'Flow automates an Android phone with workflows written in FlowScript. Start with flow_status, then read resource flow://guide/flowscript. Build drafts with flow_create_workflow; the owner approves turning them on and running sensitive ones.' });
      }
      case 'ping': return rpcOk(id, {});
      case 'tools/list': return rpcOk(id, { tools: TOOLS.map((t) => ({ name: t.name, title: t.title, description: t.description, inputSchema: t.inputSchema, annotations: t.annotations })) });
      case 'tools/call': { if (!pr.name) return rpcErr(id, -32602, 'Missing tool name'); return rpcOk(id, await callTool(pr.name, pr.arguments)); }
      case 'resources/list': return rpcOk(id, { resources: RESOURCES.map((r) => ({ uri: r.uri, name: r.name, description: r.description, mimeType: r.mimeType })) });
      case 'resources/read': { const r = RESOURCES.find((x) => x.uri === pr.uri); if (!r) return rpcErr(id, -32002, 'Resource not found'); return rpcOk(id, { contents: [{ uri: r.uri, mimeType: r.mimeType, text: r.read() }] }); }
      case 'prompts/list': return rpcOk(id, { prompts: PROMPTS.map((p) => ({ name: p.name, title: p.title, description: p.description, arguments: p.arguments })) });
      case 'prompts/get': { const p = PROMPTS.find((x) => x.name === pr.name); if (!p) return rpcErr(id, -32602, 'Unknown prompt'); return rpcOk(id, { description: p.description, messages: p.get(pr.arguments || {}) }); }
      case 'logging/setLevel': return rpcOk(id, {});
      default: return rpcErr(id, -32601, 'Method not found: ' + m.method);
    }
  }

  /** Handles one HTTP body. Returns { status, body } for the transport. */
  async function handle(bodyText) {
    if (!policy().enabled) return { status: 403, body: JSON.stringify(rpcErr(null, -32001, 'The owner has not turned on AI assistant access in Flow → Settings → AI assistants.')) };
    const now = Date.now(); while (hits.length && now - hits[0] > 60000) hits.shift(); hits.push(now);
    if (hits.length > 120) return { status: 429, body: JSON.stringify(rpcErr(null, -32000, 'Too many requests. Slow down.')) };
    let msg; try { msg = JSON.parse(bodyText); } catch (e) { return { status: 400, body: JSON.stringify(rpcErr(null, -32700, 'Parse error')) }; }
    if (Array.isArray(msg)) {
      const out = (await Promise.all(msg.map(one))).filter(Boolean);
      return out.length ? { status: 200, body: JSON.stringify(out) } : { status: 202, body: '' };
    }
    const r = await one(msg);
    return r ? { status: 200, body: JSON.stringify(r) } : { status: 202, body: '' };
  }

  /** Called by the engine when the app server receives POST /mcp. */
  function onRequest(ev) {
    handle(ev.body || '').then((r) => { try { N.webhookRespond(ev.requestId, r.status, 'application/json', r.body); } catch (e) { /* the app is closing */ } });
  }

  F.mcp = {
    handle, onRequest, policy, guide, GUIDE_EXAMPLES, TOOLS, RESOURCES, PROMPTS, LEVEL_TEXT,
    log: () => get(K.log, []), clearLog: () => { put(K.log, []); F.emit && F.emit('mcp'); },
    approvals: () => expire(approvals()), pending: () => approvals().filter((a) => a.status === 'pending'),
    approve: (id, mode) => { const a = decide(id, 'approve', mode); F.emit && F.emit('mcp'); return a; }, deny: (id) => { const a = decide(id, 'deny'); F.emit && F.emit('mcp'); return a; },
    marked, setMarked(id, on) { const m = marked(); if (on) m[id] = true; else delete m[id]; put(K.marked, m); F.emit && F.emit('mcp'); },
    onApproval: null,
  };
  if (typeof module !== 'undefined') module.exports = F;
})();
