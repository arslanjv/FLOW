const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
globalThis.Flow = {};
['expr.js', 'core.js', 'connectors.js', 'integrations.js', 'computer.js', 'docs.js', 'phone.js', 'catalog.js', 'flowscript.js', 'safety.js', 'engine.js'].forEach((f) => require(path.join(__dirname, '../assets/www/js', f)));
const F = globalThis.Flow;
test('error workflow with "only" runs for the named workflow, not others', async () => {
  const mk = (src) => { const r = F.compile(src); assert.ok(r.ok, JSON.stringify(r.diagnostics)); F.store.saveWorkflow(r.ir); return r.ir; };
  const rep = mk('workflow "Report" {\n when flow.error(only: "Bad")\n remember("seen", trigger.workflow)\n}');
  const bad = mk('workflow "Bad" {\n when manual\n fail "boom"\n}');
  const other = mk('workflow "Other" {\n when manual\n fail "boom"\n}');
  F.store.setEnabled(rep.workflow.id, true);
  await F.engine.run(other, { trigger: { type: 'manual' } });
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(F.store.kv(rep.workflow.id).seen, undefined);
  await F.engine.run(bad, { trigger: { type: 'manual' } });
  await new Promise((r) => setTimeout(r, 600));
  assert.equal(F.store.kv(rep.workflow.id).seen, 'Bad');
});
