const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
globalThis.Flow = {};
['expr.js', 'core.js', 'curl.js'].forEach((f) => require(path.join(__dirname, '../assets/www/js', f)));
const F = globalThis.Flow;
test('json post with header and bearer token', () => {
  const r = F.curlImport(`curl -X POST 'https://api.x.io/v1/items?a=1' \\\n  -H 'Content-Type: application/json' \\\n  -H "Authorization: Bearer abc123" \\\n  -d '{"name":"Ali","n":[1,2]}'`);
  assert.equal(r.config.method, 'POST'); assert.equal(r.config.url, 'https://api.x.io/v1/items?a=1');
  assert.deepEqual(r.config.body, { name: 'Ali', n: [1, 2] }); assert.equal(r.config.auth, 'bearer'); assert.equal(r.config.token, 'abc123');
  assert.deepEqual(r.config.headers, { 'Content-Type': 'application/json' }); assert.ok(r.warnings.some((w) => /plain text/.test(w)));
});
test('data implies POST, -G moves data to the query, -u is basic auth', () => {
  assert.equal(F.curlImport('curl example.com -d a=1 -d b=2').config.method, 'POST');
  assert.equal(F.curlImport('curl example.com -d a=1 -d b=2').config.body, 'a=1&b=2');
  assert.equal(F.curlImport('curl -G https://e.com/s --data-urlencode "q=a b"').config.url, 'https://e.com/s?q=a%20b');
  const b = F.curlImport('curl -u me:pw https://e.com/x'); assert.equal(b.config.auth, 'basic'); assert.equal(b.config.user, 'me'); assert.equal(b.config.password, 'pw');
});
test('odd flags warn, errors are plain', () => {
  const r = F.curlImport('curl -k -L -s --compressed -F file=@a.txt https://e.com'); assert.ok(r.warnings.length >= 2);
  assert.throws(() => F.curlImport("curl 'https://e.com"), /quote/); assert.throws(() => F.curlImport('curl -s'), /No address/);
});
