const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
globalThis.Flow = {};
['expr.js', 'core.js', 'connectors.js', 'integrations.js', 'computer.js', 'docs.js', 'phone.js', 'catalog.js', 'flowscript.js', 'safety.js', 'engine.js'].forEach((f) => require(path.join(__dirname, '../assets/www/js', f)));
const F = globalThis.Flow;
test('tag step labels the run and the index carries tags', async () => {
  const r = F.compile('workflow "Tg" {\n when manual\n set n = 7\n flow.tag(tag: "order", value: n)\n flow.tag(tag: "vip")\n}');
  assert.ok(r.ok, JSON.stringify(r.diagnostics)); F.store.saveWorkflow(r.ir);
  const x = await F.engine.run(r.ir, { trigger: { type: 'manual' } });
  assert.deepEqual(x.tags, ['order=7', 'vip']);
  assert.deepEqual(F.store.execIndex().find((i) => i.id === x.id).tags, ['order=7', 'vip']);
});
