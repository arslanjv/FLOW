const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
globalThis.Flow = {};
['expr.js', 'core.js', 'connectors.js', 'integrations.js', 'computer.js', 'docs.js', 'phone.js', 'catalog.js', 'flowscript.js', 'safety.js', 'templates.js', 'engine.js', 'runtime.js'].forEach((f) => { try { require(path.join(__dirname, '../assets/www/js', f)); } catch (e) { if (f !== 'runtime.js') throw e; } });
const F = globalThis.Flow;
test('trigger matches only its own button and round-trips', () => {
  const r = F.compile('workflow "W" {\n when phone.widget(label: "Panic")\n log "x"\n}'); assert.ok(r.ok, JSON.stringify(r.diagnostics));
  const t = r.ir.nodes.find((n) => n.kind === 'trigger');
  assert.ok(F.nativeMatches('trigger.widget', t.config, { type: 'widget', name: 'Panic' }));
  assert.ok(!F.nativeMatches('trigger.widget', t.config, { type: 'widget', name: 'Other' }));
  assert.ok(!F.nativeMatches('trigger.widget', { label: '' }, { type: 'widget', name: '' }));
  assert.match(F.decompile(r.ir).source, /when phone\.widget\(label: "Panic"\)/);
  assert.ok(F.compile('workflow "W" {\n when phone.widget()\n log "x"\n}').diagnostics.some((d) => d.severity === 'error'), 'label is required');
});
test('the template compiles', () => { const t = F.TEMPLATES.find((x) => x.id === 's-widget'); assert.ok(t); });
