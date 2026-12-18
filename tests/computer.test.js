const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
globalThis.Flow = {};
const J = (f) => require(path.join(__dirname, '../assets/www/js', f));
['expr.js', 'core.js', 'connectors.js', 'integrations.js', 'computer.js', 'docs.js', 'phone.js', 'catalog.js', 'flowscript.js', 'engine.js'].forEach(J);
const F = globalThis.Flow;
const SECRETS = ['agent_tok', 'mcp_tok'];
const phone = { shells: [], termux: [], http: [], hookReplies: [], watches: [], hookStarts: [], handler: null, perms: { ok: true, listener: true, sms: true, calls: true, location: true }, shellResult: null };
globalThis.FlowBridge = {
  battery: () => JSON.stringify({ ok: true, level: 50, charging: false }), network: () => JSON.stringify({ ok: true, online: true, type: 'wifi' }),
  notificationsEnabled: () => JSON.stringify({ ok: true, enabled: true }), secretList: () => JSON.stringify({ ok: true, names: SECRETS }),
  permissions: () => JSON.stringify(Object.assign({ ok: true }, phone.perms)),
  watch: (k, on, p) => { phone.watches.push([k, on, p]); return JSON.stringify({ ok: true }); },
  webhookStart: (port, all) => { phone.hookStarts.push([port, all]); return JSON.stringify({ ok: true, running: true, port }); },
  webhookStop: () => JSON.stringify({ ok: true }),
  webhookRespond: (id, st, type, body) => { phone.hookReplies.push({ id, st, type, body }); return JSON.stringify({ ok: true }); },
  shellStart: (id, req) => { const r = JSON.parse(req); phone.shells.push(r); setTimeout(() => globalThis.__flowNative.result(id, JSON.stringify(Object.assign({ ok: true }, phone.shellResult || { stdout: 'hi\n', stderr: '', code: 0, timedOut: false }))), 2); },
  termuxStart: (id, req) => { phone.termux.push(JSON.parse(req)); setTimeout(() => globalThis.__flowNative.result(id, JSON.stringify({ ok: true, stdout: 'from termux', stderr: '', code: 0 })), 2); },
  httpStart: (id, req) => { const r = JSON.parse(req); phone.http.push(r); setTimeout(() => globalThis.__flowNative.result(id, JSON.stringify(Object.assign({ ok: true }, phone.handler ? phone.handler(r) : { status: 200, headers: {}, body: '{}' }))), 2); },
  httpCancel: () => {}, notify: () => JSON.stringify({ ok: true }),
};
const compile = (body) => { const r = F.compile('workflow "t' + Math.random().toString(36).slice(2, 6) + '" {\n' + body + '\n}', { env: { secrets: SECRETS } }); assert.ok(r.ok, JSON.stringify(r.diagnostics)); return r.ir; };
const run = async (body, trigger) => { const ir = compile(body); const x = await F.engine.run(ir, { trigger: trigger || { type: 'manual' } }); return { x, logs: x.logs.map((l) => l.msg), ir }; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test('data nodes: filter, transform, sort, limit, unique, summarize', async () => {
  const { x, logs } = await run(`when manual
set items = [{ n: "a", amt: 30 }, { n: "b", amt: 120 }, { n: "c", amt: 75 }, { n: "b", amt: 5 }]
set big = data.filter(list: items, where: item.amt > 50)
set names = data.map(list: items, to: upper(item.n))
set sorted = data.sort(list: items, by: item.amt, order: "desc")
set top = data.limit(list: sorted, count: 2)
set uniq = data.unique(list: items, by: item.n)
set total = data.aggregate(list: items, op: "sum", value: item.amt)
set joined = data.aggregate(list: names, op: "join", sep: "-")
log json.stringify([len(big), names, top[0].n, len(uniq), total, joined])`);
  assert.equal(x.status, 'SUCCEEDED', JSON.stringify(x.error));
  assert.ok(logs.includes('[2,["A","B","C","B"],"b",3,230,"A-B-C-B"]'), JSON.stringify(logs));
});

test('data nodes explain a non-list clearly', async () => {
  const { x } = await run('when manual\nset v = 5\nset out = data.filter(list: v, where: item > 1)');
  assert.equal(x.status, 'FAILED'); assert.match(x.error.message, /needs a list/);
});

test('shell, termux and computer nodes', async () => {
  let r = await run('when manual\nset o = shell.run(command: "echo hi", as: "root", timeout: 5)\nlog o.stdout + str(o.code)');
  assert.equal(r.x.status, 'SUCCEEDED', JSON.stringify(r.x.error)); assert.deepEqual(phone.shells[0], { command: 'echo hi', as: 'root', timeoutMs: 5000 });
  phone.shellResult = { stdout: '', stderr: 'boom', code: 2, timedOut: false };
  r = await run('when manual\nset o = shell.run(command: "false")\nlog "code " + str(o.code)'); assert.equal(r.x.status, 'SUCCEEDED'); assert.ok(r.logs.includes('code 2'));
  r = await run('when manual\nset o = shell.run(command: "false", failOnError: "yes")'); assert.equal(r.x.status, 'FAILED'); assert.match(r.x.error.message, /exit code 2/);
  phone.shellResult = null;
  r = await run('when manual\nset o = termux.run(command: "python3 x.py", workdir: "/tmp")\nlog o.stdout'); assert.equal(r.x.status, 'SUCCEEDED'); assert.ok(r.logs.includes('from termux')); assert.equal(phone.termux[0].command, 'python3 x.py');
  phone.handler = (q) => ({ status: 200, headers: {}, body: JSON.stringify({ stdout: 'disk ok', stderr: '', code: 0 }) });
  r = await run('when manual\nset o = computer.run(url: "http://192.168.1.20:8787/", token: "agent_tok", command: "df -h")\nlog o.stdout');
  assert.equal(r.x.status, 'SUCCEEDED', JSON.stringify(r.x.error)); assert.ok(r.logs.includes('disk ok'));
  const q = phone.http[phone.http.length - 1]; assert.equal(q.url, 'http://192.168.1.20:8787/run'); assert.equal(q.allowPrivate, true); assert.match(q.headers.Authorization, /SECRET:agent_tok/);
  phone.handler = () => ({ status: 401, headers: {}, body: '{"error":"no"}' });
  r = await run('when manual\nset o = computer.run(url: "http://192.168.1.20:8787", token: "agent_tok", command: "id")'); assert.equal(r.x.status, 'FAILED'); assert.match(r.x.error.message, /refused the token/);
  phone.handler = null;
});

test('MCP: handshake, session id, SSE answers, tool errors', async () => {
  const seen = [];
  phone.handler = (q) => {
    const b = JSON.parse(q.body); seen.push([b.method, q.headers['Mcp-Session-Id'] || null]);
    if (b.method === 'initialize') return { status: 200, headers: { 'mcp-session-id': 'S1' }, body: JSON.stringify({ jsonrpc: '2.0', id: b.id, result: { protocolVersion: '2025-03-26', capabilities: {} } }) };
    if (b.method === 'notifications/initialized') return { status: 202, headers: {}, body: '' };
    if (b.method === 'tools/list') return { status: 200, headers: {}, body: 'event: message\ndata: ' + JSON.stringify({ jsonrpc: '2.0', id: b.id, result: { tools: [{ name: 'read_file', description: 'Read', inputSchema: { properties: { path: {} } } }] } }) + '\n\n' };
    if (b.method === 'tools/call') return b.params.name === 'bad' ? { status: 200, headers: {}, body: JSON.stringify({ jsonrpc: '2.0', id: b.id, result: { isError: true, content: [{ type: 'text', text: 'no such file' }] } }) }
      : { status: 200, headers: {}, body: JSON.stringify({ jsonrpc: '2.0', id: b.id, result: { content: [{ type: 'text', text: 'file: ' + b.params.arguments.path }] } }) };
    return { status: 400, headers: {}, body: '{}' };
  };
  let r = await run('when manual\nset t = mcp.tools(server: "http://localhost:3000/mcp", token: "mcp_tok")\nlog t.tools[0].name + ":" + t.tools[0].args[0]');
  assert.equal(r.x.status, 'SUCCEEDED', JSON.stringify(r.x.error)); assert.ok(r.logs.includes('read_file:path'));
  assert.deepEqual(seen.map((s) => s[0]), ['initialize', 'notifications/initialized', 'tools/list']); assert.equal(seen[1][1], 'S1'); assert.equal(seen[0][1], null);
  r = await run('when manual\nset o = mcp.call(server: "http://localhost:3000/mcp", tool: "read_file", args: { path: "/etc/hosts" })\nlog o.text');
  assert.equal(r.x.status, 'SUCCEEDED', JSON.stringify(r.x.error)); assert.ok(r.logs.includes('file: /etc/hosts'));
  r = await run('when manual\nset o = mcp.call(server: "http://localhost:3000/mcp", tool: "bad")'); assert.equal(r.x.status, 'FAILED'); assert.match(r.x.error.message, /no such file/);
  assert.equal(F.mcpParse('event: m\ndata: {"id":3,"result":{"a":1}}\n\n', 3).result.a, 1);
  phone.handler = () => ({ status: 404, headers: {}, body: 'nope' });
  r = await run('when manual\nset o = mcp.tools(server: "http://localhost:1/x")'); assert.equal(r.x.status, 'FAILED'); assert.match(r.x.error.message, /answered 404/);
  phone.handler = null;
});

test('webhook trigger: answers right away or from the workflow, rejects wrong names and methods', async () => {
  const a = compile('when webhook.received(name: "orders", respond: "workflow")\nwebhook.respond(status: 201, body: { got: trigger.json.id, q: trigger.query.k })');
  const b = compile('when webhook.received(name: "ping", method: "POST")\nlog "ping"');
  F.store.saveWorkflow(a); F.store.saveWorkflow(b); F.store.setEnabled(a.workflow.id, true); F.store.setEnabled(b.workflow.id, true);
  assert.deepEqual(phone.hookStarts.pop(), [8765, false]);
  phone.hookReplies.length = 0;
  F.triggers.onNative({ type: 'webhook', requestId: 'r1', name: 'orders', method: 'POST', query: { k: 'v' }, headers: {}, body: '{"id":42}' });
  await wait(300);
  const r1 = phone.hookReplies.find((x) => x.id === 'r1'); assert.ok(r1, JSON.stringify(phone.hookReplies)); assert.equal(r1.st, 201); assert.deepEqual(JSON.parse(r1.body), { got: 42, q: 'v' });
  assert.equal(phone.hookReplies.filter((x) => x.id === 'r1').length, 2, 'a fallback answer follows; the server keeps the first');
  F.triggers.onNative({ type: 'webhook', requestId: 'r2', name: 'nope', method: 'GET', query: {}, headers: {}, body: '' }); await wait(20);
  assert.equal(phone.hookReplies.find((x) => x.id === 'r2').st, 404);
  F.triggers.onNative({ type: 'webhook', requestId: 'r3', name: 'ping', method: 'GET', query: {}, headers: {}, body: '' }); await wait(20);
  assert.equal(phone.hookReplies.find((x) => x.id === 'r3').st, 405);
  F.triggers.onNative({ type: 'webhook', requestId: 'r4', name: 'ping', method: 'POST', query: {}, headers: {}, body: 'x' }); await wait(300);
  assert.equal(phone.hookReplies.find((x) => x.id === 'r4').st, 200);
  F.store.setEnabled(a.workflow.id, false); F.store.setEnabled(b.workflow.id, false);
});

test('phone triggers: system events, calls, shake and permissions', async () => {
  const log = [];
  const mk = (src) => { const ir = compile(src); F.store.saveWorkflow(ir); F.store.setEnabled(ir.workflow.id, true); return ir; };
  const w1 = mk('when phone.event(event: "charger_connected")\nnotify "x"');
  const w2 = mk('when phone.call(event: "missed", number: "9230")\nnotify "x"');
  const w3 = mk('when phone.shake()\nnotify "x"');
  assert.ok(phone.watches.some((w) => w[0] === 'shake' && w[1] === true) && phone.watches.some((w) => w[0] === 'call' && w[1] === true));
  const count = (ir) => F.store.execIndex().filter((x) => x.workflowId === ir.workflow.id).length;
  F.triggers.onNative({ type: 'system', name: 'charger_connected' }); F.triggers.onNative({ type: 'system', name: 'call_missed', number: '+92300123' }); F.triggers.onNative({ type: 'system', name: 'shake' });
  F.triggers.onNative({ type: 'system', name: 'call_missed', number: '+9211' }); F.triggers.onNative({ type: 'system', name: 'screen_on' });
  await wait(500);
  assert.deepEqual([count(w1), count(w2), count(w3)], [1, 1, 1]);
  [w1, w2, w3].forEach((w) => F.store.setEnabled(w.workflow.id, false));
  assert.ok(phone.watches.slice(-4).every((w) => w[1] === false || w[0] === 'location' && w[1] === false), JSON.stringify(phone.watches.slice(-4)));
  phone.perms.calls = false;
  const w4 = mk('when phone.call(event: "ringing")\nnotify "x"'); assert.equal(F.triggers.status[w4.workflow.id], 'needs:calls'); F.store.setEnabled(w4.workflow.id, false); phone.perms.calls = true;
});

test('location trigger: first fix only learns, then enter and leave', async () => {
  const ir = compile('when phone.place(lat: 24.86, lon: 67.0, radius: 200, event: "both", label: "Home")\nnotify "x"'); F.store.saveWorkflow(ir); F.store.setEnabled(ir.workflow.id, true);
  assert.ok(phone.watches.some((w) => w[0] === 'location' && w[1] === true));
  const n = () => F.store.execIndex().filter((x) => x.workflowId === ir.workflow.id).length;
  F.triggers.onNative({ type: 'location', lat: 24.9, lon: 67.1 }); await wait(100); assert.equal(n(), 0);
  F.triggers.onNative({ type: 'location', lat: 24.8601, lon: 67.0002 }); await wait(300); assert.equal(n(), 1);
  const ex = F.store.getExec(F.store.execIndex().find((x) => x.workflowId === ir.workflow.id).id); assert.equal(ex.trigger.event, 'enter');
  F.triggers.onNative({ type: 'location', lat: 24.8602, lon: 67.0003 }); await wait(100); assert.equal(n(), 1);
  F.triggers.onNative({ type: 'location', lat: 24.9, lon: 67.1 }); await wait(500); assert.equal(n(), 2);
  F.store.setEnabled(ir.workflow.id, false);
  assert.ok(Math.abs(F.distanceMeters(0, 0, 0, 1) - 111195) < 200);
});

test('error trigger reports other workflows, and one workflow can run another', async () => {
  const rep = compile('when flow.error()\nset m = trigger.workflow + ": " + trigger.message\nnotify "x"');
  const bad = compile('when manual\nfail "kaboom"'); F.store.saveWorkflow(rep); F.store.saveWorkflow(bad); F.store.setEnabled(rep.workflow.id, true);
  await F.engine.run(bad, { trigger: { type: 'timer' } }); await wait(400);
  const ex = F.store.execIndex().filter((x) => x.workflowId === rep.workflow.id).map((x) => F.store.getExec(x.id));
  assert.equal(ex.length, 1); assert.match(ex[0].trigger.message, /kaboom/); assert.equal(ex[0].trigger.workflow, bad.workflow.name);
  F.store.setEnabled(rep.workflow.id, false);
  const callee = compile('when manual\nset result = trigger.input.n * 2'); F.store.saveWorkflow(callee);
  const r = await run(`when manual\nset v = flow.run(name: "${callee.workflow.name}", input: { n: 21 })\nlog str(v)`);
  assert.equal(r.x.status, 'SUCCEEDED', JSON.stringify(r.x.error)); assert.ok(r.logs.includes('42'));
  const self = await run('when manual\nset v = flow.run(name: "nonexistent workflow")'); assert.equal(self.x.status, 'FAILED'); assert.match(self.x.error.message, /no workflow named/);
});

test('FlowScript round-trips for the new nodes and triggers', () => {
  const src = `workflow "rt" {
  when phone.place(lat: 24.86, lon: 67, radius: 300, event: "leave", label: "Home")
  set a = shell.run(command: "id", as: "root")
  termux.run(command: "ls")
  set l = data.filter(list: [1, 2], where: item > 1)
  webhook.respond(status: 202)
}`;
  const r = F.compile(src, { env: { secrets: SECRETS } }); assert.ok(r.ok, JSON.stringify(r.diagnostics));
  const again = F.compile(F.decompile(r.ir).source, { env: { secrets: SECRETS } }); assert.ok(again.ok, JSON.stringify(again.diagnostics) + F.decompile(r.ir).source);
  assert.strictEqual(F.signature(again.ir), F.signature(r.ir));
});

test.after(() => { setTimeout(() => process.exit(0), 50).unref(); });
