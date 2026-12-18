const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
globalThis.Flow = {};
['expr.js', 'core.js', 'connectors.js', 'integrations.js', 'computer.js', 'docs.js', 'phone.js', 'catalog.js', 'flowscript.js', 'safety.js', 'engine.js', 'templates.js'].forEach((f) => require(path.join(__dirname, '../assets/www/js', f)));
const F = globalThis.Flow;
const out = async (body, expr = 'r') => {
  const src = 'workflow "D" {\n when manual\n' + body + '\n set final = json.stringify(' + expr + ')\n log final\n}';
  const r = F.compile(src); const errs = r.diagnostics.filter((d) => d.severity === 'error'); if (errs.length) return { errs: errs.map((e) => e.message) };
  F.store.saveWorkflow(r.ir); const x = await F.engine.run(r.ir, { trigger: { type: 'manual' } });
  if (x.status !== 'SUCCEEDED') return { failed: String(x.error && (x.error.message || x.error)) };
  return JSON.parse(x.logs.map((l) => l.msg).filter((m) => m.startsWith('[') || m.startsWith('{') || m === 'null').pop());
};
const A = 'set a = [{ id: 1, n: "ann" }, { id: 2, n: "bob" }, { id: 3, n: "cy" }]\n';
const B = 'set b = [{ uid: 2, city: "Lahore" }, { uid: 3, city: "Karachi" }, { uid: 4, city: "Multan" }, { uid: 3, city: "Quetta" }]\n';

