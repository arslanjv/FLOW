/* Diagnostic report: one text the owner can share so problems can be found without screenshots.
   Contains: app and phone facts, switches, background plan and wake-up log, workflow list, recent runs with their logs,
   and errors seen by the screen code. Secret-looking text is masked. No secret values, no file contents. */
(function () {
  'use strict'; const F = globalThis.Flow = globalThis.Flow || {};
  const KEY = 'flow.diag.js'; const MAX = 150;
  let ring = []; try { ring = JSON.parse(localStorage.getItem(KEY) || '[]'); } catch (e) { ring = []; }
  let timer = null;
  const keep = () => { if (timer) return; timer = setTimeout(() => { timer = null; try { localStorage.setItem(KEY, JSON.stringify(ring.slice(-MAX))); } catch (e) { /* full */ } }, 800); };
  const add = (kind, msg) => { try { ring.push({ t: Date.now(), kind, msg: String(msg).slice(0, 600) }); if (ring.length > MAX) ring.shift(); keep(); } catch (e) { /* never break the app */ } };
  F.diag = { add };
  if (typeof window !== 'undefined' && window.addEventListener) {
    window.addEventListener('error', (e) => add('error', (e.message || 'error') + ' @' + String(e.filename || '').split('/').pop() + ':' + e.lineno));
    window.addEventListener('unhandledrejection', (e) => add('promise', e.reason && e.reason.message ? e.reason.message : e.reason));
    const ce = console.error; console.error = function () { add('console', Array.prototype.map.call(arguments, (x) => (x && x.message) || String(x)).join(' ')); return ce.apply(console, arguments); };
    const cw = console.warn; console.warn = function () { add('warn', Array.prototype.map.call(arguments, String).join(' ')); return cw.apply(console, arguments); };
  }
  const mask = (s) => String(s)
    .replace(/(bearer|basic)\s+[A-Za-z0-9._~+\/=-]{8,}/gi, '$1 ••••')
    .replace(/((?:token|key|secret|password|passwd|pwd|auth|authorization|apikey|api_key|bot)[\w-]*["']?\s*[:=]\s*["']?)[^\s"'&,}]{4,}/gi, '$1••••')
    .replace(/(\/bot)\d+:[A-Za-z0-9_-]{20,}/g, '$1••••')
    .replace(/\b[A-Za-z0-9_-]{40,}\b/g, '••••');
  const red = (s) => mask(F.redact ? F.redact(String(s)) : String(s));
  const ts = (t) => { try { return new Date(t).toISOString().replace('T', ' ').slice(0, 19); } catch (e) { return String(t); } };
  const safe = (fn, dflt) => { try { const v = fn(); return v === undefined ? dflt : v; } catch (e) { return dflt === undefined ? '(unavailable: ' + e.message + ')' : dflt; } };

  F.diag.build = function () {
    const N = F.N, store = F.store, L = [];
    const H = (t) => L.push('', '== ' + t + ' ==');
    L.push('FLOW DIAGNOSTIC REPORT', 'Made: ' + ts(Date.now()) + ' UTC');
    H('App and phone');
    const info = safe(() => N.info(), {}); L.push(JSON.stringify(info));
    const rt = safe(() => N.runtimeInfo(), {}) || {};
    L.push('Phone: ' + [rt.brand, rt.model].filter(Boolean).join(' ') + ' · Android ' + (rt.release || '?') + ' (API ' + (rt.sdk || info.sdk || '?') + ')');
    L.push('Battery: unrestricted=' + rt.ignoringBattery + ' powerSave=' + rt.powerSave + ' deviceIdle=' + rt.deviceIdle + ' standbyBucket=' + rt.standbyBucket + ' (10 active, 20 working set, 30 frequent, 40 rare, 45 restricted)');
    H('Switches (Android access)'); L.push(JSON.stringify(safe(() => N.permissions && N.permissions(), null) || safe(() => F.ui && F.ui.perm, null) || 'not available'));
    H('Settings'); const st = safe(() => store.settings(), {}); L.push(JSON.stringify(st));
    H('Background plan');
    L.push('mode=' + rt.mode + ' exactAlarms=' + rt.exact + ' service=' + rt.service + ' hostingEngine=' + rt.hosting + ' persistentNotification=' + rt.persistent + ' activityOpen=' + rt.activity);
    L.push('armedAt=' + (rt.armedAt ? ts(rt.armedAt) : 'none') + ' armedExact=' + rt.armedExact + ' planAt=' + (rt.planAt ? ts(rt.planAt) : '-') + ' testAt=' + (rt.testAt ? ts(rt.testAt) : '-'));
    L.push('Due list: ' + JSON.stringify((rt.entries || []).map((e) => ({ name: e.name, at: ts(e.at), kind: e.kind || e.type })))); 
    L.push('Wake-up log (newest first):'); (rt.log || []).forEach((l) => L.push('  ' + ts(l.t) + ' [' + l.src + '] ' + l.text));
    H('Android-side log (crashes, phone-action errors, why Android stopped Flow)'); L.push(rt.nativeLog ? String(rt.nativeLog).slice(-30000) : '(empty: no crash or error recorded)');
    H('Workflows');
    const enabled = safe(() => store.enabledMap(), {});
    safe(() => store.index(), []).forEach((w) => { const ir = store.getWorkflow(w.id); const t = ir && ir.nodes.find((n) => n.kind === 'trigger');
      L.push((enabled[w.id] ? 'ON  ' : 'off ') + w.name + ' · trigger ' + (t ? t.type + ' ' + red(JSON.stringify(t.config || {})) : '?') + ' · ' + (ir ? ir.nodes.length : 0) + ' steps · last start ' + (store.lastFire(w.id) ? ts(store.lastFire(w.id)) : 'never') + ' · trigger status ' + safe(() => F.triggers.status[(t || {}).id], '-')); });
    H('Recent runs (newest first, 25)');
    safe(() => store.execIndex(), []).slice(0, 25).forEach((x) => {
      const e = safe(() => store.getExec ? store.getExec(x.id) : null, null) || x;
      L.push('', '# ' + (e.workflowName || x.workflowName) + ' · ' + e.status + ' · ' + ts(e.startedAt || e.createdAt) + ' · trigger ' + ((e.trigger || {}).type) + (e.error ? ' · ERROR ' + e.error.code + ': ' + red(e.error.message) : ''));
      (e.logs || []).slice(0, 40).forEach((l) => L.push('   ' + (l.level || 'info') + ' ' + red(l.msg)));
    });
    H('Errors seen by the screen code (' + ring.length + ')');
    ring.slice(-80).forEach((r) => L.push(ts(r.t) + ' [' + r.kind + '] ' + red(r.msg)));
    let out = mask(L.join('\n')); if (out.length > 150000) out = out.slice(0, 60000) + '\n\n… (shortened) …\n\n' + out.slice(-85000);
    return out;
  };
})();
