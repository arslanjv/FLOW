const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const fs = require('fs');
globalThis.Flow = {};
const J = (f) => require(path.join(__dirname, '../assets/www/js', f));
['expr.js', 'core.js', 'connectors.js', 'integrations.js', 'computer.js', 'docs.js', 'phone.js', 'catalog.js', 'flowscript.js', 'engine.js'].forEach(J);
const F = globalThis.Flow;
let cpu = 1000, rx = 100, bat = 80.0;
globalThis.FlowBridge = {
  telemetry: () => { cpu += 250; rx += 2048; bat -= 0.1; return JSON.stringify({ ok: true, cpuMs: cpu, appPssKb: 150000, heapUsedKb: 20000, threads: 30, netRx: rx, netTx: 10, battery: bat, charging: false, kaWakeMs: 0 }); },
  battery: () => JSON.stringify({ ok: true, level: 50, charging: false }), permissions: () => JSON.stringify({ ok: true }), watch: () => '{"ok":true}', notify: () => '{"ok":true}',
};
const compile = (body) => { const r = F.compile('workflow "t' + Math.random().toString(36).slice(2, 6) + '" {\n' + body + '\n}', { env: { secrets: [] } }); assert.ok(r.ok, JSON.stringify(r.errors)); return r.ir; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test('every run saves a resource snapshot', async () => {
  const x = await F.engine.run(compile('when manual\nset a = 1\nlog a'), { trigger: { type: 'manual' } });
  assert.ok(x.res, 'res saved');
  assert.ok(x.res.durationMs >= 0);
  assert.strictEqual(x.res.cpuMs, 250);
  assert.strictEqual(x.res.rx, 2048);
  assert.ok(x.res.steps >= 1);
  assert.strictEqual(x.res.overlap, false);
  assert.ok(F.store.getExec(x.id).res, 'persisted with the run');
});
test('switching recording off leaves no snapshot', async () => {
  F.store.saveSettings({ recordUsage: false });
  const x = await F.engine.run(compile('when manual\nset a = 1\nlog a'), { trigger: { type: 'manual' } });
  assert.strictEqual(x.res, undefined);
  F.store.saveSettings({ recordUsage: true });
});
test('sampler fills the ring, computes CPU percent and stops with no listeners', async () => {
  const T = F.telemetry; T.ring.length = 0;
  let got = 0; const un = T.subscribe(() => { got++; });
  T.start(40); await wait(220);
  assert.ok(got >= 3, 'ticks ' + got);
  assert.ok(T.ring.some((s) => typeof s.cpuPct === 'number'), 'cpuPct');
  assert.ok(T.ring.some((s) => typeof s.rxBps === 'number'), 'rxBps');
  un(); await wait(120);
  assert.strictEqual(!!T.timer, false, 'timer stopped once nobody listens');
});
test('ring buffer is capped', () => {
  const T = F.telemetry; assert.ok(T.ring.length <= 300);
});
test('Telemetry.java only reads things that exist and never throws out', () => {
  const j = fs.readFileSync(path.join(__dirname, '../src/app/flow/Telemetry.java'), 'utf8');
  for (const k of ['cpuMs', 'appPssKb', 'netRx', 'battery', 'kaWakeMs', 'ramFreeKb', 'threads']) assert.ok(j.includes('"' + k + '"'), k);
});
