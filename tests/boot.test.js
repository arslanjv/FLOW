const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
globalThis.Flow = {};
['expr.js', 'core.js', 'connectors.js', 'integrations.js', 'computer.js', 'docs.js', 'phone.js', 'catalog.js', 'flowscript.js', 'safety.js', 'engine.js', 'runtime.js'].forEach((f) => require(path.join(__dirname, '../assets/www/js', f)));
const F = globalThis.Flow;
test('boot trigger runs when closed and the native side is told to keep the boot event', () => {
  const r = F.compile('workflow "Boot" {\n when phone.event(event: "boot")\n log "up"\n}'); assert.ok(r.ok, JSON.stringify(r.diagnostics));
  assert.equal(F.runtime.coverage(r.ir).level, 'closed');
  F.store.saveWorkflow(r.ir); F.store.setEnabled(r.ir.workflow.id, true);
  assert.ok(F.runtime.listen().includes('boot'));
});
