const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
globalThis.Flow = {};
const J = (f) => require(path.join(__dirname, '../assets/www/js', f));
J('expr.js'); J('core.js'); J('connectors.js'); J('integrations.js'); J('computer.js'); J('docs.js'); J('phone.js'); J('catalog.js'); J('flowscript.js');
const F = globalThis.Flow;

const SPEC = `workflow "Home Battery Alert" {
    when manual
    set battery = phone.battery.level
    if battery < 30 {
        notify {
            title: "Low battery"
            message: "Battery is below 30%"
        }
    } else {
        log "Battery level is okay"
    }
}`;

test('expressions: precedence, strict types, interpolation', () => {
  const ev = (s, v = {}) => F.evalSource(s, v);
  assert.strictEqual(ev('1 + 2 * 3'), 7);
  assert.strictEqual(ev('(1 + 2) * 3'), 9);
  assert.strictEqual(ev('not false and 1 < 2'), true);
  assert.strictEqual(ev('"a" + "b"'), 'ab');
  assert.throws(() => ev('"a" + 1'), /Cannot add/);
  assert.throws(() => ev('"5" < 10'), /Cannot compare/);
  assert.throws(() => ev('1 / 0'), /divide by zero/);
  assert.throws(() => ev('x'), /no value yet/);
  assert.strictEqual(ev('"Hi ${name}!"', { name: 'Ada' }), 'Hi Ada!');
  assert.strictEqual(ev('r.json.items[1].n', { r: { json: { items: [{ n: 1 }, { n: 2 }] } } }), 2);
  assert.strictEqual(ev('upper(trim("  x "))'), 'X');
  assert.strictEqual(ev('num("42") + 1'), 43);
  assert.throws(() => ev('a.__proto__', { a: {} }), /not allowed/);
  assert.throws(() => ev('constructor.constructor("return 1")()'), /./);
  assert.strictEqual(F.canon('a<b  and   c'), 'a < b and c');
});

test('expressions: no code execution surface', () => {
  assert.throws(() => F.evalSource('process.exit()', {}));
  assert.throws(() => F.evalSource('globalThis', {}));
  assert.throws(() => F.parseExpression('1 +'));
});

test('compile the spec example (battery alert) to IR', () => {
  const r = F.compile(SPEC);
  assert.ok(r.ok, JSON.stringify(r.diagnostics));
  const types = r.ir.nodes.map((n) => n.type);
  assert.deepStrictEqual(types, ['trigger.manual', 'android.battery.read', 'logic.if', 'android.notification.send', 'flow.log']);
  assert.strictEqual(r.ir.nodes.find((n) => n.type === 'logic.if').config.condition.$expr, 'battery < 30');
  assert.strictEqual(r.ir.irVersion, '0.1');
});

test('round trip: code -> IR -> code -> IR has identical signature', () => {
  const a = F.compile(SPEC);
  const src2 = F.decompile(a.ir).source;
  const b = F.compile(src2);
  assert.ok(b.ok, JSON.stringify(b.diagnostics));
  assert.strictEqual(F.signature(a.ir), F.signature(b.ir));
  assert.strictEqual(F.decompile(b.ir).source, src2); // formatter idempotent
});

test('round trip for every construct', () => {
  const src = `workflow "All" {
    at "08:30" on weekdays
    set n = 3
    set list = [1, 2, 3]
    set b = phone.battery.charging
    set net = phone.network.type
    set r = http.post("https://example.com/x", { a: n }, headers: { "X-Key": secret("k") }, timeout: 20, retries: 2)
    http.get("https://example.com/ping")
    for each item in list {
        log "item \${item}"
        if item == 2 { stop } else { vibrate 100 }
    }
    repeat 3 times {
        wait 1 seconds
    }
    try {
        fail "boom"
    } catch error {
        toast error.message
    }
    clipboard.set "x"
    open "https://example.com"
    notify "done"
}`;
  const a = F.compile(src);
  assert.ok(a.ok, JSON.stringify(a.diagnostics, null, 1));
  const b = F.compile(F.decompile(a.ir).source);
  assert.ok(b.ok, JSON.stringify(b.diagnostics));
  assert.strictEqual(F.signature(a.ir), F.signature(b.ir));
});

test('all trigger kinds compile and round-trip', () => {
  for (const t of ['when manual', 'every 15 minutes', 'every 1 hour', 'at "07:00"', 'at "07:00" on sat, sun', 'when battery.level < 20', 'when battery.level > 90', 'when network.connects', 'when network.disconnects', 'when network.changes']) {
    const r = F.compile('workflow "t" {\n ' + t + '\n log "x"\n}');
    assert.ok(r.ok, t + ' ' + JSON.stringify(r.diagnostics));
    const r2 = F.compile(F.decompile(r.ir).source);
    assert.strictEqual(F.signature(r.ir), F.signature(r2.ir), t);
  }
});

