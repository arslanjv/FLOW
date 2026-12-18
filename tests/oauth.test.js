const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
globalThis.Flow = {};
['expr.js', 'core.js', 'connectors.js', 'integrations.js', 'computer.js', 'docs.js', 'phone.js', 'catalog.js', 'flowscript.js', 'safety.js', 'engine.js', 'templates.js'].forEach((f) => require(path.join(__dirname, '../assets/www/js', f)));
const F = globalThis.Flow;
test('oauth() gives a placeholder that is masked in logs and never the token', () => {
  const v = F.evalSource('oauth("google")', {});
  assert.equal(v, '\u0001OTOKEN:google\u0001');
  assert.equal(F.redact('Bearer ' + v), 'Bearer ••••••');
  assert.ok(!F.validate(F.compile('workflow "O" {\n when manual\n set t = oauth("google")\n log "x"\n}').ir, { secrets: [] }).diagnostics?.some?.((d) => /Unknown function/.test(d.message)));
});
test('the Gmail template compiles', () => {
  const t = F.TEMPLATES.find((x) => x.id === 'gmail-unread'); assert.ok(t);
  const r = F.compile(t.src); assert.ok(r.ok, JSON.stringify(r.diagnostics));
});