test('merge: append, position, pairs', async () => {
  assert.deepEqual(await out(A + 'set r = data.merge(list: a, other: [{ id: 9 }], mode: "append")'), [{ id: 1, n: 'ann' }, { id: 2, n: 'bob' }, { id: 3, n: 'cy' }, { id: 9 }]);
  assert.deepEqual(await out('set r = data.merge(list: [{ a: 1 }, { a: 2 }, { a: 3 }], other: [{ b: 1 }, { b: 2 }], mode: "position")'), [{ a: 1, b: 1 }, { a: 2, b: 2 }, { a: 3 }]);
  assert.deepEqual(await out('set r = data.merge(list: [{ a: 1 }, { a: 2 }, { a: 3 }], other: [{ b: 1 }], mode: "position", extra: "drop")'), [{ a: 1, b: 1 }]);
  assert.deepEqual(await out('set r = data.merge(list: [{ a: 1 }, { a: 2 }], other: [{ b: "x" }, { b: "y" }], mode: "pairs")'), [{ a: 1, b: 'x' }, { a: 1, b: 'y' }, { a: 2, b: 'x' }, { a: 2, b: 'y' }]);
});
test('merge by key: inner, left, outer, duplicates, clashes, different key names', async () => {
  const inner = await out(A + B + 'set r = data.merge(list: a, other: b, mode: "key", keyA: "id", keyB: "uid")');
  assert.deepEqual(inner, [{ id: 2, n: 'bob', uid: 2, city: 'Lahore' }, { id: 3, n: 'cy', uid: 3, city: 'Karachi' }, { id: 3, n: 'cy', uid: 3, city: 'Quetta' }]);
  const left = await out(A + B + 'set r = data.merge(list: a, other: b, mode: "key", keyA: "id", keyB: "uid", keep: "first")');
  assert.equal(left.length, 4); assert.deepEqual(left[0], { id: 1, n: 'ann' });
  const all = await out(A + B + 'set r = data.merge(list: a, other: b, mode: "key", keyA: "id", keyB: "uid", keep: "all")');
  assert.equal(all.length, 5); assert.deepEqual(all[4], { uid: 4, city: 'Multan' });
  const clash = await out('set r = data.merge(list: [{ id: 1, v: "A" }], other: [{ id: 1, v: "B" }], mode: "key", keyA: "id")'); assert.equal(clash[0].v, 'B');
  const pref = await out('set r = data.merge(list: [{ id: 1, v: "A" }], other: [{ id: 1, v: "B" }], mode: "key", keyA: "id", prefer: "first")'); assert.equal(pref[0].v, 'A');
  assert.deepEqual(await out('set r = data.merge(list: [{ p: { id: 1 }, n: "x" }], other: [{ id: 1, z: 2 }], mode: "key", keyA: "p.id", keyB: "id")'), [{ p: { id: 1 }, n: 'x', id: 1, z: 2 }]);
  assert.deepEqual(await out('set r = data.merge(list: [{ id: "1" }], other: [{ id: 1 }], mode: "key", keyA: "id")'), [], 'text "1" is not number 1');
});
test('merge errors: not a list, missing key, too many pairs', async () => {
  assert.match((await out('set r = data.merge(list: 5, other: [], mode: "append")')).failed, /needs a list/);
  assert.ok((await out('set r = data.merge(list: [], other: [], mode: "key")')).failed || (await out('set r = data.merge(list: [], other: [], mode: "key")')).errs);
  assert.match((await out('set r = data.merge(list: range(200), other: range(200), mode: "pairs")')).failed, /limit is 20000/);
});
test('split out: plain, nested path, keep other fields, scalar entries, missing field', async () => {
  const orders = 'set o = [{ id: 1, items: [{ sku: "a" }, { sku: "b" }] }, { id: 2, items: [{ sku: "c" }] }]\n';
  assert.deepEqual(await out(orders + 'set r = data.split_out(list: o, field: "items")'), [{ sku: 'a' }, { sku: 'b' }, { sku: 'c' }]);
  assert.deepEqual(await out(orders + 'set r = data.split_out(list: o, field: "items", include: "yes")'), [{ id: 1, sku: 'a' }, { id: 1, sku: 'b' }, { id: 2, sku: 'c' }]);
  assert.deepEqual(await out('set r = data.split_out(list: [{ id: 1, tags: ["x", "y"] }], field: "tags", include: "yes", name: "tag")'), [{ id: 1, tag: 'x' }, { id: 1, tag: 'y' }]);
  assert.deepEqual(await out('set r = data.split_out(list: [{ id: 1, tags: ["x", "y"] }], field: "tags", include: "yes")'), [{ id: 1, tags: 'x' }, { id: 1, tags: 'y' }]);
  assert.deepEqual(await out('set r = data.split_out(list: [{ d: { l: [1, 2] } }], field: "d.l")'), [1, 2]);
  assert.deepEqual(await out('set r = data.split_out(list: [{ t: "single" }], field: "t")'), ['single'], 'a non-list value becomes one item');
  assert.deepEqual(await out('set r = data.split_out(list: [{ t: [] }], field: "t")'), []);
  assert.match((await out('set r = data.split_out(list: [{ a: 1 }], field: "zzz")')).failed, /no field "zzz"/);
});
test('rename: record, list, swaps, untouched fields, errors', async () => {
  assert.deepEqual(await out('set r = data.rename(list: { first_name: "Ann", age: 3 }, map: { first_name: "firstName" })'), { firstName: 'Ann', age: 3 });
  assert.deepEqual(await out('set r = data.rename(list: [{ a: 1, b: 2 }, { a: 3 }, 7], map: { a: "x" })'), [{ x: 1, b: 2 }, { x: 3 }, 7]);
  assert.deepEqual(await out('set r = data.rename(list: { a: 1, b: 2 }, map: { a: "b", b: "a" })'), { b: 1, a: 2 }, 'swap works');
  assert.match((await out('set r = data.rename(list: 5, map: { a: "b" })')).failed, /record or a list/);
  assert.match((await out('set r = data.rename(list: {a: 1}, map: [1])')).failed, /record such as/);
  assert.match((await out('set r = data.rename(list: {a: 1}, map: { a: 5 })')).failed, /must be text/);
});
test('field visibility with a list of allowed values; round trip; MCP discovery', () => {
  const m = F.MANIFESTS['data.merge']; const vis = (cfg) => m.fields.filter((f) => !f.when || F.whenOk(m, cfg, f)).map((f) => f.k);
  assert.ok(!vis({ mode: 'append' }).includes('prefer')); assert.ok(vis({ mode: 'pairs' }).includes('prefer')); assert.ok(vis({ mode: 'key' }).includes('keyA') && vis({ mode: 'key' }).includes('keep'));
  assert.ok(!vis({ mode: 'position' }).includes('keyA') && vis({ mode: 'position' }).includes('extra'));
  for (const src of ['set r = data.merge(list: [], other: [], mode: "key", keyA: "id", keep: "all")', 'set r = data.split_out(list: [], field: "x", include: "yes")', 'set r = data.rename(list: [], map: { a: "b" })']) {
    const r1 = F.compile('workflow "T" {\n when manual\n ' + src + '\n}'); assert.deepEqual(r1.diagnostics.filter((d) => d.severity === 'error'), [], src);
    const t = F.decompile(r1.ir).source; const r2 = F.compile(t); assert.deepEqual(r2.diagnostics.filter((d) => d.severity === 'error'), []); assert.equal(F.decompile(r2.ir).source, t);
  }
});
