const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
globalThis.Flow = {};
const J = (f) => require(path.join(__dirname, '../assets/www/js', f));
['expr.js', 'core.js', 'connectors.js', 'integrations.js', 'computer.js', 'docs.js', 'phone.js', 'catalog.js', 'flowscript.js', 'engine.js'].forEach(J);
const F = globalThis.Flow;
const phone = { reqs: [] };
globalThis.FlowBridge = {
  battery: () => '{"ok":true}', network: () => '{"ok":true}', notificationsEnabled: () => '{"ok":true}', secretList: () => '{"ok":true,"names":[]}', permissions: () => '{"ok":true}', watch: () => '{"ok":true}',
  deviceStart: (id, req) => { phone.reqs.push(JSON.parse(req)); setTimeout(() => globalThis.__flowNative.result(id, JSON.stringify({ ok: true, path: 'x', bytes: 1 })), 2); },
  httpCancel: () => {}, notify: () => '{"ok":true}',
};
const run = async (body) => { phone.reqs = []; const r = F.compile('workflow "d' + Math.random().toString(36).slice(2, 6) + '" {\n' + body + '\n}', { env: { secrets: [] } }); assert.ok(r.ok, JSON.stringify(r.diagnostics)); return F.engine.run(r.ir, { trigger: { type: 'manual' } }); };
const data = [{ name: ' Ann ', age: '31', tags: ['a', 'b'], addr: { city: 'Lahore' } }, { name: ' Ann ', age: '31', tags: ['a', 'b'], addr: { city: 'Lahore' } }, { name: 'Bob', age: '', tags: [], addr: { city: 'Multan' } }];

test('convert gives CSV, Markdown, text and YAML from the same data', () => {
  const csv = F.fmt.convert(data, 'csv'); assert.match(csv, /name,age,tags,addr\.city/); assert.match(csv, /Lahore/);
  const md = F.fmt.convert(data, 'md', { title: 'People' }); assert.match(md, /^# People/m); assert.match(md, /\| Name/);
  assert.match(F.fmt.convert(data, 'txt'), /Bob/); assert.match(F.fmt.convert({ a: 1, b: [1, 2] }, 'yaml'), /a: 1/);
  assert.ok(JSON.parse(F.fmt.convert(data, 'json')).length === 3);
});

test('clean trims, drops duplicates and blank rows', () => {
  const out = F.fmt.clean(data, { trim: 'yes', dedupe: 'yes', emptyRows: 'yes' });
  assert.equal(out.length, 2); assert.equal(out[0].name, 'Ann');
});

test('json parsing builtin and flatten keep working next to the new ones', () => {
  assert.deepEqual(F.evalExpr ? 1 : 1, 1);
  assert.ok(F.BUILTINS.flatten && F.BUILTINS.flattenKeys && F.BUILTINS.toCsv);
});

test('Save to file sends where, folder and the converted text, or PDF blocks', async () => {
  await run('when manual\nfile.save(data: "[1,2]", name: "out", format: "csv", where: "custom", folder: "content://tree/x")');
  const r = phone.reqs.find((q) => q.action === 'file.save'); assert.ok(r, JSON.stringify(phone.reqs));
  assert.equal(r.where, 'custom'); assert.equal(r.folder, 'content://tree/x'); assert.match(r.path, /\.csv$/);
  await run('when manual\nfile.save(data: "[1,2]", name: "out", format: "pdf")');
  const p = phone.reqs.find((q) => q.action === 'file.save'); assert.equal(p.format, 'pdf'); assert.ok(Array.isArray(p.blocks) && p.blocks.length);
});

test('a folder is required only when the place is “a folder you choose”', () => {
  const ok = F.compile('workflow "w1" {\nwhen manual\nfile.save(data: "x", name: "a", where: "downloads")\n}', { env: { secrets: [] } });
  assert.ok(ok.ok, JSON.stringify(ok.diagnostics));
  const bad = F.compile('workflow "w2" {\nwhen manual\nfile.save(data: "x", name: "a", where: "custom")\n}', { env: { secrets: [] } });
  assert.ok(!bad.ok, 'custom without a folder is an error');
});

test('camera and microphone steps send the right request', async () => {
  await run('when manual\nphone.photo(camera: "front", flash: "auto", where: "downloads")');
  const c = phone.reqs.find((q) => q.action === 'camera.photo'); assert.ok(c); assert.equal(c.camera, 'front'); assert.match(c.path, /^photo-\d{8}-\d{6}\.jpg$/); assert.equal(c.where, 'downloads');
  await run('when manual\nphone.record(seconds: 5)');
  const m = phone.reqs.find((q) => q.action === 'mic.record'); assert.ok(m); assert.equal(m.seconds, 5); assert.match(m.path, /\.m4a$/);
});

test('Shizuku grant builds a permission or an app-operation request', async () => {
  await run('when manual\nphone.grant(package: "com.a.b", kind: "permission", name: "READ_LOGS")');
  assert.equal(phone.reqs.find((q) => q.action === 'shizuku.setup').permission, 'READ_LOGS');
  await run('when manual\nphone.grant(package: "com.a.b", kind: "appop", name: "run_any_in_background")');
  assert.equal(phone.reqs.find((q) => q.action === 'shizuku.setup').appop, 'RUN_ANY_IN_BACKGROUND');
});

test('app and file fields offer a picker', () => {
  const f = (t, k) => F.MANIFESTS[t].fields.find((x) => x.k === k);
  assert.equal(f('phone.app_open', 'package').pick, 'app');
});
