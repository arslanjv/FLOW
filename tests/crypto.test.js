const test = require('node:test');
const assert = require('node:assert');
const nodeCrypto = require('crypto');
globalThis.Flow = {};
require('../assets/www/js/expr.js');
const F = globalThis.Flow;
const ev = (e) => F.evalSource(e, {});
const strs = ['', 'a', 'abc', 'The quick brown fox jumps over the lazy dog', 'x'.repeat(55), 'x'.repeat(56), 'x'.repeat(64), 'x'.repeat(111), 'x'.repeat(112), 'x'.repeat(128), 'x'.repeat(1000), 'héllo wörld ✓'];

test('md5 / sha1 / sha256 / sha512 match Node for edge lengths and unicode', () => {
  for (const s of strs) for (const a of ['md5', 'sha1', 'sha256', 'sha512']) {
    assert.equal(F.evalSource(a + '(t)', { t: s }), nodeCrypto.createHash(a).update(s, 'utf8').digest('hex'), a + ' of ' + JSON.stringify(s.slice(0, 20)) + ' len ' + s.length);
  }
});
test('hmac matches Node for all four algorithms, long keys included', () => {
  for (const a of ['md5', 'sha1', 'sha256', 'sha512']) for (const k of ['key', '', 'k'.repeat(200)]) {
    assert.equal(F.evalSource('hmac("' + a + '", k, "The quick brown fox")', { k }), nodeCrypto.createHmac(a, k).update('The quick brown fox').digest('hex'), a + ' key len ' + k.length);
  }
  assert.throws(() => ev('hmac("crc32", "k", "m")'), /md5, sha1, sha256 or sha512/);
});
test('randomHex and errors', () => {
  assert.match(ev('randomHex(16)'), /^[0-9a-f]{32}$/); assert.notEqual(ev('randomHex(8)'), ev('randomHex(8)'));
  assert.throws(() => ev('randomHex(0)'), /1 to 1024/);
});
test('totp: RFC 6238 test vectors (SHA1, 8 digits) and bad secret', () => {
  // RFC 6238 secret "12345678901234567890" = base32 GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ
  const sec = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
  const at = (t) => F.evalSource('totp(s, 8, 30)', { s: sec }, { now: t * 1000 });
  // evalSource has no clock hook: compare through the function with a fixed clock instead
  const real = Date.now; const vec = { 59: '94287082', 1111111109: '07081804', 1111111111: '14050471', 1234567890: '89005924', 2000000000: '69279037' };
  for (const [t, code] of Object.entries(vec)) { Date.now = () => Number(t) * 1000; try { assert.equal(ev('totp("' + sec + '", 8, 30)'), code, 'T=' + t); } finally { Date.now = real; } }
  Date.now = () => 59000; try { assert.equal(ev('totp("' + sec + '")'), '287082'); } finally { Date.now = real; }
  assert.throws(() => ev('totp("not base32!!")'), /base32/);
  assert.throws(() => ev('totp("JBSWY3DPEHPK3PXP", 2)'), /digits/);
});
test('compile: functions are known to the checker', () => {
  ['core.js', 'connectors.js', 'integrations.js', 'computer.js', 'docs.js', 'phone.js', 'catalog.js', 'flowscript.js', 'safety.js', 'engine.js'].forEach((f) => require('../assets/www/js/' + f));
  const r = F.compile('workflow "H" {\n when manual\n set h = md5("a") + sha1("a") + sha512("a")\n set t = totp("JBSWY3DPEHPK3PXP")\n log h\n}');
  assert.deepEqual(r.diagnostics.filter((d) => d.severity === 'error').map((d) => d.message), []);
});
