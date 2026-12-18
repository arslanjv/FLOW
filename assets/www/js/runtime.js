/* Background runtime. One scheduler for every workflow, whatever its trigger:
   it works out when each workflow is next due, hands that list to Android (exact alarms) and runs whatever is due when Android wakes Flow.
   The same code runs in the visible app and in the headless engine that Android starts for an alarm or an incoming SMS / notification. */
(function () {
  'use strict';
  const F = (globalThis.Flow = globalThis.Flow || {});
  const { store, N } = F;
  const E = F.engine, TR = F.triggers;
  const GRACE_MS = 5 * 60000;          // a slot that is up to 5 minutes late (Doze) is still run normally
  const EFFICIENT_MIN_MS = 60000;      // polls and intervals are not scheduled more often than this when the app is closed

  const raw = { get: (k) => { try { return globalThis.localStorage.getItem(k); } catch (e) { return null; } }, set: (k, v) => { try { globalThis.localStorage.setItem(k, v); } catch (e) { /* ignore */ } } };
  const headless = typeof location !== 'undefined' && /[?&]headless=1/.test(location.search || '');
  const mode = () => (store.settings().runtimeMode === 'efficient' ? 'efficient' : 'live');

  const UNIT = { seconds: 1000, minutes: 60000, hours: 3600000, days: 86400000 };
  /* What each trigger needs from Android while Flow is closed. */
  const CLOSED_OK = new Set(['trigger.interval', 'trigger.daily', 'trigger.cron', 'trigger.sms', 'trigger.notification', 'trigger.share', 'trigger.intent', 'trigger.error', 'trigger.telegram', 'trigger.widget']);
  function coverage(ir) {
    const t = ir.nodes.find((n) => n.kind === 'trigger'); if (!t) return { level: 'manual', text: 'Starts only when you run it' };
    if (t.type === 'trigger.manual') return { level: 'manual', text: 'Starts only when you run it' };
    if (t.type === 'trigger.called') return { level: 'manual', text: 'Runs when another workflow calls it (or when you run it by hand)' };
    if (t.type === 'trigger.system' && t.config && t.config.event === 'boot') return { level: 'closed', text: 'Runs after the phone restarts (once you have unlocked it)' };
    if (CLOSED_OK.has(t.type) || (F.POLLERS && F.POLLERS[t.type])) {
      if (t.type === 'trigger.interval') { const ms = (t.config.every || 1) * (UNIT[t.config.unit] || 60000); if (ms < EFFICIENT_MIN_MS) return { level: 'live', text: 'Needs Live mode (under a minute)' }; }
      return { level: 'closed', text: 'Runs when the app is closed' };
    }
    return { level: 'live', text: 'Needs Live mode' };
  }

  function dailyNext(c, from) {
    const days = F.normDays(c.days); const m = /^(\d{1,2}):(\d{2})$/.exec(String(c.time || '')); if (!m) return null;
    for (let k = 0; k < 8; k++) {
      const d = new Date(from); d.setDate(d.getDate() + k); d.setHours(+m[1], +m[2], 0, 0);
      if (d.getTime() > from && days.includes(F.DAY_IDS[(d.getDay() + 6) % 7])) return d.getTime();
    }
    return null;
  }
  const nextKey = (id) => 'flow.next.' + id;
  const pollMs = (t) => { const c = t.config || {}; return Math.max(EFFICIENT_MIN_MS, (t.type === 'trigger.telegram' ? Math.max(5, c.pollSeconds || 10) : Math.max(10, c.pollSeconds || 60)) * 1000); };

  /* The next due time of an interval or poll is stored the first time it is worked out. Without that, a fresh background process
     always computed "now + interval", so the alarm woke Flow and nothing was ever due. */
  function remembered(id, fallback) {
    const v = Number(raw.get(nextKey(id)));
    if (v > 0) return v;
    raw.set(nextKey(id), String(fallback)); return fallback;
  }

  /* The list of things that are due, soonest first. */
  function plan(now) {
    now = now || Date.now(); const out = []; const enabled = store.enabledMap();
    for (const item of store.index()) {
      if (!enabled[item.id]) continue; const ir = store.getWorkflow(item.id); if (!ir) continue;
      const t = ir.nodes.find((n) => n.kind === 'trigger'); if (!t || !F.validate(ir).ok) continue; const c = t.config || {};
      const last = store.lastFire(item.id) || now;
      let at = null, kind = null;
      if (t.type === 'trigger.daily') { kind = 'daily'; at = dailyNext(c, last); }
      else if (t.type === 'trigger.cron') { kind = 'cron'; try { const n = F.cron.next(F.cron.parse(c.expr), new Date(last)); at = n ? n.getTime() : null; } catch (e) { at = null; } }
      else if (t.type === 'trigger.interval') { kind = 'interval'; const ms = c.every * UNIT[c.unit]; if (ms >= EFFICIENT_MIN_MS) at = remembered(item.id, last + ms); }
      else if (t.type === 'trigger.telegram' || (F.POLLERS && F.POLLERS[t.type])) { kind = 'poll'; at = remembered(item.id, now + pollMs(t)); }
      if (at && kind) out.push({ id: item.id, name: ir.workflow.name, kind, at });
    }
    for (const p of store.pauses()) out.push({ id: p.id, name: p.workflowName, kind: 'resume', at: p.at });
    return out.sort((a, b) => a.at - b.at);
  }
  /* Labels for the home-screen widget: one per enabled workflow that starts from "Home-screen button". */
  function widgetItems() {
    const out = []; const enabled = store.enabledMap();
    for (const item of store.index()) {
      if (!enabled[item.id]) continue; const ir = store.getWorkflow(item.id); const t = ir && ir.nodes.find((n) => n.kind === 'trigger');
      if (t && t.type === 'trigger.widget' && t.config && t.config.label && !out.some((o) => o.label === String(t.config.label))) out.push({ label: String(t.config.label), name: String(item.name || ir.workflow.name || '') });
    }
    return out.slice(0, 8);
  }
  function widgetLabels() {
    const out = []; const enabled = store.enabledMap();
    for (const item of store.index()) {
      if (!enabled[item.id]) continue; const ir = store.getWorkflow(item.id); const t = ir && ir.nodes.find((n) => n.kind === 'trigger');
      if (t && t.type === 'trigger.widget' && t.config && t.config.label && !out.includes(String(t.config.label))) out.push(String(t.config.label));
    }
    return out.slice(0, 4);
  }
  /* Event types that should wake Flow when it is closed. */
  function listen() {
    const set = new Set(); const enabled = store.enabledMap();
    for (const item of store.index()) {
      if (!enabled[item.id]) continue; const ir = store.getWorkflow(item.id); if (!ir) continue;
      const t = ir.nodes.find((n) => n.kind === 'trigger'); const sp = t && F.NATIVE && F.NATIVE[t.type];
      if (sp && ['sms', 'notification', 'share', 'intent', 'widget'].includes(sp.ev)) set.add(sp.ev);
      if (t && t.type === 'trigger.system' && t.config && t.config.event === 'boot') set.add('boot');
    }
    return Array.from(set);
  }

  let planTimer = null;
  function replan() {
    if (!N.available || typeof N.runtimeSet !== 'function') return;
    clearTimeout(planTimer);
    planTimer = setTimeout(() => { try { N.runtimeSet({ mode: mode(), entries: plan(), listen: listen(), widgets: widgetLabels(), widgetItems: widgetItems(), at: Date.now() }); } catch (e) { /* diagnostics show the gap */ } }, 150);
  }

  const diag = [];
  const note = (src, text) => { diag.unshift({ t: Date.now(), src, text }); while (diag.length > 20) diag.pop(); if (N.available && N.runtimeLog) { try { N.runtimeLog(src, text); } catch (e) { /* ignore */ } } };

  /* Run whatever is due. `passive` engines also run intervals and polls; the visible app already has its own timers for those. */
  async function runDue(src) {
    const now = Date.now(); const done = [];
    const passive = !!TR.passive;
    try { const k = await E.resumeDue(now); if (k) note(src, 'Continued ' + k + ' paused run' + (k > 1 ? 's' : '')); } catch (e) { note(src, 'Resume error: ' + (e && e.message)); }
    for (const e of plan(now)) {
      if (e.kind === 'resume') continue;
      if (e.at > now + 1500) continue;
      const late = now - e.at; const id = e.id;
      const ir = store.getWorkflow(id); if (!ir) continue; const t = ir.nodes.find((n) => n.kind === 'trigger'); const c = t.config || {};
      if (e.kind === 'daily' || e.kind === 'cron') {
        if (store.lastFire(id) >= e.at - 1500) continue;      // already ran for this slot
        let missed = false;
        if (late > GRACE_MS) {
          if (e.kind === 'cron' && c.catchUp === 'once') missed = true;
          else { store.setLastFire(id, now); note(src, 'Skipped a missed run of "' + e.name + '" (' + Math.round(late / 60000) + ' min late)'); continue; }
        }
        store.setLastFire(id, now);
        const payload = e.kind === 'cron' ? { type: 'cron', schedule: c.expr } : { type: 'daily', time: c.time };
        if (missed) { payload.missed = true; payload.scheduledFor = new Date(e.at).toISOString(); }
        done.push(e.name); note(src, 'Ran "' + e.name + '"' + (late > 20000 ? ' (' + Math.round(late / 1000) + ' s late)' : ''));
        TR.fireQueued(id, payload);
      } else if (passive) {
        if (e.kind === 'interval') { raw.set(nextKey(id), String(now + c.every * UNIT[c.unit])); done.push(e.name); note(src, 'Ran "' + e.name + '"'); TR.fire(id, { type: 'interval' }); }
        else if (e.kind === 'poll') {
          raw.set(nextKey(id), String(now + pollMs(t)));
          if (t.type === 'trigger.telegram') TR.tgPoll(id); else TR.poll(id);
          done.push(e.name); note(src, 'Checked "' + e.name + '"');
        }
      }
    }
    return done;
  }

  /* Idle detection for the headless engine: when nothing has been running for a few seconds, tell Android it may stop us. */
  let idleTimer = null, quiet = 0;
  function watchIdle() {
    if (!headless || mode() === 'live' && N.runtimeInfo && (N.runtimeInfo() || {}).persistent) return;
    clearInterval(idleTimer); quiet = 0;
    idleTimer = setInterval(() => {
      const busy = store.index().some((w) => E.isRunning(w.id)) || Array.from(TR.queues.values()).some((q) => q.items.length || q.draining) || Array.from(TR.timers.values()).some((t) => t.busy);
      quiet = busy ? 0 : quiet + 1;
      if (quiet >= 3) { clearInterval(idleTimer); idleTimer = null; replan(); setTimeout(() => { try { N.runtimeIdle(); } catch (e) { /* ignore */ } }, 400); }
    }, 1000);
  }

  async function onWake(src) {
    note(src, 'Woke up' + (headless ? ' (background engine)' : ''));
    try { await runDue(src); } catch (e) { note(src, 'Error: ' + (e && e.message)); }
    replan(); watchIdle();
  }

  /* Called by Java: an alarm fired, a native tick came, or an event was queued. */
  Object.assign(globalThis.__flowNative = globalThis.__flowNative || {}, {
    wake(src) { onWake(src || 'alarm'); },
    tick() { runDue('tick').then((d) => { if (d.length) replan(); }); },
    eventsDrained() { watchIdle(); },
  });

  /* After every run, the next due times shift. */
  F.store.on && F.store.on((ev) => { if (ev === 'execs' || ev === 'workflows') replan(); });

  function bootHeadless() {
    TR.sync({ passive: true });
    note('start', 'Background engine started (' + mode() + ' mode)');
    try { if (N.available) N.runtimeReady(); } catch (e) { /* older bridge */ }
    onWake('start');
  }

  if (!headless && typeof setInterval === 'function') { setTimeout(() => { E.resumeDue().catch(() => {}); }, 4000); const iv = setInterval(() => { E.resumeDue().catch(() => {}); }, 15000); if (iv && iv.unref) iv.unref(); }

  F.runtime = { headless, mode, plan, listen, replan, runDue, coverage, bootHeadless, onWake, diag: () => diag.slice(), isPassive: () => !!TR.passive };
  if (typeof module !== 'undefined') module.exports = F;
})();
