const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
globalThis.Flow = {};
const J = (f) => require(path.join(__dirname, '../assets/www/js', f));
['expr.js', 'core.js', 'connectors.js', 'integrations.js', 'computer.js', 'docs.js', 'phone.js', 'catalog.js', 'flowscript.js', 'engine.js'].forEach(J);
const F = globalThis.Flow;
const SECRETS = ['gmail_pw', 'slack_bot', 'dc_bot', 'tg', 'gsa'];
const compile = (src) => F.compile('workflow "t" {\n' + src.replace(/\n$/, '') + '\n}', { env: { secrets: SECRETS } });
const P = F.POLLERS;

test('regex helpers: find, findAll, matches, and guard rails', () => {
  const ev = (e) => F.evalSource(e, {});
  assert.equal(ev('find("Interview on 14 Dec at 3:30 PM", "(\\\\d{1,2}:\\\\d{2}\\\\s?(?:am|pm)?)")'), '3:30 PM');
  assert.deepEqual(ev('findAll("a1 b22 c333", "\\\\d+")'), ['1', '22', '333']);
  assert.equal(ev('matches("Hello", "^hel")'), true);
  assert.equal(ev('find("abc", "x")'), null);
  assert.throws(() => ev('find("aaaa", "(a+)+$")'), /repeats a repeat/);
  assert.throws(() => ev('find("a", "(")'), /not valid/);
  assert.ok(compile('when manual\nset t = find("x", "y")\nlog t\n').ok);
});

