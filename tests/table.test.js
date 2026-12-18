const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
globalThis.Flow = {};
['expr.js', 'core.js', 'connectors.js', 'integrations.js', 'computer.js', 'docs.js', 'phone.js', 'catalog.js', 'flowscript.js', 'safety.js', 'engine.js'].forEach((f) => require(path.join(__dirname, '../assets/www/js', f)));
const F = globalThis.Flow;
const go = async (body) => { const r = F.compile('workflow "TB" {\n when manual\n' + body + '\n}'); assert.ok(r.ok, JSON.stringify(r.diagnostics)); F.store.saveWorkflow(r.ir); const x = await F.engine.run(r.ir, { trigger: { type: 'manual' } }); return x; };
const out = (x) => x.logs.map((l) => l.msg).filter((m) => m.startsWith('OUT '));
test('insert, find with where and sort, update, delete', async () => {
  const x = await go(`table.insert("t1", { name: "b", n: 2 })
table.insert("t1", { name: "a", n: 1 })
table.insert("t1", { name: "c", n: 3 })
set all = table.find("t1", sort: "-n")
log "OUT " + str(all.count) + " " + all.rows[0].name
set one = table.find("t1", where: { name: "a" })
log "OUT " + str(one.count) + " " + str(one.rows[0].n)
set u = table.update("t1", where: { name: "a" }, set: { n: 10 })
set two = table.find("t1", where: { n: 10 })
log "OUT " + str(u.changed) + " " + str(two.count)
set d = table.delete("t1", where: { name: "b" })
set left = table.find("t1")
log "OUT " + str(d.deleted) + " " + str(left.count)`);
  assert.equal(x.status, 'SUCCEEDED', JSON.stringify(x.error));
  assert.deepEqual(out(x), ['OUT 3 c', 'OUT 1 1', 'OUT 1 1', 'OUT 1 2']);
});
test('delete with an empty match is refused', async () => {
  const x = await go('table.insert("t2", { a: 1 })\ntable.delete("t2")');
  assert.equal(x.status, 'FAILED'); assert.match(x.error.message, /Nothing was matched/);
});
