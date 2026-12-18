/* Flow integrations: incoming triggers (email, Slack, Discord, RSS, website change, Google Sheets row, phone notification,
 * SMS) and the Google Sheets nodes. A "poller" is a pure function: (settings, saved state, io) -> { state, events }.
 * The first run only learns what already exists, so enabling a workflow never replays old mail or messages. */
(function () {
  'use strict';
  const F = (globalThis.Flow = globalThis.Flow || {});
  const { FlowError, def } = F;
  const { connector, SECRET, str, need, trim, json, jh } = F.kit;

  F.POLLERS = {}; F.TRIGGER_FNS = {};
  F.gph = (name, scope) => '\u0001GTOKEN:' + name + ':' + (scope || 'sheets') + '\u0001';
  const MAXEV = 20;

  function trig(m, poller) {
    m.kind = 'trigger'; m.category = 'Triggers'; m.fn = null; m.sideEffects = m.sideEffects || ['network'];
    if (poller) {
      m.fields.push({ k: 'pollSeconds', label: 'Check every (s)', t: 'number', def: m.pollDef, min: m.pollMin, max: 86400, help: 'How often Flow looks for something new while it is running.' });
    }
    def(m);
    F.TRIGGER_FNS[m.callName] = m.type;
    if (poller) F.POLLERS[m.type] = poller;
  }
  const has = (hay, needle) => !needle || str(hay).toLowerCase().includes(str(needle).toLowerCase());
  const secretOk = (io, name) => { if (io.secrets && !io.secrets.includes(name)) throw new FlowError('HSECRET', 'The secret "' + name + '" is not stored on this phone. Add it in Settings → Secrets.'); };
  const getJson = async (io, spec, what) => {
    const r = await io.http(Object.assign({ method: 'GET', headers: {}, body: null, timeoutMs: 20000 }, spec));
    let j = null; try { j = JSON.parse(r.body); } catch (e) { /* below */ }
    if (r.status < 200 || r.status >= 300) throw new FlowError('C' + r.status, what + ' answered ' + r.status + (j && (j.message || (j.error && (j.error.message || j.error))) ? ': ' + str(j.message || (j.error.message || j.error)) : '.'));
    return j;
  };

  /* ---------- Email (IMAP) ---------- */
  trig({ type: 'trigger.email', callName: 'email.received', label: 'Email received', icon: 'mail', pollDef: 120, pollMin: 30,
    doc: 'Starts when a new email arrives that matches your filter. Works with Gmail, Outlook, iCloud, Yahoo and any provider with IMAP. Read-only: Flow never changes or deletes mail. Gives the run trigger.subject, trigger.from, trigger.fromName, trigger.text, trigger.date, trigger.attachments (true or false) and trigger.files, a list with name, mime and, when saving is on, path (use where: flow with it).',
    fields: [
      { k: 'host', label: 'Mail server', t: 'text', req: true, def: 'imap.gmail.com', ph: 'imap.gmail.com', help: 'Gmail: imap.gmail.com · Outlook: outlook.office365.com · iCloud: imap.mail.me.com · Yahoo: imap.mail.yahoo.com' },
      { k: 'user', label: 'Email address', t: 'text', req: true, ph: 'you@gmail.com' },
      SECRET('passwordSecret', 'App password secret', 'Gmail and others need an app password, not your normal one (Google Account → Security → App passwords). Store it in Settings → Secrets.'),
      { k: 'folder', label: 'Folder', t: 'text', def: 'INBOX' },
      { k: 'from', label: 'From contains', t: 'text', ph: 'recruiter@', help: 'Optional. Only mails whose sender contains this text.' },
      { k: 'subject', label: 'Subject contains', t: 'text', ph: 'interview', help: 'Optional. Only mails whose subject contains this text (any letter case).' },
      { k: 'saveFiles', label: 'Attachments', t: 'select', def: '', opts: [['', 'Only list their names'], ['true', 'Save them in Flow’s folder']], help: 'Saved files go to Flow’s own folder under mail/<number>/ (up to 15 MB each). Use trigger.files in the steps after.' },
    ],
    summary: (c) => 'Email' + (c.subject ? ' about “' + trim(str(c.subject), 14) + '”' : '') + (c.from ? ' from ' + trim(str(c.from), 14) : '') }, async (c, state, io) => {
    secretOk(io, c.passwordSecret);
    const req = { host: need(c.host, 'Mail server'), port: 993, ssl: true, user: need(c.user, 'Email address'), passwordSecret: c.passwordSecret, folder: c.folder || 'INBOX', from: c.from || '', subject: c.subject || '', allowPrivate: !!io.allowPrivate, saveFiles: c.saveFiles === 'true' || c.saveFiles === true };
    if (!state) { const r = await io.mail(Object.assign(req, { baseline: true })); return { state: { v: r.uidValidity, next: r.cursor }, events: [] }; }
    const r = await io.mail(Object.assign(req, { afterUid: state.next, uidValidity: state.v }));
    const events = (r.messages || []).map((m) => ({ type: 'email', uid: m.uid, from: m.from, fromName: m.fromName, subject: m.subject, date: m.date, text: m.text, messageId: m.messageId, attachments: m.attachments, files: m.files || [] }));
    return { state: { v: r.uidValidity, next: r.cursor }, events };
  });

  /* ---------- Slack ---------- */
  trig({ type: 'trigger.slack', callName: 'slack.message', label: 'Slack message', icon: 'send', pollDef: 30, pollMin: 10,
    doc: 'Starts when someone posts in a Slack channel your Flow app is in. Gives trigger.text, trigger.user, trigger.channel and trigger.ts. Reply with Send Slack or the Slack reply node.',
    fields: [
      SECRET('token', 'Bot token secret', 'Create a Slack app, add the scope channels:history (and groups:history for private channels), install it, store the xoxb- token in Settings → Secrets, then /invite the app to the channel.'),
      { k: 'channel', label: 'Channel ID', t: 'text', req: true, ph: 'C0123456789', help: 'In Slack: open the channel, tap its name, scroll down, copy the Channel ID.' },
      { k: 'contains', label: 'Text contains', t: 'text', help: 'Optional. Only messages that include this text.' },
    ],
    summary: (c) => 'Slack ' + trim(str(c.channel), 12) + (c.contains ? ' “' + trim(str(c.contains), 10) + '”' : '') }, async (c, state, io) => {
    secretOk(io, c.token);
    const hdr = { Authorization: 'Bearer ' + F.ph(c.token) };
    const base = 'https://slack.com/api/conversations.history?channel=' + encodeURIComponent(need(c.channel, 'Channel ID'));
    const j = await getJson(io, { url: base + (state && state.ts ? '&oldest=' + encodeURIComponent(state.ts) + '&limit=50' : '&limit=1'), headers: hdr }, 'Slack');
    if (!j || j.ok !== true) throw new FlowError('C010', 'Slack says: ' + str(j && j.error) + (j && j.error === 'not_in_channel' ? ' (invite the app to the channel with /invite)' : ''));
    const msgs = (j.messages || []).slice().sort((a, b) => Number(a.ts) - Number(b.ts));
    if (!state) return { state: { ts: msgs.length ? msgs[msgs.length - 1].ts : String(Date.now() / 1000) }, events: [] };
    let last = state.ts; const events = [];
    for (const m of msgs) {
      if (Number(m.ts) <= Number(state.ts)) continue;
      last = m.ts;
      if (m.bot_id || (m.subtype && m.subtype !== 'thread_broadcast') || typeof m.text !== 'string' || !has(m.text, c.contains)) continue;
      events.push({ type: 'slack', text: m.text, user: m.user || '', channel: c.channel, ts: m.ts, threadTs: m.thread_ts || '' });
    }
    return { state: { ts: last }, events: events.slice(0, MAXEV) };
  });

  /* ---------- Discord ---------- */
  const cmpId = (a, b) => { try { const x = BigInt(a), y = BigInt(b); return x < y ? -1 : x > y ? 1 : 0; } catch (e) { return a.length - b.length || (a < b ? -1 : a > b ? 1 : 0); } };
  trig({ type: 'trigger.discord', callName: 'discord.message', label: 'Discord message', icon: 'send', pollDef: 30, pollMin: 10,
    doc: 'Starts when someone posts in a Discord channel your bot can see. Gives trigger.text, trigger.author, trigger.authorId, trigger.channel and trigger.id. Messages from bots are ignored.',
    fields: [
      SECRET('token', 'Bot token secret', 'Create an application at discord.com/developers, add a bot, turn on “Message Content Intent”, invite it to your server, and store the bot token in Settings → Secrets.'),
      { k: 'channel', label: 'Channel ID', t: 'text', req: true, ph: '123456789012345678', help: 'Discord → Settings → Advanced → Developer Mode, then long-press the channel → Copy Channel ID.' },
      { k: 'contains', label: 'Text contains', t: 'text', help: 'Optional. Only messages that include this text.' },
    ],
    summary: (c) => 'Discord ' + trim(str(c.channel), 12) + (c.contains ? ' “' + trim(str(c.contains), 10) + '”' : '') }, async (c, state, io) => {
    secretOk(io, c.token);
    const ch = need(c.channel, 'Channel ID'); if (!/^\d{5,25}$/.test(ch)) throw new FlowError('C003', 'The Discord channel ID is a long number.');
    const hdr = { Authorization: 'Bot ' + F.ph(c.token) };
    const url = 'https://discord.com/api/v10/channels/' + ch + '/messages?limit=' + (state ? 50 + '&after=' + encodeURIComponent(state.id) : 1);
    const j = await getJson(io, { url, headers: hdr }, 'Discord');
    const msgs = (Array.isArray(j) ? j : []).slice().sort((a, b) => cmpId(a.id, b.id));
    if (!state) return { state: { id: msgs.length ? msgs[msgs.length - 1].id : '0' }, events: [] };
    let last = state.id; const events = [];
    for (const m of msgs) {
      last = m.id;
      if (!m.author || m.author.bot || typeof m.content !== 'string' || !m.content || !has(m.content, c.contains)) continue;
      events.push({ type: 'discord', text: m.content, author: m.author.global_name || m.author.username || '', authorId: m.author.id, channel: ch, id: m.id });
    }
    return { state: { id: last }, events: events.slice(0, MAXEV) };
  });

  /* ---------- RSS ---------- */
  trig({ type: 'trigger.rss', callName: 'rss.item', label: 'New feed item', icon: 'globe', pollDef: 900, pollMin: 60,
    doc: 'Starts for every new item that appears in a blog or news feed (RSS or Atom). Gives trigger.title, trigger.link, trigger.summary and trigger.date.',
    fields: [
      { k: 'url', label: 'Feed address', t: 'text', req: true, ph: 'https://example.com/feed.xml' },
      { k: 'contains', label: 'Title contains', t: 'text', help: 'Optional. Only items whose title or summary has this text.' },
    ],
    summary: (c) => 'Feed ' + trim(str(c.url).replace(/^https?:\/\//, ''), 22) }, async (c, state, io) => {
    const u = need(c.url, 'Feed address'); if (!/^https?:\/\//i.test(u)) throw new FlowError('C003', 'The feed address must start with http:// or https://.');
    const r = await io.http({ method: 'GET', url: u, headers: { Accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml, */*' }, body: null, timeoutMs: 20000 });
    if (r.status < 200 || r.status >= 300) throw new FlowError('C' + r.status, 'The feed answered ' + r.status + '.');
    const items = F.parseFeed(String(r.body), 50); if (!items.length) throw new FlowError('C012', 'No items were found. This address may not be an RSS or Atom feed.');
    const key = (it) => it.link || it.title;
    const seen = new Set(state ? state.seen : []); const events = [];
    for (const it of items.slice().reverse()) {
      if (seen.has(key(it))) continue; seen.add(key(it));
      if (state && has(it.title + ' ' + it.summary, c.contains)) events.push({ type: 'rss', title: it.title, link: it.link, summary: it.summary, date: it.date });
    }
    const all = items.map(key).concat([...seen].filter((k) => !items.some((it) => key(it) === k))).slice(0, 300);
    return { state: { seen: all }, events: state ? events.slice(-MAXEV) : [] };
  });

  /* ---------- Website change ---------- */
  const fnv = (s) => { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; } return h.toString(16); };
  const pageText = (html) => String(html).replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<!--[\s\S]*?-->/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
  trig({ type: 'trigger.webchange', callName: 'web.changed', label: 'Website changed', icon: 'globe', pollDef: 900, pollMin: 60,
    doc: 'Watches a web page. Starts when its visible text changes, or when a word you chose appears or disappears (a price drop, “in stock”, a new result). Gives trigger.url, trigger.text (the first 500 characters) and trigger.change.',
    fields: [
      { k: 'url', label: 'Page address', t: 'text', req: true, ph: 'https://example.com/product' },
      { k: 'mode', label: 'Fire when', t: 'select', def: 'changes', opts: [['changes', 'the page changes'], ['appears', 'a word appears'], ['disappears', 'a word disappears']] },
      { k: 'word', label: 'Word or phrase', t: 'text', help: 'Used by “appears” and “disappears”.' },
    ],
    summary: (c) => (c.mode === 'appears' ? '“' + trim(str(c.word), 12) + '” appears' : c.mode === 'disappears' ? '“' + trim(str(c.word), 12) + '” gone' : 'Page changes') + ' · ' + trim(str(c.url).replace(/^https?:\/\//, ''), 16) }, async (c, state, io) => {
    const u = need(c.url, 'Page address'); if (!/^https?:\/\//i.test(u)) throw new FlowError('C003', 'The page address must start with http:// or https://.');
    const mode = c.mode || 'changes'; if (mode !== 'changes') need(c.word, 'Word or phrase');
    const r = await io.http({ method: 'GET', url: u, headers: { Accept: 'text/html,*/*' }, body: null, timeoutMs: 25000 });
    if (r.status < 200 || r.status >= 300) throw new FlowError('C' + r.status, 'The page answered ' + r.status + '.');
    const text = pageText(r.body);
    const now = mode === 'changes' ? fnv(text) : text.toLowerCase().includes(str(c.word).toLowerCase());
    const ev = { type: 'web', url: u, text: text.slice(0, 500), change: mode === 'changes' ? 'changed' : mode };
    if (!state) return { state: { v: now }, events: [] };
    const fire = mode === 'changes' ? now !== state.v : mode === 'appears' ? now && !state.v : !now && state.v;
    return { state: { v: now }, events: fire ? [ev] : [] };
  });

  /* ---------- Google Sheets ---------- */
  const sheetId = (v) => { const s = need(v, 'Spreadsheet'); const m = /\/d\/([A-Za-z0-9_-]{10,})/.exec(s); const id = m ? m[1] : s.trim(); if (!/^[A-Za-z0-9_-]{10,}$/.test(id)) throw new FlowError('C003', 'Paste the spreadsheet link or its ID (the long part between /d/ and /edit).'); return id; };
  const SHEET_HELP = 'Create a service account in Google Cloud (enable the Google Sheets API), download its JSON key, store the whole file as a secret, then share your spreadsheet with the service account’s email address.';
  /* Google access: either a sign-in connection (Settings → Sign-in connections) or a service account secret. */
  F.gAuth = (c, scope) => {
    if (c.signin && String(c.signin).trim()) return 'Bearer ' + '\u0001OTOKEN:' + String(c.signin).trim() + '\u0001';
    if (c.account && String(c.account).trim()) return 'Bearer ' + F.gph(c.account, scope);
    throw new FlowError('C002', 'Choose how to sign in to Google: fill "Sign-in connection" (or a service account secret).', null, 'Add a sign-in in Settings → Sign-in connections, then type its name here, e.g. google.');
  };
  F.GOOGLE_AUTH_FIELDS = (help) => [{ k: 'signin', label: 'Sign-in connection', t: 'text', ph: 'google', help: 'The name of a sign-in made in Settings → Sign-in connections. Easiest option.' }, Object.assign(SECRET('account', 'Or service account secret', help), { req: false })];
  const ACCOUNT = () => F.GOOGLE_AUTH_FIELDS(SHEET_HELP);
  const range = (tab, extra) => encodeURIComponent((tab && String(tab).trim()) || 'Sheet1') + (extra || '');
  const sheetsHdr = (c) => ({ Authorization: F.gAuth(c, 'sheets') });
  const toObjects = (rows) => { if (!rows.length) return []; const head = rows[0].map((x) => str(x)); return rows.slice(1).map((r) => { const o = {}; head.forEach((k, i) => { if (k) o[k] = r[i] === undefined ? '' : r[i]; }); return o; }); };

  /* ---------- Send email (SMTP) ---------- */
  const SMTP = { gmail: ['smtp.gmail.com', 465, 'ssl'], outlook: ['smtp-mail.outlook.com', 587, 'starttls'], yahoo: ['smtp.mail.yahoo.com', 465, 'ssl'], icloud: ['smtp.mail.me.com', 587, 'starttls'], zoho: ['smtp.zoho.com', 465, 'ssl'] };
  const attachList = (c) => (str(c.path).trim() ? str(c.path).split(',').map((x) => x.trim()).filter(Boolean).map((x) => ({ where: c.where || 'flow', folder: c.folder || '', path: x })) : []);
  connector({ type: 'email.smtp', kind: 'action', category: 'Messaging', label: 'Send email (SMTP)', icon: 'mail', fn: 'email.send', sideEffects: ['network'], saveRequired: false,
    doc: 'Sends a real email from your own mailbox, with no app opening and no third-party service: Gmail, Outlook, Yahoo, iCloud, Zoho or any SMTP server. Mail is always sent encrypted. Gmail and others need an app password, stored in Settings → Secrets. Can attach pictures, PDFs and other files (up to 20 MB). Gives recipients (how many it was sent to).',
    fields: [
      { k: 'provider', label: 'Provider', t: 'select', def: 'gmail', opts: [['gmail', 'Gmail'], ['outlook', 'Outlook / Hotmail'], ['yahoo', 'Yahoo'], ['icloud', 'iCloud'], ['zoho', 'Zoho'], ['custom', 'Other server']] },
      { k: 'host', label: 'Server (other only)', t: 'text', ph: 'smtp.example.com' },
      { k: 'port', label: 'Port (other only)', t: 'number', def: 465, min: 1, max: 65535 },
      { k: 'security', label: 'Encryption (other only)', t: 'select', def: 'ssl', opts: [['ssl', 'SSL (usually port 465)'], ['starttls', 'STARTTLS (usually port 587)']] },
      { k: 'user', label: 'Your email address', t: 'text', req: true, ph: 'you@gmail.com' },
      SECRET('passwordSecret', 'App password secret', 'Gmail and others need an app password, not your normal one.'),
      { k: 'fromName', label: 'Sender name', t: 'text', ph: 'Optional' },
      { k: 'to', label: 'To', t: 'text', req: true, ph: 'a@x.com, b@y.com' },
      { k: 'cc', label: 'Cc', t: 'text' }, { k: 'bcc', label: 'Bcc', t: 'text' },
      { k: 'subject', label: 'Subject', t: 'text', req: true },
      { k: 'text', label: 'Message', t: 'longtext', req: true },
      { k: 'html', label: 'HTML version', t: 'longtext', help: 'Optional. Adds a formatted version next to the plain message.' },
    ].concat(F.ATTACH_FIELDS('Attachments', 'Optional. One file, or several separated by commas: photos/a.jpg, report.pdf. Up to 20 MB in total. Pictures, PDFs, recordings, anything.')),
    summary: (c) => 'Email ' + trim(str(c.to), 20)
  }, {
    run: async (c, io) => {
      secretOk(io, need(c.passwordSecret, 'App password secret'));
      const pre = SMTP[c.provider || 'gmail'];
      const host = pre ? pre[0] : need(c.host, 'Server'), port = pre ? pre[1] : Number(c.port) || 465, security = pre ? pre[2] : (c.security || 'ssl');
      const r = await io.smtp({ host, port, security, user: need(c.user, 'Your email address'), passwordSecret: c.passwordSecret, from: need(c.user, 'Your email address'), fromName: str(c.fromName), to: need(c.to, 'To'), cc: str(c.cc), bcc: str(c.bcc), subject: need(c.subject, 'Subject'), text: str(c.text), html: str(c.html), files: attachList(c), allowPrivate: !!io.allowPrivate });
      return { recipients: r.recipients };
    } });

  connector({ type: 'sheets.append', kind: 'action', category: 'Data', label: 'Add Sheets row', icon: 'database', fn: 'sheets.append',
    doc: 'Adds a row at the bottom of a Google Sheet. Give a list, one value per column, for example [trigger.subject, trigger.from, now()].',
    fields: [
      ...ACCOUNT(),
      { k: 'sheet', label: 'Spreadsheet', t: 'text', req: true, ph: 'link or ID' },
      { k: 'tab', label: 'Tab name', t: 'text', def: 'Sheet1' },
      { k: 'row', label: 'Row values', t: 'expr', req: true, ph: '[trigger.subject, now()]' },
    ],
    summary: (c) => 'row → ' + trim(str(c.tab) || 'Sheet1', 14) },
  { label: 'Google Sheets',
    build: (c) => {
      let row = c.row; if (row && typeof row === 'object' && !Array.isArray(row)) row = Object.values(row);
      if (!Array.isArray(row) || !row.length) throw new FlowError('C002', '"Row values" must be a list such as [name, amount].');
      row = row.map((x) => (x === null || x === undefined ? '' : typeof x === 'object' ? JSON.stringify(x) : x));
      return { method: 'POST', url: 'https://sheets.googleapis.com/v4/spreadsheets/' + sheetId(c.sheet) + '/values/' + range(c.tab, ':append') + '?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS', headers: jh(sheetsHdr(c)), body: json({ values: [row] }) };
    },
    parse: (j) => ({ ok: true, range: str(j && j.updates && j.updates.updatedRange) }) });

  connector({ type: 'sheets.read', kind: 'action', category: 'Data', label: 'Read Sheets', icon: 'database', fn: 'sheets.read', saveRequired: true,
    doc: 'Reads the rows of a Google Sheet into a list. With “first row is headers” every row becomes a record you can read as row.name.',
    fields: [
      ...ACCOUNT(),
      { k: 'sheet', label: 'Spreadsheet', t: 'text', req: true, ph: 'link or ID' },
      { k: 'tab', label: 'Tab or range', t: 'text', def: 'Sheet1', help: 'A tab name, or a range such as Sheet1!A1:D50.' },
      { k: 'headers', label: 'First row is headers', t: 'select', def: 'yes', opts: [['yes', 'yes'], ['no', 'no']] },
    ],
    summary: (c) => 'read ' + trim(str(c.tab) || 'Sheet1', 16) },
  { label: 'Google Sheets',
    build: (c) => ({ method: 'GET', url: 'https://sheets.googleapis.com/v4/spreadsheets/' + sheetId(c.sheet) + '/values/' + range(c.tab) + '?majorDimension=ROWS', headers: sheetsHdr(c), body: null }),
    parse: (j, resp, c) => { const rows = (j && j.values) || []; return { rows: c.headers === 'no' ? rows : toObjects(rows), count: Math.max(0, rows.length - (c.headers === 'no' ? 0 : 1)) }; } });

  trig({ type: 'trigger.sheetrow', callName: 'sheets.newRow', label: 'New Sheets row', icon: 'database', pollDef: 120, pollMin: 30,
    doc: 'Starts for every row added to a Google Sheet (a form response, a log). Gives trigger.row (the list of cells), trigger.record (cells by header name, when the first row holds headers) and trigger.rowNumber.',
    fields: [
      ...ACCOUNT(),
      { k: 'sheet', label: 'Spreadsheet', t: 'text', req: true, ph: 'link or ID' },
      { k: 'tab', label: 'Tab name', t: 'text', def: 'Sheet1' },
    ],
    summary: (c) => 'New row in ' + trim(str(c.tab) || 'Sheet1', 16) }, async (c, state, io) => {
    if (c.account) secretOk(io, c.account);
    const j = await getJson(io, { url: 'https://sheets.googleapis.com/v4/spreadsheets/' + sheetId(c.sheet) + '/values/' + range(c.tab) + '?majorDimension=ROWS', headers: sheetsHdr(c) }, 'Google Sheets');
    const rows = (j && j.values) || [];
    if (!state) return { state: { n: rows.length }, events: [] };
    const events = []; const head = (rows[0] || []).map(str);
    for (let i = Math.max(state.n, 1); i < rows.length && events.length < MAXEV; i++) {
      const rec = {}; head.forEach((k, x) => { if (k) rec[k] = rows[i][x] === undefined ? '' : rows[i][x]; });
      events.push({ type: 'sheet', row: rows[i], record: rec, rowNumber: i + 1 });
    }
    return { state: { n: Math.max(state.n, Math.min(rows.length, Math.max(state.n, 1) + MAXEV)) }, events };
  });

  /* ---------- Phone: other apps' notifications and SMS ---------- */
  trig({ type: 'trigger.notification', callName: 'phone.notification', label: 'Phone notification', icon: 'bell', native: 'notification',
    doc: 'Starts when any app on this phone shows a notification: WhatsApp, Telegram, Signal, Gmail, a bank app. Needs “Notification access” for Flow (one switch in Android settings). The text stays on the phone. Gives trigger.key (use it to reply to exactly this message), trigger.app, trigger.title, trigger.text and trigger.pkg.',
    fields: [
      { k: 'app', label: 'App', t: 'text', ph: 'WhatsApp', help: 'Optional. Part of the app name or package, for example WhatsApp or com.whatsapp.' },
      { k: 'title', label: 'Title contains', t: 'text', help: 'Optional. For chat apps the title is the sender or group name.' },
      { k: 'contains', label: 'Text contains', t: 'text', help: 'Optional. Only notifications whose text includes this.' },
    ],
    summary: (c) => (c.app ? trim(str(c.app), 14) : 'Any app') + (c.contains ? ' “' + trim(str(c.contains), 10) + '”' : '') });
  trig({ type: 'trigger.sms', callName: 'phone.sms', label: 'Text message (SMS)', icon: 'send', native: 'sms',
    doc: 'Starts when this phone receives an SMS. Needs the SMS permission. Gives trigger.from and trigger.text, so it can read one-time codes or bank alerts and pass them on.',
    fields: [
      { k: 'from', label: 'From contains', t: 'text', help: 'Optional. A number or sender name.' },
      { k: 'contains', label: 'Text contains', t: 'text', help: 'Optional.' },
    ],
    summary: (c) => 'SMS' + (c.from ? ' from ' + trim(str(c.from), 12) : '') + (c.contains ? ' “' + trim(str(c.contains), 10) + '”' : '') });

  /* ---------- More phone triggers ---------- */
  const SYS = [
    ['screen_on', 'screen turns on'], ['screen_off', 'screen turns off'], ['unlocked', 'phone is unlocked'],
    ['charger_connected', 'charger plugged in'], ['charger_disconnected', 'charger unplugged'],
    ['headset_plugged', 'headphones plugged in'], ['headset_unplugged', 'headphones unplugged'],
    ['bluetooth_connected', 'Bluetooth device connects'], ['bluetooth_disconnected', 'Bluetooth device disconnects'],
    ['airplane_on', 'airplane mode on'], ['airplane_off', 'airplane mode off'],
    ['battery_low', 'battery is low (Android warning)'], ['battery_okay', 'battery recovers'],
    ['power_save_on', 'battery saver on'], ['power_save_off', 'battery saver off'],
    ['app_installed', 'an app is installed'], ['app_removed', 'an app is removed'], ['timezone_changed', 'time zone changes'],
    ['wifi_connected', 'Wi-Fi connects'], ['wifi_disconnected', 'Wi-Fi disconnects'], ['dnd_on', 'Do Not Disturb turns on'], ['dnd_off', 'Do Not Disturb turns off'],
    ['boot', 'phone has started (after you unlock it the first time)'], ['usb_connected', 'USB cable connected'], ['usb_disconnected', 'USB cable removed'], ['locale_changed', 'phone language changes'], ['time_changed', 'clock is changed by hand'],
  ];
  trig({ type: 'trigger.called', callName: 'flow.called', label: 'Called by another workflow', icon: 'play', sideEffects: [],
    doc: 'This workflow starts when another workflow uses “Run another workflow” on it. List the names of the inputs it needs, separated by commas. The caller must send an object with those names, and you read them as trigger.input.name. Whatever you save in a variable named result goes back to the caller. You can still run it by hand to test it.',
    fields: [{ k: 'inputs', label: 'Inputs it needs (optional)', t: 'text', ph: 'city, amount', help: 'Names only, separated by commas.' }],
    summary: (c) => (c.inputs ? 'called with ' + String(c.inputs).slice(0, 24) : 'called by a workflow') });
  trig({ type: 'trigger.system', callName: 'phone.event', label: 'Phone event', icon: 'wifi', native: 'system',
    doc: 'Starts when something happens on the phone: screen on or off, unlocked, charger, headphones, Bluetooth device, airplane mode, battery saver, an app installed or removed. No permission needed except Bluetooth names on Android 12+.',
    fields: [
      { k: 'event', label: 'When', t: 'select', req: true, def: 'charger_connected', opts: SYS },
      { k: 'device', label: 'Bluetooth device or Wi-Fi name', t: 'text', help: 'Optional, for the Bluetooth and Wi-Fi events: part of the name, for example “Car” or “HomeWiFi”. Wi-Fi names need the Location permission on newer Android.' },
      { k: 'pkg', label: 'App package', t: 'text', help: 'Optional, for app events: part of the package name.' },
    ],
    summary: (c) => (SYS.find((x) => x[0] === c.event) || [0, c.event])[1] + (c.device ? ' · ' + trim(str(c.device), 12) : '') });
  trig({ type: 'trigger.call', callName: 'phone.call', label: 'Phone call', icon: 'message', native: 'call',
    doc: 'Starts when this phone is called, you answer, a call ends, or a call is missed. Needs the Phone permission. The number needs the call-log permission on newer Android. Gives trigger.number.',
    fields: [
      { k: 'event', label: 'When', t: 'select', req: true, def: 'missed', opts: [['ringing', 'it starts ringing'], ['answered', 'you answer'], ['ended', 'the call ends'], ['missed', 'a call is missed']] },
      { k: 'number', label: 'Number contains', t: 'text', help: 'Optional.' },
    ],
    summary: (c) => 'Call ' + (c.event || '') + (c.number ? ' · ' + trim(str(c.number), 12) : '') });
  trig({ type: 'trigger.shake', callName: 'phone.shake', label: 'Shake the phone', icon: 'vibrate', native: 'shake',
    doc: 'Starts when you shake the phone twice quickly. Uses the motion sensor only while a workflow with this trigger is on. With the screen off, many phones stop sending motion data unless Settings → Background and battery → “Keep the CPU awake” is on (it costs battery), so test it with the screen locked.', fields: [], summary: () => 'Shake twice' });
  trig({ type: 'trigger.location', callName: 'phone.place', label: 'Arrive or leave a place', icon: 'globe', native: 'location',
    doc: 'Starts when you arrive at or leave a place (a circle on the map). Needs the Location permission. Works while Flow is running; some phones stop location in the background unless you allow “all the time”. Gives trigger.event, trigger.distance, trigger.lat and trigger.lon.',
    fields: [
      { k: 'lat', label: 'Latitude', t: 'number', req: true, ph: '24.8607' },
      { k: 'lon', label: 'Longitude', t: 'number', req: true, ph: '67.0011' },
      { k: 'radius', label: 'Radius (m)', t: 'number', def: 200, min: 50, max: 50000 },
      { k: 'event', label: 'When you', t: 'select', def: 'enter', opts: [['enter', 'arrive'], ['leave', 'leave'], ['both', 'arrive or leave']] },
      { k: 'label', label: 'Name', t: 'text', ph: 'Home' },
      { k: 'checkSeconds', label: 'Check every (s)', t: 'number', def: 60, min: 15, max: 3600 },
    ],
    summary: (c) => (c.event === 'leave' ? 'Leave ' : c.event === 'both' ? 'Arrive or leave ' : 'Arrive at ') + trim(str(c.label) || 'a place', 14) });
  trig({ type: 'trigger.app_opened', callName: 'phone.app_opened', label: 'App comes to the front', icon: 'app', native: 'app',
    doc: 'Starts when you open an app (or switch to it). Needs “Screen control” switched on in Settings → Connections and access. Gives trigger.pkg and trigger.app. Good for “when I open Instagram, start a 20 minute timer”.',
    fields: [{ k: 'app', label: 'App', t: 'text', ph: 'Instagram', pick: 'app', help: 'Optional. Choose an app or type part of its name or package. Empty starts on every app switch.' }], summary: (c) => 'Open ' + (c.app ? trim(str(c.app), 18) : 'any app') });
  trig({ type: 'trigger.widget', callName: 'phone.widget', label: 'Home-screen button', icon: 'touch', native: 'widget',
    doc: 'Starts when you tap a button on the Flow widget. Long-press your home screen, choose Widgets, find “Flow buttons” and place it. Each enabled workflow with this trigger adds a button (up to 4), labelled with the text you set here. Works with Flow closed.',
    fields: [{ k: 'label', label: 'Button text', t: 'text', req: true, ph: 'Panic', help: 'Short, for example “Home” or “Work mode”. Two workflows should not share a label.' }],
    summary: (c) => 'Button “' + trim(str(c.label || '?'), 14) + '”' });
  trig({ type: 'trigger.share', callName: 'phone.share', label: 'Shared to Flow', icon: 'link', native: 'share',
    doc: 'Starts when you use Android’s Share button in any app and pick Flow: a link, a note, a message, a picture, a video or any file (for example a photo from WhatsApp or your gallery). Gives trigger.text and trigger.subject; for a file also trigger.file (its path in Flow’s folder, under inbox/), trigger.fileName, trigger.mime and trigger.files (all of them when several are shared). Use where: flow with trigger.file in file steps.',
    fields: [{ k: 'contains', label: 'Text or file name contains', t: 'text', help: 'Optional.' }], summary: (c) => 'Shared to Flow' + (c.contains ? ' “' + trim(str(c.contains), 10) + '”' : '') });
  trig({ type: 'trigger.intent', callName: 'phone.intent', label: 'Tasker / app signal', icon: 'play', native: 'intent',
    doc: 'Starts when another app (Tasker, MacroDroid, adb) sends the broadcast app.flow.TRIGGER with your token. Settings → Connections shows the exact command. Gives trigger.name, trigger.text and trigger.data.',
    fields: [{ k: 'name', label: 'Event name', t: 'text', ph: 'my-event', help: 'Optional. Leave empty to start on any signal.' }], summary: (c) => 'Signal ' + (c.name ? '“' + trim(str(c.name), 14) + '”' : '(any)') });
  trig({ type: 'trigger.webhook', callName: 'webhook.received', label: 'Webhook', icon: 'globe', native: 'webhook',
    doc: 'Starts when something sends a request to this phone’s built-in server: POST http://PHONE:8765/hook/NAME with your token. Use it from your computer, Termux, a home server, IFTTT-style tools. Gives trigger.body, trigger.json, trigger.query, trigger.headers and trigger.method. Settings → Connections shows the address and token.',
    fields: [
      { k: 'name', label: 'Hook name', t: 'text', req: true, ph: 'orders' },
      { k: 'method', label: 'Method', t: 'select', def: 'ANY', opts: [['ANY', 'any'], ['POST', 'POST'], ['GET', 'GET'], ['PUT', 'PUT']] },
      { k: 'respond', label: 'Answer the caller', t: 'select', def: 'now', opts: [['now', 'right away'], ['workflow', 'with a Respond step']] },
    ],
    summary: (c) => 'Webhook /' + trim(str(c.name) || '?', 16) });
  trig({ type: 'trigger.error', callName: 'flow.error', label: 'Another workflow failed', icon: 'alert', native: 'error',
    doc: 'Starts when any other workflow fails, so one workflow can report errors for all the rest. Gives trigger.workflow, trigger.message, trigger.code and trigger.node.',
    fields: [{ k: 'only', label: 'Only this workflow', t: 'text', help: 'Optional. The exact name of one workflow to watch.' }], summary: (c) => c.only ? 'Failure of ' + trim(str(c.only), 16) : 'Any failure' });

  const sysPay = (ev) => ({ type: 'phone', event: ev.name, device: ev.device || '', pkg: ev.pkg || '', number: ev.number || '' });
  F.NATIVE = {
    'trigger.notification': { ev: 'notification', need: 'listener', match: (c, ev) => has(ev.app + ' ' + ev.pkg, c.app) && has(ev.title, c.title) && has(ev.text, c.contains), payload: (ev) => ({ type: 'notification', app: ev.app, pkg: ev.pkg, title: ev.title, text: ev.text, key: ev.key || '' }) },
    'trigger.sms': { ev: 'sms', need: 'sms', match: (c, ev) => has(ev.from, c.from) && has(ev.text, c.contains), payload: (ev) => ({ type: 'sms', from: ev.from, text: ev.text }) },
    'trigger.system': { ev: 'system', match: (c, ev) => ev.name === c.event && has(ev.device, c.device) && has(ev.pkg, c.pkg), payload: sysPay },
    'trigger.call': { ev: 'system', need: 'calls', watch: 'call', match: (c, ev) => ev.name === 'call_' + c.event && has(ev.number, c.number), payload: (ev) => ({ type: 'call', event: ev.name.slice(5), number: ev.number || '' }) },
    'trigger.shake': { ev: 'system', watch: 'shake', match: (c, ev) => ev.name === 'shake', payload: () => ({ type: 'shake' }) },
    'trigger.location': { ev: 'location-config', need: 'location', watch: 'location', match: () => false, payload: () => ({}) },
    'trigger.app_opened': { ev: 'app', need: 'accessibility', match: (c, ev) => has(ev.app + ' ' + ev.pkg, c.app), payload: (ev) => ({ type: 'app', pkg: ev.pkg, app: ev.app }) },
    'trigger.widget': { ev: 'widget', match: (c, ev) => !!c.label && String(c.label) === ev.name, payload: (ev) => ({ type: 'widget', name: ev.name }) },
    'trigger.share': { ev: 'share', match: (c, ev) => has(ev.text + ' ' + (ev.fileName || ''), c.contains), payload: (ev) => ({ type: 'share', text: ev.text, subject: ev.subject || '', file: ev.file || '', fileName: ev.fileName || '', mime: ev.mime || '', where: ev.where || '', files: ev.files || [] }) },
    'trigger.intent': { ev: 'intent', match: (c, ev) => !c.name || String(c.name) === ev.name, payload: (ev) => ({ type: 'intent', name: ev.name, text: ev.text, data: ev.data || {} }) },
    'trigger.webhook': { ev: 'webhook-config', match: () => false, payload: () => ({}) },
  };
  F.nativeMatches = function (type, c, ev) { const s = F.NATIVE[type]; return !!s && s.ev === ev.type && s.match(c, ev); };
  F.distanceMeters = function (la1, lo1, la2, lo2) {
    const R = 6371000, r = Math.PI / 180, dLa = (la2 - la1) * r, dLo = (lo2 - lo1) * r;
    const a = Math.sin(dLa / 2) ** 2 + Math.cos(la1 * r) * Math.cos(la2 * r) * Math.sin(dLo / 2) ** 2;
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
  };
})();
