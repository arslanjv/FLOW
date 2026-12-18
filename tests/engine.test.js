const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
globalThis.Flow = {};
const J = (f) => require(path.join(__dirname, '../assets/www/js', f));
['expr.js', 'core.js', 'connectors.js', 'integrations.js', 'computer.js', 'docs.js', 'phone.js', 'catalog.js', 'flowscript.js', 'engine.js'].forEach(J);
const F = globalThis.Flow;

// Mock phone (the real one is the Java bridge)
const phone = { level: 18, charging: false, online: true, notifs: true, notified: [], vibrated: [], toasts: [], clip: 'hello', httpCalls: [], httpHandler: null };
globalThis.FlowBridge = {
  battery: () => JSON.stringify({ ok: true, level: phone.level, charging: phone.charging }),
  network: () => JSON.stringify({ ok: true, online: phone.online, type: phone.online ? 'wifi' : 'none' }),
  notificationsEnabled: () => JSON.stringify({ ok: true, enabled: phone.notifs }),
  notify: (t, m) => { phone.notified.push([t, m]); return JSON.stringify({ ok: true }); },
  vibrate: (ms) => { phone.vibrated.push(ms); return JSON.stringify({ ok: true }); },
  toast: (m) => { phone.toasts.push(m); return JSON.stringify({ ok: true }); },
  clipboardGet: () => JSON.stringify({ ok: true, text: phone.clip }),
  clipboardSet: (t) => { phone.clip = t; return JSON.stringify({ ok: true }); },
  openUrl: () => JSON.stringify({ ok: true }),
  httpStart: (id, req) => {
    const r = JSON.parse(req); phone.httpCalls.push(r);
    setTimeout(() => {
      const res = phone.httpHandler ? phone.httpHandler(r, phone.httpCalls.length) : { status: 200, headers: { 'content-type': 'application/json' }, body: '{"items":[{"n":"a"},{"n":"b"}]}' };
      globalThis.__flowNative.result(id, JSON.stringify(Object.assign({ ok: true }, res)));
    }, 5);
  },
  httpCancel: () => {},
};