test('email trigger: compiles, round-trips, learns baseline then returns only new mail', async () => {
  const src = 'when email.received(host: "imap.gmail.com", user: "me@gmail.com", passwordSecret: "gmail_pw", subject: "interview", poll: 60)\n\nnotify "x"\n';
  const r = compile(src);
  assert.ok(r.ok, JSON.stringify(r.diagnostics));
  assert.equal(r.ir.nodes.find((n) => n.kind === 'trigger').type, 'trigger.email');
  const back = F.decompile(r.ir).source;
  assert.match(back, /when email\.received\(/);
  assert.match(back, /subject: "interview"/);
  assert.match(back, /passwordSecret: "gmail_pw"/);
  assert.ok(F.compile(back, { env: { secrets: SECRETS } }).ok);
  const c = r.ir.nodes.find((n) => n.kind === 'trigger').config;
  const seen = [];
  const io = { secrets: SECRETS, mail: async (q) => { seen.push(q); return q.baseline ? { uidValidity: 7, uidNext: 14, cursor: 14, messages: [] } : { uidValidity: 7, uidNext: 16, cursor: 16, messages: [{ uid: 14, from: 'hr@x.com', fromName: 'HR', subject: 'Interview Friday', date: '2026-12-09T10:00:00Z', text: 'Friday 3pm', messageId: '<a>', attachments: 0 }] }; } };
  const a = await P['trigger.email'](c, null, io);
  assert.deepEqual(a.events, []); assert.deepEqual(a.state, { v: 7, next: 14 }); assert.equal(seen[0].baseline, true);
  const b = await P['trigger.email'](c, a.state, io);
  assert.equal(b.events.length, 1); assert.equal(b.events[0].subject, 'Interview Friday'); assert.equal(seen[1].afterUid, 14); assert.equal(seen[1].subject, 'interview');
  await assert.rejects(P['trigger.email'](Object.assign({}, c, { passwordSecret: 'nope' }), null, io), /not stored/);
});

test('slack and discord pollers: baseline, order, bots and filters', async () => {
  const slack = { token: 'slack_bot', channel: 'C123', contains: 'deploy' };
  const msgs = [{ ts: '105.0', text: 'deploy done', user: 'U1' }, { ts: '104.0', text: 'lunch?', user: 'U2' }, { ts: '103.0', text: 'deploy bot', bot_id: 'B1' }, { ts: '102.0', text: 'x', subtype: 'channel_join' }];
  const urls = [];
  const io = { secrets: SECRETS, http: async (s) => { urls.push(s.url); return { status: 200, body: JSON.stringify({ ok: true, messages: /limit=1$/.test(s.url) ? [msgs[0]] : msgs }) }; } };
  const a = await P['trigger.slack'](slack, null, io);
  assert.equal(a.state.ts, '105.0'); assert.equal(a.events.length, 0);
  const io2 = { secrets: SECRETS, http: async (s) => { urls.push(s.url); return { status: 200, body: JSON.stringify({ ok: true, messages: [{ ts: '108.0', text: 'Deploy failed', user: 'U3' }, { ts: '107.0', text: 'hi', user: 'U3' }, { ts: '106.0', text: 'bot deploy', bot_id: 'B' }] }) }; } };
  const b = await P['trigger.slack'](slack, a.state, io2);
  assert.deepEqual(b.events.map((e) => e.text), ['Deploy failed']); assert.equal(b.state.ts, '108.0');
  assert.match(urls[urls.length - 1], /oldest=105\.0/);
  await assert.rejects(P['trigger.slack'](slack, a.state, { secrets: SECRETS, http: async () => ({ status: 200, body: '{"ok":false,"error":"not_in_channel"}' }) }), /invite/);

  const dc = { token: 'dc_bot', channel: '123456789012345678', contains: '' };
  const dio = (arr) => ({ secrets: SECRETS, http: async () => ({ status: 200, body: JSON.stringify(arr) }) });
  const d1 = await P['trigger.discord'](dc, null, dio([{ id: '500', content: 'old', author: { username: 'a' } }]));
  assert.equal(d1.state.id, '500'); assert.equal(d1.events.length, 0);
  const d2 = await P['trigger.discord'](dc, d1.state, dio([{ id: '502', content: 'second', author: { username: 'b' } }, { id: '501', content: 'first', author: { username: 'a', global_name: 'Ann' } }, { id: '503', content: 'bot', author: { username: 'z', bot: true } }]));
  assert.deepEqual(d2.events.map((e) => e.text), ['first', 'second']); assert.equal(d2.events[0].author, 'Ann'); assert.equal(d2.state.id, '503');
  await assert.rejects(P['trigger.discord']({ token: 'dc_bot', channel: 'abc' }, null, dio([])), /long number/);
});

test('rss trigger sends only items it has not seen', async () => {
  const feed = (titles) => '<rss><channel>' + titles.map((t) => '<item><title>' + t + '</title><link>https://x/' + t + '</link><description>d</description></item>').join('') + '</channel></rss>';
  const io = (xml) => ({ http: async () => ({ status: 200, body: xml }) });
  const c = { url: 'https://x/feed', contains: '' };
  const a = await P['trigger.rss'](c, null, io(feed(['b', 'a'])));
  assert.equal(a.events.length, 0); assert.equal(a.state.seen.length, 2);
  const b = await P['trigger.rss'](c, a.state, io(feed(['d', 'c', 'b', 'a'])));
  assert.deepEqual(b.events.map((e) => e.title), ['c', 'd']);
  const c2 = await P['trigger.rss'](c, b.state, io(feed(['d', 'c', 'b', 'a'])));
  assert.equal(c2.events.length, 0);
  await assert.rejects(P['trigger.rss']({ url: 'ftp://x' }, null, io('')), /http/);
});

test('website trigger: change, appears, disappears', async () => {
  const io = (html) => ({ http: async () => ({ status: 200, body: html }) });
  const c = { url: 'https://shop.example/item', mode: 'changes' };
  const a = await P['trigger.webchange'](c, null, io('<p>Price 20</p><script>x=1</script>'));
  assert.equal(a.events.length, 0);
  assert.equal((await P['trigger.webchange'](c, a.state, io('<p>Price 20</p><script>x=2</script>'))).events.length, 0);
  const b = await P['trigger.webchange'](c, a.state, io('<p>Price 15</p>'));
  assert.equal(b.events.length, 1); assert.match(b.events[0].text, /Price 15/);
  const w = { url: 'https://shop.example/item', mode: 'appears', word: 'in stock' };
  const s0 = await P['trigger.webchange'](w, null, io('Sold out'));
  assert.equal((await P['trigger.webchange'](w, s0.state, io('Sold out'))).events.length, 0);
  const s1 = await P['trigger.webchange'](w, s0.state, io('Now IN STOCK'));
  assert.equal(s1.events.length, 1);
  assert.equal((await P['trigger.webchange'](w, s1.state, io('Now IN STOCK'))).events.length, 0);
  const g = { url: 'https://shop.example/item', mode: 'disappears', word: 'in stock' };
  assert.equal((await P['trigger.webchange'](g, { v: true }, io('gone'))).events.length, 1);
  await assert.rejects(P['trigger.webchange']({ url: 'https://a.b', mode: 'appears', word: '' }, null, io('')), /empty/);
});

test('Sheets: new-row trigger, read and append requests', async () => {
  const rows = (n) => ({ values: [['name', 'amount']].concat(Array.from({ length: n }, (_, i) => ['p' + i, String(i)])) });
  const calls = [];
  const io = (n) => ({ secrets: SECRETS, http: async (s) => { calls.push(s); return { status: 200, body: JSON.stringify(rows(n)) }; } });
  const c = { account: 'gsa', sheet: 'https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOpQrStUv/edit#gid=0', tab: 'Orders' };
  const a = await P['trigger.sheetrow'](c, null, io(2));
  assert.equal(a.state.n, 3); assert.equal(a.events.length, 0);
  assert.match(calls[0].url, /spreadsheets\/1AbCdEfGhIjKlMnOpQrStUv\/values\/Orders\?/);
  assert.match(calls[0].headers.Authorization, /GTOKEN:gsa:sheets/);
  const b = await P['trigger.sheetrow'](c, a.state, io(4));
  assert.equal(b.events.length, 2); assert.equal(b.events[0].record.name, 'p2'); assert.equal(b.events[0].rowNumber, 4); assert.equal(b.state.n, 5);

  const app = F.CONNECTORS['sheets.append'].build({ account: 'gsa', sheet: '1AbCdEfGhIjKlMnOpQrStUv', tab: 'Log', row: ['a', 3, null, { x: 1 }] });
  assert.match(app.url, /Log:append\?valueInputOption=USER_ENTERED/); assert.deepEqual(JSON.parse(app.body).values[0], ['a', 3, '', '{"x":1}']);
  assert.throws(() => F.CONNECTORS['sheets.append'].build({ account: 'gsa', sheet: 'x', row: ['a'] }), /spreadsheet link/);
  assert.throws(() => F.CONNECTORS['sheets.append'].build({ account: 'gsa', sheet: '1AbCdEfGhIjKlMnOpQrStUv', row: 'oops' }), /list/);
  const rd = F.CONNECTORS['sheets.read'];
  const out = rd.parse({ values: [['name', 'qty'], ['pen', '3'], ['ink']] }, {}, { headers: 'yes' });
  assert.deepEqual(out.rows, [{ name: 'pen', qty: '3' }, { name: 'ink', qty: '' }]); assert.equal(out.count, 2);
  const r = compile('when manual\nset rows = sheets.read(account: "gsa", sheet: "1AbCdEfGhIjKlMnOpQrStUv", tab: "Orders")\nsheets.append(account: "gsa", sheet: "1AbCdEfGhIjKlMnOpQrStUv", row: [rows.count, now()])\n');
  assert.ok(r.ok, JSON.stringify(r.diagnostics));
});

test('phone triggers compile, filter and round-trip', () => {
  const r = compile('when phone.notification(app: "WhatsApp", contains: "interview")\n\nnotify "x"\n');
  assert.ok(r.ok, JSON.stringify(r.diagnostics));
  const c = r.ir.nodes.find((n) => n.kind === 'trigger');
  const ev = { type: 'notification', app: 'WhatsApp', pkg: 'com.whatsapp', title: 'Sam', text: 'Interview at 3' };
  assert.ok(F.nativeMatches(c.type, c.config, ev));
  assert.ok(!F.nativeMatches(c.type, c.config, Object.assign({}, ev, { text: 'lunch' })));
  assert.ok(!F.nativeMatches(c.type, c.config, Object.assign({}, ev, { app: 'Gmail', pkg: 'com.google.android.gm' })));
  const back = F.decompile(r.ir).source; assert.match(back, /when phone\.notification\(app: "WhatsApp", contains: "interview"\)/);
  const s = compile('when phone.sms(from: "BANK")\n\nnotify "x"\n'); assert.ok(s.ok, JSON.stringify(s.diagnostics));
  assert.ok(F.nativeMatches('trigger.sms', { from: 'bank' }, { type: 'sms', from: 'MyBank', text: 'x' }));
  const bad = compile('when email.received(hots: "x")\n\nlog 1\n'); assert.ok(!bad.ok); assert.match(JSON.stringify(bad.diagnostics), /Unknown option/);
});

test('engine: email trigger arms, baselines silently, then runs the workflow for new mail', async () => {
  const mails = []; let phase = 0;
  globalThis.FlowBridge = {
    battery: () => JSON.stringify({ ok: true, level: 50, charging: false }), network: () => JSON.stringify({ ok: true, online: true, type: 'wifi' }),
    notificationsEnabled: () => JSON.stringify({ ok: true, enabled: true }), secretList: () => JSON.stringify({ ok: true, names: SECRETS }),
    permissions: () => JSON.stringify({ ok: true, listener: false, sms: false }),
    notify: (t, m) => { mails.push([t, m]); return JSON.stringify({ ok: true }); },
    mailStart: (id, req) => { const q = JSON.parse(req); setTimeout(() => globalThis.__flowNative.result(id, JSON.stringify(q.baseline ? { ok: true, uidValidity: 1, uidNext: 5, cursor: 5, messages: [] } : { ok: true, uidValidity: 1, uidNext: 7, cursor: 7, messages: phase && q.afterUid <= 5 ? [{ uid: 5, from: 'hr@co.com', fromName: 'HR', subject: 'Interview Friday 3pm', date: 'd', text: 'See you', messageId: 'm', attachments: 0 }] : [] })), 2); },
  };
  const r = compile('when email.received(host: "imap.gmail.com", user: "me@gmail.com", passwordSecret: "gmail_pw", poll: 30)\n\nnotify { title: "Mail" message: trigger.subject }\n');
  assert.ok(r.ok, JSON.stringify(r.diagnostics));
  F.store.saveWorkflow(r.ir); F.store.setEnabled(r.ir.workflow.id, true);
  await new Promise((x) => setTimeout(x, 400));
  assert.equal(mails.length, 0);
  phase = 1; await F.triggers.poll(r.ir.workflow.id); await new Promise((x) => setTimeout(x, 800));
  assert.deepEqual(mails.map((m) => m[1]), ['Interview Friday 3pm']);
  await F.triggers.poll(r.ir.workflow.id); await new Promise((x) => setTimeout(x, 400));
  assert.equal(mails.length, 1, 'same mail must not fire twice');
  assert.equal(F.triggers.status[r.ir.workflow.id], 'armed');
  F.store.setEnabled(r.ir.workflow.id, false);
});

test('hash, csv and list helpers', () => {
  const ev = (e) => F.evalSource(e, {});
  assert.equal(ev('sha256("abc")'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  assert.equal(ev('sha256("")'), 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
  assert.equal(ev('hmacSha256("key", "The quick brown fox jumps over the lazy dog")'), 'f7bc83f430538424b13298e6aa6fb143ef4d59a14946175997479dbc2d1a3cd8');
  assert.deepEqual(ev('csvParse("name,qty\\n\\"Smith, J\\",3\\nAmy,\\"4\\"\\"x\\"")'), [{ name: 'Smith, J', qty: '3' }, { name: 'Amy', qty: '4"x' }]);
  assert.equal(ev('csvBuild([{ a: 1, b: "x,y" }, { a: 2, b: "z" }])'), 'a,b\n1,"x,y"\n2,z');
  assert.deepEqual(ev('merge({ a: 1 }, { b: 2 })'), { a: 1, b: 2 });
  assert.deepEqual(ev('pick({ a: 1, b: 2 }, ["b"])'), { b: 2 });
  assert.deepEqual(ev('chunk([1,2,3,4,5], 2)'), [[1, 2], [3, 4], [5]]);
  assert.deepEqual(ev('flatten([[1],[2,3]])'), [1, 2, 3]);
  assert.equal(ev('last([1,2,3])'), 3);
  assert.equal(ev('dateDiff("2026-12-20", "2026-12-25", "days")'), 5);
  assert.throws(() => ev('dateDiff("x", "y", "days")'), /two dates/);
});
