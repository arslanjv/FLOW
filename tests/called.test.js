const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
globalThis.Flow = {};
['expr.js', 'core.js', 'connectors.js', 'integrations.js', 'computer.js', 'docs.js', 'phone.js', 'catalog.js', 'flowscript.js', 'safety.js', 'engine.js', 'runtime.js'].forEach((f) => require(path.join(__dirname, '../assets/www/js', f)));
const F = globalThis.Flow;
const mk = (src) => { const r = F.compile(src); assert.ok(r.ok, JSON.stringify(r.diagnostics)); F.store.saveWorkflow(r.ir); return r.ir; };
test('called trigger: inputs are checked, result comes back, source round-trips', async () => {
  const child = mk('workflow "Greeter" {\n when flow.called(inputs: "name, times")\n set result = "Hi " + trigger.input.name + " x" + str(trigger.input.times)\n}');
  assert.match(F.decompile(child).source, /when flow\.called\(inputs: "name, times"\)/);
  const ok = mk('workflow "P1" {\n when manual\n set r = flow.run(name: "Greeter", input: { name: "Ali", times: 2 })\n log "GOT " + r\n}');
  const x = await F.engine.run(ok, { trigger: { type: 'manual' } }); assert.equal(x.status, 'SUCCEEDED'); assert.ok(JSON.stringify(x).includes('GOT Hi Ali x2'), 'caller did not get the result');
  const bad = mk('workflow "P2" {\n when manual\n set r = flow.run(name: "Greeter", input: { name: "Ali" })\n}');
  const y = await F.engine.run(bad, { trigger: { type: 'manual' } }); assert.equal(y.status, 'FAILED'); assert.match(y.error.message, /needs the input "times"/);
  assert.equal(F.runtime.coverage(child).level, 'manual');
});
