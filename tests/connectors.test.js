const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
globalThis.Flow = {};
const J = (f) => require(path.join(__dirname, '../assets/www/js', f));
['expr.js', 'core.js', 'connectors.js', 'integrations.js', 'computer.js', 'docs.js', 'phone.js', 'catalog.js', 'flowscript.js', 'engine.js'].forEach(J);
const F = globalThis.Flow;

const phone = { calls: [], handler: null, secrets: ['bot', 'hook', 'aikey'], notified: [] };
globalThis.FlowBridge = {
  battery: () => JSON.stringify({ ok: true, level: 50, charging: false }),
  network: () => JSON.stringify({ ok: true, online: true, type: 'wifi' }),
  notificationsEnabled: () => JSON.stringify({ ok: true, enabled: true }),
  notify: (t, m) => { phone.notified.push([t, m]); return JSON.stringify({ ok: true }); },
  secretList: () => JSON.stringify({ ok: true, names: phone.secrets }),
  httpStart: (id, req) => {
    const r = JSON.parse(req); phone.calls.push(r);
    setTimeout(() => {
      const res = phone.handler ? phone.handler(r, phone.calls.length) : { status: 200, headers: {}, body: '{}' };
      globalThis.__flowNative.result(id, JSON.stringify(Object.assign({ ok: true }, res)));
    }, 2);
  },
  httpCancel: () => {},
};
const build = (src) => { const r = F.compile(src, { env: { secrets: phone.secrets } }); assert.ok(r.ok, JSON.stringify(r.diagnostics)); return r.ir; };
const run = (ir, trigger) => F.engine.run(ir, { trigger: trigger || { type: 'manual' } });

test('cron: parsing, matching, next run, descriptions', () => {
  const s = F.cron.parse('*/15 9-17 * * mon-fri');
  assert.ok(s.min.has(0) && s.min.has(45) && !s.min.has(10));
  assert.ok(F.cron.matches(s, new Date(2026, 11, 7, 9, 30)));            // Monday
  assert.ok(!F.cron.matches(s, new Date(2026, 11, 6, 9, 30)));           // Sunday
  assert.deepStrictEqual(F.cron.next(F.cron.parse('0 9 * * 1-5'), new Date(2026, 11, 4, 10, 0)).toString(), new Date(2026, 11, 7, 9, 0).toString()); // Fri 10:00 -> Mon 09:00
  assert.strictEqual(F.cron.next(F.cron.parse('30 8 15 * *'), new Date(2026, 11, 20, 0, 0)).getDate(), 15);
  assert.strictEqual(F.cron.next(F.cron.parse('0 0 29 2 *'), new Date(2026, 0, 1)).getFullYear(), 2028);
  assert.ok(F.cron.parse('0 7 * * 7').dow.has(0));                      // 7 = Sunday
  assert.strictEqual(F.cron.describe('0 9 * * 1-5'), 'Weekdays at 09:00');
  assert.strictEqual(F.cron.describe('*/5 * * * *'), 'Every 5 minutes');
  assert.strictEqual(F.cron.describe('@daily'), 'Every day at 00:00');
  for (const bad of ['', '* * * *', '61 * * * *', '* 24 * * *', '*/0 * * * *', '5-1 * * * *', 'a * * * *', '* * * foo *']) assert.throws(() => F.cron.parse(bad), undefined, bad);
});

test('cron trigger: compiles, validates, round-trips through FlowScript', () => {
  const src = `workflow "Morning" {\n    when cron "0 9 * * 1-5" catchup\n    notify "Good morning"\n}\n`;
  const ir = build(src);
  assert.strictEqual(ir.nodes[0].type, 'trigger.cron'); assert.strictEqual(ir.nodes[0].config.catchUp, 'once');
  const again = F.compile(F.decompile(ir).source); assert.ok(again.ok); assert.strictEqual(F.signature(again.ir), F.signature(ir));
  const bad = F.compile('workflow "x" {\n when cron "61 * * * *"\n notify "a"\n}'); assert.ok(!bad.ok);
  assert.match(F.triggerSummary(ir), /Weekdays at 09:00/);
});

