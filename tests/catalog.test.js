const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
globalThis.Flow = {};
const J = (f) => require(path.join(__dirname, '../assets/www/js', f));
['expr.js', 'core.js', 'connectors.js', 'integrations.js', 'computer.js', 'docs.js', 'phone.js', 'catalog.js', 'flowscript.js', 'engine.js'].forEach(J);
const F = globalThis.Flow;

const HINT = { sheet: '1AbCdEfGhIjKlMnOpQrStUv', repo: 'octo/cat', service: 'light.turn_on', shop: 'demo.myshopify.com', channel: '123456789', sid: 'AC123', lat: 24.86, lon: 67.0, url: 'https://example.com/a', server: 'http://192.168.1.5:8080', site: 'https://team.atlassian.net', homeserver: 'https://matrix.org',
  dc: 'us21', calendar: 'me@example.com', email: 'a@b.co', from: 'me@example.com', to: 'you@example.com', model: 'llama3', coin: 'bitcoin', currency: 'usd', domain: 'mg.example.com', sub: 'acme', project: 'OPS', number: 3, ref: 'main', file: 'deploy.yml', path: 'logs', database: 'abcdef123456', base: 'appABC123', list: 'abc123', team: 'team1', room: '!abc:matrix.org', lang: 'en', entity: 'sensor.temp', start: '2026-12-20T15:00:00', end: '2026-12-20T16:00:00', title: 'Hello', table: 'items' };
const SPECIAL = { 'sheets.append': { row: ['a', 1] }, 'supabase.insert': { row: { a: 1 } }, 'firebase.set': { value: { a: 1 } }, 'ha.call': { data: { entity_id: 'light.x' } } };
const sample = (m) => {
  const c = {};
  for (const f of m.fields) {
    if (f.k === 'saveAs') continue;
    if (f.k === 'signin' && m.fields.some((x) => x.k === 'account')) { c.signin = ''; continue; }
    if (f.t === 'secret') c[f.k] = 'my_secret';
    else if (f.t === 'select') c[f.k] = f.def !== undefined ? f.def : f.opts[0][0];
    else if (f.t === 'number') c[f.k] = f.def !== undefined ? f.def : (HINT[f.k] !== undefined ? HINT[f.k] : 5);
    else if (f.t === 'kv') c[f.k] = {};
    else c[f.k] = HINT[f.k] !== undefined ? HINT[f.k] : (f.def !== undefined ? f.def : 'hello');
  }
  return Object.assign(c, SPECIAL[m.type] || {});
};
const catalog = ['teams.send', 'gchat.send', 'mattermost.send', 'rocketchat.send', 'slack.bot', 'discord.bot', 'telegram.photo', 'twilio.send', 'sendgrid.send', 'mailgun.send', 'brevo.send', 'pushbullet.push', 'gotify.send', 'matrix.send', 'notion.page', 'notion.query', 'trello.card', 'todoist.task', 'asana.task', 'clickup.task', 'linear.issue', 'jira.issue', 'airtable.list', 'supabase.insert', 'supabase.select', 'firebase.set', 'gcal.add', 'gcal.list', 'gdrive.list', 'github.comment', 'github.dispatch', 'gitlab.issue', 'hook.post', 'ha.call', 'ha.state', 'ollama.chat', 'ai.image', 'hf.infer', 'stripe.balance', 'stripe.charges', 'hubspot.contact', 'mailchimp.add', 'shopify.orders', 'woo.orders', 'zendesk.ticket', 'weather.now', 'fx.convert', 'crypto.price', 'geo.find', 'wiki.summary', 'hn.top', 'ip.info', 'url.shorten', 'sheets.append', 'sheets.read', 'gmail.list', 'gmail.read', 'gmail.send'];

