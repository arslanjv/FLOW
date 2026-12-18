const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
globalThis.Flow = {};
['expr.js', 'core.js', 'connectors.js', 'integrations.js', 'computer.js', 'docs.js', 'phone.js', 'catalog.js', 'flowscript.js', 'safety.js', 'engine.js'].forEach((f) => require(path.join(__dirname, '../assets/www/js', f)));
const F = globalThis.Flow;
const st = { calls: [], handler: null };
globalThis.FlowBridge = {
  httpStart: (id, req) => { const r = JSON.parse(req); st.calls.push(r); const n = st.calls.length; setTimeout(() => globalThis.__flowNative.result(id, JSON.stringify(Object.assign({ ok: true, status: 200, headers: { 'content-type': 'application/json' } }, st.handler(r, n)))), 2); },
  httpCancel: () => {},
};
const J = (o, status) => ({ status: status || 200, body: JSON.stringify(o) });
const run = async (body, h) => {
  st.calls = []; st.handler = h;
  const r = F.compile('workflow "H" {\n when manual\n' + body + '\n}');
  const errs = r.diagnostics.filter((d) => d.severity === 'error'); if (errs.length) return { errs: errs.map((e) => e.message) };
  F.store.saveWorkflow(r.ir);
  const x = await F.engine.run(r.ir, { trigger: { type: 'manual' } });
  return { x, logs: x.logs.map((l) => l.msg) };
};
test('query parameters are encoded and appended', async () => {
  const a = await run('set r = http.get("https://x.example/a?z=1", query: { q: "a b&c", n: 2 })', () => J({}));
  assert.equal(a.x.status, 'SUCCEEDED', JSON.stringify(a.errs || a.x.error));
  assert.equal(st.calls[0].url, 'https://x.example/a?z=1&q=a%20b%26c&n=2');
});
test('bearer and basic sign-in', async () => {
  await run('set r = http.get("https://x.example/a", auth: "bearer", token: "T0K")', () => J({}));
  assert.equal(st.calls[0].headers.Authorization, 'Bearer T0K');
  await run('set r = http.get("https://x.example/a", auth: "basic", user: "ann", password: "pw")', () => J({}));
  assert.equal(st.calls[0].headers.Authorization, 'Basic ' + Buffer.from('ann:pw').toString('base64'));
  const e = await run('set r = http.get("https://x.example/a", auth: "bearer")', () => J({}));
  assert.equal(e.x.status, 'FAILED'); assert.equal(e.x.error.code, 'R262');
});
test('failOnError', async () => {
  const a = await run('set r = http.get("https://x.example/a", failOnError: "yes")', () => J({ e: 1 }, 404));
  assert.equal(a.x.status, 'FAILED'); assert.match(a.x.error.message, /404/);
  const b = await run('set r = http.get("https://x.example/a")\nlog "s " + str(r.status)', () => J({ e: 1 }, 404));
  assert.equal(b.x.status, 'SUCCEEDED'); assert.ok(b.logs.includes('s 404'));
});
test('paginate by next link joins lists', async () => {
  const a = await run('set r = http.get("https://x.example/p1", paginate: "nextUrl", nextPath: "links.next", itemsPath: "items")\nlog "n " + str(len(r.json)) + " pages " + str(r.pages)', (r, n) =>
    n === 1 ? J({ items: [1, 2], links: { next: 'https://x.example/p2' } }) : n === 2 ? J({ items: [3], links: { next: null } }) : J({ items: [99] }));
  assert.equal(a.x.status, 'SUCCEEDED', JSON.stringify(a.errs || a.x.error)); assert.ok(a.logs.includes('n 3 pages 2'), a.logs.join('|')); assert.equal(st.calls.length, 2);
});
test('paginate by page number stops on empty page and respects maxPages', async () => {
  const a = await run('set r = http.get("https://x.example/l", paginate: "page", itemsPath: "d")\nlog "n " + str(len(r.json)) + " pages " + str(r.pages)', (r, n) => (n <= 2 ? J({ d: [n] }) : J({ d: [] })));
  assert.ok(a.logs.includes('n 2 pages 2'), a.logs.join('|')); assert.match(st.calls[1].url, /page=2$/);
  const b = await run('set r = http.get("https://x.example/l", paginate: "page", itemsPath: "d", maxPages: 3)', (r, n) => J({ d: [n] }));
  assert.equal(st.calls.length, 3);
});
test('round trip keeps new options and omits defaults', () => {
  const r = F.compile('workflow "H" {\n when manual\n set r = http.get("https://x.example/a", query: { a: 1 }, auth: "bearer", token: "t", paginate: "nextUrl", nextPath: "next", failOnError: "yes")\n}');
  assert.ok(r.ok, JSON.stringify(r.diagnostics));
  const s = F.decompile(r.ir).source;
  for (const k of ['query:', 'auth: "bearer"', 'token: "t"', 'paginate: "nextUrl"', 'nextPath: "next"', 'failOnError: "yes"']) assert.ok(s.includes(k), k + '\n' + s);
});
