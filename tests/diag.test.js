const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
globalThis.Flow = {};
['diagnostics.js', 'expr.js', 'core.js', 'connectors.js', 'integrations.js', 'computer.js', 'docs.js', 'phone.js', 'catalog.js', 'flowscript.js', 'safety.js', 'engine.js'].forEach((f) => require(path.join(__dirname, '../assets/www/js', f)));
const F = globalThis.Flow;
test('report lists workflows, runs and errors, and masks secrets', async () => {
  const r = F.compile('workflow "Diag" {\n when manual\n log "token is Bearer abcdefghijklmnop12345"\n fail "boom"\n}'); F.store.saveWorkflow(r.ir);
  await F.engine.run(r.ir, { trigger: { type: 'manual' } });
  F.diag.add('error', 'something broke');
  const t = F.diag.build();
  assert.ok(t.includes('FLOW DIAGNOSTIC REPORT') && t.includes('Diag') && t.includes('boom') && t.includes('something broke'));
  assert.ok(!t.includes('abcdefghijklmnop12345'), 'secret leaked');
});