test('every catalog node builds a sane, safe request from a typical setup', () => {
  for (const type of catalog) {
    const m = F.MANIFESTS[type]; assert.ok(m, type + ' is registered'); const impl = F.CONNECTORS[type]; assert.ok(impl && impl.build, type + ' has a request builder');
    const spec = impl.build(sample(m));
    assert.match(spec.method, /^(GET|POST|PUT|PATCH|DELETE)$/, type);
    assert.match(spec.url, /^(https?:\/\/|\u0001SECRET:)/, type + ' url ' + spec.url);
    const all = spec.url + Object.values(spec.headers || {}).join('|') + String(spec.body || '');
    assert.ok(!/undefined|\[object|NaN|null\/|\/null/.test(spec.url), type + ' bad url ' + spec.url);
    assert.ok(!/my_secret/.test(all.replace(/\u0001SECRET:my_secret[^\u0001]*\u0001|\u0001GTOKEN:my_secret[^\u0001]*\u0001/g, '')), type + ' leaked a secret name outside a placeholder');
    for (const ph of all.match(/\u0001[^\u0001]*\u0001/g) || []) assert.match(ph, /^\u0001(SECRET|GTOKEN|OTOKEN):[A-Za-z0-9_.-]+(:b64|:sheets|:calendar|:drive)?\u0001$/, type + ' placeholder ' + ph);
    if (/json/i.test(JSON.stringify(spec.headers || {})) && spec.body) JSON.parse(spec.body);
    if (!m.lan && !m.fields.some((f) => f.k === 'server') && !/^\u0001/.test(spec.url)) assert.ok(/^https:\/\//.test(spec.url), type + ' should use https unless it is a local service');
  }
});

test('catalog nodes refuse missing or malformed input with a plain message', () => {
  const b = (t, c) => F.CONNECTORS[t].build(Object.assign(sample(F.MANIFESTS[t]), c));
  assert.throws(() => b('twilio.send', { to: '' }), /empty/);
  assert.throws(() => b('shopify.orders', { shop: 'evil.com' }), /myshopify/);
  assert.throws(() => b('discord.bot', { channel: 'abc' }), /long number/);
  assert.throws(() => b('ha.call', { service: 'turnon' }), /domain\.name/);
  assert.throws(() => b('github.comment', { repo: 'nope' }), /owner\/name/);
  assert.throws(() => b('gotify.send', { server: 'ftp://x' }), /http/);
  assert.throws(() => b('supabase.insert', { row: 'x' }), /record/);
  assert.throws(() => b('weather.now', { lat: 99 }), /Latitude/);
  assert.throws(() => b('notion.page', { database: 'a b' }), /not allowed/);
  assert.throws(() => b('trello.card', { list: '../x' }), /not allowed/);
});

test('Google steps can use a sign-in connection instead of a service account', () => {
  const b = (t, c) => F.CONNECTORS[t].build(Object.assign(sample(F.MANIFESTS[t]), c));
  assert.equal(b('gcal.list', { signin: 'google', account: '' }).headers.Authorization, 'Bearer \u0001OTOKEN:google\u0001');
  assert.equal(b('sheets.read', { signin: 'google', account: '' }).headers.Authorization, 'Bearer \u0001OTOKEN:google\u0001');
  assert.throws(() => b('gdrive.list', { signin: '', account: '' }), /Choose how to sign in/);
  const send = b('gmail.send', { signin: 'google', to: 'a@b.co', subject: 'Héllo', text: 'Body ✓' });
  assert.equal(send.headers.Authorization, 'Bearer \u0001OTOKEN:google\u0001');
  const raw = Buffer.from(JSON.parse(send.body).raw.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
  assert.match(raw, /^To: a@b\.co\r\nSubject: =\?UTF-8\?B\?/); assert.ok(Buffer.from(raw.split('\r\n\r\n')[1].replace(/\r\n/g, ''), 'base64').toString('utf8') === 'Body ✓');
  const rd = F.CONNECTORS['gmail.read'].parse({ id: 'm1', snippet: 's', labelIds: ['UNREAD'], payload: { headers: [{ name: 'Subject', value: 'Hi' }, { name: 'From', value: 'x@y.z' }], mimeType: 'text/plain', body: { data: Buffer.from('hello body').toString('base64').replace(/\+/g, '-').replace(/\//g, '_') } } });
  assert.equal(rd.subject, 'Hi'); assert.equal(rd.text, 'hello body'); assert.equal(rd.unread, true);
});
test('request details that must be exactly right', () => {
  const b = (t, c) => F.CONNECTORS[t].build(Object.assign(sample(F.MANIFESTS[t]), c));
  const tw = b('twilio.send', { channel: 'whatsapp', from: '+1555', to: '+9230', text: 'a b&c' });
  assert.equal(tw.headers.Authorization, 'Basic \u0001SECRET:my_secret:b64\u0001'); assert.match(tw.body, /From=whatsapp%3A%2B1555&To=whatsapp%3A%2B9230&Body=a%20b%26c/); assert.match(tw.url, /Accounts\/AC123\/Messages\.json$/);
  assert.equal(b('mailgun.send', { region: 'eu' }).url, 'https://api.eu.mailgun.net/v3/mg.example.com/messages');
  assert.match(b('notion.page', {}).headers['Notion-Version'], /2022/);
  assert.deepEqual(JSON.parse(b('gcal.add', { zone: 'Asia/Karachi' }).body).start, { dateTime: '2026-12-20T15:00:00', timeZone: 'Asia/Karachi' });
  assert.match(b('gcal.add', {}).headers.Authorization, /GTOKEN:my_secret:calendar/); assert.match(b('gdrive.list', {}).headers.Authorization, /GTOKEN:my_secret:drive/);
  assert.equal(b('fx.convert', { amount: 10, from: 'usd', to: 'pkr' }).url, 'https://api.frankfurter.app/latest?amount=10&from=USD&to=PKR');
  assert.match(b('firebase.set', { mode: 'set', path: '/logs/today.json' }).url, /\/logs\/today\.json\?auth=/);
  assert.equal(b('firebase.set', { mode: 'push' }).method, 'POST');
  assert.equal(b('trello.card', {}).url.split('?')[1].startsWith('key=\u0001SECRET:my_secret\u0001&token='), true);
});

test('catalog parsers read real-looking answers and turn errors into plain words', () => {
  const p = (t, j, c) => F.CONNECTORS[t].parse(j, { status: 200, body: JSON.stringify(j) }, c || {});
  assert.deepEqual(p('weather.now', { current: { temperature_2m: 31.5, wind_speed_10m: 9, precipitation: 0, relative_humidity_2m: 40, weather_code: 1 } }), { temp: 31.5, wind: 9, rain: 0, humidity: 40, code: 1 });
  assert.equal(p('fx.convert', { date: 'd', rates: { PKR: 2800 } }, { amount: 10, to: 'pkr' }).rate, 280);
  assert.deepEqual(p('stripe.balance', { available: [{ amount: 12345, currency: 'usd' }], pending: [{ amount: 500 }] }), { available: 123.45, pending: 5, currency: 'usd' });
  assert.equal(p('gcal.list', { items: [{ summary: 'Interview', start: { dateTime: 'x' }, end: { dateTime: 'y' } }] }).events[0].title, 'Interview');
  assert.equal(p('notion.query', { results: [{ id: '1', url: 'u', properties: { Name: { type: 'title', title: [{ plain_text: 'Hi' }] } } }] }).titles[0], 'Hi');
  assert.equal(p('airtable.list', { records: [{ id: 'r', fields: { a: 1 } }] }).rows[0].a, 1);
  assert.equal(p('ollama.chat', { message: { content: 'yo' }, model: 'm' }).text, 'yo');
  assert.throws(() => p('notion.page', { object: 'error', message: 'Could not find database' }), /Could not find database/);
  assert.throws(() => p('slack.bot', { ok: false, error: 'channel_not_found' }), /channel_not_found/);
  assert.throws(() => p('geo.find', []), /No place/);
  assert.throws(() => p('crypto.price', {}, { coin: 'zzz' }), /does not know/);
  assert.equal(p('jira.issue', { key: 'OPS-1' }, { site: 'https://t.atlassian.net' }).url, 'https://t.atlassian.net/browse/OPS-1');
});

test('every node type has a doc, a unique fn and a category the editor knows', () => {
  const cats = new Set(F.CATEGORIES); const fns = new Map();
  for (const m of Object.values(F.MANIFESTS)) {
    assert.ok(cats.has(m.category), m.type + ' category ' + m.category);
    assert.ok(m.doc && m.doc.length > 20, m.type + ' needs a doc');
    assert.ok(m.label, m.type + ' label');
    if (m.fn) { assert.ok(!fns.has(m.fn) || fns.get(m.fn) === m.type, m.fn + ' used twice'); fns.set(m.fn, m.type); }
  }
});

test('catalog nodes compile in FlowScript and survive a round trip', () => {
  const src = `workflow "catalog" {
  when manual
  set w = weather.now(lat: 24.86, lon: 67.0)
  twilio.send(auth: "tw", sid: "AC1", from: "+1555", to: "+9230", text: "Temp \${w.temp}")
  set e = gcal.list(account: "gsa", calendar: "me@x.com")
  set d = ollama.chat(server: "http://192.168.1.20:11434", model: "llama3", prompt: "hi")
  set up = http.check(url: "https://example.com")
}`;
  const r = F.compile(src, { env: { secrets: ['tw', 'gsa'] } }); assert.ok(r.ok, JSON.stringify(r.diagnostics));
  const again = F.compile(F.decompile(r.ir).source, { env: { secrets: ['tw', 'gsa'] } }); assert.ok(again.ok, JSON.stringify(again.diagnostics));
  assert.strictEqual(F.signature(again.ir), F.signature(r.ir));
});

test('every built-in template compiles (with its secrets present)', () => {
  J('templates.js'); const templates = F.TEMPLATES;
  assert.ok(templates.length >= 80, 'found ' + templates.length);
  for (const t of templates) {
    const names = new Set(); (t.src.match(/(?:token|key|passwordSecret|account|auth|webhook|url|user): "([a-zA-Z_0-9]+)"/g) || []).forEach((m) => names.add(/"([a-zA-Z_0-9]+)"/.exec(m)[1]));
    const r = F.compile(t.src, { env: { secrets: Array.from(names) } });
    assert.ok(r.ok, t.id + ': ' + JSON.stringify(r.diagnostics.slice(0, 2)));
    const back = F.compile(F.decompile(r.ir).source, { env: { secrets: Array.from(names) } });
    assert.ok(back.ok, t.id + ' round trip: ' + JSON.stringify(back.diagnostics.slice(0, 2)));
    assert.strictEqual(F.signature(back.ir), F.signature(r.ir), t.id + ' signature');
  }
});

test('every step that is offered has a usage example in some template', () => {
  const used = new Set();
  for (const t of F.TEMPLATES) { const r = F.compile(t.src, { env: { secrets: [] } }); (r.ir ? r.ir.nodes : []).forEach((n) => used.add(n.type)); }
  const missing = Object.values(F.MANIFESTS).filter((m) => !m.hidden && !used.has(m.type)).map((m) => m.type);
  assert.deepStrictEqual(missing, []);
});
test('merged steps stay runnable but are hidden from the palette', () => {
  for (const t of ['android.battery.read', 'android.network.read', 'android.vibrate', 'phone.file_write']) { assert.ok(F.MANIFESTS[t].hidden, t); assert.ok(F.CONNECTORS[t] || F.MANIFESTS[t], t); }
  assert.ok(!F.MANIFESTS['phone.battery'].hidden);
});
