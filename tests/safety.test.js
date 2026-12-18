const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
globalThis.Flow = {};
const J = (f) => require(path.join(__dirname, '../assets/www/js', f));
['expr.js', 'core.js', 'connectors.js', 'integrations.js', 'computer.js', 'docs.js', 'phone.js', 'catalog.js', 'flowscript.js', 'safety.js'].forEach(J);
const F = globalThis.Flow;
const build = (trigger, steps) => { const ir = F.newIR('t'); const mk = (t, c) => { const n = F.makeNode(ir, t, c || {}); ir.nodes.push(n); return n; }; let prev = mk(trigger); steps.forEach(([t, c]) => { const n = mk(t, c); F.connect(ir, prev.id, 'next', n.id); prev = n; }); return ir; };

test('a harmless workflow needs no review', () => {
  assert.equal(F.safety.summarize(build('trigger.manual', [['flow.log', { message: 'hi' }]])).level, 'none');
});
test('SMS trigger to a chat message is flagged as a private-data flow', () => {
  const s = F.safety.summarize(build('trigger.sms', [['telegram.send', {}]]));
  assert.equal(s.level, 'review'); assert.ok(s.flows.length >= 1 && /text messages/.test(s.flows[0].text), JSON.stringify(s));
});
test('sending a text is a capability; the camera is described plainly', () => {
  const s = F.safety.summarize(build('trigger.manual', [['phone.sms_send'], ['phone.camera_photo']]));
  assert.ok(s.can.some((t) => /Send text messages/.test(t)) && s.can.some((t) => /camera/.test(t)));
});
test('opening the mail app for the person to confirm is not an outbound sink', () => {
  assert.equal(F.safety.summarize(build('trigger.sms', [['email.compose']])).flows.length, 0);
});
test('a private source in one parallel branch does not flag a sink in a sibling branch', () => {
  const ir = F.newIR('t'); const mk = (t) => { const n = F.makeNode(ir, t, {}); ir.nodes.push(n); return n; }; const t = mk('trigger.manual'); const p = mk('flow.parallel'); F.connect(ir, t.id, 'next', p.id);
  const a = mk('phone.call_log'), b = mk('phone.sms_send'); F.connect(ir, p.id, 'p1', a.id); F.connect(ir, p.id, 'p2', b.id);
  assert.equal(F.safety.summarize(ir).flows.length, 0);
});
test('WhatsApp auto-send is reported as pressing buttons and as an outbound send', () => {
  const on = F.safety.summarize(build('trigger.manual', [['whatsapp.open', { to: '923001234567', text: 'x', autoSend: 'true' }]]));
  assert.ok(on.can.some((c) => /pressing Send/.test(c)));
  assert.ok(on.can.some((c) => /press buttons/.test(c)));
  const off = F.safety.summarize(build('trigger.manual', [['whatsapp.open', { to: '923001234567', text: 'x' }]]));
  assert.ok(!off.can.some((c) => /pressing Send/.test(c)));
});
