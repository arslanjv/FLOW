/* Flow: connections to other machines and tools (shell, Termux, your computer, MCP servers, the built-in webhook server)
 * and the n8n-style data nodes (filter, map, sort, limit, unique, aggregate, run another workflow). */
(function () {
  'use strict';
  const F = (globalThis.Flow = globalThis.Flow || {});
  const { FlowError, def } = F;
  const { connector, SECRET, str, need, trim } = F.kit;
  F.LOCALNODES = {};
  const fnFor = (m) => { F.CONNECTOR_FNS[m.fn] = m.type; };
  const NAME = (req) => ({ k: 'saveAs', label: 'Save result as', t: 'name', req: !!req, ph: 'variable name', help: 'Later steps can use this name in expressions.' });
  function local(m, impl) { m.targets = ['device']; m.sideEffects = m.sideEffects || []; m.local = true; m.fields.push(NAME(m.saveRequired)); def(m); F.LOCALNODES[m.type] = impl; fnFor(m); }
  function run(m, impl) { m.targets = ['device']; m.sideEffects = m.sideEffects || ['network']; m.fields.push(NAME(m.saveRequired)); def(m); F.CONNECTORS[m.type] = { label: m.label, run: impl, async: true }; fnFor(m); }
  const clip = (s, n) => { s = String(s == null ? '' : s); return s.length > n ? s.slice(0, n) + '\n…(cut)' : s; };
  const shellOut = (r, fail) => {
    if (r.timedOut) throw new FlowError('S010', 'The command ran too long and was stopped.', null, 'Raise the time limit or make the command shorter.');
    const out = { stdout: clip(r.stdout, 60000), stderr: clip(r.stderr, 20000), code: r.code, ok: r.code === 0 };
    if (fail === 'yes' && r.code !== 0) throw new FlowError('S011', 'The command failed (exit code ' + r.code + '): ' + trim(String(r.stderr || r.stdout || '').trim(), 160));
    return out;
  };

  /* ---------- this phone's own shell (root or not) ---------- */
  run({ type: 'shell.run', kind: 'action', category: 'Computer', label: 'Run shell command', icon: 'terminal', fn: 'shell.run', requires: ['android.shell'], sideEffects: ['device'],
    doc: 'Runs a command on this phone. “Flow’s own shell” works on every phone but only sees what Flow itself may see (it is not a full terminal). “Root” uses su and needs a rooted phone where your root app approves Flow. Output arrives as stdout, stderr, code and ok.',
    fields: [
      { k: 'command', label: 'Command', t: 'longtext', req: true, ph: 'ls /sdcard | head', help: 'Use ${variable} to insert values. Only run commands you trust.' },
      { k: 'as', label: 'Run as', t: 'select', def: 'app', opts: [['app', 'Flow’s own shell'], ['shizuku', 'Shizuku (shell rights, no root)'], ['root', 'root, or Shizuku if there is no root']] },
      { k: 'timeout', label: 'Stop after (s)', t: 'number', def: 30, min: 1, max: 300 },
      { k: 'failOnError', label: 'If it fails', t: 'select', def: 'no', opts: [['no', 'keep going'], ['yes', 'stop the workflow']] },
    ], summary: (c) => (c.as === 'root' ? 'root: ' : c.as === 'shizuku' ? 'shizuku: ' : 'sh: ') + trim(str(c.command).replace(/\s+/g, ' '), 22) },
  async (c, io) => shellOut(await io.shell({ command: need(c.command, 'Command'), as: c.as || 'app', timeoutMs: (Number(c.timeout) || 30) * 1000 }), c.failOnError));

  run({ type: 'termux.run', kind: 'action', category: 'Computer', label: 'Run in Termux', icon: 'terminal', fn: 'termux.run', requires: ['android.termux'], sideEffects: ['device'],
    doc: 'Runs a command inside Termux, the full Linux terminal app, with its packages (python, node, git, ssh, ffmpeg…). One-time setup: install Termux, add the line allow-external-apps=true to ~/.termux/termux.properties, restart Termux, and allow “Run commands in Termux” for Flow in Android’s app permissions (Settings → Permissions shows a button).',
    fields: [
      { k: 'command', label: 'Command', t: 'longtext', req: true, ph: 'python3 ~/backup.py', help: 'Use ${variable} to insert values.' },
      { k: 'workdir', label: 'Folder', t: 'text', ph: '~ (home)', help: 'Optional. A full path such as /data/data/com.termux/files/home/projects.' },
      { k: 'timeout', label: 'Stop waiting after (s)', t: 'number', def: 60, min: 1, max: 600 },
      { k: 'failOnError', label: 'If it fails', t: 'select', def: 'no', opts: [['no', 'keep going'], ['yes', 'stop the workflow']] },
    ], summary: (c) => 'Termux: ' + trim(str(c.command).replace(/\s+/g, ' '), 22) },
  async (c, io) => {
    const wait = (Number(c.timeout) || 60) * 1000;
    const r = await Promise.race([io.termux({ command: need(c.command, 'Command'), workdir: c.workdir || '' }), new Promise((_, rej) => setTimeout(() => rej(new FlowError('T005', 'Termux did not answer in ' + Math.round(wait / 1000) + ' s.', null, 'Is Termux installed and allow-external-apps=true set?')), wait))]);
    return shellOut({ stdout: r.stdout, stderr: r.stderr, code: r.code }, c.failOnError);
  });

  /* ---------- your computer / a server: the Flow Agent ---------- */
  const lanUrl = (u) => { const s = need(u, 'Address').trim().replace(/\/+$/, ''); if (!/^https?:\/\//i.test(s)) throw new FlowError('C003', 'The address must start with http:// or https://, for example http://192.168.1.20:8787.'); return s; };
  const bearer = (secret) => (secret ? { Authorization: 'Bearer ' + F.ph(secret) } : {});
  const json = (s) => { try { return JSON.parse(s); } catch (e) { return null; } };
  const okBody = (r, what) => {
    const j = json(r.body);
    if (r.status === 401) throw new FlowError('C401', what + ' refused the token.', null, 'Check the token secret matches the one the agent printed.');
    if (r.status < 200 || r.status >= 300) throw new FlowError('C' + r.status, what + ' answered ' + r.status + (j && (j.error || j.message) ? ': ' + str(j.error || j.message) : '.'));
    return j;
  };
  run({ type: 'computer.run', kind: 'action', category: 'Computer', label: 'Run on my computer', icon: 'terminal', fn: 'computer.run', lan: true, requires: ['network.local'], sideEffects: ['network', 'device'],
    doc: 'Runs a command on your computer, Raspberry Pi or server through the small Flow Agent program (Settings → Connections → Save the agent; run it with python3). The agent only answers requests that carry your token. Output arrives as stdout, stderr, code and ok.',
    fields: [
      { k: 'url', label: 'Agent address', t: 'text', req: true, ph: 'http://192.168.1.20:8787' },
      SECRET('token', 'Token secret', 'The agent prints a token when it starts. Store it in Settings → Secrets and type the secret name here.'),
      { k: 'command', label: 'Command', t: 'longtext', req: true, ph: 'df -h /' },
      { k: 'cwd', label: 'Folder', t: 'text', help: 'Optional working folder on that computer.' },
      { k: 'timeout', label: 'Stop after (s)', t: 'number', def: 30, min: 1, max: 300 },
      { k: 'failOnError', label: 'If it fails', t: 'select', def: 'no', opts: [['no', 'keep going'], ['yes', 'stop the workflow']] },
    ], summary: (c) => 'on computer: ' + trim(str(c.command).replace(/\s+/g, ' '), 18) },
  async (c, io) => {
    const t = Math.max(1, Math.min(300, Number(c.timeout) || 30));
    const r = await io.http({ method: 'POST', url: lanUrl(c.url) + '/run', headers: Object.assign({ 'Content-Type': 'application/json' }, bearer(c.token)), body: JSON.stringify({ command: need(c.command, 'Command'), cwd: c.cwd || '', timeout: t }), timeoutMs: (t + 10) * 1000 });
    const j = okBody(r, 'The agent'); if (!j) throw new FlowError('C012', 'The agent did not answer with JSON. Is the address right?');
    return shellOut({ stdout: j.stdout, stderr: j.stderr, code: j.code, timedOut: !!j.timedOut }, c.failOnError);
  });

  /* ---------- MCP (Model Context Protocol) client ---------- */
  async function mcp(c, io, method, params) {
    const url = lanUrl(c.server);
    const base = Object.assign({ 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' }, bearer(c.token));
    let sid = null; let n = 0;
    const call = async (m, p, notify) => {
      const body = notify ? { jsonrpc: '2.0', method: m, params: p || {} } : { jsonrpc: '2.0', id: ++n, method: m, params: p || {} };
      const h = Object.assign({}, base); if (sid) h['Mcp-Session-Id'] = sid;
      const r = await io.http({ method: 'POST', url, headers: h, body: JSON.stringify(body), timeoutMs: 45000 });
      if (r.headers && r.headers['mcp-session-id']) sid = r.headers['mcp-session-id'];
      if (r.status === 401 || r.status === 403) throw new FlowError('C' + r.status, 'The MCP server refused access.', null, 'Check the token secret.');
      if (notify) return null;
      if (r.status < 200 || r.status >= 300) throw new FlowError('C' + r.status, 'The MCP server answered ' + r.status + '.', null, 'The address should be the server’s MCP endpoint, often ending in /mcp.');
      const msg = mcpParse(r.body, n);
      if (!msg) throw new FlowError('C012', 'The MCP server sent an answer Flow could not read.');
      if (msg.error) throw new FlowError('M' + Math.abs(msg.error.code || 0), 'The MCP server says: ' + str(msg.error.message));
      return msg.result;
    };
    await call('initialize', { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'Flow', version: '1.3' } });
    await call('notifications/initialized', {}, true);
    return call(method, params);
  }
  function mcpParse(body, id) {
    const t = String(body || '').trim(); if (!t) return null;
    if (t[0] === '{') { const j = json(t); return j; }
    let found = null;
    for (const line of t.split(/\r?\n/)) { if (!line.startsWith('data:')) continue; const j = json(line.slice(5).trim()); if (j && j.id === id) found = j; else if (j && !found && (j.result || j.error)) found = j; }
    return found;
  }
  F.mcpParse = mcpParse;
  const MCP_FIELDS = () => [
    { k: 'server', label: 'MCP server address', t: 'text', req: true, ph: 'http://192.168.1.20:8787/mcp', help: 'The server’s “streamable HTTP” endpoint. A server on your computer, Termux or the cloud works. Servers that only speak stdio need a bridge (the Flow Agent has one built in).' },
    SECRET('token', 'Token secret', 'Optional. The bearer token the server expects, stored in Settings → Secrets.', false),
  ];
  run({ type: 'mcp.tools', kind: 'action', category: 'Computer', label: 'List MCP tools', icon: 'list', fn: 'mcp.tools', lan: true, saveRequired: true, requires: ['network.local'],
    doc: 'Asks an MCP server which tools it offers. Saves a list with name, description and the arguments each tool takes.',
    fields: MCP_FIELDS(), summary: (c) => 'tools of ' + trim(str(c.server).replace(/^https?:\/\//, ''), 22) },
  async (c, io) => {
    const r = await mcp(c, io, 'tools/list', {});
    return { tools: ((r && r.tools) || []).map((t) => ({ name: t.name, description: t.description || '', args: Object.keys((t.inputSchema && t.inputSchema.properties) || {}) })) };
  });
  run({ type: 'mcp.call', kind: 'action', category: 'Computer', label: 'Call MCP tool', icon: 'terminal', fn: 'mcp.call', lan: true, requires: ['network.local'],
    doc: 'Calls one tool on an MCP server (files on your computer, a database, a browser, a Termux toolbox…) and returns its answer as text, plus the raw content list.',
    fields: MCP_FIELDS().concat([
      { k: 'tool', label: 'Tool name', t: 'text', req: true, ph: 'read_file' },
      { k: 'args', label: 'Arguments', t: 'kv', help: 'Name and value pairs the tool asks for.' },
    ]), summary: (c) => 'MCP ' + trim(str(c.tool) || '?', 18) },
  async (c, io) => {
    const r = await mcp(c, io, 'tools/call', { name: need(c.tool, 'Tool name'), arguments: c.args && typeof c.args === 'object' ? c.args : {} });
    const content = (r && r.content) || [];
    const text = content.filter((x) => x && x.type === 'text').map((x) => x.text).join('\n');
    if (r && r.isError) throw new FlowError('M001', 'The MCP tool reported an error: ' + trim(text || 'no details', 200));
    return { text, content, isError: !!(r && r.isError), structured: r && r.structuredContent !== undefined ? r.structuredContent : null };
  });

  /* ---------- answering a webhook ---------- */
  local({ type: 'webhook.respond', kind: 'action', category: 'Flow', label: 'Respond to webhook', icon: 'globe', fn: 'webhook.respond', sideEffects: [],
    doc: 'Sends the answer to whoever called this workflow’s Webhook trigger (set “Answer the caller” to “with a Respond step”). A record or list is sent as JSON; text is sent as text.',
    fields: [
      { k: 'status', label: 'Status code', t: 'number', def: 200, min: 100, max: 599 },
      { k: 'body', label: 'Answer', t: 'expr', ph: '{ ok: true, reply: answer.text }' },
    ], summary: (c) => 'respond ' + (c.status || 200) },
  async (c, io) => {
    const id = io.trigger && io.trigger.requestId; if (!id) throw new FlowError('W010', 'This workflow was not started by a webhook, so there is nobody to answer.');
    const v = c.body === undefined || c.body === '' ? { ok: true } : io.R(c.body);
    const isText = typeof v === 'string';
    io.N.webhookRespond(id, Math.round(Number(c.status) || 200), isText ? 'text/plain' : 'application/json', isText ? v : JSON.stringify(v));
    return { status: Number(c.status) || 200 };
  });

  /* ---------- data nodes (n8n: Filter, Edit Fields, Sort, Limit, Remove Duplicates, Aggregate) ---------- */
  const LIST = { k: 'list', label: 'List', t: 'expr', req: true, ph: 'items' };
  const ITEM = ['item', 'index'];
  const asList = (v, what) => { if (!Array.isArray(v)) throw new FlowError('R102', what + ' needs a list but got ' + (v === null ? 'nothing' : typeof v) + '.', null, 'Use a variable that holds a list, for example the result of Read Sheets or RSS.'); return v; };
  const each = (c, io, key, fn) => { const l = asList(io.R(c.list), 'This step'); const out = []; l.forEach((item, index) => { io.check(); out.push(fn(item, index, key ? io.R(c[key], { item, index }) : undefined)); }); return out; };
  local({ type: 'data.filter', kind: 'action', category: 'Data', label: 'Filter list', icon: 'list', fn: 'data.filter', saveRequired: true,
    doc: 'Keeps only the items that match a rule. Inside the rule, item is the current item and index its position, for example item.amount > 100.',
    fields: [LIST, { k: 'where', label: 'Keep when', t: 'expr', req: true, scope: ITEM, ph: 'item.amount > 100' }], summary: (c) => 'filter ' + trim(F.exprText(c.where) || '?', 20) },
  async (c, io) => { const l = asList(io.R(c.list), 'Filter'); return l.filter((item, index) => { io.check(); return !!io.R(c.where, { item, index }); }); });
  local({ type: 'data.map', kind: 'action', category: 'Data', label: 'Transform list', icon: 'repeat', fn: 'data.map', saveRequired: true,
    doc: 'Builds a new list by turning every item into something else, for example item.name or { name: item.name, big: item.size > 10 }.',
    fields: [LIST, { k: 'to', label: 'Turn each item into', t: 'expr', req: true, scope: ITEM, ph: 'item.name' }], summary: (c) => 'each → ' + trim(F.exprText(c.to) || '?', 20) },
  async (c, io) => each(c, io, 'to', (item, i, v) => v));
  local({ type: 'data.sort', kind: 'action', category: 'Data', label: 'Sort list', icon: 'list', fn: 'data.sort', saveRequired: true,
    doc: 'Sorts a list. “Sort by” is what to compare, for example item.price. Leave it empty for plain values.',
    fields: [LIST, { k: 'by', label: 'Sort by', t: 'expr', scope: ITEM, ph: 'item.price' }, { k: 'order', label: 'Order', t: 'select', def: 'asc', opts: [['asc', 'smallest first'], ['desc', 'largest first']] }], summary: (c) => 'sort ' + trim(F.exprText(c.by) || 'list', 16) },
  async (c, io) => {
    const l = asList(io.R(c.list), 'Sort'); const keyed = l.map((item, index) => ({ item, k: c.by ? io.R(c.by, { item, index }) : item }));
    const cmp = (a, b) => (typeof a === 'number' && typeof b === 'number' ? a - b : String(a).localeCompare(String(b), undefined, { numeric: true }));
    keyed.sort((a, b) => cmp(a.k, b.k)); if (c.order === 'desc') keyed.reverse(); return keyed.map((x) => x.item);
  });
  local({ type: 'data.limit', kind: 'action', category: 'Data', label: 'Limit list', icon: 'list', fn: 'data.limit', saveRequired: true,
    doc: 'Keeps only the first or last few items.', fields: [LIST, { k: 'count', label: 'How many', t: 'number', req: true, def: 5, min: 0, max: 100000 }, { k: 'from', label: 'Keep the', t: 'select', def: 'first', opts: [['first', 'first ones'], ['last', 'last ones']] }],
    summary: (c) => (c.from === 'last' ? 'last ' : 'first ') + c.count },
  async (c, io) => { const l = asList(io.R(c.list), 'Limit'); const n = Math.max(0, Math.floor(Number(c.count) || 0)); return c.from === 'last' ? l.slice(Math.max(0, l.length - n)) : l.slice(0, n); });
  local({ type: 'data.unique', kind: 'action', category: 'Data', label: 'Remove duplicates', icon: 'list', fn: 'data.unique', saveRequired: true,
    doc: 'Removes repeated items. “Compare by” picks what makes two items the same, for example item.email.', fields: [LIST, { k: 'by', label: 'Compare by', t: 'expr', scope: ITEM, ph: 'item.email' }], summary: (c) => 'unique ' + trim(F.exprText(c.by) || 'items', 16) },
  async (c, io) => { const l = asList(io.R(c.list), 'Remove duplicates'); const seen = new Set(); const out = []; l.forEach((item, index) => { const k = JSON.stringify(c.by ? io.R(c.by, { item, index }) : item); if (!seen.has(k)) { seen.add(k); out.push(item); } }); return out; });
  local({ type: 'data.aggregate', kind: 'action', category: 'Data', label: 'Summarize list', icon: 'variable', fn: 'data.aggregate', saveRequired: true,
    doc: 'Turns a list into one value: how many, the total, the average, the smallest, the largest, the first or last, how many different, all values as a list, or all values joined into text. Fill “Group by” to get one result per group instead, as a list of { group, value } records.',
    fields: [LIST, { k: 'op', label: 'Work out', t: 'select', req: true, def: 'count', opts: [['count', 'how many'], ['sum', 'total'], ['avg', 'average'], ['min', 'smallest'], ['max', 'largest'], ['first', 'first value'], ['last', 'last value'], ['distinct', 'how many different'], ['collect', 'all values as a list'], ['join', 'join into text']] },
      { k: 'value', label: 'Of', t: 'expr', scope: ITEM, ph: 'item.amount' }, { k: 'sep', label: 'Separator', t: 'text', def: ', ', when: { op: 'join' } },
      { k: 'groupBy', label: 'Group by (optional)', t: 'expr', scope: ITEM, ph: 'item.city', help: 'One result per different value, as a list of { group, value }.' }],
    summary: (c) => (c.op || 'count') + ' of list' + (c.groupBy ? ' by ' + trim(F.exprText(c.groupBy), 14) : '') },
  async (c, io) => {
    const l = asList(io.R(c.list), 'Summarize');
    const calc = (items) => {
      const vals = items.map(({ item, index }) => (c.value ? io.R(c.value, { item, index }) : item));
      const nums = () => vals.map((v) => { const n = Number(v); if (!Number.isFinite(n)) throw new FlowError('R103', 'Summarize needs numbers but found "' + str(v) + '".'); return n; });
      switch (c.op || 'count') {
        case 'count': return vals.length; case 'sum': return nums().reduce((a, b) => a + b, 0);
        case 'avg': { const n = nums(); return n.length ? n.reduce((a, b) => a + b, 0) / n.length : 0; }
        case 'min': { const n = nums(); return n.length ? Math.min(...n) : null; } case 'max': { const n = nums(); return n.length ? Math.max(...n) : null; }
        case 'first': return vals.length ? vals[0] : null; case 'last': return vals.length ? vals[vals.length - 1] : null;
        case 'distinct': return new Set(vals.map((v) => JSON.stringify(v))).size;
        case 'collect': return vals;
        default: return vals.map((v) => (typeof v === 'object' ? JSON.stringify(v) : str(v))).join(c.sep === undefined ? ', ' : c.sep);
      }
    };
    const all = l.map((item, index) => ({ item, index }));
    if (!c.groupBy) return calc(all);
    const groups = new Map();
    for (const e of all) { const g = io.R(c.groupBy, e); const k = JSON.stringify(g === undefined ? null : g); if (!groups.has(k)) groups.set(k, { group: g === undefined ? null : g, items: [] }); groups.get(k).items.push(e); }
    return [...groups.values()].map((g) => ({ group: g.group, value: calc(g.items) }));
  });
  /* ---------- n8n: Merge, Split Out, Rename Keys ---------- */
  const isRec = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
  const getPath = (o, path) => String(path).split('.').reduce((x, k) => (x !== null && x !== undefined && typeof x === 'object' ? x[k] : undefined), o);
  const asRec = (v) => (isRec(v) ? v : { value: v });
  local({ type: 'data.merge', kind: 'action', category: 'Data', label: 'Combine two lists', icon: 'list', fn: 'data.merge', saveRequired: true,
    doc: 'Joins two lists into one. “Add one after the other” stacks them. “Match by field” joins records that share a value (like a database join). “Match by position” joins the 1st with the 1st, the 2nd with the 2nd and so on. “Every pair” joins each item of the first list with each item of the second.',
    fields: [LIST, { k: 'other', label: 'Second list', t: 'expr', req: true, ph: 'orders' },
      { k: 'mode', label: 'How to combine', t: 'select', req: true, def: 'append', opts: [['append', 'add one after the other'], ['key', 'match by field'], ['position', 'match by position'], ['pairs', 'every pair']] },
      { k: 'keyA', label: 'Field in the first list', t: 'text', req: true, ph: 'id', when: { mode: 'key' } },
      { k: 'keyB', label: 'Field in the second list', t: 'text', ph: 'same as the first', when: { mode: 'key' } },
      { k: 'keep', label: 'Keep', t: 'select', def: 'both', opts: [['both', 'only records found in both'], ['first', 'everything from the first list'], ['all', 'everything from both lists']], when: { mode: 'key' } },
      { k: 'prefer', label: 'If a field is in both, use the one from', t: 'select', def: 'second', opts: [['second', 'the second list'], ['first', 'the first list']], when: { mode: ['key', 'position', 'pairs'] } },
      { k: 'extra', label: 'If the lists differ in length', t: 'select', def: 'keep', opts: [['keep', 'keep the extra items'], ['drop', 'drop the extra items']], when: { mode: 'position' } }],
    summary: (c) => ({ append: 'append', key: 'join on ' + (c.keyA || '?'), position: 'zip', pairs: 'pairs' })[c.mode || 'append'] },
  async (c, io) => {
    const A = asList(io.R(c.list), 'Combine'), B = asList(io.R(c.other), 'Combine'); const mode = c.mode || 'append'; const second = c.prefer !== 'first';
    const join = (x, y) => { const a = asRec(x), b = asRec(y); return second ? Object.assign({}, a, b) : Object.assign({}, b, a); };
    if (mode === 'append') return A.concat(B);
    if (mode === 'position') { const out = []; const n = Math.max(A.length, B.length); for (let i = 0; i < n; i++) { io.check(); if (i < A.length && i < B.length) out.push(join(A[i], B[i])); else if (c.extra !== 'drop') out.push(i < A.length ? A[i] : B[i]); } return out; }
    if (mode === 'pairs') { if (A.length * B.length > 20000) throw new FlowError('R103', 'Every pair would make ' + A.length * B.length + ' items; the limit is 20000.', null, 'Filter the lists first.'); const out = []; A.forEach((x) => B.forEach((y) => { io.check(); out.push(join(x, y)); })); return out; }
    if (mode === 'key') {
      const ka = need(c.keyA, 'Field in the first list'), kb = c.keyB ? c.keyB : ka; const norm = (v) => JSON.stringify(v === undefined ? null : v);
      const idx = new Map(); B.forEach((y, j) => { const k = norm(getPath(y, kb)); if (!idx.has(k)) idx.set(k, []); idx.get(k).push(j); });
      const used = new Set(); const out = [];
      A.forEach((x) => { io.check(); const hits = idx.get(norm(getPath(x, ka))) || []; if (hits.length) hits.forEach((j) => { used.add(j); out.push(join(x, B[j])); }); else if (c.keep === 'first' || c.keep === 'all') out.push(x); });
      if (c.keep === 'all') B.forEach((y, j) => { if (!used.has(j)) out.push(y); });
      return out;
    }
    throw new FlowError('R104', 'Unknown way to combine: ' + mode);
  });
  local({ type: 'data.compare', kind: 'action', category: 'Data', label: 'Compare two lists', icon: 'list', fn: 'data.compare', saveRequired: true,
    doc: 'Finds what changed between an older list and a newer one. Records are matched by a field (for example id). The result has four lists: added (only in the new list), removed (only in the old list), changed (in both but different) and same.',
    fields: [{ k: 'list', label: 'Old list', t: 'expr', req: true, ph: 'yesterday' }, { k: 'other', label: 'New list', t: 'expr', req: true, ph: 'today' },
      { k: 'key', label: 'Match records by this field', t: 'text', req: true, ph: 'id', help: 'Use a dotted path such as user.id when it is nested.' },
      { k: 'fields', label: 'Only look for changes in (optional)', t: 'text', ph: 'price, stock', help: 'Field names separated by commas. Empty = every field.' }],
    summary: (c) => 'compare by ' + (c.key || '?') },
  async (c, io) => {
    const A = asList(io.R(c.list), 'Compare'), B = asList(io.R(c.other), 'Compare'); const key = need(c.key, 'Match field');
    const only = String(c.fields || '').split(',').map((x) => x.trim()).filter(Boolean);
    const keyOf = (item, side, i) => { const v = getPath(item, key); if (v === undefined || v === null) throw new FlowError('R104', 'Item ' + (i + 1) + ' of the ' + side + ' list has no "' + key + '" field.', null, 'Every record needs the matching field. Filter out the ones without it first.'); return JSON.stringify(v); };
    const oldMap = new Map(); A.forEach((it, i) => { io.check(); const k = keyOf(it, 'old', i); if (oldMap.has(k)) throw new FlowError('R105', 'The old list has two records with ' + key + ' = ' + k + '.', null, 'Remove duplicates first, or pick a field that is unique.'); oldMap.set(k, it); });
    const added = [], changed = [], same = []; const seen = new Set();
    B.forEach((it, i) => {
      io.check(); const k = keyOf(it, 'new', i); if (seen.has(k)) throw new FlowError('R105', 'The new list has two records with ' + key + ' = ' + k + '.', null, 'Remove duplicates first, or pick a field that is unique.'); seen.add(k);
      if (!oldMap.has(k)) { added.push(it); return; }
      const before = oldMap.get(k);
      const names = only.length ? only : [...new Set([...(isRec(before) ? Object.keys(before) : []), ...(isRec(it) ? Object.keys(it) : [])])];
      const diff = names.filter((f) => JSON.stringify(isRec(before) ? before[f] : before) !== JSON.stringify(isRec(it) ? it[f] : it));
      if (diff.length) changed.push({ key: JSON.parse(k), before, after: it, fields: diff }); else same.push(it);
    });
    const removed = A.filter((it, i) => !seen.has(keyOf(it, 'old', i)));
    return { added, removed, changed, same };
  });
  /* ---------- n8n: Compression (zip and gzip; uses the browser's CompressionStream, so it needs the WebView, not Termux) ---------- */
  const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  const crc32 = (u8) => { let c = 0xFFFFFFFF; for (let i = 0; i < u8.length; i++) c = CRC[(c ^ u8[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
  const u8b64 = (u8) => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); };
  const b64u8 = (t) => { let bin; try { bin = atob(String(t).replace(/\s+/g, '')); } catch (e) { throw new FlowError('R120', 'That is not valid base64 data.', null, 'Use the base64 value from “Read a file” (read as raw bytes) or from Compress.'); } const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; };
  const MAX_ZIP = 50 * 1024 * 1024;
  async function streamTo(u8, ctor, fmt) { if (typeof ctor !== 'function') throw new FlowError('R121', 'This phone’s browser engine cannot compress or decompress here.', null, 'Update Android System WebView.'); const r = new Response(new Blob([u8]).stream().pipeThrough(new ctor(fmt))); return new Uint8Array(await r.arrayBuffer()); }
  const deflate = (u8, fmt) => streamTo(u8, globalThis.CompressionStream, fmt);
  async function inflate(u8, fmt, limit) {
    if (typeof globalThis.DecompressionStream !== 'function') return streamTo(u8, globalThis.DecompressionStream, fmt);
    const rd = new Blob([u8]).stream().pipeThrough(new DecompressionStream(fmt)).getReader(); const parts = []; let n = 0;
    try { for (;;) { const { value, done } = await rd.read(); if (done) break; n += value.length; if (n > limit) { try { await rd.cancel(); } catch (e) { /* stop */ } throw new FlowError('R122', 'The unpacked data is larger than ' + Math.round(limit / 1048576) + ' MB, so Flow stopped.', null, 'This protects the phone from “zip bombs”.'); } parts.push(value); } }
    catch (e) { if (e instanceof FlowError) throw e; throw new FlowError('R123', 'The data could not be unpacked (' + (e && e.message || 'damaged') + ').', null, 'Check that it really is ' + (fmt === 'gzip' ? 'gzip' : 'zip') + ' data.'); }
    const out = new Uint8Array(n); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out;
  }
  const bytesOf = (v, enc, what) => { if (typeof v === 'string') return enc === 'base64' ? b64u8(v) : new TextEncoder().encode(v); if (v && typeof v === 'object' && typeof v.base64 === 'string') return b64u8(v.base64); if (v && typeof v === 'object' && typeof v.text === 'string') return new TextEncoder().encode(v.text); if (v !== null && typeof v === 'object') return new TextEncoder().encode(JSON.stringify(v)); if (v === undefined || v === null) throw new FlowError('R101', what + ' has no data.'); return new TextEncoder().encode(String(v)); };
  const le16 = (n) => [n & 255, (n >>> 8) & 255], le32 = (n) => [n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255];
  async function makeZip(entries) {
    const chunks = []; const central = []; let off = 0; let total = 0; if (entries.length > 2000) throw new FlowError('R124', 'A zip can hold at most 2000 files here.');
    for (const e of entries) {
      total += e.data.length; if (total > MAX_ZIP) throw new FlowError('R122', 'The files are larger than 50 MB together.');
      const name = new TextEncoder().encode(e.name); const crc = crc32(e.data); let method = 8, body = e.data.length ? await deflate(e.data, 'deflate-raw') : e.data;
      if (body.length >= e.data.length) { method = 0; body = e.data; }
      const head = Uint8Array.from([0x50, 0x4b, 3, 4, ...le16(20), ...le16(0x800), ...le16(method), ...le16(0), ...le16(0x21), ...le32(crc), ...le32(body.length), ...le32(e.data.length), ...le16(name.length), ...le16(0)]);
      chunks.push(head, name, body);
      central.push(Uint8Array.from([0x50, 0x4b, 1, 2, ...le16(20), ...le16(20), ...le16(0x800), ...le16(method), ...le16(0), ...le16(0x21), ...le32(crc), ...le32(body.length), ...le32(e.data.length), ...le16(name.length), ...le16(0), ...le16(0), ...le16(0), ...le16(0), ...le32(0), ...le32(off)]), name);
      off += head.length + name.length + body.length;
    }
    let cs = 0; for (const c of central) cs += c.length;
    const end = Uint8Array.from([0x50, 0x4b, 5, 6, 0, 0, 0, 0, ...le16(entries.length), ...le16(entries.length), ...le32(cs), ...le32(off), 0, 0]);
    const all = [...chunks, ...central, end]; let n = 0; for (const c of all) n += c.length; const out = new Uint8Array(n); let o = 0; for (const c of all) { out.set(c, o); o += c.length; } return out;
  }
  async function readZip(u8) {
    const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength); let e = -1;
    for (let i = u8.length - 22; i >= Math.max(0, u8.length - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { e = i; break; }
    if (e < 0) throw new FlowError('R123', 'This is not a zip file.', null, 'The data must be a .zip file read as raw bytes (base64).');
    const count = dv.getUint16(e + 10, true); let p = dv.getUint32(e + 16, true); if (count > 2000) throw new FlowError('R124', 'The zip holds more than 2000 files.');
    const out = []; let total = 0;
    for (let k = 0; k < count; k++) {
      if (p + 46 > u8.length || dv.getUint32(p, true) !== 0x02014b50) throw new FlowError('R123', 'The zip is damaged.');
      const flags = dv.getUint16(p + 8, true), method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true), usize = dv.getUint32(p + 24, true), nl = dv.getUint16(p + 28, true), xl = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true), lo = dv.getUint32(p + 42, true);
      const name = new TextDecoder().decode(u8.subarray(p + 46, p + 46 + nl)); p += 46 + nl + xl + cl;
      if (flags & 1) throw new FlowError('R125', '“' + name + '” is password protected; Flow cannot open it.');
      if (name.endsWith('/')) continue;
      if (usize > MAX_ZIP || (total += usize) > MAX_ZIP) throw new FlowError('R122', 'The zip unpacks to more than 50 MB, so Flow stopped.', null, 'This protects the phone from “zip bombs”.');
      if (dv.getUint32(lo, true) !== 0x04034b50) throw new FlowError('R123', 'The zip is damaged.');
      const ds = lo + 30 + dv.getUint16(lo + 26, true) + dv.getUint16(lo + 28, true); const raw = u8.subarray(ds, ds + csize);
      let data; if (method === 0) data = raw; else if (method === 8) data = await inflate(raw, 'deflate-raw', MAX_ZIP); else throw new FlowError('R125', '“' + name + '” uses a zip method Flow does not support (' + method + ').');
      out.push({ name, data });
    }
    return out;
  }
  const textOrNull = (u8) => { if (u8.length > 1048576) return null; try { const t = new TextDecoder('utf-8', { fatal: true }).decode(u8); return t.includes('\u0000') ? null : t; } catch (e) { return null; } };
  local({ type: 'data.compress', kind: 'action', category: 'Data', label: 'Compress (zip / gzip)', icon: 'file', fn: 'data.compress', saveRequired: true,
    doc: 'Makes zip or gzip data. For a zip, give a list of files, each { name, text } or { name, base64 }, or one text/value with a file name. The result is base64 (for “Save raw bytes as a file”, email attachments, HTTP uploads). Gives base64, bytes, files.',
    fields: [{ k: 'data', label: 'Data', t: 'expr', req: true, ph: 'files  or  "some text"' }, { k: 'format', label: 'Make a', t: 'select', def: 'zip', opts: [['zip', 'zip (many files)'], ['gzip', 'gzip (one thing)']] },
      { k: 'name', label: 'File name inside the zip', t: 'text', ph: 'notes.txt', when: { format: 'zip' }, help: 'Only used when Data is not already a list of files.' }, { k: 'encoding', label: 'Text data is', t: 'select', def: 'text', opts: [['text', 'plain text'], ['base64', 'base64 bytes']] }],
    summary: (c) => 'make ' + (c.format || 'zip') },
  async (c, io) => {
    const v = io.R(c.data); const enc = c.encoding === 'base64' ? 'base64' : 'text';
    if (c.format === 'gzip') { const raw = bytesOf(v, enc, 'Data'); if (raw.length > MAX_ZIP) throw new FlowError('R122', 'The data is larger than 50 MB.'); const z = await deflate(raw, 'gzip'); return { base64: u8b64(z), bytes: z.length, files: 1 }; }
    const list = Array.isArray(v) && v.every((x) => x && typeof x === 'object' && typeof x.name === 'string') ? v : [{ name: String(c.name || 'data.txt'), data: v }];
    const entries = list.map((x, i) => { const nm = String(x.name).replace(/\\/g, '/').replace(/^\/+/, ''); if (!nm || nm.split('/').includes('..')) throw new FlowError('R126', 'Item ' + (i + 1) + ' has an unsafe or empty file name.', null, 'Names must not contain “..”.'); return { name: nm, data: bytesOf(x.data !== undefined ? x.data : x.base64 !== undefined ? { base64: x.base64 } : x.text !== undefined ? x.text : x.content, enc, 'File ' + nm) }; });
    if (!entries.length) throw new FlowError('R101', 'There are no files to zip.');
    const z = await makeZip(entries); return { base64: u8b64(z), bytes: z.length, files: entries.length };
  });
  local({ type: 'data.decompress', kind: 'action', category: 'Data', label: 'Unpack (zip / gzip)', icon: 'file', fn: 'data.decompress', saveRequired: true,
    doc: 'Opens zip or gzip data given as base64 (for example from “Read a file” read as raw bytes). A zip gives files: a list of { name, size, text, base64 } (text is empty for non-text files). A gzip gives text (when it is text) and base64. Unpacking stops at 50 MB; password-protected zips are not supported.',
    fields: [{ k: 'data', label: 'Base64 data', t: 'expr', req: true, ph: 'file.base64' }],
    summary: () => 'unpack' },
  async (c, io) => {
    const v = io.R(c.data); const u = bytesOf(typeof v === 'string' ? v : v, 'base64', 'Data');
    if (u.length > MAX_ZIP) throw new FlowError('R122', 'The data is larger than 50 MB.');
    if (u.length > 3 && u[0] === 0x1f && u[1] === 0x8b) { const raw = await inflate(u, 'gzip', MAX_ZIP); return { kind: 'gzip', text: textOrNull(raw), base64: u8b64(raw), bytes: raw.length }; }
    if (u.length > 3 && u[0] === 0x50 && u[1] === 0x4b) { const es = await readZip(u); return { kind: 'zip', count: es.length, files: es.map((x) => ({ name: x.name, size: x.data.length, text: textOrNull(x.data), base64: u8b64(x.data) })) }; }
    throw new FlowError('R123', 'This is neither zip nor gzip data.', null, 'Read the file as raw bytes (base64) first.');
  });
  /* ---------- n8n: HTML extract (own small parser; works the same in the app and in tests) ---------- */
  const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);
  const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', copy: '©', hellip: '…', ndash: '–', mdash: '—' };
  const decodeEnt = (t) => t.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => { if (e[0] === '#') { const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); try { return String.fromCodePoint(n); } catch (x) { return m; } } return ENT[e.toLowerCase()] !== undefined ? ENT[e.toLowerCase()] : m; });
  const IMPLIED = { li: ['li'], p: ['p'], td: ['td', 'th'], th: ['td', 'th'], tr: ['td', 'th', 'tr'], dt: ['dt', 'dd'], dd: ['dt', 'dd'], option: ['option'] };
  function parseHtml(src) {
    const root = { tag: '#root', attrs: {}, kids: [], parent: null }; let cur = root; const re = /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<![^>]*>|<\?[^>]*>|<\/([a-zA-Z][\w:-]*)\s*>|<([a-zA-Z][\w:-]*)((?:"[^"]*"|'[^']*'|[^'">])*)>|([^<]+|<)/g; let m;
    while ((m = re.exec(src))) {
      if (m[1]) { const t = m[1].toLowerCase(); let n = cur; while (n && n.tag !== t) n = n.parent; if (n && n.parent) cur = n.parent; continue; }
      if (m[2]) {
        const tag = m[2].toLowerCase(); const attrs = {}; const ar = /([^\s=\/"']+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g; let a;
        while ((a = ar.exec(m[3] || ''))) attrs[a[1].toLowerCase()] = decodeEnt(a[2] !== undefined ? a[2] : a[3] !== undefined ? a[3] : a[4] !== undefined ? a[4] : '');
        const CL = IMPLIED[tag]; if (CL) { while (cur.parent && CL.includes(cur.tag)) cur = cur.parent; }
        const node = { tag, attrs, kids: [], parent: cur }; cur.kids.push(node);
        const selfClose = /\/\s*$/.test(m[3] || '');
        if (tag === 'script' || tag === 'style') { const end = src.toLowerCase().indexOf('</' + tag, re.lastIndex); const stop = end < 0 ? src.length : end; node.kids.push({ text: src.slice(re.lastIndex, stop), raw: true }); re.lastIndex = end < 0 ? src.length : src.indexOf('>', end) + 1 || src.length; }
        else if (!VOID.has(tag) && !selfClose) cur = node;
        continue;
      }
      if (m[4] !== undefined) cur.kids.push({ text: decodeEnt(m[4]) });
    }
    return root;
  }
  const nodeText = (n, skipRaw) => (n.text !== undefined ? (n.raw && skipRaw ? '' : n.text) : n.kids.map((k) => nodeText(k, skipRaw)).join(''));
  const nodeHtml = (n) => (n.text !== undefined ? n.text : n.kids.map((k) => (k.text !== undefined ? k.text : '<' + k.tag + Object.keys(k.attrs).map((a) => ' ' + a + '="' + k.attrs[a].replace(/"/g, '&quot;') + '"').join('') + '>' + (VOID.has(k.tag) ? '' : nodeHtml(k) + '</' + k.tag + '>'))).join(''));
  function parseSelector(sel) {
    return sel.split(',').map((part) => {
      const toks = []; let rest = part.trim(); if (!rest) throw new FlowError('R110', 'The selector is empty.');
      const re = /\s*([>+~]|\s)\s*|((?:\*|[a-zA-Z][\w-]*)?(?:#[\w-]+|\.[\w-]+|\[[^\]]+\]|:first-child|:last-child|:nth-child\(\d+\))*)/y; let comb = ' ', pos = 0; rest = rest.replace(/\s+/g, ' ');
      while (pos < rest.length) {
        const cm = /^\s*([>])\s*/.exec(rest.slice(pos)); if (cm) { comb = '>'; pos += cm[0].length; continue; }
        if (rest[pos] === ' ') { pos++; continue; }
        const sm = /^(\*|[a-zA-Z][\w-]*)?((?:#[\w-]+|\.[\w-]+|\[[^\]]+\]|:first-child|:last-child|:nth-child\(\d+\))*)/.exec(rest.slice(pos));
        if (!sm || !sm[0]) throw new FlowError('R110', 'Cannot understand the selector "' + part.trim() + '".', null, 'Supported: tag, .class, #id, [attr], [attr=value], [attr^=/$=/*=value], :first-child, :last-child, :nth-child(n), space and > between parts, and commas.');
        const cpt = { comb, tag: sm[1] && sm[1] !== '*' ? sm[1].toLowerCase() : null, tests: [] }; const ar = /#([\w-]+)|\.([\w-]+)|\[([\w:-]+)(?:([~^$*|]?=)(?:"([^"]*)"|'([^']*)'|([^\]]*)))?\]|:(first-child|last-child)|:nth-child\((\d+)\)/g; let x;
        while ((x = ar.exec(sm[2]))) { if (x[1]) cpt.tests.push(['id', x[1]]); else if (x[2]) cpt.tests.push(['class', x[2]]); else if (x[3]) cpt.tests.push(['attr', x[3].toLowerCase(), x[4] || null, x[5] !== undefined ? x[5] : x[6] !== undefined ? x[6] : (x[7] || '').trim()]); else if (x[8]) cpt.tests.push([x[8]]); else cpt.tests.push(['nth', Number(x[9])]); }
        toks.push(cpt); comb = ' '; pos += sm[0].length;
      }
      return toks;
    });
  }
  const elKids = (n) => n.kids.filter((k) => k.tag);
  function matchesSimple(el, c) {
    if (c.tag && el.tag !== c.tag) return false;
    for (const t of c.tests) {
      if (t[0] === 'id') { if (el.attrs.id !== t[1]) return false; }
      else if (t[0] === 'class') { if (!(el.attrs.class || '').split(/\s+/).includes(t[1])) return false; }
      else if (t[0] === 'attr') { const v = el.attrs[t[1]]; if (v === undefined) return false; const op = t[2], w = t[3]; if (op === '=' && v !== w) return false; if (op === '^=' && !v.startsWith(w)) return false; if (op === '$=' && !v.endsWith(w)) return false; if (op === '*=' && !v.includes(w)) return false; if (op === '~=' && !v.split(/\s+/).includes(w)) return false; }
      else { const sib = el.parent ? elKids(el.parent) : [el]; const i = sib.indexOf(el); if (t[0] === 'first-child' && i !== 0) return false; if (t[0] === 'last-child' && i !== sib.length - 1) return false; if (t[0] === 'nth' && i !== t[1] - 1) return false; }
    }
    return true;
  }
  function matchesChain(el, chain, i) {
    if (!matchesSimple(el, chain[i])) return false; if (i === 0) return true;
    if (chain[i].comb === '>') return !!el.parent && el.parent.tag !== '#root' && matchesChain(el.parent, chain, i - 1);
    for (let p = el.parent; p && p.tag !== '#root'; p = p.parent) if (matchesChain(p, chain, i - 1)) return true;
    return false;
  }
  function selectAll(root, sel) {
    const chains = parseSelector(sel); const out = [];
    (function walk(n) { for (const k of n.kids) { if (!k.tag) continue; if (chains.some((ch) => matchesChain(k, ch, ch.length - 1))) out.push(k); walk(k); } })(root);
    return out;
  }
  F.html = { parse: parseHtml, select: selectAll, text: nodeText, html: nodeHtml };
  local({ type: 'data.html_extract', kind: 'action', category: 'Data', label: 'Pick from HTML', icon: 'list', fn: 'data.html_extract', saveRequired: true,
    doc: 'Finds parts of a web page by a CSS selector, for example “a.title” or “#price” or “table tr td:first-child”, and returns their text, their HTML, or an attribute such as href. Gives a list of everything that matches, or just the first match.',
    fields: [{ k: 'html', label: 'HTML', t: 'expr', req: true, ph: 'page.body' },
      { k: 'selector', label: 'Selector', t: 'text', req: true, ph: 'a.title' },
      { k: 'get', label: 'Take its', t: 'select', def: 'text', opts: [['text', 'text'], ['html', 'inner HTML'], ['attr', 'attribute']] },
      { k: 'attr', label: 'Attribute name', t: 'text', req: true, ph: 'href', when: { get: 'attr' } },
      { k: 'first', label: 'Give back', t: 'select', def: 'all', opts: [['all', 'a list of every match'], ['first', 'only the first match (or empty)']] }],
    summary: (c) => 'pick ' + trim(c.selector || '?', 20) },
  async (c, io) => {
    const src = io.R(c.html); if (typeof src !== 'string') throw new FlowError('R101', 'Pick from HTML needs text but got ' + F.typeName(src) + '.', null, 'Use the body of an HTTP response, e.g. page.body.');
    const sel = need(c.selector, 'Selector'); const root = parseHtml(src); const els = selectAll(root, sel);
    const val = (el) => { if (c.get === 'html') return nodeHtml(el).trim(); if (c.get === 'attr') { const a = need(c.attr, 'Attribute name').toLowerCase(); return el.attrs[a] === undefined ? null : el.attrs[a]; } return nodeText(el, true).replace(/\s+/g, ' ').trim(); };
    if (c.first === 'first') return els.length ? val(els[0]) : null;
    return els.map(val);
  });
  local({ type: 'data.split_out', kind: 'action', category: 'Data', label: 'Split out a list field', icon: 'list', fn: 'data.split_out', saveRequired: true,
    doc: 'Each record has a field that holds a list (for example an order with items). This makes one new item for every entry in that field. Use “Keep the other fields” to copy the rest of the record onto each new item.',
    fields: [LIST, { k: 'field', label: 'Field that holds the list', t: 'text', req: true, ph: 'items' },
      { k: 'include', label: 'Other fields', t: 'select', def: 'no', opts: [['no', 'leave them out'], ['yes', 'keep them on each new item']] },
      { k: 'name', label: 'If an entry is plain text or a number, call it', t: 'text', ph: 'same as the field', when: { include: 'yes' } }],
    summary: (c) => 'split ' + (c.field || '?') },
  async (c, io) => {
    const l = asList(io.R(c.list), 'Split out'); const f = need(c.field, 'Field'); const out = [];
    l.forEach((item, i) => {
      io.check(); const inner = getPath(item, f);
      if (inner === undefined) throw new FlowError('R104', 'Item ' + (i + 1) + ' has no field "' + f + '" to split.', null, 'Check the spelling, or filter out items without it first.');
      const entries = Array.isArray(inner) ? inner : [inner]; const rest = {}; if (c.include === 'yes' && isRec(item)) { Object.keys(item).forEach((k) => { if (k !== f.split('.')[0]) rest[k] = item[k]; }); }
      entries.forEach((e) => { if (c.include !== 'yes') out.push(e); else if (isRec(e)) out.push(Object.assign({}, rest, e)); else out.push(Object.assign({}, rest, { [c.name || f.split('.').pop()]: e })); });
    });
    return out;
  });
  local({ type: 'data.rename', kind: 'action', category: 'Data', label: 'Rename fields', icon: 'repeat', fn: 'data.rename', saveRequired: true,
    doc: 'Gives fields new names on one record or on every record of a list. Write the changes as a record of old name to new name. Fields not mentioned stay as they are.',
    fields: [{ k: 'list', label: 'Record or list', t: 'expr', req: true, ph: 'items' }, { k: 'map', label: 'Old name → new name', t: 'expr', req: true, ph: '{ first_name: "firstName", mail: "email" }' }],
    summary: () => 'rename fields' },
  async (c, io) => {
    const v = io.R(c.list); const m = io.R(c.map); if (!isRec(m)) throw new FlowError('R102', 'Rename needs a record such as { old: "new" } but got ' + (m === null ? 'nothing' : Array.isArray(m) ? 'a list' : typeof m) + '.');
    Object.keys(m).forEach((k) => { if (typeof m[k] !== 'string' || !m[k]) throw new FlowError('R102', 'The new name for "' + k + '" must be text.'); });
    const one = (o) => { if (!isRec(o)) return o; const out = {}; Object.keys(o).forEach((k) => { const nk = Object.prototype.hasOwnProperty.call(m, k) ? m[k] : k; if (nk in out && nk !== k && !Object.prototype.hasOwnProperty.call(m, k)) return; out[nk] = o[k]; }); return out; };
    if (Array.isArray(v)) return v.map((o) => { io.check(); return one(o); });
    if (!isRec(v)) throw new FlowError('R102', 'Rename needs a record or a list of records but got ' + (v === null ? 'nothing' : typeof v) + '.');
    return one(v);
  });
  local({ type: 'flow.run', kind: 'action', category: 'Flow', label: 'Run another workflow', icon: 'play', fn: 'flow.run', saveRequired: false,
    doc: 'Runs another workflow of yours and waits for it. The other workflow sees your input as trigger.input, and whatever it saves in a variable named result comes back here.',
    fields: [{ k: 'name', label: 'Workflow name', t: 'text', req: true, ph: 'Send daily report' }, { k: 'input', label: 'Input', t: 'expr', ph: '{ city: "Karachi" }' }], summary: (c) => 'run ' + trim(str(c.name) || '?', 20) },
  async (c, io) => io.subflow(need(c.name, 'Workflow name'), c.input === undefined || c.input === '' ? null : io.R(c.input)));
  F.CONNECTOR_FNS['flow.pause'] = 'flow.pause'; // written as flow.pause(amount: 2, unit: "hours")
  local({ type: 'flow.tag', kind: 'action', category: 'Flow', label: 'Tag this run', icon: 'list', fn: 'flow.tag', saveRequired: false,
    doc: 'Adds a label to this run so you can find it later with the search box on the Runs screen, for example the customer name or the order number. A run can have up to 10 tags.',
    fields: [{ k: 'tag', label: 'Tag', t: 'text', req: true, ph: 'order' }, { k: 'value', label: 'Value (optional)', t: 'expr', ph: 'order.id' }],
    summary: (c) => 'tag ' + trim(str(c.tag) || '?', 16) }, async () => null);
  local({ type: 'data.xmlParse', kind: 'action', category: 'Data', label: 'Read XML', icon: 'list', fn: 'data.fromXml', saveRequired: true,
    doc: 'Turns XML text into data you can use. Attributes become keys that start with @, repeated tags become a list, and text next to other tags is called #text.',
    fields: [{ k: 'text', label: 'XML text', t: 'expr', req: true, ph: 'r.text' }, { k: 'attributes', label: 'Keep attributes', t: 'select', def: 'yes', opts: [['yes', 'yes'], ['no', 'no']] }], summary: (c) => 'read XML ' + trim(F.exprText(c.text) || '', 18) },
  async (c, io) => F.xml.parse(io.R(c.text), { ignoreAttributes: c.attributes === 'no' }));
  local({ type: 'data.xmlBuild', kind: 'action', category: 'Data', label: 'Make XML', icon: 'list', fn: 'data.toXml', saveRequired: true,
    doc: 'Turns data into XML text. Keys that start with @ become attributes. Give a root tag name, or use an object that has exactly one key.',
    fields: [{ k: 'value', label: 'Data', t: 'expr', req: true, ph: 'order' }, { k: 'root', label: 'Root tag (optional)', t: 'text', ph: 'order' }, { k: 'pretty', label: 'Indent', t: 'select', def: 'yes', opts: [['yes', 'yes'], ['no', 'no']] }], summary: (c) => 'make XML ' + trim(F.exprText(c.value) || '', 18) },
  async (c, io) => F.xml.build(io.R(c.value), c.root ? String(io.R(c.root)) : '', c.pretty !== 'no'));
  local({ type: 'text.markdownToHtml', kind: 'action', category: 'Data', label: 'Markdown to HTML', icon: 'list', fn: 'text.markdownToHtml', saveRequired: true,
    doc: 'Turns Markdown text (headings, bold, lists, links, code) into HTML. Any HTML already in the text is made harmless.',
    fields: [{ k: 'text', label: 'Markdown', t: 'expr', req: true, ph: 'note' }], summary: (c) => 'markdown → html' },
  async (c, io) => F.md.toHtml(io.R(c.text)));
  local({ type: 'text.htmlToMarkdown', kind: 'action', category: 'Data', label: 'HTML to Markdown', icon: 'list', fn: 'text.htmlToMarkdown', saveRequired: true,
    doc: 'Turns simple HTML into Markdown. Headings, bold, lists, links and code are kept; other tags are reduced to their text.',
    fields: [{ k: 'html', label: 'HTML', t: 'expr', req: true, ph: 'page' }], summary: (c) => 'html → markdown' },
  async (c, io) => F.md.fromHtml(io.R(c.html)));
  local({ type: 'flow.nothing', kind: 'action', category: 'Flow', label: 'Note (does nothing)', icon: 'list', fn: 'flow.note', saveRequired: false,
    doc: 'A reminder to yourself inside the workflow. Does nothing when it runs.', fields: [{ k: 'text', label: 'Note', t: 'longtext', ph: 'Why this exists' }], summary: (c) => trim(str(c.text) || 'note', 24) }, async () => null);
})();