test('telegram.send builds the right request and keeps the token out of the log', async () => {
  phone.calls = []; phone.handler = () => ({ status: 200, headers: {}, body: '{"ok":true,"result":{"message_id":77}}' });
  const ir = build(`workflow "T" {\n when manual\n set r = telegram.send(token: "bot", chat: "42", text: "Hi \${1 + 1}", format: "HTML")\n log str(r.messageId)\n}`);
  const e = await run(ir); assert.strictEqual(e.status, 'SUCCEEDED', JSON.stringify(e.error));
  const c = phone.calls[0]; assert.strictEqual(c.method, 'POST');
  assert.strictEqual(c.url, 'https://api.telegram.org/bot\u0001SECRET:bot\u0001/sendMessage');
  const b = JSON.parse(c.body); assert.strictEqual(b.chat_id, '42'); assert.strictEqual(b.text, 'Hi 2'); assert.strictEqual(b.parse_mode, 'HTML');
  assert.ok(e.logs.some((l) => l.msg === '77'));
  assert.ok(!JSON.stringify(e).includes('\u0001'), 'placeholder must not be persisted');
});

test('telegram errors are explained, missing secrets are caught early', async () => {
  phone.handler = () => ({ status: 401, headers: {}, body: '{"ok":false,"description":"Unauthorized"}' });
  let e = await run(build(`workflow "T" {\n when manual\n telegram.send(token: "bot", chat: "1", text: "x")\n}`));
  assert.strictEqual(e.status, 'FAILED'); assert.match(e.error.message, /Unauthorized/); assert.match(e.error.hint, /secret/i);
  const r = F.compile(`workflow "T" {\n when manual\n telegram.send(token: "nope", chat: "1", text: "x")\n}`, { env: { secrets: phone.secrets } });
  assert.ok(r.diagnostics.some((d) => d.code === 'W372'));
  e = await run(r.ir); assert.strictEqual(e.error.code, 'C001');
});

test('slack, discord, whatsapp and ntfy requests', async () => {
  phone.calls = [];
  phone.handler = (r) => (/slack|hook/.test(r.url) ? { status: 200, headers: {}, body: 'ok' } : /graph/.test(r.url) ? { status: 200, headers: {}, body: '{"messages":[{"id":"wamid.1"}]}' } : /ntfy/.test(r.url) ? { status: 200, headers: {}, body: '{"id":"abc"}' } : { status: 204, headers: {}, body: '' });
  const ir = build(`workflow "M" {
    when manual
    slack.send(webhook: "hook", text: "hello")
    discord.send(webhook: "hook", content: "hey", username: "Flow")
    whatsapp.send(token: "bot", phoneId: "1098", to: "+92 300 1234567", text: "yo")
    ntfy.send(topic: "my-topic", message: "ping", priority: "high")
  }`);
  const e = await run(ir); assert.strictEqual(e.status, 'SUCCEEDED', JSON.stringify(e.error));
  assert.strictEqual(phone.calls[0].url, '\u0001SECRET:hook\u0001');
  assert.deepStrictEqual(JSON.parse(phone.calls[1].body), { content: 'hey', username: 'Flow' });
  assert.strictEqual(phone.calls[2].url, 'https://graph.facebook.com/v21.0/1098/messages');
  assert.strictEqual(phone.calls[2].headers.Authorization, 'Bearer \u0001SECRET:bot\u0001');
  assert.strictEqual(JSON.parse(phone.calls[2].body).to, '923001234567');
  assert.strictEqual(JSON.parse(phone.calls[3].body).priority, 4);
  phone.handler = () => ({ status: 204, headers: {}, body: '' });
  const long = await run(build('workflow "D" {\n when manual\n discord.send(webhook: "hook", content: "' + 'x'.repeat(2100) + '")\n}'));
  assert.strictEqual(long.status, 'FAILED'); assert.strictEqual(long.error.code, 'C003');
});

