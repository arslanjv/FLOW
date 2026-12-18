/* Flow service catalog: ready-made nodes for popular services, in the spirit of n8n's integrations.
 * Every node is plain HTTPS with your own keys (kept in Settings → Secrets, never in the workflow).
 * Anything not listed here can be reached with the “Any API” node (http.*) or an MCP server. */
(function () {
  'use strict';
  const F = (globalThis.Flow = globalThis.Flow || {});
  const { FlowError } = F;
  const { connector, SECRET, str, need, trim, json, jh } = F.kit;
  const ph = F.ph;
  const b64 = (name) => '\u0001SECRET:' + name + ':b64\u0001';
  const basic = (name) => 'Basic ' + b64(name);
  const form = (o) => Object.keys(o).filter((k) => o[k] !== undefined && o[k] !== null && o[k] !== '').map((k) => encodeURIComponent(k) + '=' + encodeURIComponent(String(o[k]))).join('&');
  const FORM = { 'Content-Type': 'application/x-www-form-urlencoded' };
  const enc = encodeURIComponent;
  const host = (v, what) => { const s = need(v, what).trim().replace(/\/+$/, ''); if (!/^https?:\/\//i.test(s)) throw new FlowError('C003', what + ' must start with http:// or https://.'); return s; };
  const slug = (v, what) => { const s = need(v, what).trim(); if (!/^[A-Za-z0-9._:@-]+$/.test(s)) throw new FlowError('C003', what + ' has characters that are not allowed.'); return s; };
  const g = (j, ...p) => p.reduce((a, k) => (a === undefined || a === null ? undefined : a[k]), j);
  const apiErr = (j, resp, who) => { const m = g(j, 'message') || g(j, 'error', 'message') || (typeof g(j, 'error') === 'string' ? j.error : '') || (Array.isArray(g(j, 'errors')) ? str(j.errors[0] && (j.errors[0].message || j.errors[0])) : ''); throw new FlowError('C010', who + ' refused the request' + (m ? ': ' + trim(str(m), 160) : '.')); };
  const tok = (label, help) => SECRET('token', label || 'Token secret', help);
  const svc = (m, label, build, parse, extra) => connector(Object.assign({ kind: 'action', fn: m.type }, m), Object.assign({ label, build, parse: parse || (() => ({ ok: true })) }, extra || {}));

  /* ======== Messaging ======== */
  [['teams.send', 'Microsoft Teams', 'In Teams: channel → Workflows (or Connectors) → incoming webhook. Store its URL as a secret.'],
   ['gchat.send', 'Google Chat', 'In a Chat space: Apps & integrations → Webhooks. Store the URL as a secret.'],
   ['mattermost.send', 'Mattermost', 'Integrations → Incoming Webhooks. Store the URL as a secret.'],
   ['rocketchat.send', 'Rocket.Chat', 'Administration → Integrations → Incoming. Store the URL as a secret.']].forEach(([type, name, help]) => svc(
    { type, category: 'Messaging', label: 'Send ' + name, icon: 'send', doc: 'Posts a message to ' + name + ' through an incoming webhook.',
      fields: [SECRET('webhook', 'Webhook URL secret', help), { k: 'text', label: 'Message', t: 'longtext', req: true, ph: 'Use ${variable} to insert values' }], summary: (c) => name + ': ' + trim(F.exprText(c.text) || '?', 18) },
    name, (c) => ({ method: 'POST', url: ph(c.webhook), headers: jh(), body: json({ text: need(c.text, 'Message') }) })));

  svc({ type: 'slack.bot', category: 'Messaging', label: 'Slack message (bot)', icon: 'send', doc: 'Posts as your Slack app in any channel it is in, optionally inside a thread. Use it to answer a Slack message trigger.',
    fields: [SECRET('token', 'Bot token secret', 'The xoxb- token with chat:write.'), { k: 'channel', label: 'Channel ID', t: 'text', req: true, ph: 'C0123456789' }, { k: 'text', label: 'Message', t: 'longtext', req: true }, { k: 'thread', label: 'Reply in thread', t: 'text', help: 'Optional. A message timestamp such as trigger.ts.' }],
    summary: (c) => 'Slack bot: ' + trim(F.exprText(c.text) || '?', 18) }, 'Slack',
  (c) => ({ method: 'POST', url: 'https://slack.com/api/chat.postMessage', headers: jh({ Authorization: 'Bearer ' + ph(c.token) }), body: json(Object.assign({ channel: need(c.channel, 'Channel ID'), text: need(c.text, 'Message') }, c.thread ? { thread_ts: str(c.thread) } : {})) }),
  (j, resp) => { if (!j || j.ok !== true) throw new FlowError('C010', 'Slack says: ' + str(j && j.error)); return { ok: true, ts: j.ts }; });

  svc({ type: 'discord.bot', category: 'Messaging', label: 'Discord message (bot)', icon: 'send', doc: 'Posts as your Discord bot in a channel it can see. Use it to answer a Discord message trigger.',
    fields: [SECRET('token', 'Bot token secret', 'The bot token from discord.com/developers.'), { k: 'channel', label: 'Channel ID', t: 'text', req: true }, { k: 'text', label: 'Message', t: 'longtext', req: true }],
    summary: (c) => 'Discord bot: ' + trim(F.exprText(c.text) || '?', 18) }, 'Discord',
  (c) => { if (!/^\d{5,25}$/.test(str(c.channel).trim())) throw new FlowError('C003', 'The Discord channel ID is a long number.'); return { method: 'POST', url: 'https://discord.com/api/v10/channels/' + str(c.channel).trim() + '/messages', headers: jh({ Authorization: 'Bot ' + ph(c.token) }), body: json({ content: need(c.text, 'Message').slice(0, 2000) }) }; },
  (j) => ({ ok: true, id: g(j, 'id') }));

  svc({ type: 'telegram.photo', category: 'Messaging', label: 'Telegram photo', icon: 'send', doc: 'Sends a picture (by its web address) to a Telegram chat, with an optional caption.',
    fields: [SECRET('token', 'Bot token secret', 'The token from @BotFather.'), { k: 'chat', label: 'Chat ID', t: 'text', req: true }, { k: 'url', label: 'Picture address', t: 'text', req: true, ph: 'https://…/chart.png' }, { k: 'caption', label: 'Caption', t: 'longtext' }],
    summary: (c) => 'photo → ' + trim(str(c.chat), 10) }, 'Telegram',
  (c) => ({ method: 'POST', url: 'https://api.telegram.org/bot' + ph(c.token) + '/sendPhoto', headers: jh(), body: json({ chat_id: need(c.chat, 'Chat ID'), photo: need(c.url, 'Picture address'), caption: str(c.caption).slice(0, 1024) }) }),
  (j) => { if (!j || !j.ok) throw new FlowError('C010', 'Telegram says: ' + str(j && j.description)); return { ok: true }; });

  svc({ type: 'twilio.send', category: 'Messaging', label: 'Twilio SMS / WhatsApp', icon: 'send', doc: 'Sends an SMS or a WhatsApp message through Twilio (paid per message by Twilio; WhatsApp needs a Twilio WhatsApp sender).',
    fields: [SECRET('auth', 'Account secret', 'Store ACCOUNT_SID:AUTH_TOKEN (joined by a colon) as one secret.'), { k: 'sid', label: 'Account SID', t: 'text', req: true, ph: 'ACxxxxxxxx' }, { k: 'channel', label: 'Send as', t: 'select', def: 'sms', opts: [['sms', 'SMS'], ['whatsapp', 'WhatsApp']] },
      { k: 'from', label: 'From number', t: 'text', req: true, ph: '+15551234567' }, { k: 'to', label: 'To number', t: 'text', req: true, ph: '+923001234567' }, { k: 'text', label: 'Message', t: 'longtext', req: true }],
    summary: (c) => (c.channel === 'whatsapp' ? 'WhatsApp' : 'SMS') + ' → ' + trim(str(c.to), 12) }, 'Twilio',
  (c) => { const w = c.channel === 'whatsapp' ? 'whatsapp:' : ''; return { method: 'POST', url: 'https://api.twilio.com/2010-04-01/Accounts/' + slug(c.sid, 'Account SID') + '/Messages.json', headers: Object.assign({ Authorization: basic(c.auth) }, FORM), body: form({ From: w + need(c.from, 'From number'), To: w + need(c.to, 'To number'), Body: need(c.text, 'Message') }) }; },
  (j) => { if (!j || !j.sid) apiErr(j, {}, 'Twilio'); return { ok: true, sid: j.sid, status: j.status }; });

  svc({ type: 'sendgrid.send', category: 'Messaging', label: 'SendGrid email', icon: 'mail', doc: 'Sends an email through SendGrid. The sender address must be verified in your SendGrid account.',
    fields: [tok('API key secret'), { k: 'from', label: 'From', t: 'text', req: true, ph: 'me@example.com' }, { k: 'to', label: 'To', t: 'text', req: true }, { k: 'subject', label: 'Subject', t: 'text', req: true }, { k: 'text', label: 'Message', t: 'longtext', req: true }],
    summary: (c) => 'email → ' + trim(str(c.to), 16) }, 'SendGrid',
  (c) => ({ method: 'POST', url: 'https://api.sendgrid.com/v3/mail/send', headers: jh({ Authorization: 'Bearer ' + ph(c.token) }), body: json({ personalizations: [{ to: [{ email: need(c.to, 'To') }] }], from: { email: need(c.from, 'From') }, subject: need(c.subject, 'Subject'), content: [{ type: 'text/plain', value: need(c.text, 'Message') }] }) }));

  svc({ type: 'mailgun.send', category: 'Messaging', label: 'Mailgun email', icon: 'mail', doc: 'Sends an email through Mailgun.',
    fields: [SECRET('auth', 'API key secret', 'Store api:YOUR_PRIVATE_KEY (with the word api and a colon in front) as one secret.'), { k: 'domain', label: 'Domain', t: 'text', req: true, ph: 'mg.example.com' }, { k: 'region', label: 'Region', t: 'select', def: 'us', opts: [['us', 'US'], ['eu', 'EU']] },
      { k: 'from', label: 'From', t: 'text', req: true }, { k: 'to', label: 'To', t: 'text', req: true }, { k: 'subject', label: 'Subject', t: 'text', req: true }, { k: 'text', label: 'Message', t: 'longtext', req: true }],
    summary: (c) => 'email → ' + trim(str(c.to), 16) }, 'Mailgun',
  (c) => ({ method: 'POST', url: 'https://api.' + (c.region === 'eu' ? 'eu.' : '') + 'mailgun.net/v3/' + slug(c.domain, 'Domain') + '/messages', headers: Object.assign({ Authorization: basic(c.auth) }, FORM), body: form({ from: need(c.from, 'From'), to: need(c.to, 'To'), subject: need(c.subject, 'Subject'), text: need(c.text, 'Message') }) }));

  svc({ type: 'brevo.send', category: 'Messaging', label: 'Brevo email', icon: 'mail', doc: 'Sends an email through Brevo (formerly Sendinblue).',
    fields: [SECRET('token', 'API key secret'), { k: 'from', label: 'From', t: 'text', req: true }, { k: 'to', label: 'To', t: 'text', req: true }, { k: 'subject', label: 'Subject', t: 'text', req: true }, { k: 'text', label: 'Message', t: 'longtext', req: true }],
    summary: (c) => 'email → ' + trim(str(c.to), 16) }, 'Brevo',
  (c) => ({ method: 'POST', url: 'https://api.brevo.com/v3/smtp/email', headers: jh({ 'api-key': ph(c.token) }), body: json({ sender: { email: need(c.from, 'From') }, to: [{ email: need(c.to, 'To') }], subject: need(c.subject, 'Subject'), textContent: need(c.text, 'Message') }) }));

  svc({ type: 'pushbullet.push', category: 'Messaging', label: 'Pushbullet note', icon: 'bell', doc: 'Pushes a note to all your devices with Pushbullet.',
    fields: [tok('Access token secret'), { k: 'title', label: 'Title', t: 'text' }, { k: 'text', label: 'Message', t: 'longtext', req: true }], summary: (c) => 'push: ' + trim(F.exprText(c.text) || '?', 18) }, 'Pushbullet',
  (c) => ({ method: 'POST', url: 'https://api.pushbullet.com/v2/pushes', headers: jh({ 'Access-Token': ph(c.token) }), body: json({ type: 'note', title: str(c.title), body: need(c.text, 'Message') }) }));

  svc({ type: 'gotify.send', category: 'Messaging', label: 'Gotify message', icon: 'bell', lan: true, requires: ['network.local'], doc: 'Sends a push message to your own Gotify server.',
    fields: [{ k: 'server', label: 'Server address', t: 'text', req: true, ph: 'http://192.168.1.5:8080' }, tok('App token secret'), { k: 'title', label: 'Title', t: 'text' }, { k: 'text', label: 'Message', t: 'longtext', req: true }, { k: 'priority', label: 'Priority', t: 'number', def: 5, min: 0, max: 10 }],
    summary: (c) => 'gotify: ' + trim(F.exprText(c.text) || '?', 18) }, 'Gotify',
  (c) => ({ method: 'POST', url: host(c.server, 'Server address') + '/message', headers: jh({ 'X-Gotify-Key': ph(c.token) }), body: json({ title: str(c.title), message: need(c.text, 'Message'), priority: Number(c.priority) || 5 }) }));

  svc({ type: 'matrix.send', category: 'Messaging', label: 'Matrix message', icon: 'send', doc: 'Sends a message to a Matrix room as your account or bot.',
    fields: [{ k: 'server', label: 'Homeserver', t: 'text', req: true, ph: 'https://matrix.org' }, tok('Access token secret'), { k: 'room', label: 'Room ID', t: 'text', req: true, ph: '!abc:matrix.org' }, { k: 'text', label: 'Message', t: 'longtext', req: true }],
    summary: (c) => 'Matrix: ' + trim(F.exprText(c.text) || '?', 18) }, 'Matrix',
  (c) => ({ method: 'PUT', url: host(c.server, 'Homeserver') + '/_matrix/client/v3/rooms/' + enc(need(c.room, 'Room ID')) + '/send/m.room.message/flow' + Date.now() + Math.floor(Math.random() * 1e6), headers: jh({ Authorization: 'Bearer ' + ph(c.token) }), body: json({ msgtype: 'm.text', body: need(c.text, 'Message') }) }));

  /* ======== Productivity ======== */
  svc({ type: 'notion.page', category: 'Productivity', label: 'Notion: add page', icon: 'database', doc: 'Adds a page (a row) to a Notion database. Share the database with your integration first.',
    fields: [tok('Integration token secret', 'Create an internal integration at notion.so/my-integrations and share the database with it.'), { k: 'database', label: 'Database ID', t: 'text', req: true }, { k: 'titleProp', label: 'Title column name', t: 'text', def: 'Name' }, { k: 'title', label: 'Title', t: 'text', req: true }, { k: 'text', label: 'Page text', t: 'longtext' }],
    summary: (c) => 'Notion: ' + trim(F.exprText(c.title) || '?', 18) }, 'Notion',
  (c) => ({ method: 'POST', url: 'https://api.notion.com/v1/pages', headers: jh({ Authorization: 'Bearer ' + ph(c.token), 'Notion-Version': '2022-06-28' }),
    body: json(Object.assign({ parent: { database_id: slug(c.database, 'Database ID') }, properties: { [c.titleProp || 'Name']: { title: [{ text: { content: need(c.title, 'Title').slice(0, 2000) } }] } } }, c.text ? { children: [{ object: 'block', type: 'paragraph', paragraph: { rich_text: [{ type: 'text', text: { content: String(c.text).slice(0, 2000) } }] } }] } : {})) }),
  (j) => { if (!j || !j.id) apiErr(j, {}, 'Notion'); return { ok: true, id: j.id, url: j.url }; });
  svc({ type: 'notion.query', category: 'Productivity', label: 'Notion: read database', icon: 'database', saveRequired: true, doc: 'Reads rows of a Notion database. Gives rows (raw properties) and titles (the title of each page).',
    fields: [tok('Integration token secret'), { k: 'database', label: 'Database ID', t: 'text', req: true }, { k: 'limit', label: 'Rows', t: 'number', def: 20, min: 1, max: 100 }], summary: (c) => 'read Notion' }, 'Notion',
  (c) => ({ method: 'POST', url: 'https://api.notion.com/v1/databases/' + slug(c.database, 'Database ID') + '/query', headers: jh({ Authorization: 'Bearer ' + ph(c.token), 'Notion-Version': '2022-06-28' }), body: json({ page_size: Math.min(100, Math.max(1, Number(c.limit) || 20)) }) }),
  (j) => { if (!j || !Array.isArray(j.results)) apiErr(j, {}, 'Notion'); return { rows: j.results.map((r) => ({ id: r.id, url: r.url, properties: r.properties })), titles: j.results.map((r) => { const t = Object.values(r.properties || {}).find((p) => p && p.type === 'title'); return t ? (t.title || []).map((x) => x.plain_text).join('') : ''; }), count: j.results.length }; });

  svc({ type: 'trello.card', category: 'Productivity', label: 'Trello: add card', icon: 'list', doc: 'Adds a card to a Trello list.',
    fields: [SECRET('key', 'API key secret', 'From trello.com/app-key.'), SECRET('token', 'Token secret', 'The token generated from that page.'), { k: 'list', label: 'List ID', t: 'text', req: true }, { k: 'name', label: 'Card title', t: 'text', req: true }, { k: 'desc', label: 'Description', t: 'longtext' }],
    summary: (c) => 'Trello: ' + trim(F.exprText(c.name) || '?', 18) }, 'Trello',
  (c) => ({ method: 'POST', url: 'https://api.trello.com/1/cards?' + 'key=' + ph(c.key) + '&token=' + ph(c.token) + '&' + form({ idList: slug(c.list, 'List ID'), name: need(c.name, 'Card title'), desc: str(c.desc) }), headers: {}, body: null }),
  (j) => { if (!j || !j.id) apiErr(j, {}, 'Trello'); return { ok: true, id: j.id, url: j.url }; });

  svc({ type: 'todoist.task', category: 'Productivity', label: 'Todoist: add task', icon: 'check', doc: 'Adds a task to Todoist. “Due” understands plain words such as tomorrow at 9am.',
    fields: [tok('API token secret'), { k: 'content', label: 'Task', t: 'text', req: true }, { k: 'due', label: 'Due', t: 'text', ph: 'tomorrow at 9am' }, { k: 'priority', label: 'Priority (1-4)', t: 'number', def: 1, min: 1, max: 4 }, { k: 'description', label: 'Notes', t: 'longtext' }],
    summary: (c) => 'Todoist: ' + trim(F.exprText(c.content) || '?', 18) }, 'Todoist',
  (c) => ({ method: 'POST', url: 'https://api.todoist.com/rest/v2/tasks', headers: jh({ Authorization: 'Bearer ' + ph(c.token) }), body: json(Object.assign({ content: need(c.content, 'Task'), priority: Number(c.priority) || 1, description: str(c.description) }, c.due ? { due_string: str(c.due) } : {})) }),
  (j) => { if (!j || !j.id) apiErr(j, {}, 'Todoist'); return { ok: true, id: j.id, url: j.url }; });

  svc({ type: 'asana.task', category: 'Productivity', label: 'Asana: add task', icon: 'check', doc: 'Adds a task to an Asana project.',
    fields: [tok('Personal access token secret'), { k: 'project', label: 'Project ID', t: 'text', req: true }, { k: 'name', label: 'Task', t: 'text', req: true }, { k: 'notes', label: 'Notes', t: 'longtext' }, { k: 'due', label: 'Due date', t: 'text', ph: '2026-12-31' }],
    summary: (c) => 'Asana: ' + trim(F.exprText(c.name) || '?', 18) }, 'Asana',
  (c) => ({ method: 'POST', url: 'https://app.asana.com/api/1.0/tasks', headers: jh({ Authorization: 'Bearer ' + ph(c.token) }), body: json({ data: Object.assign({ name: need(c.name, 'Task'), notes: str(c.notes), projects: [slug(c.project, 'Project ID')] }, c.due ? { due_on: str(c.due) } : {}) }) }),
  (j) => { if (!g(j, 'data', 'gid')) apiErr(j, {}, 'Asana'); return { ok: true, id: j.data.gid, url: j.data.permalink_url }; });

  svc({ type: 'clickup.task', category: 'Productivity', label: 'ClickUp: add task', icon: 'check', doc: 'Adds a task to a ClickUp list.',
    fields: [tok('API token secret'), { k: 'list', label: 'List ID', t: 'text', req: true }, { k: 'name', label: 'Task', t: 'text', req: true }, { k: 'text', label: 'Description', t: 'longtext' }], summary: (c) => 'ClickUp: ' + trim(F.exprText(c.name) || '?', 18) }, 'ClickUp',
  (c) => ({ method: 'POST', url: 'https://api.clickup.com/api/v2/list/' + slug(c.list, 'List ID') + '/task', headers: jh({ Authorization: ph(c.token) }), body: json({ name: need(c.name, 'Task'), description: str(c.text) }) }),
  (j) => { if (!j || !j.id) apiErr(j, {}, 'ClickUp'); return { ok: true, id: j.id, url: j.url }; });

  svc({ type: 'linear.issue', category: 'Productivity', label: 'Linear: add issue', icon: 'code', doc: 'Creates an issue in Linear.',
    fields: [tok('API key secret'), { k: 'team', label: 'Team ID', t: 'text', req: true }, { k: 'title', label: 'Title', t: 'text', req: true }, { k: 'text', label: 'Description', t: 'longtext' }], summary: (c) => 'Linear: ' + trim(F.exprText(c.title) || '?', 18) }, 'Linear',
  (c) => ({ method: 'POST', url: 'https://api.linear.app/graphql', headers: jh({ Authorization: ph(c.token) }), body: json({ query: 'mutation($i: IssueCreateInput!){ issueCreate(input:$i){ success issue { id identifier url } } }', variables: { i: { teamId: slug(c.team, 'Team ID'), title: need(c.title, 'Title'), description: str(c.text) } } }) }),
  (j) => { const i = g(j, 'data', 'issueCreate', 'issue'); if (!i) apiErr(j, {}, 'Linear'); return { ok: true, id: i.identifier, url: i.url }; });

  svc({ type: 'jira.issue', category: 'Productivity', label: 'Jira: add issue', icon: 'code', doc: 'Creates an issue in Jira Cloud.',
    fields: [SECRET('auth', 'Login secret', 'Store your_email:API_TOKEN (colon between) as one secret. Create the token at id.atlassian.com.'), { k: 'site', label: 'Site', t: 'text', req: true, ph: 'https://yourteam.atlassian.net' }, { k: 'project', label: 'Project key', t: 'text', req: true, ph: 'OPS' }, { k: 'type', label: 'Issue type', t: 'text', def: 'Task' }, { k: 'title', label: 'Summary', t: 'text', req: true }, { k: 'text', label: 'Description', t: 'longtext' }],
    summary: (c) => 'Jira: ' + trim(F.exprText(c.title) || '?', 18) }, 'Jira',
  (c) => ({ method: 'POST', url: host(c.site, 'Site') + '/rest/api/3/issue', headers: jh({ Authorization: basic(c.auth) }), body: json({ fields: Object.assign({ project: { key: slug(c.project, 'Project key') }, summary: need(c.title, 'Summary'), issuetype: { name: c.type || 'Task' } }, c.text ? { description: { type: 'doc', version: 1, content: [{ type: 'paragraph', content: [{ type: 'text', text: String(c.text) }] }] } } : {}) }) }),
  (j, r, c) => { if (!j || !j.key) apiErr(j, {}, 'Jira'); return { ok: true, key: j.key, url: host(c.site, 'Site') + '/browse/' + j.key }; });

  svc({ type: 'airtable.list', category: 'Data', label: 'Airtable: read rows', icon: 'database', saveRequired: true, doc: 'Reads rows from an Airtable table. Gives rows (each with its fields) and count.',
    fields: [tok('Token secret'), { k: 'base', label: 'Base ID', t: 'text', req: true, ph: 'appXXXX' }, { k: 'table', label: 'Table', t: 'text', req: true }, { k: 'limit', label: 'Rows', t: 'number', def: 20, min: 1, max: 100 }], summary: (c) => 'read ' + trim(str(c.table), 16) }, 'Airtable',
  (c) => ({ method: 'GET', url: 'https://api.airtable.com/v0/' + slug(c.base, 'Base ID') + '/' + enc(need(c.table, 'Table')) + '?maxRecords=' + Math.min(100, Math.max(1, Number(c.limit) || 20)), headers: { Authorization: 'Bearer ' + ph(c.token) }, body: null }),
  (j) => { if (!j || !Array.isArray(j.records)) apiErr(j, {}, 'Airtable'); return { rows: j.records.map((r) => Object.assign({ id: r.id }, r.fields)), count: j.records.length }; });

  svc({ type: 'supabase.insert', category: 'Data', label: 'Supabase: add row', icon: 'database', doc: 'Adds a row to a Supabase table through its REST API. Give the row as a record, for example { name: "Sam", score: 3 }.',
    fields: [{ k: 'url', label: 'Project address', t: 'text', req: true, ph: 'https://xyz.supabase.co' }, tok('API key secret', 'The service_role key (keep it secret) or an anon key allowed to insert.'), { k: 'table', label: 'Table', t: 'text', req: true }, { k: 'row', label: 'Row', t: 'expr', req: true, ph: '{ name: trigger.text }' }],
    summary: (c) => 'Supabase → ' + trim(str(c.table), 14) }, 'Supabase',
  (c) => { if (!c.row || typeof c.row !== 'object') throw new FlowError('C002', '"Row" must be a record such as { name: "Sam" }.'); return { method: 'POST', url: host(c.url, 'Project address') + '/rest/v1/' + slug(c.table, 'Table'), headers: jh({ apikey: ph(c.token), Authorization: 'Bearer ' + ph(c.token), Prefer: 'return=representation' }), body: json(c.row) }; },
  (j) => ({ ok: true, row: Array.isArray(j) ? j[0] || null : j }));
  svc({ type: 'supabase.select', category: 'Data', label: 'Supabase: read rows', icon: 'database', saveRequired: true, doc: 'Reads rows from a Supabase table. Filter with PostgREST syntax, for example status=eq.open.',
    fields: [{ k: 'url', label: 'Project address', t: 'text', req: true }, tok('API key secret'), { k: 'table', label: 'Table', t: 'text', req: true }, { k: 'filter', label: 'Filter', t: 'text', ph: 'status=eq.open&order=id.desc' }, { k: 'limit', label: 'Rows', t: 'number', def: 20, min: 1, max: 1000 }], summary: (c) => 'read ' + trim(str(c.table), 16) }, 'Supabase',
  (c) => ({ method: 'GET', url: host(c.url, 'Project address') + '/rest/v1/' + slug(c.table, 'Table') + '?' + (c.filter ? String(c.filter).replace(/^\?/, '') + '&' : '') + 'limit=' + Math.min(1000, Math.max(1, Number(c.limit) || 20)), headers: { apikey: ph(c.token), Authorization: 'Bearer ' + ph(c.token) }, body: null }),
  (j) => { if (!Array.isArray(j)) apiErr(j, {}, 'Supabase'); return { rows: j, count: j.length }; });

  svc({ type: 'firebase.set', category: 'Data', label: 'Firebase: write data', icon: 'database', doc: 'Writes JSON to a Firebase Realtime Database path (replace, or add as a new child).',
    fields: [{ k: 'url', label: 'Database address', t: 'text', req: true, ph: 'https://myapp-default-rtdb.firebaseio.com' }, SECRET('auth', 'Database secret', 'Optional. A database secret or token; leave empty if the rules allow writes.', false), { k: 'path', label: 'Path', t: 'text', req: true, ph: 'logs' },
      { k: 'mode', label: 'Mode', t: 'select', def: 'push', opts: [['push', 'add as new child'], ['set', 'replace the value']] }, { k: 'value', label: 'Value', t: 'expr', req: true }], summary: (c) => 'Firebase /' + trim(str(c.path), 16) }, 'Firebase',
  (c) => ({ method: c.mode === 'set' ? 'PUT' : 'POST', url: host(c.url, 'Database address') + '/' + need(c.path, 'Path').replace(/^\/+|\.json$/g, '').split('/').map(enc).join('/') + '.json' + (c.auth ? '?auth=' + ph(c.auth) : ''), headers: jh(), body: json(c.value === undefined ? null : c.value) }),
  (j) => ({ ok: true, name: g(j, 'name') || null }));

  /* ---- Google (service account; share the calendar or folder with the account's email) ---- */
  const GACC = () => F.GOOGLE_AUTH_FIELDS('Create a service account in Google Cloud, download its JSON key and store the whole file as a secret. Then share the calendar or folder with the account’s email address.');
  const gh = (c, scope) => ({ Authorization: F.gAuth(c, scope) });
  svc({ type: 'gcal.add', category: 'Google', label: 'Calendar: add event', icon: 'calendar', doc: 'Adds an event to a Google Calendar you shared with the service account. Times look like 2026-12-20T15:00:00.',
    fields: [...GACC(), { k: 'calendar', label: 'Calendar ID', t: 'text', req: true, ph: 'you@gmail.com', help: 'In Google Calendar → settings of that calendar → Integrate calendar.' }, { k: 'title', label: 'Title', t: 'text', req: true }, { k: 'start', label: 'Starts', t: 'text', req: true, ph: '2026-12-20T15:00:00' }, { k: 'end', label: 'Ends', t: 'text', req: true, ph: '2026-12-20T16:00:00' },
      { k: 'zone', label: 'Time zone', t: 'text', def: 'UTC', ph: 'Asia/Karachi' }, { k: 'text', label: 'Description', t: 'longtext' }], summary: (c) => 'Calendar: ' + trim(F.exprText(c.title) || '?', 18) }, 'Google Calendar',
  (c) => ({ method: 'POST', url: 'https://www.googleapis.com/calendar/v3/calendars/' + enc(need(c.calendar, 'Calendar ID')) + '/events', headers: jh(gh(c, 'calendar')), body: json({ summary: need(c.title, 'Title'), description: str(c.text), start: { dateTime: need(c.start, 'Starts'), timeZone: c.zone || 'UTC' }, end: { dateTime: need(c.end, 'Ends'), timeZone: c.zone || 'UTC' } }) }),
  (j) => { if (!j || !j.id) apiErr(j, {}, 'Google Calendar'); return { ok: true, id: j.id, url: j.htmlLink }; });
  svc({ type: 'gcal.list', category: 'Google', label: 'Calendar: upcoming events', icon: 'calendar', saveRequired: true, doc: 'Lists the next events of a Google Calendar. Gives events (title, start, end, location) and count.',
    fields: [...GACC(), { k: 'calendar', label: 'Calendar ID', t: 'text', req: true }, { k: 'limit', label: 'How many', t: 'number', def: 10, min: 1, max: 100 }], summary: (c) => 'next events' }, 'Google Calendar',
  (c) => ({ method: 'GET', url: 'https://www.googleapis.com/calendar/v3/calendars/' + enc(need(c.calendar, 'Calendar ID')) + '/events?singleEvents=true&orderBy=startTime&maxResults=' + Math.min(100, Math.max(1, Number(c.limit) || 10)) + '&timeMin=' + enc(new Date().toISOString()), headers: gh(c, 'calendar'), body: null }),
  (j) => { if (!j || !Array.isArray(j.items)) apiErr(j, {}, 'Google Calendar'); const ev = j.items.map((e) => ({ title: e.summary || '', start: g(e, 'start', 'dateTime') || g(e, 'start', 'date') || '', end: g(e, 'end', 'dateTime') || g(e, 'end', 'date') || '', location: e.location || '', url: e.htmlLink })); return { events: ev, count: ev.length }; });
  svc({ type: 'gdrive.list', category: 'Google', label: 'Drive: list files', icon: 'database', saveRequired: true, doc: 'Lists files in Google Drive that were shared with the service account. Gives files (name, id, type, modified) and count.',
    fields: [...GACC(), { k: 'query', label: 'Search', t: 'text', ph: "name contains 'invoice'", help: 'Optional. Google Drive search syntax.' }, { k: 'limit', label: 'How many', t: 'number', def: 20, min: 1, max: 100 }], summary: (c) => 'Drive files' }, 'Google Drive',
  (c) => ({ method: 'GET', url: 'https://www.googleapis.com/drive/v3/files?pageSize=' + Math.min(100, Math.max(1, Number(c.limit) || 20)) + '&fields=' + enc('files(id,name,mimeType,modifiedTime,webViewLink)') + (c.query ? '&q=' + enc(String(c.query)) : ''), headers: gh(c, 'drive'), body: null }),
  (j) => { if (!j || !Array.isArray(j.files)) apiErr(j, {}, 'Google Drive'); return { files: j.files.map((f) => ({ id: f.id, name: f.name, type: f.mimeType, modified: f.modifiedTime, url: f.webViewLink })), count: j.files.length }; });

  /* ---- Gmail (sign-in connection) ---- */
  const SIGNIN_ONLY = () => ({ k: 'signin', label: 'Sign-in connection', t: 'text', req: true, def: 'google', ph: 'google', help: 'A Google sign-in made in Settings → Sign-in connections, with Gmail allowed.' });
  const gmailHdr = (c) => ({ Authorization: 'Bearer ' + '\u0001OTOKEN:' + need(c.signin, 'Sign-in connection') + '\u0001' });
  const b64u = (bytes) => { let s = ''; for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
  const u8 = (t) => new TextEncoder().encode(t);
  const fromB64u = (t) => { try { const bin = atob(String(t).replace(/-/g, '+').replace(/_/g, '/')); const a = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i); return new TextDecoder().decode(a); } catch (e) { return ''; } };
  const hdr = (j, name) => { const h = (g(j, 'payload', 'headers') || []).find((x) => String(x.name).toLowerCase() === name); return h ? h.value : ''; };
  const textPart = (p) => { if (!p) return ''; if (p.mimeType === 'text/plain' && g(p, 'body', 'data')) return fromB64u(p.body.data); for (const q of p.parts || []) { const t = textPart(q); if (t) return t; } return p.mimeType === 'text/html' && g(p, 'body', 'data') ? fromB64u(p.body.data).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim() : ''; };
  svc({ type: 'gmail.list', category: 'Google', label: 'Gmail: find mail', icon: 'mail', saveRequired: true, doc: 'Finds mail with Gmail search words (for example is:unread from:bank newer_than:1d). Gives messages (id, threadId) and count. Use "Gmail: read mail" on an id for the details.',
    fields: [SIGNIN_ONLY(), { k: 'query', label: 'Search', t: 'text', ph: 'is:unread newer_than:1d', help: 'Same as the Gmail search box. Empty means the newest mail.' }, { k: 'limit', label: 'How many', t: 'number', def: 10, min: 1, max: 100 }], summary: (c) => 'find mail' }, 'Gmail',
  (c) => ({ method: 'GET', url: 'https://gmail.googleapis.com/gmail/v1/users/me/messages?maxResults=' + Math.min(100, Math.max(1, Number(c.limit) || 10)) + (c.query ? '&q=' + enc(String(c.query)) : ''), headers: gmailHdr(c), body: null }),
  (j) => { if (!j || (j.error && !j.messages)) apiErr(j, {}, 'Gmail'); const m = (j.messages || []).map((x) => ({ id: x.id, threadId: x.threadId })); return { messages: m, count: m.length }; });
  svc({ type: 'gmail.read', category: 'Google', label: 'Gmail: read mail', icon: 'mail', saveRequired: true, doc: 'Reads one mail by its id. Gives from, to, subject, date, snippet, text (the readable body, up to 20,000 characters), labels and unread.',
    fields: [SIGNIN_ONLY(), { k: 'id', label: 'Mail id', t: 'expr', req: true, ph: 'mail.id' }], summary: (c) => 'read mail' }, 'Gmail',
  (c) => ({ method: 'GET', url: 'https://gmail.googleapis.com/gmail/v1/users/me/messages/' + enc(need(c.id, 'Mail id')) + '?format=full', headers: gmailHdr(c), body: null }),
  (j) => { if (!j || !j.id) apiErr(j, {}, 'Gmail'); return { id: j.id, threadId: j.threadId, from: hdr(j, 'from'), to: hdr(j, 'to'), subject: hdr(j, 'subject'), date: hdr(j, 'date'), snippet: j.snippet || '', text: textPart(j.payload).slice(0, 20000), labels: j.labelIds || [], unread: (j.labelIds || []).includes('UNREAD') }; });
  svc({ type: 'gmail.send', category: 'Google', label: 'Gmail: send mail', icon: 'send', doc: 'Sends a plain-text mail from the signed-in Gmail account.',
    fields: [SIGNIN_ONLY(), { k: 'to', label: 'To', t: 'text', req: true, ph: 'name@example.com' }, { k: 'subject', label: 'Subject', t: 'text', req: true }, { k: 'text', label: 'Message', t: 'longtext', req: true }], summary: (c) => 'Gmail to ' + trim(F.exprText(c.to) || '?', 16) }, 'Gmail',
  (c) => {
    const to = need(c.to, 'To').trim(); if (!/^[^\s@,<>]+@[^\s@,<>]+\.[^\s@,<>]+$/.test(to)) throw new FlowError('C003', '“' + to + '” is not a valid email address.');
    const subj = need(c.subject, 'Subject').replace(/[\r\n]+/g, ' ');
    const raw = 'To: ' + to + '\r\nSubject: =?UTF-8?B?' + btoa(String.fromCharCode.apply(null, u8(subj))) + '?=\r\nMIME-Version: 1.0\r\nContent-Type: text/plain; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n' + btoa(String.fromCharCode.apply(null, u8(need(c.text, 'Message')))).replace(/(.{76})/g, '$1\r\n');
    return { method: 'POST', url: 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send', headers: jh(gmailHdr(c)), body: json({ raw: b64u(u8(raw)) }) };
  },
  (j) => { if (!j || !j.id) apiErr(j, {}, 'Gmail'); return { ok: true, id: j.id, threadId: j.threadId }; });

  /* ======== Dev & home ======== */
  svc({ type: 'github.comment', category: 'Dev', label: 'GitHub: comment', icon: 'code', doc: 'Comments on an issue or pull request.',
    fields: [tok('Token secret'), { k: 'repo', label: 'Repository', t: 'text', req: true, ph: 'owner/name' }, { k: 'number', label: 'Issue / PR number', t: 'number', req: true }, { k: 'text', label: 'Comment', t: 'longtext', req: true }], summary: (c) => 'comment #' + str(c.number) }, 'GitHub',
  (c) => { const r = need(c.repo, 'Repository'); if (!/^[\w.-]+\/[\w.-]+$/.test(r)) throw new FlowError('C003', 'The repository must look like owner/name.'); return { method: 'POST', url: 'https://api.github.com/repos/' + r + '/issues/' + Math.round(Number(c.number)) + '/comments', headers: jh({ Authorization: 'Bearer ' + ph(c.token), Accept: 'application/vnd.github+json', 'User-Agent': 'Flow' }), body: json({ body: need(c.text, 'Comment') }) }; },
  (j) => { if (!j || !j.id) apiErr(j, {}, 'GitHub'); return { ok: true, url: j.html_url }; });
  svc({ type: 'github.dispatch', category: 'Dev', label: 'GitHub: run workflow', icon: 'code', doc: 'Starts a GitHub Actions workflow that has the workflow_dispatch trigger.',
    fields: [tok('Token secret', 'Needs the Actions: write permission.'), { k: 'repo', label: 'Repository', t: 'text', req: true, ph: 'owner/name' }, { k: 'file', label: 'Workflow file', t: 'text', req: true, ph: 'deploy.yml' }, { k: 'ref', label: 'Branch', t: 'text', def: 'main' }], summary: (c) => 'run ' + trim(str(c.file), 16) }, 'GitHub',
  (c) => { const r = need(c.repo, 'Repository'); if (!/^[\w.-]+\/[\w.-]+$/.test(r)) throw new FlowError('C003', 'The repository must look like owner/name.'); return { method: 'POST', url: 'https://api.github.com/repos/' + r + '/actions/workflows/' + enc(need(c.file, 'Workflow file')) + '/dispatches', headers: jh({ Authorization: 'Bearer ' + ph(c.token), Accept: 'application/vnd.github+json', 'User-Agent': 'Flow' }), body: json({ ref: c.ref || 'main' }) }; });
  svc({ type: 'gitlab.issue', category: 'Dev', label: 'GitLab: add issue', icon: 'code', doc: 'Creates an issue in a GitLab project (gitlab.com or your own server).',
    fields: [tok('Token secret'), { k: 'server', label: 'Server', t: 'text', def: 'https://gitlab.com' }, { k: 'project', label: 'Project ID or path', t: 'text', req: true, ph: 'group/name' }, { k: 'title', label: 'Title', t: 'text', req: true }, { k: 'text', label: 'Description', t: 'longtext' }], summary: (c) => 'GitLab: ' + trim(F.exprText(c.title) || '?', 18) }, 'GitLab',
  (c) => ({ method: 'POST', url: host(c.server || 'https://gitlab.com', 'Server') + '/api/v4/projects/' + enc(need(c.project, 'Project')) + '/issues', headers: jh({ 'PRIVATE-TOKEN': ph(c.token) }), body: json({ title: need(c.title, 'Title'), description: str(c.text) }) }),
  (j) => { if (!j || !j.iid) apiErr(j, {}, 'GitLab'); return { ok: true, id: j.iid, url: j.web_url }; });
  svc({ type: 'hook.post', category: 'Dev', label: 'Call a hook URL', icon: 'link', doc: 'Calls a hook address with a POST: Zapier, Make, n8n, IFTTT, a Netlify or Vercel deploy hook, a Discord-style webhook. The address is kept as a secret because it often contains a key.',
    fields: [SECRET('url', 'Hook URL secret', 'Store the full address in Settings → Secrets.'), { k: 'body', label: 'Data', t: 'expr', ph: '{ text: trigger.text }', help: 'Optional. A record is sent as JSON.' }], summary: () => 'call hook' }, 'The hook',
  (c) => ({ method: 'POST', url: ph(c.url), headers: jh(), body: c.body === undefined || c.body === '' ? '{}' : json(c.body) }), (j, r) => ({ ok: true, status: r.status, body: str(r.body).slice(0, 2000) }));

  const HA = () => ({ k: 'server', label: 'Home Assistant address', t: 'text', req: true, ph: 'http://homeassistant.local:8123' });
  svc({ type: 'ha.call', category: 'Smart home', label: 'Home Assistant: call service', icon: 'play', lan: true, requires: ['network.local'], doc: 'Calls a Home Assistant service, for example light.turn_on with { entity_id: "light.desk" }.',
    fields: [HA(), tok('Long-lived token secret', 'Profile → Security → Long-lived access tokens.'), { k: 'service', label: 'Service', t: 'text', req: true, ph: 'light.turn_on' }, { k: 'data', label: 'Data', t: 'kv', help: 'Optional. For example entity_id and brightness.' }], summary: (c) => 'HA: ' + trim(str(c.service), 20) }, 'Home Assistant',
  (c) => { const m = /^([a-z_]+)\.([a-z_]+)$/.exec(need(c.service, 'Service').trim()); if (!m) throw new FlowError('C003', 'The service looks like domain.name, for example light.turn_on.'); return { method: 'POST', url: host(c.server, 'Home Assistant address') + '/api/services/' + m[1] + '/' + m[2], headers: jh({ Authorization: 'Bearer ' + ph(c.token) }), body: json(c.data && typeof c.data === 'object' ? c.data : {}) }; },
  (j) => ({ ok: true, changed: Array.isArray(j) ? j.length : 0 }));
  svc({ type: 'ha.state', category: 'Smart home', label: 'Home Assistant: read state', icon: 'list', lan: true, requires: ['network.local'], saveRequired: true, doc: 'Reads the state of a Home Assistant entity. Gives state, attributes and changed.',
    fields: [HA(), tok('Long-lived token secret'), { k: 'entity', label: 'Entity', t: 'text', req: true, ph: 'sensor.temperature' }], summary: (c) => 'state of ' + trim(str(c.entity), 18) }, 'Home Assistant',
  (c) => ({ method: 'GET', url: host(c.server, 'Home Assistant address') + '/api/states/' + slug(c.entity, 'Entity'), headers: { Authorization: 'Bearer ' + ph(c.token) }, body: null }),
  (j) => { if (!j || j.state === undefined) apiErr(j, {}, 'Home Assistant'); return { state: j.state, attributes: j.attributes || {}, changed: j.last_changed }; });

  /* ======== AI ======== */
  svc({ type: 'ollama.chat', category: 'AI', label: 'Ollama (my computer)', icon: 'chip', lan: true, requires: ['network.local'], saveRequired: true, doc: 'Asks a model running on your own computer or server through Ollama. Free, private, and much stronger than a phone model. Start Ollama with OLLAMA_HOST=0.0.0.0 so the phone can reach it.',
    fields: [{ k: 'server', label: 'Ollama address', t: 'text', req: true, def: 'http://192.168.1.20:11434' }, { k: 'model', label: 'Model', t: 'text', req: true, ph: 'llama3.2' }, { k: 'prompt', label: 'Prompt', t: 'longtext', req: true }, { k: 'system', label: 'Instructions', t: 'longtext' }, { k: 'timeout', label: 'Timeout (s)', t: 'number', def: 60, min: 5, max: 60 }],
    summary: (c) => 'Ollama ' + trim(str(c.model) || '?', 12) }, 'Ollama',
  (c) => ({ method: 'POST', url: host(c.server, 'Ollama address') + '/api/chat', headers: jh(), body: json({ model: need(c.model, 'Model'), stream: false, messages: (c.system ? [{ role: 'system', content: String(c.system) }] : []).concat([{ role: 'user', content: need(c.prompt, 'Prompt') }]) }) }),
  (j) => { const t = g(j, 'message', 'content'); if (typeof t !== 'string') apiErr(j, {}, 'Ollama'); return { text: t, model: j.model }; }, { timeout: (c) => c.timeout });
  svc({ type: 'ai.image', category: 'AI', label: 'AI picture (OpenAI)', icon: 'chip', saveRequired: true, doc: 'Makes a picture from a description with OpenAI’s image model. Gives url (valid for about an hour) and revised prompt.',
    fields: [tok('API key secret'), { k: 'model', label: 'Model', t: 'text', def: 'gpt-image-1' }, { k: 'prompt', label: 'Describe it', t: 'longtext', req: true }, { k: 'size', label: 'Size', t: 'select', def: '1024x1024', opts: [['1024x1024', 'square'], ['1536x1024', 'wide'], ['1024x1536', 'tall']] }], summary: (c) => 'picture: ' + trim(F.exprText(c.prompt) || '?', 16) }, 'OpenAI',
  (c) => ({ method: 'POST', url: 'https://api.openai.com/v1/images/generations', headers: jh({ Authorization: 'Bearer ' + ph(c.token) }), body: json({ model: c.model || 'gpt-image-1', prompt: need(c.prompt, 'Describe it'), size: c.size || '1024x1024', n: 1 }) }),
  (j) => { const d = g(j, 'data', 0); if (!d) apiErr(j, {}, 'OpenAI'); return { url: d.url || '', base64: d.b64_json ? 'present (' + d.b64_json.length + ' chars)' : '', revised: d.revised_prompt || '' }; }, { timeout: () => 60 });
  svc({ type: 'hf.infer', category: 'AI', label: 'Hugging Face model', icon: 'chip', saveRequired: true, doc: 'Runs a hosted Hugging Face model on text (classification, summarising, translating…). The answer arrives as result.',
    fields: [tok('API token secret'), { k: 'model', label: 'Model', t: 'text', req: true, ph: 'facebook/bart-large-cnn' }, { k: 'input', label: 'Text', t: 'longtext', req: true }], summary: (c) => 'HF ' + trim(str(c.model) || '?', 18) }, 'Hugging Face',
  (c) => ({ method: 'POST', url: 'https://api-inference.huggingface.co/models/' + need(c.model, 'Model').split('/').map(enc).join('/'), headers: jh({ Authorization: 'Bearer ' + ph(c.token) }), body: json({ inputs: need(c.input, 'Text') }) }),
  (j) => { if (j && j.error) apiErr(j, {}, 'Hugging Face'); return { result: j }; }, { timeout: () => 60 });

  /* ======== CRM, shop, support ======== */
  svc({ type: 'stripe.balance', category: 'CRM & Sales', label: 'Stripe: balance', icon: 'database', saveRequired: true, doc: 'Reads your Stripe balance. Gives available and pending amounts (in the currency’s main unit) and currency.',
    fields: [tok('Restricted key secret', 'A restricted key with read access to Balance.')], summary: () => 'Stripe balance' }, 'Stripe',
  (c) => ({ method: 'GET', url: 'https://api.stripe.com/v1/balance', headers: { Authorization: 'Bearer ' + ph(c.token) }, body: null }),
  (j) => { const a = g(j, 'available', 0), p = g(j, 'pending', 0); if (!a) apiErr(j, {}, 'Stripe'); return { available: a.amount / 100, pending: p ? p.amount / 100 : 0, currency: a.currency }; });
  svc({ type: 'stripe.charges', category: 'CRM & Sales', label: 'Stripe: latest charges', icon: 'list', saveRequired: true, doc: 'Lists the latest Stripe charges. Gives charges (amount, currency, paid, email, description) and count.',
    fields: [tok('Restricted key secret', 'A restricted key with read access to Charges.'), { k: 'limit', label: 'How many', t: 'number', def: 10, min: 1, max: 100 }], summary: () => 'Stripe charges' }, 'Stripe',
  (c) => ({ method: 'GET', url: 'https://api.stripe.com/v1/charges?limit=' + Math.min(100, Math.max(1, Number(c.limit) || 10)), headers: { Authorization: 'Bearer ' + ph(c.token) }, body: null }),
  (j) => { if (!j || !Array.isArray(j.data)) apiErr(j, {}, 'Stripe'); return { charges: j.data.map((x) => ({ id: x.id, amount: x.amount / 100, currency: x.currency, paid: x.paid, email: x.billing_details && x.billing_details.email || '', description: x.description || '', created: new Date(x.created * 1000).toISOString() })), count: j.data.length }; });
  svc({ type: 'hubspot.contact', category: 'CRM & Sales', label: 'HubSpot: add contact', icon: 'database', doc: 'Creates a contact in HubSpot.',
    fields: [tok('Private app token secret'), { k: 'email', label: 'Email', t: 'text', req: true }, { k: 'first', label: 'First name', t: 'text' }, { k: 'last', label: 'Last name', t: 'text' }, { k: 'phone', label: 'Phone', t: 'text' }], summary: (c) => 'HubSpot: ' + trim(str(c.email) || '?', 18) }, 'HubSpot',
  (c) => ({ method: 'POST', url: 'https://api.hubapi.com/crm/v3/objects/contacts', headers: jh({ Authorization: 'Bearer ' + ph(c.token) }), body: json({ properties: Object.assign({ email: need(c.email, 'Email') }, c.first ? { firstname: str(c.first) } : {}, c.last ? { lastname: str(c.last) } : {}, c.phone ? { phone: str(c.phone) } : {}) }) }),
  (j) => { if (!j || !j.id) apiErr(j, {}, 'HubSpot'); return { ok: true, id: j.id }; });
  svc({ type: 'mailchimp.add', category: 'CRM & Sales', label: 'Mailchimp: add subscriber', icon: 'mail', doc: 'Adds an email address to a Mailchimp audience.',
    fields: [SECRET('auth', 'API key secret', 'Store anything:YOUR_API_KEY (any word, a colon, then the key) as one secret.'), { k: 'dc', label: 'Data center', t: 'text', req: true, ph: 'us21', help: 'The last part of your API key, after the dash.' }, { k: 'list', label: 'Audience ID', t: 'text', req: true }, { k: 'email', label: 'Email', t: 'text', req: true }, { k: 'name', label: 'First name', t: 'text' }], summary: (c) => 'Mailchimp: ' + trim(str(c.email) || '?', 18) }, 'Mailchimp',
  (c) => ({ method: 'POST', url: 'https://' + slug(c.dc, 'Data center') + '.api.mailchimp.com/3.0/lists/' + slug(c.list, 'Audience ID') + '/members', headers: jh({ Authorization: basic(c.auth) }), body: json({ email_address: need(c.email, 'Email'), status: 'subscribed', merge_fields: c.name ? { FNAME: str(c.name) } : {} }) }),
  (j) => { if (!j || !j.id) apiErr(j, {}, 'Mailchimp'); return { ok: true, id: j.id, status: j.status }; });
  svc({ type: 'shopify.orders', category: 'CRM & Sales', label: 'Shopify: latest orders', icon: 'list', saveRequired: true, doc: 'Lists the latest Shopify orders. Gives orders (number, total, currency, email, status, created) and count.',
    fields: [{ k: 'shop', label: 'Shop', t: 'text', req: true, ph: 'myshop.myshopify.com' }, tok('Admin API token secret'), { k: 'limit', label: 'How many', t: 'number', def: 10, min: 1, max: 100 }], summary: (c) => 'orders of ' + trim(str(c.shop), 14) }, 'Shopify',
  (c) => { if (!/^[a-z0-9.-]+\.myshopify\.com$/i.test(str(c.shop).trim())) throw new FlowError('C003', 'The shop looks like myshop.myshopify.com.'); return { method: 'GET', url: 'https://' + str(c.shop).trim() + '/admin/api/2024-10/orders.json?status=any&limit=' + Math.min(100, Math.max(1, Number(c.limit) || 10)), headers: { 'X-Shopify-Access-Token': ph(c.token) }, body: null }; },
  (j) => { if (!j || !Array.isArray(j.orders)) apiErr(j, {}, 'Shopify'); return { orders: j.orders.map((o) => ({ number: o.order_number, total: Number(o.total_price), currency: o.currency, email: o.email || '', status: o.financial_status, created: o.created_at })), count: j.orders.length }; });
  svc({ type: 'woo.orders', category: 'CRM & Sales', label: 'WooCommerce: latest orders', icon: 'list', saveRequired: true, doc: 'Lists the latest WooCommerce orders.',
    fields: [SECRET('auth', 'Keys secret', 'Store consumer_key:consumer_secret (colon between) as one secret.'), { k: 'site', label: 'Site', t: 'text', req: true, ph: 'https://myshop.com' }, { k: 'limit', label: 'How many', t: 'number', def: 10, min: 1, max: 100 }], summary: () => 'Woo orders' }, 'WooCommerce',
  (c) => ({ method: 'GET', url: host(c.site, 'Site') + '/wp-json/wc/v3/orders?per_page=' + Math.min(100, Math.max(1, Number(c.limit) || 10)), headers: { Authorization: basic(c.auth) }, body: null }),
  (j) => { if (!Array.isArray(j)) apiErr(j, {}, 'WooCommerce'); return { orders: j.map((o) => ({ number: o.number, total: Number(o.total), currency: o.currency, email: g(o, 'billing', 'email') || '', status: o.status, created: o.date_created })), count: j.length }; });
  svc({ type: 'zendesk.ticket', category: 'CRM & Sales', label: 'Zendesk: add ticket', icon: 'list', doc: 'Creates a support ticket in Zendesk.',
    fields: [SECRET('auth', 'Login secret', 'Store your_email/token:API_TOKEN as one secret.'), { k: 'sub', label: 'Subdomain', t: 'text', req: true, ph: 'mycompany' }, { k: 'subject', label: 'Subject', t: 'text', req: true }, { k: 'text', label: 'Message', t: 'longtext', req: true }], summary: (c) => 'Zendesk: ' + trim(F.exprText(c.subject) || '?', 18) }, 'Zendesk',
  (c) => ({ method: 'POST', url: 'https://' + slug(c.sub, 'Subdomain') + '.zendesk.com/api/v2/tickets.json', headers: jh({ Authorization: basic(c.auth) }), body: json({ ticket: { subject: need(c.subject, 'Subject'), comment: { body: need(c.text, 'Message') } } }) }),
  (j) => { if (!g(j, 'ticket', 'id')) apiErr(j, {}, 'Zendesk'); return { ok: true, id: j.ticket.id }; });

  /* ======== Utility (no account needed) ======== */
  const free = (m, label, build, parse) => svc(Object.assign({ category: 'Utility', saveRequired: true }, m), label, build, parse);
  free({ type: 'weather.now', label: 'Weather now', icon: 'globe', doc: 'Current weather for a place by coordinates, from Open-Meteo (free, no key). Gives temp (°C), wind (km/h), rain (mm), humidity and code.',
    fields: [{ k: 'lat', label: 'Latitude', t: 'number', req: true, ph: '24.86' }, { k: 'lon', label: 'Longitude', t: 'number', req: true, ph: '67.0' }], summary: (c) => 'weather ' + str(c.lat) + ',' + str(c.lon) }, 'Open-Meteo',
  (c) => { const la = Number(c.lat), lo = Number(c.lon); if (!(la >= -90 && la <= 90 && lo >= -180 && lo <= 180)) throw new FlowError('C003', 'Latitude is -90 to 90 and longitude -180 to 180.'); return { method: 'GET', url: 'https://api.open-meteo.com/v1/forecast?latitude=' + la + '&longitude=' + lo + '&current=temperature_2m,relative_humidity_2m,precipitation,wind_speed_10m,weather_code', headers: {}, body: null }; },
  (j) => { const c = g(j, 'current'); if (!c) apiErr(j, {}, 'Open-Meteo'); return { temp: c.temperature_2m, wind: c.wind_speed_10m, rain: c.precipitation, humidity: c.relative_humidity_2m, code: c.weather_code }; });
  free({ type: 'fx.convert', label: 'Currency convert', icon: 'database', doc: 'Converts money with European Central Bank rates (free, no key). Gives result and rate.',
    fields: [{ k: 'amount', label: 'Amount', t: 'number', req: true, def: 1 }, { k: 'from', label: 'From', t: 'text', req: true, def: 'USD' }, { k: 'to', label: 'To', t: 'text', req: true, def: 'PKR' }], summary: (c) => str(c.from) + ' → ' + str(c.to) }, 'Frankfurter',
  (c) => ({ method: 'GET', url: 'https://api.frankfurter.app/latest?amount=' + (Number(c.amount) || 1) + '&from=' + slug(String(c.from).toUpperCase(), 'From') + '&to=' + slug(String(c.to).toUpperCase(), 'To'), headers: {}, body: null }),
  (j, r, c) => { const v = g(j, 'rates', String(c.to).toUpperCase()); if (v === undefined) apiErr(j, {}, 'Frankfurter'); return { result: v, rate: v / (Number(c.amount) || 1), date: j.date }; });
  free({ type: 'crypto.price', label: 'Crypto price', icon: 'database', doc: 'The current price of a coin from CoinGecko (free). Coin is its id, such as bitcoin or ethereum. Gives price and change24h (percent).',
    fields: [{ k: 'coin', label: 'Coin id', t: 'text', req: true, def: 'bitcoin' }, { k: 'currency', label: 'In', t: 'text', def: 'usd' }], summary: (c) => str(c.coin) }, 'CoinGecko',
  (c) => ({ method: 'GET', url: 'https://api.coingecko.com/api/v3/simple/price?ids=' + slug(String(c.coin).toLowerCase(), 'Coin id') + '&vs_currencies=' + slug(String(c.currency || 'usd').toLowerCase(), 'Currency') + '&include_24hr_change=true', headers: {}, body: null }),
  (j, r, c) => { const e = g(j, String(c.coin).toLowerCase()); if (!e) throw new FlowError('C010', 'CoinGecko does not know the coin "' + str(c.coin) + '".'); const cur = String(c.currency || 'usd').toLowerCase(); return { price: e[cur], change24h: e[cur + '_24h_change'] }; });
  free({ type: 'geo.find', label: 'Find a place', icon: 'globe', doc: 'Turns an address or place name into coordinates with OpenStreetMap (free). Gives lat, lon and name.',
    fields: [{ k: 'query', label: 'Place', t: 'text', req: true, ph: 'Clifton Beach, Karachi' }], summary: (c) => 'find ' + trim(str(c.query) || '?', 18) }, 'OpenStreetMap',
  (c) => ({ method: 'GET', url: 'https://nominatim.openstreetmap.org/search?format=json&limit=1&q=' + enc(need(c.query, 'Place')), headers: { 'User-Agent': 'Flow-Android/1.3' }, body: null }),
  (j) => { const p = Array.isArray(j) ? j[0] : null; if (!p) throw new FlowError('C010', 'No place was found.'); return { lat: Number(p.lat), lon: Number(p.lon), name: p.display_name }; });
  free({ type: 'wiki.summary', label: 'Wikipedia summary', icon: 'globe', doc: 'The short summary of a Wikipedia article. Gives title, text and url.',
    fields: [{ k: 'title', label: 'Article', t: 'text', req: true }, { k: 'lang', label: 'Language', t: 'text', def: 'en' }], summary: (c) => 'wiki ' + trim(str(c.title) || '?', 18) }, 'Wikipedia',
  (c) => ({ method: 'GET', url: 'https://' + slug(c.lang || 'en', 'Language') + '.wikipedia.org/api/rest_v1/page/summary/' + enc(need(c.title, 'Article').replace(/ /g, '_')), headers: {}, body: null }),
  (j) => { if (!j || !j.extract) throw new FlowError('C010', 'No article was found.'); return { title: j.title, text: j.extract, url: g(j, 'content_urls', 'desktop', 'page') || '' }; });
  free({ type: 'hn.top', label: 'Hacker News front page', icon: 'list', doc: 'The current Hacker News front page. Gives stories (title, url, points, comments, id) and count.',
    fields: [{ k: 'limit', label: 'How many', t: 'number', def: 10, min: 1, max: 50 }], summary: () => 'Hacker News' }, 'Hacker News',
  (c) => ({ method: 'GET', url: 'https://hn.algolia.com/api/v1/search?tags=front_page&hitsPerPage=' + Math.min(50, Math.max(1, Number(c.limit) || 10)), headers: {}, body: null }),
  (j) => { if (!j || !Array.isArray(j.hits)) apiErr(j, {}, 'Hacker News'); return { stories: j.hits.map((h) => ({ id: h.objectID, title: h.title, url: h.url || '', points: h.points, comments: h.num_comments })), count: j.hits.length }; });
  free({ type: 'ip.info', label: 'My IP and place', icon: 'globe', doc: 'The phone’s public IP address and roughly where it is (ipwho.is, free). Gives ip, city, country and isp.', fields: [], summary: () => 'IP info' }, 'ipwho.is',
  () => ({ method: 'GET', url: 'https://ipwho.is/', headers: {}, body: null }), (j) => { if (!j || j.success === false) apiErr(j, {}, 'ipwho.is'); return { ip: j.ip, city: j.city, country: j.country, isp: g(j, 'connection', 'isp') || '' }; });
  free({ type: 'url.shorten', label: 'Shorten a link', icon: 'link', doc: 'Makes a short link with is.gd (free). Gives url.', fields: [{ k: 'url', label: 'Long address', t: 'text', req: true }], summary: (c) => 'shorten' }, 'is.gd',
  (c) => ({ method: 'GET', url: 'https://is.gd/create.php?format=json&url=' + enc(need(c.url, 'Long address')), headers: {}, body: null }), (j) => { if (!j || !j.shorturl) throw new FlowError('C010', 'is.gd says: ' + str(j && j.errormessage)); return { url: j.shorturl }; });

  /* ---- uptime check: a run node (it must not fail on a 500) ---- */
  const chk = { type: 'http.check', kind: 'action', category: 'Utility', label: 'Check a website', icon: 'globe', fn: 'http.check', saveRequired: true, targets: ['device'], sideEffects: ['network'],
    doc: 'Visits an address and reports whether it is up. Never fails the workflow itself. Gives up (true or false), status, ms (how long it took) and error.',
    fields: [{ k: 'url', label: 'Address', t: 'text', req: true, ph: 'https://example.com' }, { k: 'timeout', label: 'Wait up to (s)', t: 'number', def: 15, min: 1, max: 60 }, { k: 'saveAs', label: 'Save result as', t: 'name', req: true, ph: 'variable name' }], summary: (c) => 'check ' + trim(str(c.url).replace(/^https?:\/\//, ''), 20) };
  F.def(chk); F.CONNECTOR_FNS['http.check'] = 'http.check';
  F.CONNECTORS['http.check'] = { label: 'Website check', async: true, run: async (c, io) => {
    const u = need(c.url, 'Address'); if (!/^https?:\/\//i.test(u)) throw new FlowError('C003', 'The address must start with http:// or https://.');
    const t0 = Date.now();
    try { const r = await io.http({ method: 'GET', url: u, headers: {}, body: null, timeoutMs: (Number(c.timeout) || 15) * 1000 }); return { up: r.status >= 200 && r.status < 400, status: r.status, ms: Date.now() - t0, error: '' }; }
    catch (e) { return { up: false, status: 0, ms: Date.now() - t0, error: String(e && e.message || e) }; }
  } };

  /* ---------- merged duplicates, file category, and the families shown in the Add-step sheet ---------- */
  // These stay runnable (saved workflows and FlowScript such as phone.battery.level keep working) but are no longer offered as separate steps.
  const MERGED = { 'android.battery.read': 'phone.battery', 'android.network.read': 'phone.wifi_info', 'android.vibrate': 'phone.vibrate_pattern', 'phone.file_write': 'file.save', 'phone.share_file': 'phone.share' };
  Object.keys(MERGED).forEach((t) => { if (F.MANIFESTS[t]) { F.MANIFESTS[t].hidden = true; F.MANIFESTS[t].mergedInto = MERGED[t]; } });
  const rename = { 'phone.battery': 'Battery', 'phone.wifi_info': 'Network and Wi-Fi', 'phone.vibrate_pattern': 'Vibrate', 'file.save': 'Save data as a file' };
  Object.keys(rename).forEach((t) => { if (F.MANIFESTS[t]) F.MANIFESTS[t].label = rename[t]; });
  if (F.MANIFESTS['phone.battery']) F.MANIFESTS['phone.battery'].doc = 'Reads the battery: level, charging, status, plugged (AC, USB, wireless), health, temperatureC, voltageMV. Use level in a condition such as battery.level < 20.';
  if (F.MANIFESTS['phone.wifi_info']) F.MANIFESTS['phone.wifi_info'].doc = 'Reads the connection: online, type (wifi, mobile, none), and for Wi-Fi enabled, connected, ssid, signalDbm, speedMbps and ip. The Wi-Fi name needs Location permission with Location switched on.';
  if (F.MANIFESTS['phone.vibrate_pattern']) F.MANIFESTS['phone.vibrate_pattern'].doc = 'Vibrates. One number is one buzz in milliseconds (“300”). Several numbers are a rhythm: pause, buzz, pause, buzz… “0,200,100,200” is two short buzzes.';
  if (F.MANIFESTS['file.save']) F.MANIFESTS['file.save'].doc = 'Writes a file: plain text, JSON, CSV, Markdown, HTML, YAML or a formatted PDF. Pick Flow’s folder, Downloads, Documents or any folder you choose. “If the name is taken” can add to the end of the file. Lists become tables, records become tidy sections.';
  if (F.CATEGORIES.indexOf('Files') < 0) F.CATEGORIES.splice(F.CATEGORIES.indexOf('Data') + 1, 0, 'Files');
  Object.values(F.MANIFESTS).forEach((m) => { if (/^file\./.test(m.type) || /^phone\.file_/.test(m.type)) m.category = 'Files'; });
  F.FAMILIES = [
    { id: 'start', title: 'Start: what runs it', icon: 'play', cats: ['Triggers'], hint: 'A time, a text, a notification, a shake…' },
    { id: 'logic', title: 'Logic and flow', icon: 'branch', cats: ['Logic', 'Flow'], hint: 'If / else, repeat, wait, stop, run another workflow' },
    { id: 'phone', title: 'Phone and device', icon: 'phone', cats: ['Phone', 'Device control', 'Media & sound', 'Screen control', 'Phone data'], hint: 'Battery, volume, camera, mic, flashlight, apps, screen taps' },
    { id: 'calls', title: 'Calls, texts and notifications', icon: 'bell', cats: ['Calls & texts'], hint: 'Send or read texts, answer calls, act on notifications' },
    { id: 'msg', title: 'Messaging and email', icon: 'send', cats: ['Messaging'], hint: 'Telegram, WhatsApp, Slack, email, push alerts' },
    { id: 'files', title: 'Files and data', icon: 'file', cats: ['Files', 'Data'], hint: 'Save, read, convert and clean data; lists and tables' },
    { id: 'ai', title: 'AI', icon: 'wand', cats: ['AI'], hint: 'Chat, on-phone models, pictures' },
    { id: 'web', title: 'Web and APIs', icon: 'globe', cats: ['Network', 'Dev', 'Utility', 'Smart home'], hint: 'HTTP, weather, prices, GitHub, Home Assistant' },
    { id: 'apps', title: 'Apps and services', icon: 'link', cats: ['Productivity', 'Google', 'CRM & Sales'], hint: 'Sheets, Notion, Trello, Stripe, Calendar…' },
    { id: 'computer', title: 'Computer and shell', icon: 'terminal', cats: ['Computer'], hint: 'Shell, Termux, your computer, MCP' },
  ];

  /* Steps for people who know what an intent, a shell or an accessibility service is. Hidden from the picker and the examples until “Show advanced steps” is on.
     Workflows that already use them keep working. */
  const ADV = /^(phone\.intent|trigger\.intent|shell\.|termux\.|computer\.|mcp\.|phone\.ui_|phone\.input|trigger\.app_opened|phone\.shizuku_grant|phone\.setting_put|phone\.setting_get|phone\.settings_open|phone\.app_uninstall|phone\.sensor|hook\.post|trigger\.webhook|webhook\.respond|trigger\.cron|ollama\.|trigger\.error|phone\.media_key)/;
  F.isAdvanced = (type) => ADV.test(type);
})();
