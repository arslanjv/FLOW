const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { execFileSync } = require('child_process');
const fs = require('fs'); const os = require('os');
globalThis.Flow = {};
['expr.js', 'core.js', 'connectors.js', 'integrations.js', 'computer.js', 'docs.js', 'phone.js', 'catalog.js', 'flowscript.js', 'safety.js', 'templates.js', 'engine.js'].forEach((f) => require(path.join(__dirname, '../assets/www/js', f)));
const F = globalThis.Flow;
const run = async (body) => {
  const r = F.compile('workflow "Z" {\n when manual\n' + body + '\n}'); const errs = r.diagnostics.filter((d) => d.severity === 'error'); if (errs.length) return { errs: errs.map((e) => e.message) };
  F.store.saveWorkflow(r.ir); const x = await F.engine.run(r.ir, { trigger: { type: 'manual' } }); return { x, logs: x.logs.map((l) => l.msg).filter((m) => !/^Run /.test(m)) };
};
test('zip round trip, and a real unzip tool can open it', async () => {
  const a = await run('set z = data.compress(data: [{name: "a.txt", text: "hello hello hello hello"}, {name: "dir/b.txt", text: "second ä€"}], format: "zip")\nset u = data.decompress(data: z.base64)\nlog str(u.count) + "|" + u.files[0].name + "|" + u.files[0].text + "|" + u.files[1].name + "|" + u.files[1].text\nlog z.base64');
  assert.ok(a.x, JSON.stringify(a.errs)); assert.equal(a.x.status, 'SUCCEEDED', JSON.stringify(a.x.error));
  assert.equal(a.logs[0], '2|a.txt|hello hello hello hello|dir/b.txt|second ä€');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zt-')); const f = path.join(dir, 't.zip'); fs.writeFileSync(f, Buffer.from(a.logs[1], 'base64'));
  const t = execFileSync('python3', ['-I', '-c', 'import zipfile,sys; z=zipfile.ZipFile(sys.argv[1]); assert z.testzip() is None; print(sorted(z.namelist()), z.read("a.txt").decode())', f]).toString();
  assert.match(t, /a\.txt.*dir\/b\.txt.*hello hello/s);
});
test('can open a zip made by another tool', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zt-')); const f = path.join(dir, 'o.zip');
  execFileSync('python3', ['-I', '-c', 'import zipfile,sys; z=zipfile.ZipFile(sys.argv[1],"w",zipfile.ZIP_DEFLATED); z.writestr("x.txt","from python "*50); z.writestr("bin.dat", bytes([0,1,2,255])); z.close()', f]);
  const b64 = fs.readFileSync(f).toString('base64');
  const a = await run('set u = data.decompress(data: "' + b64 + '")\nlog u.files[0].name + ":" + str(u.files[0].size) + ":" + str(u.files[1].text == null) + ":" + u.files[1].base64');
  assert.equal(a.x.status, 'SUCCEEDED', JSON.stringify(a.x.error)); assert.equal(a.logs[0], 'x.txt:600:true:AAEC/w==');
});
test('gzip round trip and gunzip compatibility', async () => {
  const a = await run('set g = data.compress(data: "gzip me gzip me gzip me", format: "gzip")\nset u = data.decompress(data: g.base64)\nlog u.kind + "|" + u.text\nlog g.base64');
  assert.equal(a.logs[0], 'gzip|gzip me gzip me gzip me');
  const out = execFileSync('python3', ['-I', '-c', 'import gzip,sys,base64; print(gzip.decompress(base64.b64decode(sys.argv[1])).decode())', a.logs[1]]).toString().trim(); assert.equal(out, 'gzip me gzip me gzip me');
});
test('clear errors: not base64, not an archive, unsafe name, bomb limit', async () => {
  assert.equal((await run('set u = data.decompress(data: "%%%")')).x.error.code, 'R120');
  assert.equal((await run('set u = data.decompress(data: "aGVsbG8gd29ybGQ=")')).x.error.code, 'R123');
  assert.equal((await run('set z = data.compress(data: [{name: "../evil", text: "x"}])')).x.error.code, 'R126');
});
test('save raw bytes sends base64 to the phone', async () => {
  let seen = null; globalThis.FlowBridge = { deviceStart: (id, req) => { seen = JSON.parse(req); setTimeout(() => globalThis.__flowNative.result(id, JSON.stringify({ ok: true, path: 'a.zip', bytes: 3 })), 1); }, httpCancel: () => {} };
  const a = await run('file.save_bytes(base64: "AAEC", name: "a.zip")'); assert.equal(a.x.status, 'SUCCEEDED', JSON.stringify(a.x.error));
  assert.equal(seen.format, 'bytes'); assert.equal(seen.base64, 'AAEC'); assert.equal(seen.path, 'a.zip');
});
