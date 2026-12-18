const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const fs = require('fs');
globalThis.Flow = {};
const J = (f) => require(path.join(__dirname, '../assets/www/js', f));
['expr.js', 'core.js', 'connectors.js', 'integrations.js', 'computer.js', 'docs.js', 'phone.js', 'catalog.js', 'flowscript.js', 'engine.js'].forEach(J);
const F = globalThis.Flow;
const phone = { reqs: [], shells: [], answer: null };
globalThis.FlowBridge = {
  battery: () => JSON.stringify({ ok: true, level: 50, charging: false }), network: () => JSON.stringify({ ok: true, online: true, type: 'wifi' }),
  notificationsEnabled: () => JSON.stringify({ ok: true, enabled: true }), secretList: () => JSON.stringify({ ok: true, names: ['mailpw'] }),
  permissions: () => JSON.stringify({ ok: true }), watch: () => JSON.stringify({ ok: true }),
  deviceStart: (id, req) => { const r = JSON.parse(req); phone.reqs.push(r); const a = phone.answer ? phone.answer(r) : { ok: true }; setTimeout(() => globalThis.__flowNative.result(id, JSON.stringify(a)), 2); },
  shellStart: (id, req) => { phone.shells.push(JSON.parse(req)); setTimeout(() => globalThis.__flowNative.result(id, JSON.stringify({ ok: true, stdout: '', stderr: '', code: 0 })), 2); },
  smtpStart: (id, req) => { phone.smtp = JSON.parse(req); setTimeout(() => globalThis.__flowNative.result(id, JSON.stringify(phone.smtpAnswer || { ok: true, recipients: 2 })), 2); },
  httpCancel: () => {}, notify: () => JSON.stringify({ ok: true }),
};
const compile = (body) => { const r = F.compile('workflow "p' + Math.random().toString(36).slice(2, 6) + '" {\n' + body + '\n}', { env: { secrets: [] } }); assert.ok(r.ok, JSON.stringify(r.diagnostics)); return r.ir; };
const run = async (body, trigger) => { phone.reqs = []; phone.shells = []; const x = await F.engine.run(compile(body), { trigger: trigger || { type: 'manual' } }); return x; };
const phoneNodes = () => Object.values(F.MANIFESTS).filter((m) => F.CONNECTORS[m.type] && m.targets && m.fields.some((f) => f.k === 'saveAs') && /^phone\./.test(m.type));

test('every phone action maps to an action the Android code really handles', () => {
  const java = fs.readFileSync(path.join(__dirname, '../src/app/flow/Device.java'), 'utf8');
  const handled = new Set((java.match(/case "([a-z_.]+)":/g) || []).map((s) => /"(.*)"/.exec(s)[1]));
  const nodes = phoneNodes(); assert.ok(nodes.length >= 60, 'only ' + nodes.length + ' phone nodes');
  for (const m of nodes) { if (m.type === 'phone.input') continue; assert.ok(m.action === undefined || handled.has(m.action), m.type + ' → ' + m.action); }
});

test('every phone node compiles from FlowScript and survives a round trip', () => {
  const lines = [];
  for (const m of phoneNodes()) {
    const args = m.fields.filter((f) => f.req && f.k !== 'saveAs').map((f) => f.k + ': ' + (f.t === 'number' ? '1' : f.t === 'select' ? JSON.stringify(f.opts[0][0]) : '"x"'));
    lines.push('  ' + m.fn + '(' + args.join(', ') + ')');
  }
  const src = 'workflow "all" {\n  when manual\n' + lines.join('\n') + '\n}';
  const r = F.compile(src, { env: { secrets: [] } }); assert.ok(r.ok, JSON.stringify(r.diagnostics.slice(0, 3)));
  const back = F.compile(F.decompile(r.ir).source, { env: { secrets: [] } }); assert.ok(back.ok, JSON.stringify(back.diagnostics.slice(0, 3)));
  assert.strictEqual(F.signature(back.ir), F.signature(r.ir));
});

test('phone nodes declare the access they need, so Flow can ask before running', () => {
  const v = F.validate(compile(`when manual\nphone.sms_send(to: "+15551234567", text: "hi")\nscreen.tap(text: "Send")\nphone.brightness(percent: 40)`));
  for (const k of ['sendSms', 'accessibility', 'writeSettings']) assert.ok(v.permissions.includes('android.access.' + k), k + ' in ' + v.permissions.join());
});

test('sms, flashlight and volume send the right request', async () => {
  const x = await run(`when manual
phone.sms_send(to: "+923001234567", text: "Hello \${1 + 1}")
phone.flashlight(mode: "blink", times: 2)
phone.volume(stream: "ring", change: "set", percent: 30)`);
  assert.equal(x.status, 'SUCCEEDED', JSON.stringify(x.error));
  assert.deepEqual(phone.reqs.map((r) => r.action), ['sms.send', 'flashlight', 'volume.set']);
  assert.equal(phone.reqs[0].text, 'Hello 2'); assert.equal(phone.reqs[0].to, '+923001234567'); assert.equal(phone.reqs[2].percent, 30);
  assert.ok(!('saveAs' in phone.reqs[0]));
});