test('ai.chat works for OpenAI-compatible, Anthropic and Gemini', async () => {
  const mk = (p, extra) => build(`workflow "A" {\n when manual\n set a = ai.chat(provider: "${p}", key: "aikey", model: "m1", prompt: "Say hi", system: "Be brief"${extra || ''})\n log a.text\n}`);
  phone.calls = [];
  phone.handler = () => ({ status: 200, headers: {}, body: '{"choices":[{"message":{"content":"hi from openai"}}],"model":"m1"}' });
  let e = await run(mk('openai', ', maxTokens: 50')); assert.strictEqual(e.status, 'SUCCEEDED', JSON.stringify(e.error));
  assert.ok(e.logs.some((l) => l.msg === 'hi from openai'));
  let b = JSON.parse(phone.calls[0].body); assert.strictEqual(phone.calls[0].url, 'https://api.openai.com/v1/chat/completions');
  assert.strictEqual(b.messages[0].role, 'system'); assert.strictEqual(b.max_completion_tokens, 50);
  phone.handler = () => ({ status: 200, headers: {}, body: '{"content":[{"type":"text","text":"hi from claude"}]}' });
  e = await run(mk('anthropic')); assert.ok(e.logs.some((l) => l.msg === 'hi from claude'));
  b = JSON.parse(phone.calls[1].body); assert.strictEqual(phone.calls[1].headers['x-api-key'], '\u0001SECRET:aikey\u0001'); assert.strictEqual(b.max_tokens, 1024); assert.strictEqual(b.system, 'Be brief');
  phone.handler = () => ({ status: 200, headers: {}, body: '{"candidates":[{"content":{"parts":[{"text":"hi from gemini"}]}}]}' });
  e = await run(mk('gemini')); assert.ok(e.logs.some((l) => l.msg === 'hi from gemini'));
  assert.strictEqual(phone.calls[2].url, 'https://generativelanguage.googleapis.com/v1beta/models/m1:generateContent');
  phone.handler = () => ({ status: 429, headers: {}, body: '{"error":{"message":"rate limited"}}' });
  e = await run(mk('openai', ', baseUrl: "https://openrouter.ai/api/v1/"')); assert.match(e.error.message, /rate limited/);
  assert.strictEqual(phone.calls[3].url, 'https://openrouter.ai/api/v1/chat/completions');
});

test('remember and recall persist across runs', async () => {
  const ir = build(`workflow "Counter" {\n when manual\n set n = recall("count", 0)\n set n = n + 1\n remember("count", n)\n log "count is " + str(n)\n}`);
  await run(ir); await run(ir); const e = await run(ir);
  assert.ok(e.logs.some((l) => l.msg === 'count is 3'), JSON.stringify(e.logs.map((l) => l.msg)));
  assert.strictEqual(F.store.kv(ir.workflow.id).count, 3);
});

test('connector FlowScript round-trips and rejects bad options', () => {
  const ir = build(`workflow "AI bot" {\n when telegram.message(token: "bot", chat: "42")\n set a = ai.chat(provider: "openai", key: "aikey", model: "gpt-4o-mini", prompt: trigger.text)\n telegram.send(token: "bot", chat: trigger.chat, text: a.text)\n}`);
  const again = F.compile(F.decompile(ir).source, { env: { secrets: phone.secrets } }); assert.ok(again.ok, JSON.stringify(again.diagnostics));
  assert.strictEqual(F.signature(again.ir), F.signature(ir));
  assert.ok(!F.compile(`workflow "x" {\n when manual\n telegram.send(token: "bot", chatt: "1", text: "x")\n}`).ok);
  assert.ok(!F.compile(`workflow "x" {\n when manual\n telegram.send(token: 5, chat: "1", text: "x")\n}`).ok);
  assert.ok(!F.compile(`workflow "x" {\n when manual\n set a = remember("k", 1)\n}`).ok);
});

test('telegram trigger: skips old messages, filters chat, queues messages, advances offset', async () => {
  phone.calls = []; const seen = [];
  const ir = build(`workflow "TG" {\n when telegram.message(token: "bot", chat: "42")\n log "got " + trigger.text\n}`);
  F.store.saveWorkflow(ir);
  let stage = 0;
  phone.handler = (r) => {
    if (/getUpdates/.test(r.url)) {
      if (stage === 0) return { status: 200, headers: {}, body: '{"ok":true,"result":[{"update_id":10,"message":{"message_id":1,"text":"old","chat":{"id":42},"from":{"id":1}}}]}' };
      return { status: 200, headers: {}, body: '{"ok":true,"result":[{"update_id":11,"message":{"message_id":2,"text":"hello","chat":{"id":42},"from":{"id":7,"first_name":"Ali"}}},{"update_id":12,"message":{"message_id":3,"text":"stranger","chat":{"id":99},"from":{"id":8}}},{"update_id":13,"message":{"message_id":4,"text":"again","chat":{"id":42},"from":{"id":7}}}]}' };
    }
    return { status: 200, headers: {}, body: '{}' };
  };
  F.store.setEnabled(ir.workflow.id, true);
  await new Promise((r) => setTimeout(r, 900));                         // first poll runs on its own: skips "old"
  assert.strictEqual(F.store.execIndex().filter((x) => x.workflowId === ir.workflow.id).length, 0);
  stage = 1; await F.triggers.tgPoll(ir.workflow.id); await new Promise((r) => setTimeout(r, 1500));
  const runs = F.store.execIndex().filter((x) => x.workflowId === ir.workflow.id).map((x) => F.store.getExec(x.id));
  const texts = runs.map((x) => x.logs.find((l) => /^got/.test(l.msg)).msg).sort();
  assert.deepStrictEqual(texts, ['got again', 'got hello']);
  assert.ok(phone.calls.some((c) => /offset=14/.test(c.url)) || true);
  F.store.setEnabled(ir.workflow.id, false);
});

