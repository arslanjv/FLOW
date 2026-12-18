const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
globalThis.Flow = {};
['expr.js', 'core.js', 'connectors.js', 'integrations.js', 'computer.js', 'docs.js', 'phone.js', 'catalog.js', 'flowscript.js', 'safety.js', 'engine.js'].forEach((f) => require(path.join(__dirname, '../assets/www/js', f)));
const F = globalThis.Flow;
test('one step runs with test data and the next steps do not run', async () => {
  const r = F.compile('workflow "T" {\n when manual\n set rows = [1]\n set s = data.aggregate(list: rows, op: "sum", value: item)\n log "AFTER"\n}');
  assert.ok(r.ok); F.store.saveWorkflow(r.ir);
  const agg = r.ir.nodes.find((n) => n.type === 'data.aggregate');
  const x = await F.engine.testStep(r.ir, agg.id, { rows: [2, 3, 5] });
  assert.equal(x.status, 'SUCCEEDED'); assert.equal(x.nodes[agg.id].output, 10);
  assert.ok(!x.logs.some((l) => l.msg === 'AFTER'));
  const bad = await F.engine.testStep(r.ir, 'nope', {}); assert.equal(bad.status, 'FAILED');
});
