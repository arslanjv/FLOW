const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
globalThis.Flow = {};
['expr.js', 'core.js', 'connectors.js', 'integrations.js', 'computer.js', 'docs.js', 'phone.js', 'catalog.js', 'flowscript.js', 'safety.js', 'templates.js', 'engine.js'].forEach((f) => require(path.join(__dirname, '../assets/www/js', f)));
const F = globalThis.Flow;
const dev = { reqs: [], front: 'com.facebook.katana', seconds: 0, minutes: 16 };
globalThis.FlowBridge = {
  notify: () => JSON.stringify({ ok: true }), permissions: () => JSON.stringify({ ok: true, usage: true, accessibility: true }), notificationsEnabled: () => JSON.stringify({ ok: true, enabled: true }),
  deviceStart: (id, req) => { const r = JSON.parse(req); dev.reqs.push(r); let a = { ok: true };
    if (r.action === 'app.current') a = { ok: true, package: dev.front, name: 'App', none: !dev.front };
    if (r.action === 'usage.stats') a = { ok: true, package: r.package, name: 'App', seconds: dev.seconds || dev.minutes * 60, minutes: dev.minutes, sessions: 3, inFront: true };
    setTimeout(() => globalThis.__flowNative.result(id, JSON.stringify(a)), 2); },
  httpCancel: () => {},
};
const src = (extra) => 'workflow "L" {\n when phone.app_opened(app: "com.facebook.katana")\n set r = phone.app_limit(package: "com.facebook.katana", limit: 150, unit: "seconds"' + (extra || '') + ')\n log r.result\n}';
const run = async (source) => { dev.reqs = []; const r = F.compile(source); assert.ok(r.ok, JSON.stringify(r.diagnostics)); return F.engine.run(r.ir, { trigger: { type: 'app' } }); };
const acts = () => dev.reqs.map((r) => r.action);
test('limit reached: Home, then a message over everything, then the step ends', async () => {
  dev.front = 'com.facebook.katana'; dev.seconds = 160;
  const x = await run(src()); assert.equal(x.status, 'SUCCEEDED', JSON.stringify(x.error));
  assert.deepEqual(acts(), ['app.current', 'usage.stats', 'ui.global', 'overlay.show']);
  assert.equal(dev.reqs[1].package, 'com.facebook.katana'); assert.equal(dev.reqs[3].style, 'full'); assert.equal(dev.reqs[3].wait, 'no');
  assert.ok(x.logs.some((l) => l.msg === 'blocked'));
});
test('opened again after the limit: blocked at once (no new countdown)', async () => {
  dev.front = 'com.facebook.katana'; dev.seconds = 400;
  const x = await run(src()); assert.ok(x.logs.some((l) => l.msg === 'blocked')); assert.equal(acts().filter((a) => a === 'overlay.show').length, 1);
});
test('leaving the app ends the watcher; it does not keep counting', async () => {
  dev.front = 'com.android.chrome'; dev.seconds = 10;
  const x = await run(src()); assert.ok(x.logs.some((l) => l.msg === 'left'), JSON.stringify(x.logs.map((l) => l.msg)));
  assert.ok(!acts().includes('overlay.show'));
});
test('a second start for the same app replaces the first watcher', async () => {
  dev.front = 'com.facebook.katana'; dev.seconds = 10; dev.reqs = [];
  const r1 = F.compile(src()), r2 = F.compile(src());
  const p1 = F.engine.run(r1.ir, { trigger: { type: 'app' } }); await new Promise((r) => setTimeout(r, 60));
  const p2 = F.engine.run(r2.ir, { trigger: { type: 'app' } }); await new Promise((r) => setTimeout(r, 60));
  dev.front = 'com.android.chrome';
  const [a, b] = await Promise.all([p1, p2]);
  assert.ok(a.logs.some((l) => l.msg === 'replaced'), JSON.stringify(a.logs.map((l) => l.msg))); assert.ok(b.logs.some((l) => l.msg === 'left'));
});
test('the watcher gets a long run time without any setting', async () => {
  dev.front = 'com.facebook.katana'; dev.seconds = 160;
  const r = F.compile(src()); const x = await F.engine.run(r.ir, { trigger: { type: 'app' } });
  assert.ok(x.deadline - x.startedAt >= 3500 * 1000, String(x.deadline - x.startedAt));
  const o = F.compile('workflow "O" {\n when manual\n log "x"\n}'); const y = await F.engine.run(o.ir, { trigger: { type: 'manual' } });
  assert.equal(y.deadline - y.startedAt, 120000);
});
test('steps ask for Usage access', () => {
  for (const t of ['phone.screen_time', 'phone.current_app']) assert.ok(F.MANIFESTS[t].requires.includes('android.access.usage'), t);
  assert.ok(F.MANIFESTS['phone.app_limit'].requires.includes('android.access.usage'));
});
test('popup returns the tapped button', async () => {
  const old = globalThis.FlowBridge.deviceStart;
  globalThis.FlowBridge.deviceStart = (id, req) => { const r = JSON.parse(req); setTimeout(() => globalThis.__flowNative.result(id, JSON.stringify({ ok: true, shown: true, button: 'Snooze', index: 1, timedOut: false })), 2); };
  const x = await run('workflow "P" {\n when manual\n set a = phone.popup(message: "Break?", buttons: "Stop, Snooze")\n log a.button + str(a.index)\n}');
  globalThis.FlowBridge.deviceStart = old;
  assert.equal(x.status, 'SUCCEEDED', JSON.stringify(x.error)); assert.ok(x.logs.some((l) => l.msg === 'Snooze1'), JSON.stringify(x.logs.map((l) => l.msg)));
  assert.ok(F.MANIFESTS['phone.popup'].requires.includes('android.access.overlay'));
});
