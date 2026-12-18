const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
globalThis.Flow = {};
['expr.js', 'core.js', 'connectors.js', 'integrations.js', 'computer.js', 'docs.js', 'phone.js', 'catalog.js', 'flowscript.js', 'safety.js', 'engine.js'].forEach((f) => require(path.join(__dirname, '../assets/www/js', f)));
const F = globalThis.Flow;
const go = async (name, body) => {
  const r = F.compile('workflow "' + name + '" {\n when manual\n' + body + '\n}');
  const errs = r.diagnostics.filter((d) => d.severity === 'error'); assert.equal(errs.length, 0, JSON.stringify(errs.map((e) => e.message)));
  F.store.saveWorkflow(r.ir); const x = await F.engine.run(r.ir, { trigger: { type: 'manual' } });
  return x.logs.map((l) => l.msg);
};
test('shared scope is visible to another workflow, own scope is not', async () => {
  await go('A', 'remember("who", "me", scope: "shared")\nremember("mine", 1)');
  const l = await go('B', 'set a = recall("who", scope: "shared")\nset b = recall("mine")\nlog "OUT " + str(a) + "|" + str(b)');
  assert.ok(l.includes('OUT me|null') || l.some((m) => m.includes('OUT me|')), l.join('|'));
  assert.ok(!l.some((m) => m.includes('OUT me|1')), l.join('|'));
});
test('forget removes a value', async () => {
  const l = await go('C', 'remember("k", 5)\nforget("k")\nset v = recall("k", fallback: "gone")\nlog "OUT " + str(v)');
  assert.ok(l.includes('OUT gone'), l.join('|'));
});
