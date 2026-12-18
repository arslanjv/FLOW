const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
globalThis.Flow = {};
['expr.js', 'core.js', 'connectors.js', 'integrations.js', 'computer.js', 'docs.js', 'phone.js', 'catalog.js', 'flowscript.js', 'safety.js', 'engine.js'].forEach((f) => require(path.join(__dirname, '../assets/www/js', f)));
const F = globalThis.Flow;
const run = async (body) => {
  const r = F.compile('workflow "C" {\n when manual\n set a = [{id: 1, p: 5, s: 1}, {id: 2, p: 7, s: 1}, {id: 4, p: 1, s: 1}]\n set b = [{id: 1, p: 6, s: 1}, {id: 2, p: 7, s: 1}, {id: 3, p: 9, s: 1}]\n' + body + '\n}');
  const errs = r.diagnostics.filter((d) => d.severity === 'error'); if (errs.length) return { errs: errs.map((e) => e.message) };
  F.store.saveWorkflow(r.ir); const x = await F.engine.run(r.ir, { trigger: { type: 'manual' } });
  return { x, logs: x.logs.map((l) => l.msg) };
};
test('added, removed, changed, same', async () => {
  const a = await run('set d = data.compare(list: a, other: b, key: "id")\nlog json.stringify([d.added, d.removed, d.changed[0].key, d.changed[0].fields, d.same])');
  assert.ok(a.x, JSON.stringify(a.errs)); assert.equal(a.x.status, 'SUCCEEDED', JSON.stringify(a.x.error));
  assert.ok(a.logs.includes('[[{"id":3,"p":9,"s":1}],[{"id":4,"p":1,"s":1}],1,["p"],[{"id":2,"p":7,"s":1}]]'), a.logs.join('|'));
});
test('only the chosen fields count as a change', async () => {
  const a = await run('set d = data.compare(list: a, other: b, key: "id", fields: "s")\nlog str(len(d.changed)) + "/" + str(len(d.same))');
  assert.ok(a.logs.includes('0/2'), a.logs.join('|'));
});
test('duplicate or missing key gives a clear error', async () => {
  const a = await run('set d = data.compare(list: a, other: b, key: "nope")');
  assert.equal(a.x.status, 'FAILED'); assert.equal(a.x.error.code, 'R104');
  const b = await run('set d = data.compare(list: [{id: 1}, {id: 1}], other: b, key: "id")');
  assert.equal(b.x.error.code, 'R105');
});