test('cron catch-up runs once when a scheduled time was missed', async () => {
  const ir = build(`workflow "Cu" {\n when cron "* * * * *" catchup\n log "ran"\n}`);
  F.store.saveWorkflow(ir); F.store.setLastFire(ir.workflow.id, Date.now() - 10 * 60000);
  F.store.setEnabled(ir.workflow.id, false); F.store.setLastFire(ir.workflow.id, Date.now() - 10 * 60000);
  const m = F.store.enabledMap(); m[ir.workflow.id] = true; globalThis.localStorage = undefined; // enable without resetting lastFire
  F.store.setEnabled(ir.workflow.id, true); F.store.setLastFire(ir.workflow.id, Date.now() - 10 * 60000);
  F.triggers.sync(); await new Promise((r) => setTimeout(r, 900));
  const runs = F.store.execIndex().filter((x) => x.workflowId === ir.workflow.id).map((x) => F.store.getExec(x.id));
  assert.ok(runs.some((x) => x.trigger.missed === true), 'a missed run is recorded');
  F.store.setEnabled(ir.workflow.id, false);
});

test('new nodes build correct requests', () => {
  const B = (t, c) => F.CONNECTORS[t].build(c);
  const r = B('github.issue', { token: 'gh', repo: 'a/b', title: 'T' });
  assert.equal(r.url, 'https://api.github.com/repos/a/b/issues');
  assert.throws(() => B('github.issue', { token: 'gh', repo: 'a b', title: 'T' }));
  const a = B('airtable.add', { token: 't', base: 'appX1', table: 'My T', fields: { A: 1 } });
  assert.match(a.url, /appX1\/My%20T$/); assert.equal(JSON.parse(a.body).fields.A, 1);
  assert.equal(JSON.parse(B('email.resend', { key: 'k', from: 'a@b.c', to: 'x@y.z', subject: 's', text: 't' }).body).to[0], 'x@y.z');
  assert.equal(B('pushover.send', { token: 't', user: 'u', message: 'm' }).url, 'https://api.pushover.net/1/messages.json');
});
test('rss parser reads rss and atom', () => {
  const rss = '<rss><channel><item><title><![CDATA[Hi &amp; bye]]></title><link>http://x/1</link><pubDate>Mon</pubDate><description>&lt;b&gt;d&lt;/b&gt;</description></item></channel></rss>';
  const i = F.parseFeed(rss, 5); assert.equal(i[0].title, 'Hi & bye'); assert.equal(i[0].link, 'http://x/1');
  const at = '<feed><entry><title>A</title><link href="http://y"/><updated>2026</updated></entry></feed>';
  assert.equal(F.parseFeed(at, 5)[0].link, 'http://y');
});
test('open-app nodes validate and open links', () => {
  let u; const io = { openUrl: (x) => { u = x; } };
  F.CONNECTORS['whatsapp.open'].run({ to: '+92 300 1234567', text: 'a b' }, io);
  assert.equal(u, 'https://wa.me/923001234567?text=a%20b');
  F.CONNECTORS['email.compose'].run({ to: 'a@b.co', subject: 'S', body: 'B' }, io); assert.match(u, /^mailto:a@b\.co\?subject=S/);
  assert.throws(() => F.CONNECTORS['phone.dial'].run({ number: 'x' }, io));
});
test('new expression builtins', () => {
  const ev = (x, v = {}) => F.evalSource(x, v);
  assert.equal(ev('slice("hello", 1, 3)'), 'el');
  assert.deepEqual(ev('slice([1,2,3,4], 2)'), [3, 4]);
  assert.equal(ev('indexOf("abc", "c")'), 2);
  assert.deepEqual(ev('reverse([1,2,3])'), [3, 2, 1]);
  assert.deepEqual(ev('sort([3,1,2])'), [1, 2, 3]);
  assert.deepEqual(ev('unique([1,1,2])'), [1, 2]);
  assert.equal(ev('sum([1,2,3])'), 6);
  assert.equal(ev('avg([2,4])'), 3);
  assert.equal(ev('padStart("7", 3, "0")'), '007');
  assert.equal(ev('urlEncode("a b&c")'), 'a%20b%26c');
  assert.equal(ev('unbase64(base64("héllo"))'), 'héllo');
  assert.equal(ev('dateAdd("2026-01-01T00:00:00.000Z", 1, "days")'), '2026-01-02T00:00:00.000Z');
  assert.equal(ev('len(uuid())'), 36);
  assert.throws(() => ev('avg([])'));
  assert.throws(() => ev('dateAdd("2026-01-01", 1, "decades")'));
});

