/* Flow engine: storage, native adapter, sequential execution engine, trigger manager.
 * Execution states follow EXECUTION-ENGINE.md; every transition is persisted. */
(function () {
  'use strict';
  const F = (globalThis.Flow = globalThis.Flow || {});
  const { FlowError, MANIFESTS } = F;

  /* ---------------- Storage ---------------- */
  const mem = {};
  const ls = (function () {
    try { const t = '__t'; globalThis.localStorage.setItem(t, '1'); globalThis.localStorage.removeItem(t); return globalThis.localStorage; } catch (e) { return null; }
  })();
  const raw = {
    get(k) { try { return ls ? ls.getItem(k) : (k in mem ? mem[k] : null); } catch (e) { return null; } },
    set(k, v) { try { if (ls) ls.setItem(k, v); else mem[k] = v; return true; } catch (e) { return false; } },
    del(k) { try { if (ls) ls.removeItem(k); else delete mem[k]; } catch (e) { /* ignore */ } },
  };
  const jget = (k, d) => { const s = raw.get(k); if (!s) return d; try { return JSON.parse(s); } catch (e) { return d; } };
  const jset = (k, v) => raw.set(k, JSON.stringify(v));

  const DEFAULT_SETTINGS = { hookPort: 8765, hookLan: false, allowPrivateNetwork: false, keepAlive: false, notifyOnFailure: true, keepRuns: 100, theme: 'auto', recordUsage: true, telemetryLive: false };
  const listeners = new Set();
  const emit = (ev, data) => listeners.forEach((fn) => { try { fn(ev, data); } catch (e) { /* UI errors must not break the engine */ } });

  const store = {
    on(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    settings() { return Object.assign({}, DEFAULT_SETTINGS, jget('flow.settings', {})); },
    saveSettings(s) { jset('flow.settings', Object.assign(store.settings(), s)); emit('settings'); },
    index() { return jget('flow.wfIndex', []); },
    getWorkflow(id) { return jget('flow.wf.' + id, null); },
    enabledMap() { return jget('flow.enabled', {}); },
    isEnabled(id) { return !!store.enabledMap()[id]; },
    setEnabled(id, on) { const m = store.enabledMap(); if (on) { m[id] = true; store.setLastFire(id, Date.now()); } else delete m[id]; jset('flow.enabled', m); emit('workflows'); triggers.sync(); },
    lastFire(id) { return jget('flow.last.' + id, 0); },
    setLastFire(id, t) { jset('flow.last.' + id, t); },
    pauses() { return jget('flow.pauses', []); },
    savePauses(l) { jset('flow.pauses', l); },
    tables() { return jget('flow.tables', []); },
    tableRows(name) { return jget('flow.table.' + name, []); },
    deleteTable(name) { raw.del('flow.table.' + name); jset('flow.tables', jget('flow.tables', []).filter((x) => x !== name)); },
    kv(id) { return jget('flow.kv.' + id, {}); },
    kvDel(id, key) { const m = store.kv(id); const had = key in m; delete m[key]; jset('flow.kv.' + id, m); return had; },
    kvSet(id, key, value) {
      const m = store.kv(id); const text = JSON.stringify(value === undefined ? null : value);
      if (text.length > 20000) throw new FlowError('D001', 'A remembered value can be at most 20,000 characters.');
      if (!(key in m) && Object.keys(m).length >= 100) throw new FlowError('D002', 'This workflow already remembers 100 values, which is the limit.');
      m[key] = JSON.parse(text); if (!jset('flow.kv.' + id, m)) throw new FlowError('S001', 'Could not save: the phone storage is full or blocked.');
    },
    saveWorkflow(ir) {
      const id = ir.workflow.id;
      const ok = jset('flow.wf.' + id, ir);
      if (!ok) throw new FlowError('S001', 'Could not save: the phone storage is full or blocked.');
      const idx = store.index().filter((x) => x.id !== id);
      idx.unshift({ id, name: ir.workflow.name, updatedAt: Date.now() });
      // keep the original ordering of existing items (update in place)
      const old = store.index();
      const pos = old.findIndex((x) => x.id === id);
      const next = pos >= 0 ? old.map((x) => (x.id === id ? { id, name: ir.workflow.name, updatedAt: Date.now() } : x)) : [{ id, name: ir.workflow.name, updatedAt: Date.now() }].concat(old);
      jset('flow.wfIndex', next);
      emit('workflows');
      triggers.sync();
    },
    deleteWorkflow(id) {
      raw.del('flow.wf.' + id); raw.del('flow.rev.' + id); raw.del('flow.kv.' + id); raw.del('flow.last.' + id); raw.del('flow.tg.' + id);
      jset('flow.wfIndex', store.index().filter((x) => x.id !== id));
      const m = store.enabledMap(); delete m[id]; jset('flow.enabled', m);
      emit('workflows'); triggers.sync();
    },
    revisions(id) { return jget('flow.rev.' + id, []); },
    // Record a revision when the structure changed since the last one. Returns the (possibly bumped) IR.
    commitRevision(ir) {
      const id = ir.workflow.id;
      const revs = store.revisions(id);
      const sig = F.signature(ir) + JSON.stringify(ir.settings || {});
      const last = revs[revs.length - 1];
      if (last && last.sig === sig) return ir;
      const next = JSON.parse(JSON.stringify(ir));
      next.workflow.revision = last ? Math.max(last.revision, ir.workflow.revision) + 1 : ir.workflow.revision;
      revs.push({ revision: next.workflow.revision, savedAt: Date.now(), sig, ir: next });
      while (revs.length > 20) revs.shift();
      jset('flow.rev.' + id, revs);
      store.saveWorkflow(next);
      return next;
    },
    execIndex() { return jget('flow.execIndex', []); },
    getExec(id) { return jget('flow.exec.' + id, null); },
    saveExec(e) {
      jset('flow.exec.' + e.id, e);
      const idx = store.execIndex();
      const sum = { id: e.id, workflowId: e.workflowId, workflowName: e.workflowName, status: e.status, startedAt: e.startedAt, createdAt: e.createdAt, endedAt: e.endedAt, revision: e.revision, trigger: e.trigger && e.trigger.type, tags: e.tags, err: e.error ? String(e.error.message || '').slice(0, 160) : undefined };
      const i = idx.findIndex((x) => x.id === e.id);
      if (i >= 0) idx[i] = sum; else idx.unshift(sum);
      const keep = Math.max(10, store.settings().keepRuns);
      while (idx.length > keep) { const old = idx.pop(); raw.del('flow.exec.' + old.id); }
      jset('flow.execIndex', idx);
    },
    clearExecs() { store.execIndex().forEach((x) => raw.del('flow.exec.' + x.id)); jset('flow.execIndex', []); emit('execs'); },
    deleteExec(id) { raw.del('flow.exec.' + id); jset('flow.execIndex', store.execIndex().filter((x) => x.id !== id)); emit('execs'); },
    wipeAll() { if (ls) ls.clear(); else Object.keys(mem).forEach((k) => delete mem[k]); },
  };

  /* ---------------- Native adapter ---------------- */
  const pending = {};
  let reqSeq = 0;
  const B = () => globalThis.FlowBridge || null;
  const N = {
    get available() { return !!B(); },
    _json(fn, ...args) {
      const b = B();
      if (!b) throw new FlowError('N001', 'This step needs the Flow Android app. It is not available in a browser preview.');
      let s; try { s = b[fn](...args); } catch (e) { throw new FlowError('N002', 'The phone refused this request: ' + (e && e.message)); }
      let o; try { o = JSON.parse(s); } catch (e) { throw new FlowError('N003', 'The phone returned an unreadable answer.'); }
      if (o && o.ok === false) throw new FlowError(o.code || 'N004', o.error || 'The phone reported an error.', null, o.hint);
      return o;
    },
    battery() { return N._json('battery'); },
    network() { return N._json('network'); },
    autostartInfo() { try { return N._json('autostartInfo'); } catch (e) { return {}; } },
    autostartOpen(kind) { try { return N._json('autostartOpen', String(kind)); } catch (e) { return { ok: false }; } },
    runtimeSet(o) { return N._json('runtimeSet', JSON.stringify(o)); },
    runtimeInfo() { try { return N._json('runtimeInfo'); } catch (e) { return null; } },
    runtimeLog(src, text) { return N._json('runtimeLog', String(src), String(text)); },
    runtimeIdle() { return N._json('runtimeIdle'); },
    runtimeReady() { return N._json('runtimeReady'); },
    runtimeTest(sec) { return N._json('runtimeTest', sec | 0); },
    runtimeCancel() { try { return N._json('runtimeCancel'); } catch (e) { return null; } },
    exactAlarmSettings() { return N._json('exactAlarmSettings'); },
    telemetry() { try { return N._json('telemetry'); } catch (e) { return null; } },
    notify(t, m) { return N._json('notify', String(t), String(m)); },
    notificationsEnabled() { try { return !!N._json('notificationsEnabled').enabled; } catch (e) { return false; } },
    requestNotifications() { return N._json('requestNotifications'); },
    /* Resolves when the person comes back to Flow (Java calls __flowResume), when the state we are waiting for flips, or on timeout. */
    waitForReturn(start, isDone, maxMs) {
      return new Promise((resolve) => {
        let done = false, poll = null, to = null;
        const finish = () => { if (done) return; done = true; clearInterval(poll); clearTimeout(to); N.permWaiter = null; resolve(); };
        N.permWaiter = () => setTimeout(finish, 250);
        poll = setInterval(() => { try { if (isDone()) finish(); } catch (e) { /* keep waiting */ } }, 700);
        to = setTimeout(finish, maxMs || 90000);
        try { if (start) start(); } catch (e) { finish(); }
      });
    },
    /* One call that gets notifications working: system prompt when Android still allows it, otherwise the right settings page.
       Waits for the person to come back and reports the real, live state. */
    async allowNotifications() {
      const live = () => N.permissions();
      let p = live(); if (!p || p.notifications) return { granted: true };
      if (p.notifPromptable) {
        await N.waitForReturn(() => N.requestNotifications(), () => !!(live() || {}).notifications, 60000);
        p = live(); if (p && p.notifications) return { granted: true };
      }
      await N.waitForReturn(() => N.openNotificationSettings(), () => !!(live() || {}).notifications, 180000);
      p = live(); return { granted: !!(p && p.notifications), openedSettings: true };
    },
    openNotificationSettings() { return N._json('openNotificationSettings'); },
    vibrate(ms) { return N._json('vibrate', ms | 0); },
    toast(m) { return N._json('toast', String(m)); },
    clipboardGet() { return N._json('clipboardGet'); },
    clipboardSet(t) { return N._json('clipboardSet', String(t)); },
    openUrl(u) { return N._json('openUrl', String(u)); },
    info() { try { return N._json('info'); } catch (e) { return { sdk: 0, model: 'browser', versionName: 'preview' }; } },
    quit() { const b = B(); if (b) try { b.quit(); } catch (e) { /* ignore */ } },
    secretList() { try { return N._json('secretList').names || []; } catch (e) { return []; } },
    secretSet(n, v) { return N._json('secretSet', n, v); },
    secretDelete(n) { return N._json('secretDelete', n); },
    keepAlive(on) { return N._json('keepAlive', !!on); },
    setWakeLock(on) { return N._json('setWakeLock', !!on); },
    openBatterySettings() { return N._json('openBatterySettings'); },
    setBars(bg, light) { const b = B(); if (b) try { b.setBars(bg, !!light); } catch (e) { /* ignore */ } },
    permissions() { try { return N._json('permissions'); } catch (e) { return null; } },
    _async(fn, ...args) {
      const b = B();
      if (!b) return Promise.reject(new FlowError('N001', 'This step needs the Flow Android app. It is not available in a browser preview.'));
      const id = 'r' + (++reqSeq);
      return new Promise((resolve, reject) => { pending[id] = { resolve, reject }; try { b[fn](id, ...args); } catch (e) { delete pending[id]; reject(new FlowError('N002', 'The phone refused this request: ' + (e && e.message))); } });
    },
    http(req, onId) {
      const b = B();
      if (!b) return Promise.reject(new FlowError('N001', 'HTTP requests need the Flow Android app. They are not available in a browser preview.'));
      const id = 'h' + (++reqSeq);
      if (onId) onId(id);
      return new Promise((resolve, reject) => { pending[id] = { resolve, reject }; try { b.httpStart(id, JSON.stringify(req)); } catch (e) { delete pending[id]; reject(new FlowError('N002', e && e.message)); } });
    },
    smtp(req) {
      const b = B();
      if (!b || !b.smtpStart) return Promise.reject(new FlowError('N001', 'Sending email needs the Flow Android app. It is not available here.'));
      const id = 's' + (++reqSeq);
      return new Promise((resolve, reject) => { pending[id] = { resolve, reject }; try { b.smtpStart(id, JSON.stringify(req)); } catch (e) { delete pending[id]; reject(new FlowError('N002', 'Could not start the email: ' + e.message)); } });
    },
    mail(req) {
      const b = B();
      if (!b) return Promise.reject(new FlowError('N001', 'Reading email needs the Flow Android app. It is not available in a browser preview.'));
      const id = 'm' + (++reqSeq);
      return new Promise((resolve, reject) => { pending[id] = { resolve, reject }; try { b.mailStart(id, JSON.stringify(req)); } catch (e) { delete pending[id]; reject(new FlowError('N002', e && e.message)); } });
    },
    watch(kind, on, params) { try { return N._json('watch', kind, !!on, params ? JSON.stringify(params) : ''); } catch (e) { return null; } },
    device(req) { return N._async('deviceStart', JSON.stringify(req)); },
    askPermissions(csv) { return N._json('askPermissions', csv); },
    webhookStart(port, all) { return N._json('webhookStart', port, !!all); },
    webhookStop() { try { return N._json('webhookStop'); } catch (e) { return null; } },
    webhookRespond(id, status, type, body) { try { return N._json('webhookRespond', id, status, type || 'application/json', body || ''); } catch (e) { return null; } },
    webhookInfo() { try { return N._json('webhookInfo'); } catch (e) { return null; } },
    webhookNewToken() { return N._json('webhookNewToken'); },
    mcpNewToken() { return N._json('mcpNewToken'); },
    openListenerSettings() { return N._json('openListenerSettings'); },
    requestSms() { return N._json('requestSms'); },
    httpCancel(id) { const b = B(); if (b) try { b.httpCancel(id); } catch (e) { /* ignore */ } delete pending[id]; },
    saveFile(name, mime, content) { return N._async('saveFile', name, mime, content); },
    pickFile() { return N._async('pickFile'); },
    shizukuStatus() { return N._async('deviceStart', JSON.stringify({ action: 'shizuku.status' })); },
    pickDocument(kind) { return N._async('pickDocument', kind); },
  };
  // Called by Java
  globalThis.__flowNative = {
    result(id, json) {
      const p = pending[id]; if (!p) return; delete pending[id];
      let o; try { o = JSON.parse(json); } catch (e) { p.reject(new FlowError('N003', 'Unreadable answer from the phone.')); return; }
      if (o.ok === false) p.reject(new FlowError(o.code || 'N004', o.error || 'Error', null, o.hint)); else p.resolve(o);
    },
    event(json) { let o; try { o = JSON.parse(json); } catch (e) { return; } triggers.onNative(o); },
  };

  /* ---------------- Execution engine ---------------- */
  class AbortErr extends Error { constructor(kind) { super(kind); this.kind = kind; } }
  class StopSignal extends Error { }
  class PauseSignal extends StopSignal { }


  /* ---------------- Telemetry ----------------
     Live sampler (only while the Live telemetry page is open or the switch is on) plus a cheap start/end snapshot around every run.
     Numbers are for this app process; the WebView's renderer process is hidden from apps by Android, so a run's CPU is approximate. */
  const tele = {
    ring: [], timer: null, listeners: new Set(), lagMax: 0, lagLast: 0, _expect: 0, live: false, runsActive: 0,
    snap() {
      const s = N.available ? N.telemetry() : null;
      const o = s || { t: Date.now(), cpuMs: 0, simulated: true };
      o.t = Date.now();
      return o;
    },
    start(everyMs) {
      if (tele.timer) return; tele.live = true;
      const step = everyMs || 1000;
      tele._expect = Date.now() + step;
      const tickFn = () => {
        const now = Date.now(); tele.lagLast = Math.max(0, now - tele._expect); tele.lagMax = Math.max(tele.lagMax, tele.lagLast); tele._expect = now + step;
        const s = tele.snap(); s.lag = tele.lagLast; s.runs = running.size;
        const p = tele.ring[tele.ring.length - 1];
        if (p && p.cpuMs !== undefined && s.cpuMs >= p.cpuMs) { const dt = Math.max(1, s.t - p.t); s.cpuPct = Math.round((s.cpuMs - p.cpuMs) / dt * 1000) / 10; }
        if (p && s.netRx !== undefined && p.netRx !== undefined) { const dt = Math.max(1, s.t - p.t); s.rxBps = Math.max(0, (s.netRx - p.netRx) / dt * 1000); s.txBps = Math.max(0, ((s.netTx || 0) - (p.netTx || 0)) / dt * 1000); }
        tele.ring.push(s); while (tele.ring.length > 300) tele.ring.shift();
        tele.listeners.forEach((fn) => { try { fn(s); } catch (e) { /* ui */ } });
        if (!tele.listeners.size || (typeof document !== 'undefined' && document.hidden)) tele.stop();
      };
      tickFn(); tele.timer = setInterval(tickFn, step);
    },
    stop() { if (tele.timer) clearInterval(tele.timer); tele.timer = null; tele.live = false; },
    subscribe(fn) { tele.listeners.add(fn); return () => tele.listeners.delete(fn); },
    /* Called at the start and end of a run. */
    begin() { return { s: tele.snap(), overlap: running.size > 1, m: performance && performance.now ? performance.now() : Date.now() }; },
    finish(h, exec) {
      const e = tele.snap(); const a = h.s;
      const d = (k) => (a[k] !== undefined && e[k] !== undefined ? e[k] - a[k] : null);
      const dur = (exec.endedAt || Date.now()) - (exec.startedAt || exec.createdAt);
      const nodes = Object.keys(exec.nodes || {}).length;
      const res = { durationMs: dur, cpuMs: d('cpuMs'), heapKb: d('heapUsedKb'), pssKb: e.appPssKb !== undefined ? e.appPssKb : null, pssDeltaKb: d('appPssKb'),
        rx: d('netRx'), tx: d('netTx'), wakeMs: d('kaWakeMs'), threads: e.threads === undefined ? null : e.threads,
        battery: { from: a.battery === undefined ? null : a.battery, to: e.battery === undefined ? null : e.battery, charging: !!e.charging, tempC: e.tempC === undefined ? null : e.tempC },
        screenOn: e.screenOn === undefined ? null : e.screenOn, steps: nodes, overlap: !!(h.overlap || running.size > 0), simulated: !!(a.simulated || e.simulated), lagMaxMs: Math.round(tele.lagMax) };
      return res;
    },
  };
  const running = new Map(); // workflowId -> {exec, token}
  const tokens = new Map();  // execId -> token

  function trunc(s, n) { s = String(s); return s.length > n ? s.slice(0, n) + '…' : s; }
  function summarize(v) {
    try { return trunc(JSON.stringify(F.redactDeep(v)), 1200); } catch (e) { return '[unprintable]'; }
  }
  function mkToken() {
    const t = { aborted: null };
    t.promise = new Promise((_, rej) => { t._rej = rej; });
    t.promise.catch(() => {});
    t.abort = (kind) => { if (!t.aborted) { t.aborted = kind; t._rej(new AbortErr(kind)); } };
    return t;
  }
  const guard = (token, p) => Promise.race([p, token.promise]);
  function sleep(token, ms) {
    return guard(token, new Promise((res) => { const h = setTimeout(res, ms); token.promise.catch(() => clearTimeout(h)); }));
  }

  function resolveValue(v, vars) {
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      if ('$expr' in v) return F.evalSource(v.$expr, vars);
      const o = {}; for (const k of Object.keys(v)) o[k] = resolveValue(v[k], vars); return o;
    }
    if (Array.isArray(v)) return v.map((x) => resolveValue(x, vars));
    if (typeof v === 'string' && v.includes('${')) return F.interpolate(v, vars);
    return v;
  }
  const asNumber = (v, label) => { if (typeof v !== 'number' || !isFinite(v)) throw new FlowError('R210', '"' + label + '" must be a number but was ' + F.typeName(v) + '.', null, 'Use num() to convert text.'); return v; };
  const asText = (v) => F.display(v);

  async function runWorkflow(ir, opts) {
    opts = opts || {};
    const v = F.validate(ir);
    const settings = store.settings();
    const lim = (ir.settings && ir.settings.limits) || {};
    const maxIter = lim.maxIterations || 100;
    const baseSec = lim.maxDurationSeconds || 120;
    const watcher = baseSec === 120 && (ir.nodes || []).some((x) => x.type === 'phone.app_limit'); // the app-limit watcher stays on while the app is open
    const maxMs = (watcher ? 3600 : baseSec) * 1000;
    const now = Date.now();
    const exec = {
      id: 'x_' + now.toString(36) + F.rid(4), workflowId: ir.workflow.id, workflowName: ir.workflow.name, revision: ir.workflow.revision,
      trigger: Object.assign({ type: 'manual', firedAt: now }, opts.trigger || {}), status: 'VALIDATING', createdAt: now, startedAt: null, endedAt: null,
      target: 'device', nodes: {}, logs: [], error: null, nodeOrder: [],
    };
    store.saveExec(exec); emit('execs', exec);
    if (!v.ok) {
      exec.status = 'FAILED'; exec.endedAt = Date.now();
      exec.error = { code: v.errors[0].code, message: 'The workflow has problems and was not started: ' + v.errors[0].message, node: v.errors[0].nodeId };
      store.saveExec(exec); emit('execs', exec); return exec;
    }
    if (running.has(ir.workflow.id)) {
      exec.status = 'CANCELLED'; exec.endedAt = Date.now(); exec.error = { code: 'X001', message: 'Skipped: the previous run of this workflow is still in progress.' };
      store.saveExec(exec); emit('execs', exec); return exec;
    }
    exec.status = 'READY'; exec.status = 'QUEUED'; store.saveExec(exec);
    const token = mkToken();
    tokens.set(exec.id, token);
    running.set(ir.workflow.id, { exec, token });
    exec.status = 'RUNNING'; exec.startedAt = Date.now(); exec.deadline = exec.startedAt + maxMs;
    let saveTimer = null;
    const persist = (force) => {
      if (force) { if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; } store.saveExec(exec); emit('execs', exec); return; }
      if (!saveTimer) saveTimer = setTimeout(() => { saveTimer = null; store.saveExec(exec); emit('execs', exec); }, 120);
    };
    persist(true);
    const telH = store.settings().recordUsage ? tele.begin() : null;
    const deadlineTimer = setTimeout(() => token.abort('timeout'), maxMs);

    const vars = Object.create(null);
    vars.trigger = Object.assign({}, exec.trigger);
    if (opts.resume) { for (const k of Object.keys(opts.resume.vars || {})) vars[k] = opts.resume.vars[k]; vars.trigger = Object.assign({}, opts.resume.trigger || {}, { resumedFrom: opts.resume.execId }); }
    if (opts.test && opts.test.vars) for (const k of Object.keys(opts.test.vars)) vars[k] = opts.test.vars[k]; // test data for one step
    const log = (level, msg, nodeId) => {
      if (exec.logs.length >= 500) { if (exec.logs.length === 500) exec.logs.push({ t: Date.now() - exec.startedAt, level: 'warn', msg: 'Log limit reached; further lines are dropped.' }); return; }
      exec.logs.push({ t: Date.now() - exec.startedAt, level, node: nodeId || null, msg: trunc(F.redact(String(msg)), 2000) });
    };
    log('info', 'Run started (' + exec.trigger.type + ') on device, revision ' + exec.revision);

    const nodeState = (n) => {
      if (!exec.nodes[n.id]) { exec.nodes[n.id] = { status: 'PENDING', count: 0, attempts: 0 }; exec.nodeOrder.push(n.id); }
      return exec.nodes[n.id];
    };
    const checkAbort = () => { if (token.aborted) throw new AbortErr(token.aborted); };

    let chainDepth = 0;
    async function runChain(startId) {
      chainDepth++; try { return await runChain0(startId); } finally { chainDepth--; }
    }
    async function runChain0(startId) {
      let cur = startId;
      while (cur) {
        checkAbort();
        const n = F.nodeById(ir, cur);
        const st = nodeState(n);
        st.status = 'RUNNING'; st.startedAt = Date.now(); st.count++; st.error = null; st.handled = false; st.target = 'device';
        persist();
        let nextPort = 'next';
        let r = null;
        try {
          const stepP = execWithPolicy(n, st); stepP.catch(() => {});
          r = await guard(token, stepP); // Stop must interrupt a step that is mid-way, not only between steps
          if (r && r.port) nextPort = r.port;
          st.status = 'SUCCEEDED'; st.endedAt = Date.now();
          if (r && 'output' in r) st.output = summarize(r.output);
          persist();
        } catch (e) {
          st.endedAt = Date.now();
          if (e instanceof AbortErr) { st.status = e.kind === 'timeout' ? 'FAILED' : 'CANCELLED'; if (e.kind === 'timeout') st.error = { code: 'X002', message: 'Stopped: the run exceeded its time limit.' }; persist(); throw e; }
          if (e instanceof StopSignal) { st.status = 'SUCCEEDED'; persist(); throw e; }
          st.status = 'FAILED';
          const fe = e instanceof FlowError ? e : new FlowError('X000', 'Unexpected error: ' + (e && e.message));
          st.error = { code: fe.code, message: F.redact(fe.message), hint: fe.hint || '' };
          log('error', (MANIFESTS[n.type] ? MANIFESTS[n.type].label : n.type) + ': ' + st.error.message, n.id);
          persist();
          fe.nodeId = fe.nodeId || n.id;
          throw fe;
        }
        if (r && r.after) await r.after(); // branches / loops run here; their own failures are already recorded
        if (opts.test) break; // testing one step: do not continue to the next
        const e = F.edgeFrom(ir, cur, nextPort);
        cur = e ? e.to.node : null;
      }
    }
    /* Retry and "carry on" for ordinary steps (settings retryTimes / retryWait / ifFails on the step). */
    async function execWithPolicy(n, st) {
      const c = n.config || {}; const tries = Math.min(5, Math.max(0, Math.floor(Number(c.retryTimes) || 0)));
      if (!tries && c.ifFails !== 'continue') return execNode(n, st);
      const wait = c.retryWait === undefined || c.retryWait === '' || !Number.isFinite(Number(c.retryWait)) ? 2 : Math.min(60, Math.max(0, Number(c.retryWait)));
      const label = MANIFESTS[n.type] ? MANIFESTS[n.type].label : n.type; let attempt = 0;
      for (;;) {
        attempt++; st.attempts = attempt;
        try { return await execNode(n, st); } catch (e) {
          if (e instanceof AbortErr || e instanceof StopSignal) throw e;
          const fe = e instanceof FlowError ? e : new FlowError('X000', 'Unexpected error: ' + (e && e.message));
          if (attempt <= tries) { log('warn', label + ' failed (' + fe.message + '). Trying again in ' + wait + ' s (' + attempt + ' of ' + tries + ').', n.id); persist(); await new Promise((r) => setTimeout(r, wait * 1000)); checkAbort(); continue; }
          if (c.ifFails === 'continue') {
            const err = { message: F.redact(fe.message), code: fe.code }; const out = { failed: true, error: err };
            if (c.saveAs) vars[c.saveAs] = out;
            st.error = { code: fe.code, message: err.message, hint: fe.hint || '' }; st.handled = true;
            log('warn', label + ' failed' + (tries ? ' after ' + (tries + 1) + ' tries' : '') + ' but the workflow carries on: ' + err.message, n.id);
            return { output: out };
          }
          throw e;
        }
      }
    }
    /* One test of a Switch case. A type problem is an error with a hint, never a silent "no match". */
    function switchTest(op, v, w, i) {
      const where = 'Case ' + i;
      const num2 = () => { if ((typeof v === 'number' && typeof w === 'number') || (typeof v === 'string' && typeof w === 'string')) return true; throw new FlowError('R221', where + ' compares ' + F.typeName(v) + ' with ' + F.typeName(w) + '; both must be numbers or both text.', null, 'Use num() or str() to convert one side.'); };
      switch (op) {
        case 'eq': return F.deepEq(v, w);
        case 'ne': return !F.deepEq(v, w);
        case 'contains': if (Array.isArray(v)) return v.some((x) => F.deepEq(x, w)); if (typeof v === 'string' && typeof w === 'string') return v.includes(w); throw new FlowError('R221', where + ' needs text (or a list) to look in, but the value is ' + F.typeName(v) + '.', null, 'Use str(value) first.');
        case 'starts': case 'ends': case 'regex':
          if (typeof v !== 'string' || typeof w !== 'string') throw new FlowError('R221', where + ' needs text on both sides but got ' + F.typeName(v) + ' and ' + F.typeName(w) + '.', null, 'Use str() to convert.');
          if (op === 'starts') return v.startsWith(w); if (op === 'ends') return v.endsWith(w);
          try { return new RegExp(w).test(v); } catch (er) { throw new FlowError('R222', where + ' has an invalid pattern: ' + er.message); }
        case 'gt': num2(); return v > w;
        case 'ge': num2(); return v >= w;
        case 'lt': num2(); return v < w;
        case 'le': num2(); return v <= w;
        default: throw new FlowError('R223', 'Unknown test "' + op + '" in case ' + i + '.');
      }
    }
    async function branch(n, port) { const e = F.edgeFrom(ir, n.id, port); if (e) await runChain(e.to.node); }

    async function execNode(n, st) {
      const c = n.config || {};
      const R = (v) => resolveValue(v, vars);
      const kvId = (c) => (c.scope === 'shared' ? '_shared' : ir.workflow.id);
      if (n.kind === 'trigger') return { output: exec.trigger };
      switch (n.type) {
        case 'trigger.manual': case 'trigger.interval': case 'trigger.daily': case 'trigger.cron': case 'trigger.telegram': case 'android.battery.threshold': case 'android.network.change':
          return { output: exec.trigger };
        case 'transform.set': { const val = R(c.value); vars[c.name] = val; log('debug', c.name + ' = ' + F.display(val), n.id); return { output: val }; }
        case 'logic.if': {
          const r = R(c.condition);
          if (typeof r !== 'boolean') throw new FlowError('R220', 'The condition must be true or false but it was ' + F.typeName(r) + '.', null, 'Compare it, e.g. value > 0 or value != null.');
          st.input = summarize({ condition: c.condition.$expr || c.condition });
          log('debug', 'if ' + (c.condition.$expr || c.condition) + ' → ' + r, n.id);
          return { port: null, output: r, after: async () => { await branch(n, r ? 'true' : 'false'); }  };
        }
        case 'logic.switch': {
          const v = R(c.value); st.input = summarize({ value: v });
          const hit = [];
          for (let i = 1; i <= 6; i++) {
            if (c['case' + i] === undefined || c['case' + i] === '') continue;
            if (switchTest(c['op' + i] || 'eq', v, R(c['case' + i]), i)) { hit.push(i); if (c.all !== 'all') break; }
          }
          log('debug', 'switch ' + F.display(v) + ' → ' + (hit.length ? 'case ' + hit.join(', ') : 'otherwise'), n.id);
          return { output: { matched: hit, otherwise: !hit.length }, after: async () => { if (!hit.length) await branch(n, 'default'); for (const i of hit) { checkAbort(); await branch(n, 'c' + i); } } };
        }
        case 'loop.repeat': {
          const count = asNumber(R(c.count), 'Times');
          if (count > maxIter) throw new FlowError('R230', 'This loop would repeat ' + count + ' times; the limit is ' + maxIter + '.', null, 'Lower the count or raise the limit in the workflow settings.');
          return { output: { count }, after: async () => { for (let i = 0; i < count; i++) { checkAbort(); await branch(n, 'body'); } } };
        }
        case 'loop.foreach': {
          const list = R(c.list);
          if (!Array.isArray(list)) throw new FlowError('R231', 'For each needs a list but got ' + F.typeName(list) + '.');
          if (list.length > maxIter) throw new FlowError('R230', 'The list has ' + list.length + ' items; the loop limit is ' + maxIter + '.', null, 'Raise the limit in the workflow settings or shorten the list.');
          return { output: { items: list.length }, after: async () => { for (const item of list) { checkAbort(); vars[c.item] = item; await branch(n, 'body'); } } };
        }
        case 'flow.parallel': {
          const ports = ['p1', 'p2', 'p3', 'p4', 'p5', 'p6'].filter((p) => F.edgeFrom(ir, n.id, p));
          return { output: { branches: ports.length }, after: async () => {
            const res = await Promise.allSettled(ports.map((p) => branch(n, p)));
            let first = null;
            for (const r of res) {
              if (r.status !== 'rejected') continue;
              const e = r.reason;
              if (e instanceof AbortErr || e instanceof StopSignal) throw e;
              if (c.onError === 'ignore') { log('warn', 'A parallel branch failed: ' + (e && e.message), n.id); if (e && e.nodeId && exec.nodes[e.nodeId]) exec.nodes[e.nodeId].handled = true; }
              else if (!first) first = e;
            }
            if (first) throw first;
          } };
        }
        case 'error.try': {
          return { output: 'try', after: async () => {
            try { await branch(n, 'try'); }
            catch (e) {
              if (e instanceof AbortErr || e instanceof StopSignal) throw e;
              const fe = e instanceof FlowError ? e : new FlowError('X000', e && e.message);
              vars[c.errorVar] = { message: F.redact(fe.message), code: fe.code, node: e.nodeId || null };
              log('warn', 'Caught error: ' + fe.message, n.id);
              if (e.nodeId && exec.nodes[e.nodeId]) exec.nodes[e.nodeId].handled = true;
              await branch(n, 'catch');
            }
          } };
        }
        case 'flow.log': { const m = asText(R(c.message)); log('info', m, n.id); return { output: m }; }
        case 'flow.wait': {
          const s = asNumber(R(c.seconds), 'Seconds');
          const ms = Math.max(0, s) * 1000;
          if (ms > maxMs) throw new FlowError('R240', 'Waiting ' + s + ' s is longer than the whole run is allowed to take.', null, 'Raise the maximum run time in workflow settings.');
          await sleep(token, ms); return { output: { seconds: s } };
        }
        case 'flow.pause': {
          if (opts.test) throw new FlowError('R271', 'A pause cannot be tested on its own.');
          if (chainDepth > 1) throw new FlowError('R270', 'Pause and resume later only works on the main path of a workflow, not inside a loop, a branch or a Try block.', null, 'Move it out of the loop or branch.');
          const amt = asNumber(R(c.amount), 'Amount'); const mult = { minutes: 60000, hours: 3600000, days: 86400000 }[c.unit || 'minutes'] || 60000;
          const ms = Math.max(1000, amt * mult); if (ms > 30 * 86400000) throw new FlowError('R272', 'A pause can be at most 30 days.');
          let snap; try { snap = JSON.parse(JSON.stringify(vars)); } catch (e) { throw new FlowError('R273', 'Some values cannot be saved for later.'); }
          if (JSON.stringify(snap).length > 300000) throw new FlowError('R274', 'There is too much saved data to pause (limit about 300 KB).', null, 'Keep only what you need in variables before the pause.');
          const list = store.pauses(); if (list.length >= 50) throw new FlowError('R275', 'There are already 50 paused runs.');
          const at = Date.now() + ms;
          list.push({ id: 'p_' + exec.id, execId: exec.id, workflowId: ir.workflow.id, workflowName: ir.workflow.name, node: n.id, at, vars: snap, trigger: exec.trigger });
          store.savePauses(list); log('info', 'Paused until ' + new Date(at).toLocaleString() + '. The run continues by itself, even if Flow is closed.', n.id);
          throw new PauseSignal();
        }
        case 'flow.stop': log('info', 'Stopped by a Stop step', n.id); throw new StopSignal();
        case 'flow.fail': throw new FlowError('R200', asText(R(c.message)));
        case 'android.notification.send': {
          const title = asText(R(c.title)), msg = asText(R(c.message));
          if (!N.available) throw new FlowError('N001', 'Notifications need the Flow Android app.');
          if (!N.notificationsEnabled()) throw new FlowError('P001', 'Notifications are turned off for Flow, so this step was stopped.', null, 'Open Settings → Permissions and allow notifications.');
          N.notify(title, msg); return { output: { title, message: msg } };
        }
        case 'android.vibrate': { const ms = asNumber(R(c.ms), 'Milliseconds'); N.vibrate(Math.min(5000, Math.max(10, ms))); return { output: { ms } }; }
        case 'android.toast': { const m = asText(R(c.message)); N.toast(m); return { output: m }; }
        case 'android.battery.read': { const b = N.battery(); const val = c.field === 'charging' ? !!b.charging : b.level; vars[c.saveAs] = val; log('debug', c.saveAs + ' = ' + val, n.id); return { output: val }; }
        case 'android.network.read': { const b = N.network(); const val = c.field === 'type' ? b.type : !!b.online; vars[c.saveAs] = val; log('debug', c.saveAs + ' = ' + val, n.id); return { output: val }; }
        case 'android.clipboard.read': { const r = N.clipboardGet(); vars[c.saveAs] = r.text || ''; return { output: '(' + (r.text || '').length + ' characters)' }; }
        case 'android.clipboard.write': { const t = asText(R(c.text)); N.clipboardSet(t); return { output: '(' + t.length + ' characters)' }; }
        case 'android.open_url': {
          const u = asText(R(c.url));
          if (!/^https?:\/\//i.test(u)) throw new FlowError('R250', 'Only http:// and https:// links can be opened.');
          N.openUrl(u); return { output: u };
        }
        case 'flow.tag': {
          const k = asText(R(c.tag)).trim(); if (!k) throw new FlowError('D004', 'The tag is empty.');
          const v = c.value === undefined || c.value === '' ? '' : asText(R(c.value)).trim();
          exec.tags = exec.tags || []; const t = (v ? k + '=' + v : k).slice(0, 80);
          if (exec.tags.length < 10 && !exec.tags.includes(t)) exec.tags.push(t);
          persist(); return { output: t };
        }
        case 'http.request': return httpNode(n, st, R);
        case 'data.remember': {
          const key = asText(R(c.key)); if (!key.trim()) throw new FlowError('D003', 'The name to remember under is empty.');
          const val = R(c.value); store.kvSet(kvId(c), key, val); log('debug', 'remembered ' + key, n.id); return { output: { key } };
        }
        case 'table.insert': case 'table.find': case 'table.update': case 'table.delete': {
          const name = asText(R(c.table)).trim(); if (!/^[A-Za-z0-9_.-]{1,40}$/.test(name)) throw new FlowError('D010', 'The table name may use letters, digits, _ . - (max 40).');
          const key = 'flow.table.' + name; const rows = jget(key, []);
          const isRec = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
          const rec = (v, what) => { const r = v === undefined || v === '' ? {} : R(v); if (!isRec(r)) throw new FlowError('D011', what + ' must be a record such as { name: "Ali" }.'); return r; };
          const match = (r, w) => Object.keys(w).every((k) => F.deepEq(r[k], w[k]));
          const save = () => { if (!jset(key, rows)) throw new FlowError('S001', 'Could not save: the phone storage is full or blocked.'); };
          if (n.type === 'table.insert') {
            const row = rec(c.row, 'The row'); if (!Object.keys(row).length) throw new FlowError('D012', 'The row is empty.');
            const text = JSON.stringify(row); if (text.length > 20000) throw new FlowError('D013', 'A row can be at most 20,000 characters.');
            if (rows.length >= 5000) throw new FlowError('D014', 'This table already has 5,000 rows, which is the limit.');
            if (!rows.length) { const names = (jget('flow.tables', [])); if (!names.includes(name)) { if (names.length >= 20) throw new FlowError('D015', 'There are already 20 tables, which is the limit.'); names.push(name); jset('flow.tables', names); } }
            const out = Object.assign({}, JSON.parse(text), { _id: 'r' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), _created: Date.now() });
            rows.push(out); save(); if (c.saveAs) vars[c.saveAs] = out; log('debug', 'added a row to ' + name + ' (' + rows.length + ' rows)', n.id); return { output: out };
          }
          const w = rec(c.where, 'The match');
          if (n.type === 'table.find') {
            let hit = rows.filter((r) => match(r, w)); const s = asText(R(c.sort) || '').trim();
            if (s) { const desc = s[0] === '-'; const f = desc ? s.slice(1) : s; hit = hit.slice().sort((a, b) => { const x = a[f], y = b[f]; const d = x === y ? 0 : x === undefined || x === null ? 1 : y === undefined || y === null ? -1 : x < y ? -1 : 1; return desc ? -d : d; }); }
            const lim = Math.max(1, Math.min(5000, Number(c.limit) || 100)); hit = hit.slice(0, lim).map((r) => JSON.parse(JSON.stringify(r)));
            const out = { rows: hit, count: hit.length }; vars[c.saveAs] = out; log('debug', c.saveAs + ' = ' + hit.length + ' rows', n.id); return { output: out };
          }
          if (n.type === 'table.update') {
            const set = rec(c.set, 'The new values'); if (!Object.keys(w).length && false) { /* all rows allowed */ }
            delete set._id; delete set._created; let changed = 0;
            rows.forEach((r) => { if (match(r, w)) { Object.assign(r, JSON.parse(JSON.stringify(set))); changed++; } });
            if (changed) save(); const out = { changed }; if (c.saveAs) vars[c.saveAs] = out; log('debug', 'changed ' + changed + ' rows in ' + name, n.id); return { output: out };
          }
          if (!Object.keys(w).length && c.all !== 'yes') throw new FlowError('D016', 'Nothing was matched, so nothing was deleted.', null, 'Add a condition, or set "Delete everything" to yes.');
          const before = rows.length; const left = rows.filter((r) => !match(r, w)); rows.length = 0; left.forEach((r) => rows.push(r)); if (rows.length !== before) save();
          const out = { deleted: before - rows.length }; if (c.saveAs) vars[c.saveAs] = out; log('debug', 'deleted ' + out.deleted + ' rows from ' + name, n.id); return { output: out };
        }
        case 'data.forget': {
          const key = asText(R(c.key)); if (!key.trim()) throw new FlowError('D003', 'The name to forget is empty.');
          const had = store.kvDel(kvId(c), key); log('debug', (had ? 'forgot ' : 'nothing saved under ') + key, n.id); return { output: { key, removed: had } };
        }
        case 'data.recall': {
          const key = asText(R(c.key)); const m = store.kv(kvId(c));
          const val = key in m ? m[key] : (c.fallback === undefined || c.fallback === '' ? null : R(c.fallback));
          vars[c.saveAs] = val; log('debug', c.saveAs + ' = ' + F.display(val), n.id); return { output: val };
        }
        default:
          if (F.CONNECTORS && F.CONNECTORS[n.type]) return connectorNode(n, st, R);
          if (F.LOCALNODES && F.LOCALNODES[n.type]) {
            const out = await F.LOCALNODES[n.type](c, {
              R: (v, extra) => resolveValue(v, Object.assign(Object.create(null), vars, extra || {})), asText, asNumber, N, trigger: exec.trigger, log: (m) => log('info', m, n.id),
              subflow: (name, input) => runSubflow(ir, name, input),
              check: () => checkAbort(),
            });
            if (c.saveAs) vars[c.saveAs] = out;
            return { output: out };
          }
          throw new FlowError('R299', 'This step type ("' + n.type + '") is not available in this version.');
      }
    }

    async function runSubflow(parent, name, input) {
      const depth = (exec.trigger && exec.trigger.depth) || 0;
      if (depth >= 3) throw new FlowError('R260', 'Workflows are calling each other too deeply (more than 3 levels).');
      const it = store.index().find((x) => x.name === name || (store.getWorkflow(x.id) || { workflow: {} }).workflow.name === name);
      const target = it && store.getWorkflow(it.id);
      if (!target) throw new FlowError('R261', 'There is no workflow named "' + name + '".', null, 'Check the name in the workflow list.');
      if (target.workflow.id === parent.workflow.id) throw new FlowError('R262', 'A workflow cannot run itself.');
      const tn = target.nodes.find((x) => x.type === 'trigger.called');
      const need = tn && tn.config && tn.config.inputs ? String(tn.config.inputs).split(',').map((x) => x.trim()).filter(Boolean) : [];
      for (const k of need) if (!input || typeof input !== 'object' || input[k] === undefined || input[k] === null) throw new FlowError('R264', 'The workflow "' + name + '" needs the input "' + k + '". Send it like this: { ' + need.map((x) => x + ': …').join(', ') + ' }.');
      const sub = await runWorkflow(target, { trigger: { type: 'subflow', input, parent: parent.workflow.name, depth: depth + 1 } });
      if (sub.status !== 'SUCCEEDED') throw new FlowError('R263', 'The workflow "' + name + '" ' + sub.status.toLowerCase().replace('_', ' ') + (sub.error ? ': ' + sub.error.message : '.'));
      return sub.output === undefined ? null : sub.output;
    }

    async function connectorNode(n, st, R) {
      const m = MANIFESTS[n.type]; const c = n.config || {}; const cfg = {};
      for (const f of m.fields) {
        const v = c[f.k]; if (v === undefined || v === null || v === '') continue;
        if (f.t === 'secret') cfg[f.k] = String(v); else if (f.k === 'saveAs') cfg[f.k] = v; else { const r = R(v); cfg[f.k] = (f.t === 'kv' || f.t === 'expr') ? r : f.t === 'number' ? asNumber(r, f.label) : (typeof r === 'string' ? r : asText(r)); }
      }
      const stored = N.secretList();
      for (const f of m.fields) if (f.t === 'secret' && cfg[f.k] && !stored.includes(cfg[f.k])) throw new FlowError('C001', 'The secret "' + cfg[f.k] + '" is not stored on this phone.', null, 'Add it in Settings → Secrets, then run again.');
      const impl = F.CONNECTORS[n.type];
      if (impl.run) { st.input = summarize({ service: m.label }); const out = await impl.run(cfg, { localAI: F.localAI, http: (spec) => N.http(Object.assign({ allowPrivate: !!m.lan || store.settings().allowPrivateNetwork }, spec)), shell: (r) => N._async('shellStart', JSON.stringify(r)), termux: (r) => N._async('termuxStart', JSON.stringify(r)), device: (r) => N._async('deviceStart', JSON.stringify(r)), smtp: (r) => N.smtp(r), allowPrivate: !!store.settings().allowPrivateNetwork, sleep: (ms) => sleep(token, ms), check: () => checkAbort(), openUrl: (u) => { const r = N.openUrl(u); if (r && r.ok === false) throw new FlowError('R250', r.message || 'Android would not open that.'); } }); if (c.saveAs) vars[c.saveAs] = out; log('info', impl.async ? m.label + ' finished' : m.label + ' opened', n.id); return { output: out }; }
      const spec = impl.build(cfg);
      spec.timeout = Math.min(60, Math.max(1, cfg.timeout || 30)); spec.retries = 0;
      if (m.lan) spec.allowPrivate = true;
      st.input = summarize({ service: m.label, host: (/^https?:\/\/([^/]+)/i.exec(spec.url) || [])[1] || 'webhook' });
      const resp = await doHttp(n, st, spec, true);
      const out = F.connectorResult(n.type, { status: resp.status, body: resp.body || '', headers: resp.headers || {} }, cfg);
      if (c.saveAs) vars[c.saveAs] = out;
      log('info', m.label + ' done', n.id);
      return { output: out };
    }

    async function doHttp(n, st, spec, quiet) {
      let attempt = 0, lastErr = null, resp = null;
      while (attempt <= spec.retries) {
        checkAbort();
        attempt++; st.attempts = attempt; persist();
        let hid = null;
        try {
          const p = N.http({ method: spec.method, url: spec.url, headers: spec.headers, body: spec.body, timeoutMs: spec.timeout * 1000, allowPrivate: !!spec.allowPrivate || store.settings().allowPrivateNetwork }, (id) => { hid = id; });
          token.promise.catch(() => { if (hid) N.httpCancel(hid); });
          resp = await guard(token, p);
          if ((resp.status >= 500 || resp.status === 429) && attempt <= spec.retries) { lastErr = new FlowError('H' + resp.status, 'Server answered ' + resp.status + '.'); log('warn', 'HTTP ' + resp.status + ', retrying (' + attempt + '/' + spec.retries + ')', n.id); resp = null; await sleep(token, Math.min(8000, 1000 * Math.pow(2, attempt - 1))); continue; }
          break;
        } catch (e) {
          if (e instanceof AbortErr) throw e;
          lastErr = e;
          if (attempt <= spec.retries && !(e.code && /^(H400|H403|H310|HSECRET|HCANCEL|HTLS|P|S|N001)/.test(e.code))) { log('warn', 'Request failed (' + e.message + '), retrying (' + attempt + '/' + spec.retries + ')', n.id); await sleep(token, Math.min(8000, 1000 * Math.pow(2, attempt - 1))); continue; }
          throw e;
        }
      }
      if (!resp) throw lastErr || new FlowError('H000', 'The request failed.');
      log('info', spec.method + ' ' + trunc(F.redact(spec.url), 80) + ' → ' + resp.status + ' (' + (resp.body || '').length + ' bytes)', n.id);
      return resp;
    }

    const b64 = (t) => { const bin = unescape(encodeURIComponent(t)); return typeof btoa === 'function' ? btoa(bin) : Buffer.from(bin, 'binary').toString('base64'); };
    async function httpNode(n, st, R) {
      const c = n.config || {};
      const method = c.method || 'GET';
      const url = asText(R(c.url));
      if (!/^https?:\/\//i.test(url)) throw new FlowError('R260', 'The URL must start with http:// or https:// but it was "' + trunc(F.redact(url), 60) + '".');
      let headers = c.headers === undefined ? {} : R(c.headers);
      if (!F.isMap(headers)) throw new FlowError('R261', 'Headers must be a map of names to text.');
      const h2 = {}; for (const k of Object.keys(headers)) h2[k] = asText(headers[k]);
      let body = c.body === undefined || c.body === '' ? null : R(c.body);
      if (body !== null && typeof body === 'object') { body = JSON.stringify(body); if (!Object.keys(h2).some((k) => k.toLowerCase() === 'content-type')) h2['Content-Type'] = 'application/json'; }
      else if (body !== null) body = asText(body);
      const timeout = Math.min(60, Math.max(1, c.timeout === undefined ? 15 : asNumber(R(c.timeout), 'Timeout')));
      const retries = Math.min(5, Math.max(0, c.retries === undefined ? 0 : asNumber(R(c.retries), 'Retries')));
      // sign-in
      const auth = c.auth || 'none';
      const has = (k) => c[k] !== undefined && c[k] !== '';
      const hasAuthHeader = Object.keys(h2).some((k) => k.toLowerCase() === 'authorization');
      if (auth === 'bearer') { if (!has('token')) throw new FlowError('R262', 'Sign in with a token, but no token was given.', null, 'Fill the Token field, e.g. secret("api_token").'); if (!hasAuthHeader) h2.Authorization = 'Bearer ' + asText(R(c.token)); }
      else if (auth === 'basic') {
        if (!has('user')) throw new FlowError('R262', 'Sign in with a username, but no username was given.');
        if (!hasAuthHeader) { const raw = asText(R(c.user)) + ':' + (has('password') ? asText(R(c.password)) : ''); h2.Authorization = 'Basic ' + b64(raw); }
      }
      // query parameters
      let qmap = {};
      if (has('query')) { qmap = R(c.query); if (!F.isMap(qmap)) throw new FlowError('R263', 'Query parameters must be a map of names to values.'); }
      const withQuery = (u, extra) => {
        const all = Object.assign({}, qmap, extra || {}); const ks = Object.keys(all); if (!ks.length) return u;
        const hash = u.indexOf('#'); const base = hash >= 0 ? u.slice(0, hash) : u, frag = hash >= 0 ? u.slice(hash) : '';
        const q = ks.map((k) => encodeURIComponent(k) + '=' + encodeURIComponent(asText(all[k]))).join('&');
        return base + (base.includes('?') ? '&' : '?') + q + frag;
      };
      const failOn = c.failOnError === 'yes'; const textOnly = c.response === 'text';
      const pag = c.paginate || 'none';
      const maxPages = pag === 'none' ? 1 : Math.min(20, Math.max(1, has('maxPages') ? asNumber(R(c.maxPages), 'Pages') : 5));
      const itemsPath = has('itemsPath') ? asText(R(c.itemsPath)).trim() : '';
      const dig = (obj, path) => { if (!path) return obj; let v = obj; for (const part of path.split('.')) { if (v === null || typeof v !== 'object') return undefined; v = v[part]; } return v; };
      st.input = summarize({ method, url: withQuery(url), headers: Object.keys(h2), pages: pag === 'none' ? undefined : maxPages });
      const parse = (resp) => {
        let json = null; const ct = (resp.headers && (resp.headers['content-type'] || resp.headers['Content-Type'])) || '';
        if (!textOnly && (/json/i.test(ct) || /^\s*[\[{]/.test(resp.body || ''))) { try { json = JSON.parse(resp.body); } catch (e) { json = null; } }
        return json;
      };
      let nextUrl = withQuery(url, pag === 'page' ? { [has('pageParam') ? asText(R(c.pageParam)) : 'page']: 1 } : null);
      let resp = null, json = null, pages = 0; const all = [];
      while (nextUrl && pages < maxPages) {
        checkAbort();
        resp = await doHttp(n, st, { method, url: nextUrl, headers: h2, body, timeout, retries });
        pages++;
        if (failOn && !(resp.status >= 200 && resp.status < 300)) throw new FlowError('H' + resp.status, 'The server answered ' + resp.status + (resp.body ? ': ' + trunc(F.redact(String(resp.body)), 120) : '.'), null, 'Turn off "Treat 4xx/5xx as a failure" to handle the status yourself.');
        json = parse(resp);
        if (pag === 'none') break;
        const part = dig(json, itemsPath);
        if (Array.isArray(part)) all.push(...part); else if (part !== undefined && part !== null) all.push(part);
        if (pag === 'nextUrl') {
          const nx = dig(json, has('nextPath') ? asText(R(c.nextPath)).trim() : 'next');
          nextUrl = typeof nx === 'string' && /^https?:\/\//i.test(nx) ? nx : null;
        } else {
          if (Array.isArray(part) ? part.length === 0 : (part === undefined || part === null)) { nextUrl = null; if (Array.isArray(part)) pages--; }
          else nextUrl = withQuery(url, { [has('pageParam') ? asText(R(c.pageParam)) : 'page']: pages + 1 });
        }
      }
      if (pag !== 'none') { json = all; log('info', 'Fetched ' + pages + ' page' + (pages === 1 ? '' : 's') + ', ' + all.length + ' item' + (all.length === 1 ? '' : 's'), n.id); }
      const out = { status: resp.status, ok: resp.status >= 200 && resp.status < 300, body: resp.body || '', headers: resp.headers || {}, json };
      if (pag !== 'none') out.pages = pages;
      if (c.saveAs) vars[c.saveAs] = out;
      return { output: { status: out.status, ok: out.ok, bytes: out.body.length } };
    }

    let finalErr = null;
    try {
      const trig = ir.nodes.find((x) => x.kind === 'trigger');
      if (opts.test && !F.nodeById(ir, opts.test.node)) throw new FlowError('X010', 'That step was not found in this workflow.');
      if (opts.resume) { const e0 = F.edgeFrom(ir, opts.resume.node, 'next'); if (e0) await runChain(e0.to.node); }
      else await runChain(opts.test ? opts.test.node : trig.id);
      exec.status = 'SUCCEEDED';
    } catch (e) {
      finalErr = e;
      if (e instanceof PauseSignal) { exec.status = 'PAUSED'; finalErr = null; }
      else if (e instanceof StopSignal) { exec.status = 'SUCCEEDED'; finalErr = null; }
      else if (e instanceof AbortErr) { exec.status = e.kind === 'timeout' ? 'TIMED_OUT' : 'CANCELLED'; exec.error = { code: e.kind === 'timeout' ? 'X002' : 'X003', message: e.kind === 'timeout' ? 'The run exceeded its time limit of ' + Math.round(maxMs / 1000) + ' s.' : 'Cancelled.' }; }
      else { exec.status = 'FAILED'; exec.error = { code: e.code || 'X000', message: F.redact(e.message), node: e.nodeId || null, hint: e.hint || '' }; }
    }
    // mark nodes that never ran after a cancel/failure
    for (const id of Object.keys(exec.nodes)) { const s = exec.nodes[id]; if (s.status === 'RUNNING') s.status = exec.status === 'CANCELLED' ? 'CANCELLED' : 'FAILED'; }
    clearTimeout(deadlineTimer);
    exec.endedAt = Date.now();
    try { if (vars.result !== undefined) { const j = JSON.stringify(vars.result); exec.output = j && j.length < 20000 ? vars.result : String(j).slice(0, 2000); } } catch (e) { /* not storable */ }
    log(exec.status === 'SUCCEEDED' ? 'info' : 'error', 'Run ' + exec.status.toLowerCase().replace('_', ' ') + ' in ' + (exec.endedAt - exec.startedAt) + ' ms');
    running.delete(ir.workflow.id); tokens.delete(exec.id);
    if (telH) { try { exec.res = tele.finish(telH, exec); } catch (e) { /* telemetry never breaks a run */ } }
    persist(true);
    if (exec.status === 'FAILED' && exec.trigger.type !== 'error' && !opts.test) { try { triggers.onWorkflowError(exec); } catch (e) { /* ignore */ } }
    if (exec.status === 'FAILED' && exec.trigger.type !== 'manual' && !opts.test && store.settings().notifyOnFailure && N.available) {
      try {
        const k = 'flow.failnote.' + ir.workflow.id; const last = Number(localStorage.getItem(k) || 0);
        if (Date.now() - last > 30 * 60000) { localStorage.setItem(k, String(Date.now())); N.notify('“' + exec.workflowName + '” did not finish', exec.error.message + ' Open Flow to see which step failed.'); }
      } catch (e) { /* ignore */ }
    }
    return exec;
  }

  function cancel(execId) {
    const t = tokens.get(execId); if (t) t.abort('cancel');
    const pl = store.pauses(); const p = pl.find((x) => x.execId === execId);
    if (p) { store.savePauses(pl.filter((x) => x !== p)); const e = store.getExec(execId); if (e) { e.status = 'CANCELLED'; e.endedAt = Date.now(); e.error = { code: 'X003', message: 'The pause was cancelled.' }; store.saveExec(e); } return true; }
    return !!t;
  }
  let resuming = false;
  /* Continues every paused run whose time has come. Safe to call often. */
  async function resumeDue(now) {
    if (resuming) return 0; resuming = true; let n = 0;
    try {
      now = now || Date.now();
      const due = store.pauses().filter((p) => p.at <= now + 1000);
      for (const p of due) {
        store.savePauses(store.pauses().filter((x) => x.id !== p.id)); // take it out first so it can never run twice
        const old = store.getExec(p.execId); const ir = store.getWorkflow(p.workflowId);
        const fin = (msg) => { if (old) { old.status = 'FAILED'; old.endedAt = Date.now(); old.error = { code: 'X005', message: msg }; store.saveExec(old); } };
        if (!ir || !F.nodeById(ir, p.node)) { fin('The workflow changed or was deleted while it was paused, so it could not continue.'); continue; }
        if (old) { old.status = 'SUCCEEDED'; old.endedAt = Date.now(); old.logs.push({ t: Date.now() - (old.startedAt || 0), level: 'info', msg: 'Resumed in a new run.' }); store.saveExec(old); }
        n++; await runWorkflow(ir, { trigger: { type: 'resume', resumedFrom: p.execId }, resume: { node: p.node, vars: p.vars, trigger: p.trigger, execId: p.execId } });
      }
    } finally { resuming = false; }
    return n;
  }
  function isRunning(workflowId) { return running.has(workflowId); }
  function runningExec(workflowId) { const r = running.get(workflowId); return r ? r.exec : null; }

  // Runs left RUNNING by a killed process are closed safely at startup.
  function recoverInterrupted() {
    let n = 0;
    for (const s of store.execIndex()) {
      if (['RUNNING', 'QUEUED', 'VALIDATING', 'READY', 'WAITING'].includes(s.status)) {
        const e = store.getExec(s.id); if (!e) continue;
        e.status = 'FAILED'; e.endedAt = Date.now();
        e.error = { code: 'X004', message: 'Interrupted: the app was closed or Android stopped it while this run was active. Nothing was resumed automatically.' };
        for (const id of Object.keys(e.nodes || {})) if (e.nodes[id].status === 'RUNNING') { e.nodes[id].status = 'FAILED'; e.nodes[id].error = { code: 'X004', message: 'Interrupted.' }; }
        store.saveExec(e); n++;
      }
    }
    return n;
  }

  /* ---------------- Trigger manager ---------------- */
  const timers = new Map(); // wfId -> {kind, handle, ...}
  let tick = null;
  const netState = { online: null, type: null };
  const batState = { level: null };
  const batLast = new Map(); // wfId -> last level seen

  /* Trigger conditions ("Only when"): returns '' when the run may start, otherwise a short reason. */
  const hhmm = (t) => { const m = /^\s*(\d{1,2}):(\d{2})\s*$/.exec(String(t || '')); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };
  F.checkConditions = async function (c, now, wfId) {
    now = now || new Date();
    const has = (k) => c[k] !== undefined && c[k] !== '' && c[k] !== null;
    const act = (k) => has(k) && c[k] !== 'any';
    const checks = []; // each: async () => '' (ok) or a short reason
    const from = hhmm(c.onlyFrom), to = hhmm(c.onlyTo);
    if (from !== null && to !== null) checks.push(async () => { const m = now.getHours() * 60 + now.getMinutes(); const inside = from <= to ? m >= from && m < to : m >= from || m < to; return inside ? '' : 'outside ' + c.onlyFrom + '–' + c.onlyTo; });
    if (c.onlyDays === 'weekdays' || c.onlyDays === 'weekends') checks.push(async () => { const d = now.getDay(); const we = d === 0 || d === 6; return (c.onlyDays === 'weekends') !== we ? 'wrong day' : ''; });
    let bat = null; const battery = async () => bat || (bat = await N.device({ action: 'battery.details' }));
    if (c.onlyCharging === 'yes' || c.onlyCharging === 'no') checks.push(async () => { const b = await battery(); if (c.onlyCharging === 'yes' && !b.charging) return 'not charging'; if (c.onlyCharging === 'no' && b.charging) return 'charging'; return ''; });
    if (has('onlyBattery')) checks.push(async () => { const b = await battery(); return b.level < Number(c.onlyBattery) ? 'battery ' + b.level + '% is below ' + c.onlyBattery + '%' : ''; });
    if (has('onlyWifi')) checks.push(async () => { const w = await N.device({ action: 'wifi.info' }); return !w.connected || !String(w.ssid || '').toLowerCase().includes(String(c.onlyWifi).toLowerCase()) ? 'not on Wi-Fi “' + c.onlyWifi + '”' : ''; });
    if (has('onlyKey') && has('onlyValue')) checks.push(async () => {
      const cur = store.kv(wfId || '_none')[c.onlyKey]; let val = cur; try { if (typeof cur === 'string') val = JSON.parse(cur); } catch (e) { val = cur; }
      return String(val) !== String(c.onlyValue) ? 'saved value “' + c.onlyKey + '” is not “' + c.onlyValue + '”' : '';
    });
    if (act('onlyScreen')) checks.push(async () => { const sc = await N.device({ action: 'screen.state' }); if (c.onlyScreen === 'on' && !sc.on) return 'screen is off'; if (c.onlyScreen === 'off' && sc.on) return 'screen is on'; if (c.onlyScreen === 'unlocked' && (!sc.on || sc.locked)) return 'phone is locked'; return ''; });
    if (act('onlyDnd')) checks.push(async () => { const di = await N.device({ action: 'device.info' }); return (c.onlyDnd === 'on') !== !!di.dnd ? 'Do Not Disturb is ' + (di.dnd ? 'on' : 'off') : ''; });
    if (act('onlyHeadphones')) checks.push(async () => { const ar = await N.device({ action: 'audio.route' }); return (c.onlyHeadphones === 'yes') !== !!ar.headphones ? (ar.headphones ? 'headphones are connected' : 'no headphones connected') : ''; });
    if (has('onlyApp')) checks.push(async () => { const ap = await N.device({ action: 'app.current' }); const w = String(c.onlyApp).toLowerCase(); return !String(ap.package || '').toLowerCase().includes(w) && !String(ap.name || '').toLowerCase().includes(w) ? '“' + c.onlyApp + '” is not open' : ''; });
    if (!checks.length) return '';
    const reasons = [];
    for (const chk of checks) {
      let why;
      try { why = await chk(); } catch (e) { why = 'could not check the phone (' + (e && e.message || 'unavailable') + ')'; }
      if (c.onlyMatch === 'any') { if (!why) return ''; reasons.push(why); } else if (why) return why;
    }
    return c.onlyMatch === 'any' ? 'none of the conditions are true (' + reasons.join('; ') + ')' : '';
  };
  const triggers = {
    status: {}, timers,
    sync(opts) {
      /* passive: register triggers but start no timers or watchers. The headless runtime drives them from native alarms instead. */
      const passive = !!(opts && opts.passive); triggers.passive = passive;
      for (const t of timers.values()) if (t.handle) clearInterval(t.handle);
      timers.clear();
      if (tick) { clearInterval(tick); tick = null; }
      triggers.status = {};
      let needTick = false; const want = {};
      const enabled = store.enabledMap();
      for (const item of store.index()) {
        if (!enabled[item.id]) continue;
        const ir = store.getWorkflow(item.id); if (!ir) continue;
        const v = F.validate(ir);
        if (!v.ok) { triggers.status[item.id] = 'invalid'; continue; }
        const t = ir.nodes.find((n) => n.kind === 'trigger'); if (!t) continue;
        const c = t.config || {};
        if (t.type === 'trigger.interval') {
          const ms = c.every * ({ seconds: 1000, minutes: 60000, hours: 3600000, days: 86400000 }[c.unit]);
          const handle = passive ? null : setInterval(() => triggers.fire(item.id, { type: 'interval' }), ms);
          timers.set(item.id, { kind: 'interval', handle }); triggers.status[item.id] = 'armed';
        } else if (t.type === 'trigger.daily') { timers.set(item.id, { kind: 'daily', lastKey: null }); needTick = true; triggers.status[item.id] = 'armed'; }
        else if (t.type === 'trigger.cron') {
          timers.set(item.id, { kind: 'cron', lastKey: null }); needTick = true; triggers.status[item.id] = 'armed';
          if (c.catchUp === 'once' && !passive) triggers.catchUp(item.id, c);
        }
        else if (t.type === 'trigger.telegram') {
          if (!N.available) { triggers.status[item.id] = 'needs-app'; continue; }
          const handle = passive ? null : setInterval(() => triggers.tgPoll(item.id), Math.max(5, c.pollSeconds || 10) * 1000);
          timers.set(item.id, { kind: 'telegram', handle }); triggers.status[item.id] = 'armed'; if (!passive) setTimeout(() => triggers.tgPoll(item.id), 300);
        }
        else if (F.POLLERS[t.type]) {
          if (!N.available) { triggers.status[item.id] = 'needs-app'; continue; }
          const handle = passive ? null : setInterval(() => triggers.poll(item.id), Math.max(10, c.pollSeconds || 60) * 1000);
          timers.set(item.id, { kind: 'poll', handle }); triggers.status[item.id] = 'armed'; if (!passive) setTimeout(() => triggers.poll(item.id), 600);
        }
        else if (F.NATIVE[t.type]) {
          if (!N.available) { triggers.status[item.id] = 'needs-app'; continue; }
          const spec = F.NATIVE[t.type]; const perm = N.permissions() || {};
          timers.set(item.id, { kind: 'native', type: t.type });
          if (spec.need && perm[spec.need] === false) triggers.status[item.id] = 'needs:' + spec.need;
          else triggers.status[item.id] = 'armed';
          if (spec.watch) want[spec.watch] = (want[spec.watch] || []).concat([c]);
          if (t.type === 'trigger.webhook') want.webhook = true;
        }
        else if (t.type === 'trigger.error') { timers.set(item.id, { kind: 'error' }); triggers.status[item.id] = 'armed'; }
        else if (t.type === 'android.battery.threshold') { timers.set(item.id, { kind: 'battery' }); triggers.status[item.id] = N.available ? 'armed' : 'needs-app'; }
        else if (t.type === 'android.network.change') { timers.set(item.id, { kind: 'network' }); triggers.status[item.id] = N.available ? 'armed' : 'needs-app'; }
        else triggers.status[item.id] = 'manual';
      }
      if (!passive) triggers.applyWatches(want);
      if (needTick && !passive) tick = setInterval(() => { triggers.dailyTick(); triggers.cronTick(); }, 15000);
      emit('triggers');
      if (F.runtime) F.runtime.replan();
    },
    dailyTick() {
      const d = new Date();
      const hhmm = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
      const key = d.toDateString() + ' ' + hhmm;
      const dayId = F.DAY_IDS[(d.getDay() + 6) % 7];
      for (const [id, t] of timers) {
        if (t.kind !== 'daily') continue;
        const ir = store.getWorkflow(id); if (!ir) continue;
        const trig = ir.nodes.find((n) => n.kind === 'trigger'); const c = trig.config;
        if (c.time === hhmm && F.normDays(c.days).includes(dayId) && t.lastKey !== key) { t.lastKey = key; if (Date.now() - store.lastFire(id) < 50000) continue; triggers.fire(id, { type: 'daily', time: hhmm }); }
      }
    },
    cronTick() {
      const d = new Date(); const key = d.getFullYear() + '-' + d.getMonth() + '-' + d.getDate() + ' ' + d.getHours() + ':' + d.getMinutes();
      for (const [id, t] of timers) {
        if (t.kind !== 'cron' || t.lastKey === key) continue;
        const ir = store.getWorkflow(id); if (!ir) continue;
        const trig = ir.nodes.find((n) => n.kind === 'trigger'); let spec; try { spec = F.cron.parse(trig.config.expr); } catch (e) { continue; }
        if (F.cron.matches(spec, d)) { t.lastKey = key; if (Date.now() - store.lastFire(id) < 50000) continue; store.setLastFire(id, Date.now()); triggers.fire(id, { type: 'cron', schedule: trig.config.expr }); }
      }
    },
    /* The phone may have been asleep or Flow closed: run once if a scheduled time passed since the last run. */
    catchUp(id, c) {
      let spec; try { spec = F.cron.parse(c.expr); } catch (e) { return; }
      const last = store.lastFire(id); if (!last) { store.setLastFire(id, Date.now()); return; }
      const due = F.cron.next(spec, new Date(last));
      if (due && due.getTime() <= Date.now() - 20000 && Date.now() - due.getTime() < 7 * 86400000) {
        store.setLastFire(id, Date.now());
        setTimeout(() => triggers.fire(id, { type: 'cron', schedule: c.expr, missed: true, scheduledFor: due.toISOString() }), 400);
      }
    },
    async tgPoll(id) {
      const t = timers.get(id); if (!t || t.kind !== 'telegram' || t.busy) return; t.busy = true;
      try {
        const ir = store.getWorkflow(id); if (!ir) return; const c = ir.nodes.find((n) => n.kind === 'trigger').config;
        if (!N.secretList().includes(c.token)) { triggers.status[id] = 'error: secret "' + c.token + '" is not stored'; emit('triggers'); return; }
        const off = Number(raw.get('flow.tg.' + id)) || 0;
        const url = 'https://api.telegram.org/bot' + F.ph(c.token) + '/getUpdates?timeout=0&allowed_updates=%5B%22message%22%5D&offset=' + (off || -1);
        const resp = await N.http({ method: 'GET', url, headers: {}, body: null, timeoutMs: 15000, allowPrivate: false });
        let j = null; try { j = JSON.parse(resp.body); } catch (e) { /* handled below */ }
        if (!j || j.ok !== true) { triggers.status[id] = 'error: Telegram says ' + ((j && j.description) || resp.status); emit('triggers'); return; }
        if (triggers.status[id] !== 'armed') { triggers.status[id] = 'armed'; emit('triggers'); }
        const list = j.result || [];
        if (!off) { raw.set('flow.tg.' + id, String(list.length ? list[list.length - 1].update_id + 1 : 1)); return; } // first start: skip old messages
        for (const u of list) {
          raw.set('flow.tg.' + id, String(u.update_id + 1));
          const m = u.message; if (!m || typeof m.text !== 'string') continue;
          if (c.chat && String(m.chat.id) !== String(c.chat).trim()) continue;
          triggers.fireQueued(id, { type: 'telegram', text: m.text, chat: String(m.chat.id), from: String(m.from ? m.from.id : ''), name: m.from ? [m.from.first_name, m.from.last_name].filter(Boolean).join(' ') : '', username: m.from && m.from.username ? m.from.username : '', messageId: m.message_id });
        }
      } catch (e) { /* offline or timed out: try again next time */ }
      finally { t.busy = false; }
    },
    applyWatches(want) {
      if (!N.available) return;
      N.watch('shake', !!want.shake, null);
      N.watch('call', !!want.call, null);
      const places = want.location || [];
      N.watch('location', places.length > 0, { everySeconds: Math.min.apply(null, places.map((p) => p.checkSeconds || 60).concat([600])) });
      triggers.places = new Map();
      if (want.webhook || store.settings().mcpEnabled) {
        const st = store.settings(); const r = N.webhookStart(st.hookPort || 8765, !!st.hookLan);
        triggers.hookError = r && r.ok === false ? r.error || 'Could not start the server.' : null;
      } else { N.webhookStop(); triggers.hookError = null; }
    },
    onLocation(ev) {
      for (const [id, t] of timers) {
        if (t.kind !== 'native' || t.type !== 'trigger.location') continue;
        const ir = store.getWorkflow(id); if (!ir) continue; const c = ir.nodes.find((n) => n.kind === 'trigger').config || {};
        const d = F.distanceMeters(Number(c.lat), Number(c.lon), ev.lat, ev.lon);
        const inside = d <= Math.max(50, Number(c.radius) || 200);
        const prev = triggers.places.get(id); triggers.places.set(id, inside);
        if (prev === undefined || prev === inside) continue;
        const kind = inside ? 'enter' : 'leave';
        if (c.event === 'both' || c.event === kind) triggers.fireQueued(id, { type: 'location', event: kind, lat: ev.lat, lon: ev.lon, distance: Math.round(d), place: c.label || '' });
      }
    },
    onWebhook(ev) {
      const reply = (status, body) => N.webhookRespond(ev.requestId, status, 'application/json', typeof body === 'string' ? body : JSON.stringify(body));
      let hit = false;
      for (const [id, t] of timers) {
        if (t.kind !== 'native' || t.type !== 'trigger.webhook') continue;
        const ir = store.getWorkflow(id); if (!ir) continue; const c = ir.nodes.find((n) => n.kind === 'trigger').config || {};
        if (String(c.name || '') !== ev.name) continue;
        if (c.method && c.method !== 'ANY' && c.method !== ev.method) { reply(405, { ok: false, error: 'This hook accepts ' + c.method + ' only.' }); hit = true; break; }
        hit = true;
        let json = null; try { json = ev.body ? JSON.parse(ev.body) : null; } catch (e) { json = null; }
        const payload = { type: 'webhook', name: ev.name, method: ev.method, query: ev.query || {}, headers: ev.headers || {}, body: ev.body || '', json, requestId: ev.requestId };
        if (c.respond === 'workflow') {
          const p = triggers.fireQueued(id, payload);
          Promise.resolve(p).then(() => reply(200, { ok: true }), () => reply(500, { ok: false }));
        } else { reply(200, { ok: true, queued: true }); triggers.fireQueued(id, payload); }
        break;
      }
      if (!hit) reply(404, { ok: false, error: 'No enabled workflow listens to "' + ev.name + '".' });
    },
    onWorkflowError(exec) {
      for (const [id, t] of timers) {
        if (t.kind !== 'error' || id === exec.workflowId) continue;
        const ir = store.getWorkflow(id); if (!ir) continue; const c = ir.nodes.find((n) => n.kind === 'trigger').config || {};
        if (c.only && String(c.only).trim() && String(c.only).trim() !== exec.workflowName) continue;
        triggers.fireQueued(id, { type: 'error', workflow: exec.workflowName, workflowId: exec.workflowId, message: exec.error ? exec.error.message : '', code: exec.error ? exec.error.code : '', node: exec.error ? exec.error.node || '' : '', execId: exec.id });
      }
    },
    async poll(id) {
      const t = timers.get(id); if (!t || t.kind !== 'poll' || t.busy) return; t.busy = true;
      try {
        const ir = store.getWorkflow(id); if (!ir) return; const trig = ir.nodes.find((n) => n.kind === 'trigger'); const c = trig.config || {};
        const key = 'flow.poll.' + id; let state = null; try { const r = raw.get(key); state = r ? JSON.parse(r) : null; } catch (e) { state = null; }
        const io = { http: (spec) => N.http(Object.assign({ allowPrivate: false }, spec)), mail: (req) => N.mail(req), secrets: N.secretList(), allowPrivate: !!store.settings().allowPrivateNetwork };
        const r = await F.POLLERS[trig.type](c, state, io);
        if (r && r.state !== undefined) raw.set(key, JSON.stringify(r.state));
        if (triggers.status[id] !== 'armed') { triggers.status[id] = 'armed'; emit('triggers'); }
        for (const ev of (r && r.events) || []) triggers.fireQueued(id, ev);
      } catch (e) {
        const msg = e && e.message ? e.message : String(e);
        const st = 'error: ' + msg; if (triggers.status[id] !== st) { triggers.status[id] = st; emit('triggers'); }
      } finally { t.busy = false; }
    },
    queues: new Map(),
    fireQueued(id, payload) {
      return new Promise((resolve) => {
        let q = triggers.queues.get(id); if (!q) { q = { items: [], draining: false }; triggers.queues.set(id, q); }
        if (q.items.length >= 20) { resolve(null); return; }
        q.items.push({ payload, resolve });
        if (q.draining) return; q.draining = true;
        (async () => {
          try {
            while (q.items.length) {
              while (isRunning(id)) await new Promise((r) => setTimeout(r, 400));
              const it = q.items.shift(); let out = null;
              try { out = await triggers.fire(id, it.payload); } catch (e) { out = null; }
              it.resolve(out);
            }
          } finally { q.draining = false; }
        })();
      });
    },
    fire(wfId, payload) {
      const ir = store.getWorkflow(wfId);
      if (!ir || !store.isEnabled(wfId)) return;
      if (payload && (payload.type === 'interval' || payload.type === 'daily')) store.setLastFire(wfId, Date.now());
      const tn = ir.nodes.find((n) => n.kind === 'trigger');
      if (tn && payload && payload.type !== 'manual') return F.checkConditions(tn.config || {}, undefined, wfId).then((why) => { if (why) { store.logSkip && store.logSkip(wfId, why); return undefined; } return runWorkflow(ir, { trigger: Object.assign({ firedAt: Date.now() }, payload) }); });
      return runWorkflow(ir, { trigger: Object.assign({ firedAt: Date.now() }, payload) });
    },
    onNative(ev) {
      if (ev.type === 'asyncresult') return;
      if (ev.type === 'boot') ev = { type: 'system', name: 'boot' }; // sent by the restart receiver; it has its own type so it can be kept while Flow is closed
      if (ev.type === 'webhook') { triggers.onWebhook(ev); return; }
      if (ev.type === 'mcp') { if (F.mcp) F.mcp.onRequest(ev); else N.webhookRespond(ev.requestId, 503, 'application/json', '{"jsonrpc":"2.0","id":null,"error":{"code":-32000,"message":"Flow is still starting."}}'); return; }
      if (ev.type === 'location') { triggers.onLocation(ev); return; }
      if (F.NATIVE) {
        let any = false;
        for (const [id, t] of timers) {
          if (t.kind !== 'native') continue;
          const spec = F.NATIVE[t.type]; if (!spec || spec.ev !== ev.type) continue;
          const ir = store.getWorkflow(id); if (!ir) continue; const trig = ir.nodes.find((n) => n.kind === 'trigger');
          if (!spec.match(trig.config || {}, ev)) continue;
          any = true; triggers.fireQueued(id, spec.payload(ev));
        }
        if (ev.type !== 'battery' && ev.type !== 'network') return;
      }
      if (ev.type === 'battery') {
        const level = ev.level, charging = !!ev.charging;
        for (const [id, t] of timers) {
          if (t.kind !== 'battery') continue;
          const ir = store.getWorkflow(id); if (!ir) continue;
          const c = ir.nodes.find((n) => n.kind === 'trigger').config;
          const prev = batLast.get(id);
          batLast.set(id, level);
          if (prev === undefined) continue; // first reading only arms the trigger
          const crossed = c.operator === 'less_than' ? prev >= c.value && level < c.value : prev <= c.value && level > c.value;
          if (crossed) triggers.fire(id, { type: 'battery', level, charging });
        }
        batState.level = level;
      } else if (ev.type === 'network') {
        const prevOnline = netState.online, prevType = netState.type;
        netState.online = !!ev.online; netState.type = ev.netType;
        if (prevOnline === null) return;
        for (const [id, t] of timers) {
          if (t.kind !== 'network') continue;
          const ir = store.getWorkflow(id); if (!ir) continue;
          const c = ir.nodes.find((n) => n.kind === 'trigger').config;
          const connected = !prevOnline && netState.online, dropped = prevOnline && !netState.online, changed = prevOnline !== netState.online || prevType !== netState.type;
          if ((c.event === 'connects' && connected) || (c.event === 'disconnects' && dropped) || (c.event === 'changes' && changed))
            triggers.fire(id, { type: 'network', online: netState.online, networkType: netState.type });
        }
      }
    },
  };

  Object.assign(F, { store, N, telemetry: tele, engine: { run: runWorkflow, testStep: (ir, node, vars) => runWorkflow(ir, { test: { node, vars: vars || {} }, trigger: { type: 'manual', via: 'test' } }), cancel, isRunning, runningExec, recoverInterrupted, resolveValue, resumeDue }, triggers, emit });
  if (typeof module !== 'undefined') module.exports = F;
})();
