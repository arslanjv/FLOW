const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
globalThis.Flow = {};
['expr.js', 'core.js', 'connectors.js', 'integrations.js', 'computer.js', 'docs.js', 'phone.js', 'catalog.js', 'flowscript.js', 'safety.js', 'engine.js'].forEach((f) => require(path.join(__dirname, '../assets/www/js', f)));
const F = globalThis.Flow;
const run = async (src) => { const r = F.compile(src); const errs = r.diagnostics.filter((d) => d.severity === 'error'); if (errs.length) return { errs: errs.map((e) => e.message) }; F.store.saveWorkflow(r.ir); const x = await F.engine.run(r.ir, { trigger: { type: 'manual' } }); return { x, logs: x.logs.map((l) => l.msg), r }; };
const W = (body) => 'workflow "S" {\n when manual\n' + body + '\n}';

test('first match only; default; after runs', async () => {
  const a = await run(W('set v = 5\nswitch v {\n case 5 { log "A" }\n case >= 1 { log "B" }\n default { log "D" }\n}\nlog "after"'));
  assert.deepEqual(a.logs.filter((m) => /^[ABD]$|after/.test(m)), ['A', 'after']);
  const d = await run(W('set v = 99\nswitch v {\n case 5 { log "A" }\n default { log "D" }\n}\nlog "after"'));
  assert.deepEqual(d.logs.filter((m) => /^[ABD]$|after/.test(m)), ['D', 'after']);
});
test('"all" runs every match in order', async () => {
  const a = await run(W('set v = 5\nswitch all v {\n case 5 { log "A" }\n case >= 1 { log "B" }\n case < 1 { log "C" }\n default { log "D" }\n}'));
  assert.deepEqual(a.logs.filter((m) => /^[ABCD]$/.test(m)), ['A', 'B']);
});
test('no default connected: just continues', async () => {
  const a = await run(W('switch 3 {\n case 1 { log "A" }\n}\nlog "after"'));
  assert.equal(a.x.status, 'SUCCEEDED'); assert.ok(a.logs.includes('after'));
});
test('all operators', async () => {
  const t = async (v, op, w) => { const a = await run(W('switch ' + v + ' {\n case ' + op + ' ' + w + ' { log "HIT" }\n default { log "MISS" }\n}')); assert.equal(a.x.status, 'SUCCEEDED', a.logs && a.logs.join('|')); return a.logs.includes('HIT'); };
  assert.equal(await t('"hello"', 'contains', '"ell"'), true);
  assert.equal(await t('[1,2,3]', 'contains', '2'), true);
  assert.equal(await t('"hello"', 'startsWith', '"he"'), true);
  assert.equal(await t('"hello"', 'endsWith', '"lo"'), true);
  assert.equal(await t('"a1"', 'matches', '"^a[0-9]$"'), true);
  assert.equal(await t('"b1"', 'matches', '"^a[0-9]$"'), false);
  assert.equal(await t('5', '!=', '4'), true);
  assert.equal(await t('5', '>', '4'), true); assert.equal(await t('5', '>=', '5'), true); assert.equal(await t('5', '<', '5'), false); assert.equal(await t('5', '<=', '5'), true);
  assert.equal(await t('"5"', '', '5'), false, 'strict types: "5" is not 5');
});
test('type problems are errors with a hint, not silent misses', async () => {
  const a = await run(W('switch "x" {\n case > 4 { log "A" }\n}'));
  assert.equal(a.x.status, 'FAILED'); assert.match(a.x.error && (a.x.error.message || a.x.error) + '', /numbers or both text|R221/);
  const b = await run(W('switch 5 {\n case matches "a" { log "A" }\n}'));
  assert.equal(b.x.status, 'FAILED');
  const c = await run(W('switch "a" {\n case matches "(" { log "A" }\n}'));
  assert.equal(c.x.status, 'FAILED');
});
test('parse errors: no case, too many, unknown inside', () => {
  assert.ok((F.compile(W('switch 1 {\n}')).diagnostics[0] || {}).message.includes('at least one case'));
  const seven = Array.from({ length: 7 }, (_, i) => ' case ' + i + ' { log "x" }').join('\n');
  assert.ok(F.compile(W('switch 1 {\n' + seven + '\n}')).diagnostics.some((d) => /at most 6/.test(d.message)));
  assert.ok(F.compile(W('switch 1 {\n log "x"\n}')).diagnostics.some((d) => /case VALUE/.test(d.message)));
});
test('round trip: compile → decompile → compile gives the same switch', () => {
  const src = W('set status = 1\nswitch all status {\n case 200 { log "a" }\n case >= 500 { log "b" }\n case contains "x" { log "c" }\n default { log "d" }\n}');
  const r1 = F.compile(src); assert.deepEqual(r1.diagnostics.filter((d) => d.severity === 'error'), []);
  const text = F.decompile(r1.ir).source; const r2 = F.compile(text);
  assert.deepEqual(r2.diagnostics.filter((d) => d.severity === 'error'), []);
  const sw = (r) => r.ir.nodes.find((n) => n.type === 'logic.switch');
  assert.deepEqual(sw(r2).config, sw(r1).config);
  assert.equal(F.decompile(r2.ir).source, text);
});
test('validation: case 1 required; expressions and case bodies are checked', () => {
  const ir = F.newIR('v'); const t = F.makeNode(ir, 'trigger.manual', {}); ir.nodes.push(t); const sw = F.makeNode(ir, 'logic.switch', { value: { $expr: 'x' } }); ir.nodes.push(sw); F.connect(ir, t.id, 'next', sw.id);
  assert.ok(F.validate(ir).errors.some((e) => /Case 1 value/.test(e.message)));
  const useBefore = F.compile(W('switch missing {\n case 1 { log "x" }\n}'));
  assert.ok(useBefore.diagnostics.some((d) => /missing/.test(d.message)), 'the value is checked like any expression');
  const inCase = F.compile(W('set k = 1\nswitch k {\n case 1 { log "${nope}" }\n}'));
  assert.ok(inCase.diagnostics.some((d) => /nope/.test(d.message)), 'bodies of cases are checked too');
});
test('field visibility: case 2 appears only after case 1', () => {
  const m = F.MANIFESTS['logic.switch'];
  const vis = (cfg) => m.fields.filter((f) => !f.when || F.whenOk(m, cfg, f)).map((f) => f.k);
  assert.ok(!vis({ case1: { $expr: '1' } }).includes('case3'));
  assert.ok(vis({ case1: { $expr: '1' } }).includes('case2') && vis({ case1: { $expr: '1' } }).includes('op1'));
  assert.ok(!vis({}).includes('op1'));
});
test('MCP: AI can discover it and its FlowScript call', async () => {
  require(path.join(__dirname, '../assets/www/js/mcp.js'));
  F.store.saveSettings({ mcpEnabled: true, mcpLevel: 'run' });
  const r = await F.mcp.handle(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'flow_search_nodes', arguments: { query: 'switch' } } }));
  assert.match(r.body, /logic\.switch/);
});