test('diagnostics: friendly, located, coded', () => {
  let r = F.compile('workflow "x" {\n when manual\n set a = \n}');
  assert.ok(!r.ok); assert.ok(r.diagnostics[0].code.startsWith('E')); assert.strictEqual(r.diagnostics[0].line, 4);
  r = F.compile('workflow "x" {\n when manual\n log y\n}');
  assert.ok(r.diagnostics.some((d) => d.code === 'E330' && d.line === 3), JSON.stringify(r.diagnostics));
  r = F.compile('workflow "x" {\n log "no trigger"\n}');
  assert.ok(r.diagnostics.some((d) => d.code === 'E160'));
  r = F.compile('workflow "x" {\n when webhook.receives("a")\n}');
  assert.ok(!r.ok && r.diagnostics.some((d) => /webhook\.received/.test(d.message)), JSON.stringify(r.diagnostics));
  r = F.compile('workflow "x" {\n when manual\n function f() { }\n}');
  assert.ok(r.diagnostics.some((d) => d.code === 'E130'));
  r = F.compile('workflow "x" {\n when manual\n set a = phone.battery.level + 1\n}');
  assert.ok(r.diagnostics.some((d) => d.code === 'E190'));
  r = F.compile('workflow "x" {\n when manual\n stop\n log "after"\n}');
  assert.ok(r.diagnostics.some((d) => d.code === 'E180'));
  r = F.compile('workflow "x" {\n when manual\n run on cloud {\n log "hi"\n }\n}');
  assert.ok(r.diagnostics.some((d) => d.code === 'E361'));
  r = F.compile('workflow "x" {\n when manual\n repeat 100000 times { log "a" }\n}');
  assert.ok(r.diagnostics.some((d) => d.code === 'E380'));
  r = F.compile('workflow "x" {\n when manual\n notify secret("a")\n}');
  assert.ok(r.diagnostics.some((d) => d.code === 'E370'));
  r = F.compile('workflow "x" {\n every 5 seconds\n log "a"\n}');
  assert.ok(r.diagnostics.some((d) => d.code === 'E381'));
});

test('validator: unknown nodes reported not dropped; cycles; double outputs', () => {
  const r = F.compile(SPEC);
  const ir = JSON.parse(JSON.stringify(r.ir));
  ir.nodes.push({ id: 'x1', kind: 'action', type: 'future.thing', version: '1.0', config: {} });
  let v = F.validate(ir);
  assert.ok(v.errors.some((d) => d.code === 'E310' && d.nodeId === 'x1'));
  assert.ok(ir.nodes.some((n) => n.id === 'x1'));
  const ir2 = JSON.parse(JSON.stringify(r.ir));
  const last = ir2.nodes[1].id;
  ir2.edges.push({ id: 'ex', type: 'control', from: { node: ir2.nodes[4].id, port: 'next' }, to: { node: last, port: 'in' } });
  v = F.validate(ir2);
  assert.ok(v.errors.some((d) => d.code === 'E349' || d.code === 'E348'));
  const ir3 = JSON.parse(JSON.stringify(r.ir)); ir3.irVersion = '9.9';
  assert.ok(F.validate(ir3).errors.some((d) => d.code === 'E301'));
});

test('apply code keeps ids, settings and visual-only nodes', () => {
  const a = F.compile(SPEC);
  const prev = a.ir;
  prev.settings.limits.maxIterations = 55;
  prev.nodes.push(F.makeNode(prev, 'android.vibrate', { ms: 50 }, 'orphan_1'));
  const b = F.compile(SPEC.replace('30', '25').replace('30%', '25%'), { prevIR: prev });
  assert.ok(b.ok, JSON.stringify(b.diagnostics));
  assert.strictEqual(b.ir.settings.limits.maxIterations, 55);
  assert.ok(b.ir.nodes.some((n) => n.id === 'orphan_1'));
  assert.deepStrictEqual(b.ir.nodes.filter((n) => n.id !== 'orphan_1').map((n) => n.id), prev.nodes.filter((n) => n.id !== 'orphan_1').map((n) => n.id));
  assert.ok(b.diagnostics.some((d) => d.code === 'W341'));
});

test('canonical JSON is deterministic', () => {
  const a = F.compile(SPEC).ir;
  const s1 = F.canonicalJSON(a), s2 = F.canonicalJSON(JSON.parse(JSON.stringify(a)));
  assert.strictEqual(s1, s2);
});

test('parser robustness: random garbage never throws non-FlowError', () => {
  const chars = 'workflow{}()"\'$=<>+-*/%.,:[] \nsetifelsetrycatchwhen0123456789abc#/';
  let seed = 7; const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  for (let i = 0; i < 3000; i++) {
    let s = 'workflow "f" {\n when manual\n'; const n = Math.floor(rnd() * 60);
    for (let k = 0; k < n; k++) s += chars[Math.floor(rnd() * chars.length)];
    s += '\n}';
    assert.doesNotThrow(() => F.compile(s), s);
  }
});