test('results reach later steps', async () => {
  phone.answer = (r) => r.action === 'contacts.find' ? { ok: true, items: [{ name: 'Sara', number: '+9233' }], count: 1, first: { name: 'Sara', number: '+9233' } } : { ok: true };
  const x = await run(`when manual
set c = phone.contact(query: "Sara")
phone.sms_send(to: c.first.number, text: "hi")`);
  phone.answer = null;
  assert.equal(x.status, 'SUCCEEDED', JSON.stringify(x.error));
  assert.equal(phone.reqs[1].to, '+9233');
});

test('a missing permission fails with a message that says what to allow', async () => {
  phone.answer = () => ({ ok: false, code: 'D001', error: 'Sending a text message needs a permission Flow does not have yet.', hint: 'Allow it in Flow → Settings → Connections and access, then run again.', need: 'sendSms' });
  const x = await run(`when manual\nphone.sms_send(to: "+15551234567", text: "hi")`);
  phone.answer = null;
  assert.equal(x.status, 'FAILED'); assert.match(x.error.message, /permission/); assert.match(x.error.hint || '', /Connections and access/);
});

test('calendar, intent, input and file steps shape their requests', async () => {
  const x = await run(`when manual
phone.event_add(title: "Interview", start: "2026-12-24 09:30", minutes: 45, reminderMinutes: 15)
phone.send_intent(intentAction: "android.intent.action.VIEW", data: "https://example.com", extras: { "count:int": "3", name: "x" })
screen.input(what: "tap", x: 100, y: 200)
screen.input(what: "text", value: "it's a test")
screen.input(what: "key", key: "home")
file.write(path: "notes/a.txt", text: "hello", append: "true")`);
  assert.equal(x.status, 'SUCCEEDED', JSON.stringify(x.error));
  assert.equal(phone.reqs[0].start, Date.parse('2026-12-24 09:30')); assert.equal(phone.reqs[0].minutes, 45);
  assert.equal(phone.reqs[1].extras['count:int'], '3'); assert.equal(phone.reqs[1].intentAction, 'android.intent.action.VIEW');
  assert.deepEqual(phone.shells.map((s) => s.command), ['input tap 100 200', "input text 'it'\\''s%sa%stest'", 'input keyevent 3']);
  assert.ok(phone.shells.every((s) => s.as === 'root'));
  assert.equal(phone.reqs[2].append, true);
});

test('app opened trigger matches by app name or package', () => {
  const ev = { type: 'app', pkg: 'com.instagram.android', app: 'Instagram' };
  assert.ok(F.nativeMatches('trigger.app_opened', { app: 'insta' }, ev)); assert.ok(F.nativeMatches('trigger.app_opened', {}, ev)); assert.ok(!F.nativeMatches('trigger.app_opened', { app: 'whatsapp' }, ev));
});

test('meeting template silences only while an event is on', async () => {
  const src = fs.readFileSync(path.join(__dirname, '../assets/www/js/templates.js'), 'utf8');
  const body = /workflow "Silence in meetings" \{([\s\S]*?)\n\}\n/.exec(src)[1].replace(/^\s*every 5 minutes\n/, 'when manual\n').replace(/\\\$/g, '$');
  const go = async (start, end) => { phone.answer = (r) => r.action === 'calendar.events' ? { ok: true, count: 1, items: [], next: { start, end } } : { ok: true }; const x = await run(body); phone.answer = null; assert.equal(x.status, 'SUCCEEDED', JSON.stringify(x.error)); return phone.reqs.filter((r) => r.action === 'ringer').length; };
  assert.equal(await go(Date.now() - 1000, Date.now() + 600000), 1);
  assert.equal(await go(Date.now() + 3600000, Date.now() + 7200000), 0);
});

test('email.send picks the provider settings and hands the native side one request', async () => {
  const x = await run(`when manual
email.send(provider: "gmail", user: "me@gmail.com", passwordSecret: "mailpw", to: "a@x.com, b@x.com", subject: "Hi \${1 + 1}", text: "Body")`);
  assert.equal(x.status, 'SUCCEEDED', JSON.stringify(x.error));
  assert.equal(phone.smtp.host, 'smtp.gmail.com'); assert.equal(phone.smtp.port, 465); assert.equal(phone.smtp.security, 'ssl');
  assert.equal(phone.smtp.subject, 'Hi 2'); assert.equal(phone.smtp.from, 'me@gmail.com'); assert.equal(phone.smtp.passwordSecret, 'mailpw');
  const y = await run(`when manual
email.send(provider: "outlook", user: "me@outlook.com", passwordSecret: "mailpw", to: "a@x.com", subject: "s", text: "t")`);
  assert.equal(phone.smtp.host, 'smtp-mail.outlook.com'); assert.equal(phone.smtp.security, 'starttls');
  phone.smtpAnswer = { ok: false, code: 'E_AUTH', error: 'The mail server refused the login' };
  const z = await run(`when manual
email.send(provider: "gmail", user: "me@gmail.com", passwordSecret: "mailpw", to: "a@x.com", subject: "s", text: "t")`);
  phone.smtpAnswer = null; assert.equal(z.status, 'FAILED'); assert.match(z.error.message, /refused the login/);
});
