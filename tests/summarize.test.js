const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
globalThis.Flow = {};
['expr.js', 'core.js', 'connectors.js', 'integrations.js', 'computer.js', 'docs.js', 'phone.js', 'catalog.js', 'flowscript.js', 'safety.js', 'engine.js'].forEach((f) => require(path.join(__dirname, '../assets/www/js', f)));
const F = globalThis.Flow;
const run = async (body) => {
  const r = F.compile('workflow "S" {\n when manual\n set rows = [{city: "A", n: 1}, {city: "B", n: 5}, {city: "A", n: 3}]\n' + body + '\n}');
  const errs = r.diagnostics.filter((d) => d.severity === 'error'); if (errs.length) return { errs: errs.map((e) => e.message) };
  F.store.saveWorkflow(r.ir); const x = await F.engine.run(r.ir, { trigger: { type: 'manual' } });
  return { x, logs: x.logs.map((l) => l.msg), r };
};
test('compile shows how the step is written', () => {
  const r = F.compile('workflow "S" {\n when manual\n set rows = [1]\n}'); assert.ok(r.ok);
  const f = F.MANIFESTS['data.aggregate'].fields.map((x) => x.k); assert.ok(f.includes('groupBy'));
});
test('sum by group, and all new operations', async () => {
  const a = await run('set g = data.aggregate(list: rows, op: "sum", value: item.n, groupBy: item.city)\nlog json.stringify(g)');
  assert.ok(a.x, JSON.stringify(a.errs));
  assert.ok(a.logs.includes('[{"group":"A","value":4},{"group":"B","value":5}]'), a.logs.join('|'));
  const b = await run('set d = data.aggregate(list: rows, op: "distinct", value: item.city)\nlog str(d)');
  assert.ok(b.logs.includes('2'), b.logs.join('|'));
  const c = await run('set d = data.aggregate(list: rows, op: "last", value: item.n)\nlog str(d)');
  assert.ok(c.logs.includes('3'), c.logs.join('|'));
  const d = await run('set g = data.aggregate(list: rows, op: "collect", value: item.n, groupBy: item.city)\nlog json.stringify(g)');
  assert.ok(d.logs.includes('[{"group":"A","value":[1,3]},{"group":"B","value":[5]}]'), d.logs.join('|'));
});
test('no group by = old behaviour', async () => {
  const a = await run('set s = data.aggregate(list: rows, op: "sum", value: item.n)\nlog str(s)');
  assert.ok(a.logs.includes('9'), a.logs.join('|'));
});