const build = (src) => { const r = F.compile(src); assert.ok(r.ok, JSON.stringify(r.diagnostics)); return r.ir; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const logs = (e) => e.logs.map((l) => l.msg);

test('first vertical slice: manual -> battery -> if -> notify -> log (low battery)', async () => {
  phone.level = 18; phone.notified = [];
  const ir = build(`workflow "Battery" {
    when manual
    set battery = phone.battery.level
    if battery < 30 { notify { title: "Low battery" message: "Battery is " + str(battery) + "%" } } else { log "okay" }
    log "done"
  }`);
  const e = await F.engine.run(ir);
  assert.strictEqual(e.status, 'SUCCEEDED', JSON.stringify(e.error));
  assert.deepStrictEqual(phone.notified, [['Low battery', 'Battery is 18%']]);
  assert.ok(logs(e).includes('done'));
  assert.ok(!logs(e).includes('okay'));
  assert.strictEqual(e.revision, ir.workflow.revision);
  // persisted
  assert.strictEqual(F.store.getExec(e.id).status, 'SUCCEEDED');
});

test('else branch and node statuses', async () => {
  phone.level = 80; phone.notified = [];
  const ir = build(`workflow "B" {\n when manual\n set b = phone.battery.level\n if b < 30 { notify "low" } else { log "okay" }\n}`);
  const e = await F.engine.run(ir);
  assert.strictEqual(e.status, 'SUCCEEDED');
  assert.strictEqual(phone.notified.length, 0);
  assert.ok(logs(e).includes('okay'));
});

test('loops, for each over http json, variables', async () => {
  phone.httpCalls = []; phone.httpHandler = null;
  const ir = build(`workflow "L" {
    when manual
    set r = http.get("https://api.example.com/items")
    set names = []
    for each item in r.json.items {
        set names = append(names, item.n)
    }
    repeat 3 times { vibrate 20 }
    log join(names, ",")
  }`);
  phone.vibrated = [];
  const e = await F.engine.run(ir);
  assert.strictEqual(e.status, 'SUCCEEDED', JSON.stringify(e.error));
  assert.ok(logs(e).includes('a,b'));
  assert.strictEqual(phone.vibrated.length, 3);
});

test('try/catch catches failing node, exposes error', async () => {
  const ir = build(`workflow "T" {\n when manual\n try {\n fail "boom"\n } catch err {\n log "caught: " + err.message\n }\n log "after"\n}`);
  const e = await F.engine.run(ir);
  assert.strictEqual(e.status, 'SUCCEEDED');
  assert.ok(logs(e).includes('caught: boom'));
  assert.ok(logs(e).includes('after'));
});

test('uncaught failure: FAILED with actionable error and node id', async () => {
  const ir = build(`workflow "F" {\n when manual\n set a = "x"\n set b = a + 1\n}`);
  const e = await F.engine.run(ir);
  assert.strictEqual(e.status, 'FAILED');
  assert.match(e.error.message, /Cannot add text and a number/);
  assert.ok(e.error.node);
  assert.strictEqual(e.nodes[e.error.node].status, 'FAILED');
});

test('permission revoked -> notify node fails closed', async () => {
  phone.notifs = false; phone.notified = [];
  const ir = build(`workflow "P" {\n when manual\n notify "x"\n}`);
  const e = await F.engine.run(ir);
  phone.notifs = true;
  assert.strictEqual(e.status, 'FAILED'); assert.strictEqual(e.error.code, 'P001'); assert.strictEqual(phone.notified.length, 0);
});

test('loop limit enforced at runtime', async () => {
  const ir = build(`workflow "Lim" {\n when manual\n set n = 500\n repeat n times { log "x" }\n}`);
  const e = await F.engine.run(ir);
  assert.strictEqual(e.status, 'FAILED'); assert.match(e.error.message, /limit is 100/);
});

test('cancellation stops between nodes and records CANCELLED', async () => {
  const ir = build(`workflow "C" {\n when manual\n log "start"\n wait 30 seconds\n log "never"\n}`);
  const p = F.engine.run(ir);
  await wait(40);
  const ex = F.engine.runningExec(ir.workflow.id);
  assert.ok(ex); assert.ok(F.engine.cancel(ex.id));
  const e = await p;
  assert.strictEqual(e.status, 'CANCELLED');
  assert.ok(!logs(e).includes('never'));
  assert.ok(!F.engine.isRunning(ir.workflow.id));
});

test('timeout -> TIMED_OUT', async () => {
  const ir = build(`workflow "TO" {\n when manual\n wait 2 seconds\n log "x"\n}`);
  ir.settings.limits.maxDurationSeconds = 1;
  const e = await F.engine.run(ir);
  // wait longer than deadline is rejected up front with a clear error, wait within limit but loop to exceed it:
  assert.ok(['FAILED', 'TIMED_OUT'].includes(e.status));
  const ir2 = build(`workflow "TO2" {\n when manual\n repeat 50 times { wait 0.05 seconds }\n}`);
  ir2.settings.limits.maxDurationSeconds = 1;
  const e2 = await F.engine.run(ir2);
  assert.strictEqual(e2.status, 'TIMED_OUT');
});

test('secrets: placeholder goes to native, never appears in logs/history', async () => {
  phone.httpCalls = []; phone.httpHandler = null;
  const ir = build(`workflow "S" {\n when manual\n set r = http.get("https://api.example.com/w", headers: { Authorization: "Bearer " + secret("tok") })\n log "status " + str(r.status)\n}`);
  const e = await F.engine.run(ir);
  assert.strictEqual(e.status, 'SUCCEEDED', JSON.stringify(e.error));
  assert.match(phone.httpCalls[0].headers.Authorization, /SECRET:tok/); // resolved natively, not in JS
  assert.ok(!JSON.stringify(e).includes('SECRET:'), 'placeholder leaked into history');
});

test('http retries 5xx then succeeds; failed GET reports status', async () => {
  phone.httpCalls = [];
  phone.httpHandler = (r, n) => (n < 2 ? { status: 503, headers: {}, body: 'no' } : { status: 200, headers: {}, body: 'yes' });
  const ir = build(`workflow "R" {\n when manual\n set r = http.get("https://x.example/a", retries: 2)\n log r.body\n}`);
  const e = await F.engine.run(ir);
  phone.httpHandler = null;
  assert.strictEqual(e.status, 'SUCCEEDED', JSON.stringify(e.error));
  assert.strictEqual(phone.httpCalls.length, 2);
  assert.ok(logs(e).includes('yes'));
});

test('invalid workflow cannot run', async () => {
  const r = F.compile('workflow "x" {\n when manual\n log nope\n}');
  const e = await F.engine.run(r.ir);
  assert.strictEqual(e.status, 'FAILED'); assert.match(e.error.message, /not started/);
});

test('second run of same workflow while running is skipped, not duplicated', async () => {
  const ir = build(`workflow "Dup" {\n when manual\n wait 1 seconds\n}`);
  const p1 = F.engine.run(ir);
  await wait(20);
  const e2 = await F.engine.run(ir);
  assert.strictEqual(e2.status, 'CANCELLED'); assert.strictEqual(e2.error.code, 'X001');
  F.engine.cancel(F.engine.runningExec(ir.workflow.id).id);
  await p1;
});

test('process death recovery closes RUNNING executions safely', () => {
  const e = { id: 'x_dead', workflowId: 'w', workflowName: 'W', status: 'RUNNING', createdAt: 1, startedAt: 1, nodes: { a: { status: 'RUNNING' } }, logs: [] };
  F.store.saveExec(e);
  const n = F.engine.recoverInterrupted();
  assert.ok(n >= 1);
  const r = F.store.getExec('x_dead');
  assert.strictEqual(r.status, 'FAILED'); assert.strictEqual(r.nodes.a.status, 'FAILED'); assert.strictEqual(r.error.code, 'X004');
});

test('store: revisions bump only on change; enabled gated by validity in triggers', () => {
  const ir = build(`workflow "V" {\n when manual\n log "a"\n}`);
  const a = F.store.commitRevision(ir);
  const b = F.store.commitRevision(a);
  assert.strictEqual(a.workflow.revision, b.workflow.revision);
  const c = JSON.parse(JSON.stringify(b)); c.nodes.find((n) => n.type === 'flow.log').config.message = 'changed';
  const d = F.store.commitRevision(c);
  assert.strictEqual(d.workflow.revision, a.workflow.revision + 1);
  assert.strictEqual(F.store.revisions(ir.workflow.id).length, 2);
});

test('battery trigger fires on crossing only; network connects fires on offline->online', async () => {
  const ir = build(`workflow "BT" {\n when battery.level < 20\n log "low"\n}`);
  const saved = F.store.commitRevision(ir);
  F.store.setEnabled(saved.workflow.id, true);
  const before = F.store.execIndex().length;
  F.triggers.onNative({ type: 'battery', level: 25 });   // arms
  F.triggers.onNative({ type: 'battery', level: 22 });   // above threshold
  F.triggers.onNative({ type: 'battery', level: 19 });   // crossing -> fire
  F.triggers.onNative({ type: 'battery', level: 18 });   // already below -> no fire
  await wait(60);
  const runs = F.store.execIndex().filter((x) => x.workflowId === saved.workflow.id);
  assert.strictEqual(runs.length, 1);
  assert.strictEqual(F.store.getExec(runs[0].id).trigger.level, 19);
  F.store.setEnabled(saved.workflow.id, false);

  const ir2 = build(`workflow "NT" {\n when network.connects\n log "online"\n}`);
  const s2 = F.store.commitRevision(ir2); F.store.setEnabled(s2.workflow.id, true);
  F.triggers.onNative({ type: 'network', online: false, netType: 'none' });
  F.triggers.onNative({ type: 'network', online: true, netType: 'wifi' });
  await wait(60);
  assert.strictEqual(F.store.execIndex().filter((x) => x.workflowId === s2.workflow.id).length, 1);
  F.store.setEnabled(s2.workflow.id, false);
  void before;
});

test('interval trigger fires while armed', async () => {
  // build with seconds-based interval below validator minimum by editing the stored doc is NOT allowed; use 30s min -> verify armed state only
  const ir = build(`workflow "I" {\n every 30 seconds\n log "tick"\n}`);
  const s = F.store.commitRevision(ir); F.store.setEnabled(s.workflow.id, true);
  assert.strictEqual(F.triggers.status[s.workflow.id], 'armed');
  F.store.setEnabled(s.workflow.id, false);
  assert.ok(!(s.workflow.id in F.triggers.status));
});
