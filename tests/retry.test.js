const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
globalThis.Flow = {};
['expr.js', 'core.js', 'connectors.js', 'integrations.js', 'computer.js', 'docs.js', 'phone.js', 'catalog.js', 'flowscript.js', 'safety.js', 'engine.js'].forEach((f) => require(path.join(__dirname, '../assets/www/js', f)));
const F = globalThis.Flow;
const st = { calls: 0, handler: null };
globalThis.FlowBridge = {
  httpStart: (id, req) => { st.calls++; const n = st.calls; setTimeout(() => globalThis.__flowNative.result(id, JSON.stringify(Object.assign({ ok: true }, st.handler(n)))), 2); },
  httpCancel: () => {},
};
const ok = { status: 200, headers: { 'content-type': 'application/json' }, body: '{"a":1}' };
const bad = { ok: false, code: 'N002', message: 'no connection' };
const run = async (body, h) => {
  st.calls = 0; st.handler = h;
  const r = F.compile('workflow "R" {\n when manual\n' + body + '\n}');
  const errs = r.diagnostics.filter((d) => d.severity === 'error'); if (errs.length) return { errs: errs.map((e) => e.message) };
  F.store.saveWorkflow(r.ir);
  const x = await F.engine.run(r.ir, { trigger: { type: 'manual' } });
  return { x, logs: x.logs.map((l) => l.msg), r };
};
test('succeeds on a later try', async () => {
  const a = await run('set r = http.get("https://x.example/a", retryTimes: 2, retryWait: 0)\nlog "done"', (n) => (n < 3 ? bad : ok));
  assert.equal(a.x.status, 'SUCCEEDED', JSON.stringify(a.errs || a.x.error)); assert.equal(st.calls, 3);
  assert.equal(a.logs.filter((m) => /Trying again/.test(m)).length, 2);
});
test('runs out of tries and fails', async () => {
  const a = await run('set r = http.get("https://x.example/a", retryTimes: 1, retryWait: 0)\nlog "done"', () => bad);
  assert.equal(a.x.status, 'FAILED'); assert.equal(st.calls, 2); assert.ok(!a.logs.includes('done'));
});
test('ifFails continue keeps going and saves the error', async () => {
  const a = await run('set r = http.get("https://x.example/a", ifFails: "continue")\nlog "after " + str(r.failed)', () => bad);
  assert.equal(a.x.status, 'SUCCEEDED', JSON.stringify(a.errs || a.x.error)); assert.ok(a.logs.includes('after true'), a.logs.join('|'));
});
test('no setting = old behaviour', async () => {
  const a = await run('set r = http.get("https://x.example/a")', () => bad);
  assert.equal(a.x.status, 'FAILED'); assert.equal(st.calls, 1);
});
test('round trip compile/decompile keeps the options', () => {
  const r = F.compile('workflow "R" {\n when manual\n set r = http.get("https://x.example/a", retryTimes: 2, retryWait: 1, ifFails: "continue")\n}');
  assert.ok(r.ok, JSON.stringify(r.diagnostics));
  const s = F.decompile(r.ir).source;
  assert.match(s, /retryTimes: 2/); assert.match(s, /retryWait: 1/); assert.match(s, /ifFails: "continue"/);
});
test('options are offered on action steps but not on logic steps', () => {
  assert.ok(F.MANIFESTS['http.request'].fields.some((f) => f.k === 'retryTimes'));
  assert.ok(!F.MANIFESTS['logic.if'].fields.some((f) => f.k === 'retryTimes'));
});
