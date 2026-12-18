const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
globalThis.Flow = {};
const J = (f) => require(path.join(__dirname, '../assets/www/js', f));
['expr.js', 'core.js', 'connectors.js', 'integrations.js', 'computer.js', 'docs.js', 'phone.js', 'catalog.js', 'flowscript.js', 'safety.js', 'engine.js', 'mcp.js', 'templates.js'].forEach(J);
const F = globalThis.Flow;
const call = async (method, params, id = 1) => { const r = await F.mcp.handle(JSON.stringify({ jsonrpc: '2.0', id, method, params })); return { status: r.status, body: r.body ? JSON.parse(r.body) : null }; };
const tool = async (name, args) => { const r = await call('tools/call', { name, arguments: args || {} }); return { res: r.body.result, data: (() => { try { return JSON.parse(r.body.result.content[0].text); } catch (e) { return r.body.result.content[0].text; } })() }; };
const set = (o) => F.store.saveSettings(Object.assign({}, F.store.settings(), o));
const SRC = 'workflow "T" {\n    when manual\n    log "hi"\n}';

test('off by default: refuses everything', async () => {
  const r = await call('initialize', {});
  assert.equal(r.status, 403);
});
test('initialize negotiates, lists tools/resources/prompts', async () => {
  set({ mcpEnabled: true, mcpLevel: 'run', mcpRun: 'ask', mcpEnable: 'ask' });
  const i = await call('initialize', { protocolVersion: '2024-11-05' });
  assert.equal(i.body.result.protocolVersion, '2024-11-05');
  assert.equal(i.body.result.serverInfo.name, 'flow');
  const t = await call('tools/list'); assert.ok(t.body.result.tools.length >= 18);
  for (const x of t.body.result.tools) assert.equal(x.inputSchema.type, 'object');
  assert.ok((await call('resources/list')).body.result.resources.length >= 3);
  assert.ok((await call('prompts/list')).body.result.prompts.length >= 2);
  assert.equal((await call('ping')).body.result && 1, 1);
  const n = await F.mcp.handle(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })); assert.equal(n.status, 202);
  assert.equal((await call('nope')).body.error.code, -32601);
  assert.equal((await F.mcp.handle('{bad')).status, 400);
});
test('every example in the guide compiles', () => {
  for (const [k, src] of Object.entries(F.mcp.GUIDE_EXAMPLES)) {
    const r = F.compile(src); const errs = (r.diagnostics || []).filter((d) => d.severity === 'error');
    assert.deepEqual(errs.map((e) => k + ': ' + e.message), [], k);
  }
});
test('create is a disabled draft; validate flags errors; update switches off', async () => {
  const bad = await tool('flow_validate', { source: 'workflow "x" { when manual\n nope( }' }); assert.equal(bad.data.valid, false);
  const ok = await tool('flow_validate', { source: SRC }); assert.equal(ok.data.valid, true);
  const c = await tool('flow_create_workflow', { source: SRC }); assert.ok(c.data.id); assert.equal(F.store.isEnabled(c.data.id), false);
  const g = await tool('flow_get_workflow', { id: c.data.id }); assert.match(g.data.source, /log/);
  const refused = await tool('flow_create_workflow', { source: 'workflow "x" {\n nope(\n}' }); assert.equal(refused.res.isError, true);
  F.store.setEnabled(c.data.id, true);
  const u = await tool('flow_update_workflow', { id: c.data.id, source: SRC.replace('hi', 'yo') }); assert.equal(u.data.switchedOff, true); assert.equal(F.store.isEnabled(c.data.id), false);
});
test('enable needs approval; approving turns it on', async () => {
  const c = await tool('flow_create_workflow', { source: SRC });
  const e = await tool('flow_set_enabled', { id: c.data.id, enabled: true }); assert.equal(e.data.status, 'needs_approval'); assert.equal(F.store.isEnabled(c.data.id), false);
  F.mcp.approve(e.data.approvalId); assert.equal(F.store.isEnabled(c.data.id), true);
  assert.equal((await tool('flow_check_approval', { approvalId: e.data.approvalId })).data.status, 'done');
});
test('run: ask → approve once → result; grant is used up', async () => {
  const c = await tool('flow_create_workflow', { source: SRC });
  const a = await tool('flow_run_workflow', { id: c.data.id }); assert.equal(a.data.status, 'needs_approval');
  F.mcp.approve(a.data.approvalId, 'once');
  const r = await tool('flow_run_workflow', { id: c.data.id }); assert.equal(r.data.status, 'SUCCEEDED'); assert.ok(r.data.log.join('\n').includes('hi'));
  assert.equal((await tool('flow_get_run', { runId: r.data.runId })).data.status, 'SUCCEEDED');
  assert.equal((await tool('flow_run_workflow', { id: c.data.id })).data.status, 'needs_approval');
});
test('run policy: marked and any; deny works', async () => {
  const c = await tool('flow_create_workflow', { source: SRC });
  set({ mcpRun: 'marked' }); F.mcp.setMarked(c.data.id, true);
  assert.equal((await tool('flow_run_workflow', { id: c.data.id })).data.status, 'SUCCEEDED');
  const d = await tool('flow_create_workflow', { source: SRC }); const ap = await tool('flow_run_workflow', { id: d.data.id }); F.mcp.deny(ap.data.approvalId);
  assert.equal((await tool('flow_check_approval', { approvalId: ap.data.approvalId })).data.status, 'denied');
  set({ mcpRun: 'any' }); assert.equal((await tool('flow_run_workflow', { id: d.data.id })).data.status, 'SUCCEEDED');
  set({ mcpRun: 'ask' });
});
test('access levels block tools', async () => {
  set({ mcpLevel: 'read' });
  const c = await tool('flow_create_workflow', { source: SRC }); assert.equal(c.res.isError, true); assert.match(c.data.error, /Not allowed/);
  assert.equal((await tool('flow_status')).res.isError, undefined);
  set({ mcpLevel: 'build' });
  const id = (await tool('flow_create_workflow', { source: SRC })).data.id;
  assert.equal((await tool('flow_run_workflow', { id })).res.isError, true);
  set({ mcpLevel: 'run' });
});
test('delete: own draft ok, other needs approval', async () => {
  const id = (await tool('flow_create_workflow', { source: SRC })).data.id;
  assert.equal((await tool('flow_delete_workflow', { id })).data.deleted, true); assert.equal(F.store.getWorkflow(id), null);
  const own = F.compile(SRC).ir; F.store.saveWorkflow(own);
  const d = await tool('flow_delete_workflow', { id: own.workflow.id }); assert.equal(d.data.status, 'needs_approval'); assert.ok(F.store.getWorkflow(own.workflow.id));
  F.mcp.approve(d.data.approvalId); assert.equal(F.store.getWorkflow(own.workflow.id), null);
});
test('discovery: search, describe (with FlowScript call), templates, guide', async () => {
  const s = await tool('flow_search_nodes', { query: 'photo' }); assert.ok(s.data.steps.length > 0);
  const d = await tool('flow_describe_node', { type: 'phone.camera_photo' }); assert.ok(d.data.fields.length > 3); assert.match(d.data.flowscript || '', /phone\.photo/);
  assert.equal((await tool('flow_describe_node', { type: 'no.such' })).res.isError, true);
  const t = await tool('flow_list_templates', {}); assert.ok(t.data.length > 10);
  const g = await tool('flow_get_template', { id: t.data[0].id }); assert.ok(g.data.source);
  const r = await call('resources/read', { uri: 'flow://guide/flowscript' }); assert.match(r.body.result.contents[0].text, /FlowScript/);
  const p = await call('prompts/get', { name: 'build_workflow', arguments: { goal: 'x' } }); assert.equal(p.body.result.messages[0].role, 'user');
});
test('secrets: names only, never values; audit log records calls', async () => {
  const s = await tool('flow_list_secrets'); assert.ok(Array.isArray(s.data.names));
  assert.ok(F.mcp.TOOLS.every((t) => !/set_secret|get_secret/.test(t.name)));
  assert.ok(F.mcp.log().length > 5);
});
test('batch requests', async () => {
  const r = await F.mcp.handle(JSON.stringify([{ jsonrpc: '2.0', id: 1, method: 'ping' }, { jsonrpc: '2.0', id: 2, method: 'tools/list' }]));
  assert.equal(JSON.parse(r.body).length, 2);
});
