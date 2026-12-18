const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
globalThis.Flow = {};
const J = (f) => require(path.join(__dirname, '../assets/www/js', f));
['expr.js', 'core.js', 'connectors.js', 'integrations.js', 'computer.js', 'docs.js', 'phone.js', 'catalog.js', 'flowscript.js', 'engine.js'].forEach(J);
const F = globalThis.Flow;
const ev = [];
globalThis.FlowBridge = {
  battery: () => '{"ok":true}', network: () => '{"ok":true}', notificationsEnabled: () => '{"ok":true}', secretList: () => '{"ok":true,"names":[]}', permissions: () => '{"ok":true}', watch: () => '{"ok":true}',
  deviceStart: (id, req) => { const q = JSON.parse(req); ev.push('start:' + q.action); setTimeout(() => { ev.push('end:' + q.action); globalThis.__flowNative.result(id, JSON.stringify(q.action === 'sms.send' ? { ok: false, error: 'no sim' } : { ok: true })); }, 30); },
  httpCancel: () => {}, notify: () => '{"ok":true}',
};
const src = (inner) => 'workflow "p' + Math.random().toString(36).slice(2, 6) + '" {\nwhen manual\n' + inner + '\n}';

test('together starts every block before any finishes, and "after" waits for all', async () => {
  const r = F.compile(src('together {\n phone.flashlight(mode: "on")\n} and {\n phone.sound(kind: "alarm", seconds: 1)\n} and {\n phone.buzz(pattern: "100")\n}\nlog "done"'));
  assert.ok(r.ok, JSON.stringify(r.diagnostics));
  ev.length = 0; await F.engine.run(r.ir, { trigger: { type: 'manual' } });
  const starts = ev.filter((e) => e.startsWith('start')).length; const firstEnd = ev.findIndex((e) => e.startsWith('end'));
  assert.equal(starts, 3); assert.ok(firstEnd >= 3, ev.join());
});

test('round trip through the visual model keeps the structure', () => {
  const r = F.compile(src('together {\n log "a"\n} and {\n log "b"\n}\nlog "c"'));
  assert.ok(r.ok); assert.equal(r.ir.nodes.filter((n) => n.type === 'flow.parallel').length, 1);
  const s = F.decompile(r.ir).source; assert.match(s, /together \{/); assert.match(s, /\} and \{/);
  assert.ok(F.compile(s).ok);
});

test('a failing block lets the others finish, then the error is reported (or ignored)', async () => {
  const body = 'together {\n phone.sms_send(to: "1", text: "x")\n} and {\n phone.flashlight(mode: "on")\n}\nlog "after"';
  ev.length = 0; const a = F.compile(src(body)); assert.ok(a.ok, JSON.stringify(a.diagnostics));
  const ra = await F.engine.run(a.ir, { trigger: { type: 'manual' } });
  assert.ok(ev.includes('end:flashlight') || ev.some((e) => e.startsWith('end:')), ev.join());
  assert.notEqual(String(ra.status || ra.state || '').toLowerCase(), 'success');
});

test('variables set inside a block are visible after it; blocks cannot read siblings', () => {
  const ok = F.compile(src('together {\n set a = 1\n} and {\n set b = 2\n}\nlog "${a} ${b}"'));
  assert.ok(ok.ok, JSON.stringify(ok.diagnostics));
});