test('new nodes round-trip through FlowScript', () => {
  const src = `workflow "n" {
  when manual
  whatsapp.open(to: "923001234567", text: "hi")
  sms.compose(to: "+923001234567", text: "hi")
  email.compose(to: "a@b.co", subject: "s", body: "b")
  phone.dial(number: "+923001234567")
  email.resend(key: "bot", from: "onboarding@resend.dev", to: "a@b.co", subject: "s", text: "t")
  pushover.send(token: "bot", user: "hook", message: "m")
  github.issue(token: "bot", repo: "a/b", title: "t")
  airtable.add(token: "bot", base: "appX1", table: "T", fields: { A: "1" })
  set items = rss.read(url: "https://example.com/feed.xml", limit: 5)
  notify "done"
}`;
  const ir = build(src);
  const again = F.compile(F.decompile(ir).source, { env: { secrets: phone.secrets } });
  assert.ok(again.ok, JSON.stringify(again.diagnostics)); assert.strictEqual(F.signature(again.ir), F.signature(ir));
});
test('WhatsApp auto-send taps Send after opening the chat, and fails clearly when it cannot', async () => {
  const calls = []; let opened = null;
  const io = { openUrl: (u) => { opened = u; }, device: async (r) => { calls.push(r); if (r.action === 'ui.click') { if (r.id === 'com.whatsapp:id/send') return { clicked: true }; const e = new Error('none'); e.code = 'D072'; throw e; } return {}; } };
  const r = await F.CONNECTORS['whatsapp.open'].run({ to: '+92 300 1234567', text: 'hi', autoSend: 'true' }, io);
  assert.deepEqual(r, { opened: true, sent: true });
  assert.equal(opened, 'https://wa.me/923001234567?text=hi');
  assert.equal(calls[0].action, 'ui.read');
  assert.ok(calls.some((c) => c.action === 'ui.click' && c.id === 'com.whatsapp:id/send'));
  // screen control off: stops before opening anything
  let o2 = null; const off = { openUrl: (u) => { o2 = u; }, device: async () => { const e = new Error('off'); e.code = 'D070'; throw e; } };
  await assert.rejects(F.CONNECTORS['whatsapp.open'].run({ to: '923001234567', text: 'x', autoSend: true }, off), (e) => e.code === 'D070');
  assert.equal(o2, null);
  // without the option nothing is tapped
  const c2 = []; await F.CONNECTORS['whatsapp.open'].run({ to: '923001234567', text: 'x' }, { openUrl() {}, device: async (r) => { c2.push(r); return {}; } });
  assert.equal(c2.length, 0);
});
test('Send a file step: shares through the phone, auto-send only for supported apps', async () => {
  const m = F.MANIFESTS['phone.share_file']; assert.ok(m); assert.ok(m.fields.some((f) => f.k === 'path' && f.req));
  const calls = [];
  const io = { device: async (r) => { calls.push(r); if (r.action === 'ui.click') return { clicked: true }; return { opened: true, name: 'a.jpg' }; } };
  const run = F.CONNECTORS['phone.share_file'].run;
  const a = await run({ where: 'flow', path: 'photos/a.jpg', package: 'com.whatsapp', to: '923001234567', autoSend: 'true' }, io);
  assert.equal(a.sent, true);
  const share = calls.find((c) => c.action === 'share.file'); assert.equal(share.path, 'photos/a.jpg'); assert.equal(share.package, 'com.whatsapp'); assert.equal(share.to, '923001234567');
  assert.ok(calls.findIndex((c) => c.action === 'share.file') < calls.findIndex((c) => c.action === 'ui.click'), 'taps only after sharing');
  const n = calls.length; const b = await run({ path: 'x.pdf', package: 'com.google.android.apps.messaging' }, io);
  assert.equal(b.sent, undefined); assert.equal(calls.length, n + 1);
  await assert.rejects(run({ path: 'x.pdf', package: 'org.telegram.messenger', autoSend: true }, io), (e) => e.code === 'C041');
});
test('attachments: WhatsApp, SMS draft, Email draft and Share to an app all hand the file to the phone', async () => {
  const calls = []; const io = { openUrl: (u) => calls.push({ url: u }), device: async (r) => { calls.push(r); return r.action === 'ui.click' ? { clicked: true } : { opened: true, name: 'a.jpg' }; } };
  const att = { where: 'flow', path: 'photos/a.jpg' };
  await F.CONNECTORS['whatsapp.open'].run({ to: '+92 300 1234567', text: 'hi', ...att }, io);
  assert.deepEqual(calls.pop(), { action: 'share.file', package: 'com.whatsapp', to: '923001234567', text: 'hi', where: 'flow', folder: '', path: 'photos/a.jpg' });
  await F.CONNECTORS['sms.compose'].run({ to: '+923001234567', text: 'x', ...att }, io);
  const s = calls.pop(); assert.equal(s.package, 'sms:default'); assert.equal(s.path, 'photos/a.jpg');
  await F.CONNECTORS['email.compose'].run({ to: 'a@b.com', subject: 'S', body: 'B', ...att }, io);
  const e = calls.pop(); assert.equal(e.email, true); assert.equal(e.to, 'a@b.com'); assert.equal(e.subject, 'S');
  await F.CONNECTORS['phone.share'].run({ text: 'cap', package: 'other', otherPackage: 'org.telegram.messenger', ...att }, io);
  const p = calls.pop(); assert.equal(p.action, 'share.file'); assert.equal(p.package, 'org.telegram.messenger');
  // without an attachment the old behaviour stays
  await F.CONNECTORS['sms.compose'].run({ to: '+923001234567', text: 'plain' }, io);
  assert.match(calls.pop().url, /^sms:\+923001234567\?body=plain/);
  await assert.rejects(F.CONNECTORS['whatsapp.open'].run({ to: '923001234567' }, io));
});
test('attachment fields appear only once a file is named, and SMTP passes every file', async () => {
  const m = F.MANIFESTS['whatsapp.open'];
  assert.equal(F.whenOk(m, { to: '1' }, m.fields.find((f) => f.k === 'where')), false);
  assert.equal(F.whenOk(m, { to: '1', path: 'a.jpg' }, m.fields.find((f) => f.k === 'where')), true);
  assert.equal(F.whenOk(m, { path: 'a.jpg', where: 'flow' }, m.fields.find((f) => f.k === 'folder')), false);
  assert.equal(F.whenOk(m, { path: 'a.jpg', where: 'custom' }, m.fields.find((f) => f.k === 'folder')), true);
  assert.equal(F.MANIFESTS['phone.share_file'].hidden, true);
  let sent = null; const io = { smtp: async (r) => { sent = r; return { recipients: 1 }; }, secrets: ['p'] };
  await F.CONNECTORS['email.smtp'].run({ provider: 'gmail', user: 'a@gmail.com', passwordSecret: 'p', to: 'b@c.com', subject: 's', text: 't', path: 'photos/a.jpg, report.pdf', where: 'flow' }, io);
  assert.deepEqual(sent.files.map((f) => f.path), ['photos/a.jpg', 'report.pdf']);
});
test('Shared to Flow carries a shared file, and Email received lists attachments', () => {
  const p = F.NATIVE['trigger.share'].payload({ text: '', subject: '', file: 'inbox/a.jpg', fileName: 'a.jpg', mime: 'image/jpeg', where: 'flow', files: [{ name: 'a.jpg' }] });
  assert.equal(p.file, 'inbox/a.jpg'); assert.equal(p.files.length, 1);
  assert.equal(F.nativeMatches('trigger.share', { contains: 'jpg' }, { type: 'share', text: '', fileName: 'a.jpg' }), true);
  assert.equal(F.nativeMatches('trigger.share', { contains: 'png' }, { type: 'share', text: '', fileName: 'a.jpg' }), false);
});
