const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const fs = require('fs');
globalThis.Flow = {};
['expr.js', 'core.js', 'connectors.js', 'integrations.js', 'computer.js', 'docs.js', 'phone.js', 'catalog.js', 'flowscript.js', 'engine.js', 'runtime.js'].forEach((f) => require(path.join(__dirname, '../assets/www/js', f)));
const F = globalThis.Flow;
const sent = [];
globalThis.FlowBridge = { runtimeSet: (j) => { sent.push(JSON.parse(j)); return '{"ok":true}'; }, runtimeLog: () => '{"ok":true}', permissions: () => '{"ok":true}', watch: () => '{"ok":true}', webhookStop: () => '{"ok":true}', secretList: () => '{"ok":true,"names":[]}', telemetry: () => '{"ok":true,"cpuMs":1}' };
const add = (src) => { const r = F.compile(src, { env: { secrets: [] } }); assert.ok(r.ok, JSON.stringify(r.diagnostics)); F.store.saveWorkflow(r.ir); F.store.setEnabled(r.ir.workflow.id, true); return r.ir; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test('plan lists daily, cron and interval workflows with future times', () => {
  F.triggers.sync({ passive: true });
  const d = add('workflow "Nine" {\n at "09:00"\n log "x"\n}');
  const c = add('workflow "Cron" {\n when cron "*/5 * * * *"\n log "x"\n}');
  const i = add('workflow "Every" {\n every 15 minutes\n log "x"\n}');
  F.triggers.sync({ passive: true });
  const p = F.runtime.plan(); const by = Object.fromEntries(p.map((e) => [e.name, e]));
  assert.ok(by.Nine && by.Nine.at > Date.now() && by.Nine.kind === 'daily');
  assert.ok(by.Cron && by.Cron.at - Date.now() <= 5 * 60000 + 1000);
  assert.ok(by.Every && by.Every.kind === 'interval');
  for (let k = 1; k < p.length; k++) assert.ok(p[k].at >= p[k - 1].at, 'sorted');
});
test('passive sync starts no timers', () => {
  F.triggers.sync({ passive: true });
  for (const t of F.triggers.timers.values()) assert.ok(!t.handle, 'no handle for ' + t.kind);
});
test('replan hands the list to the phone', async () => {
  sent.length = 0; F.runtime.replan(); await wait(400);
  assert.ok(sent.length >= 1 && Array.isArray(sent[0].entries) && sent[0].entries.length >= 3);
});
test('a cron slot that is due runs once, even when asked twice', async () => {
  const ir = add('workflow "Due" {\n when cron "* * * * *"\n log "x"\n}');
  F.triggers.sync({ passive: true });
  F.store.setLastFire(ir.workflow.id, Date.now() - 90000);          // last ran 90 s ago, so a slot is due
  const a = await F.runtime.runDue('test'); await wait(300);
  const b = await F.runtime.runDue('test'); await wait(300);
  assert.ok(a.includes('Due'), 'ran first time');
  assert.ok(!b.includes('Due'), 'did not run again for the same slot');
  const runs = F.store.execIndex().filter((x) => x.workflowId === ir.workflow.id || x.workflowName === 'Due');
  assert.strictEqual(runs.length, 1);
});
test('a slot missed by hours is skipped unless catch-up is set', async () => {
  const ir = add('workflow "Old" {\n at "03:00"\n log "x"\n}');
  F.triggers.sync({ passive: true });
  F.store.setLastFire(ir.workflow.id, Date.now() - 30 * 3600000);
  const a = await F.runtime.runDue('test');
  assert.ok(!a.includes('Old'));
  assert.ok(F.runtime.diag().some((d) => /Skipped a missed run of "Old"/.test(d.text)));
});
test('coverage tells which triggers work with the app closed', () => {
  const mk = (src) => F.compile(src, { env: { secrets: [] } }).ir;
  assert.strictEqual(F.runtime.coverage(mk('workflow "a" {\n at "09:00"\n log "x"\n}')).level, 'closed');
  assert.strictEqual(F.runtime.coverage(mk('workflow "b" {\n when phone.shake()\n log "x"\n}')).level, 'live');
  assert.strictEqual(F.runtime.coverage(mk('workflow "c" {\n every 20 seconds\n log "x"\n}')).level, 'live');
  assert.strictEqual(F.runtime.coverage(mk('workflow "d" {\n when manual\n log "x"\n}')).level, 'manual');
});
test('Java side declares the pieces the runtime needs', () => {
  const m = fs.readFileSync(path.join(__dirname, '../AndroidManifest.xml'), 'utf8');
  for (const k of ['.RuntimeService', '.AlarmReceiver', 'USE_EXACT_ALARM', 'SCHEDULE_EXACT_ALARM', 'android:name=".FlowApp"']) assert.ok(m.includes(k), k);
  const j = fs.readFileSync(path.join(__dirname, '../src/app/flow/BgRuntime.java'), 'utf8');
  assert.ok(j.includes('setExactAndAllowWhileIdle'));
});

test('an interval and a poll keep their due time, so a fresh background process still finds them due', async () => {
  if (!globalThis.localStorage) { const m = new Map(); globalThis.localStorage = { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; }
  const ir = add('workflow "Everyfive" {\n every 5 minutes\n log "x"\n}');
  F.triggers.sync({ passive: true });
  const first = F.runtime.plan().find((e) => e.id === ir.workflow.id);
  const stored = Number(globalThis.localStorage.getItem('flow.next.' + ir.workflow.id));
  assert.ok(stored > 0 && stored === first.at, 'the due time is stored, not recomputed from "now" each time');
  await wait(30);
  assert.equal(F.runtime.plan().find((e) => e.id === ir.workflow.id).at, first.at, 'the same time on the next look');
  globalThis.localStorage.setItem('flow.next.' + ir.workflow.id, String(Date.now() - 1000));   // the alarm time has passed
  const done = await F.runtime.runDue('alarm'); await wait(300);
  assert.ok(done.includes('Everyfive'), 'ran when its stored time came');
});
test('widget buttons and wake list reach Android', async () => {
  add('workflow "Panic" {\n when phone.widget(label: "Panic")\n log "x"\n}'); add('workflow "Work" {\n when phone.widget(label: "Work mode")\n log "x"\n}');
  F.triggers.sync({ passive: true }); sent.length = 0; F.runtime.replan && F.runtime.replan(); await wait(400);
  const last = sent[sent.length - 1]; assert.ok(last, 'plan sent');
  assert.ok(last.widgets.includes('Panic') && last.widgets.includes('Work mode'), JSON.stringify(last.widgets)); assert.ok(last.listen.includes('widget'));
});
test('widget trigger is shown as working with the app closed', () => {
  const r = F.compile('workflow "Btn" {\n when phone.widget(label: "Go")\n log "x"\n}');
  assert.equal(F.runtime.coverage(r.ir).level, 'closed');
});

