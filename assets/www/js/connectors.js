/* Flow connectors: cron scheduler, messaging (Telegram, Slack, Discord, WhatsApp, ntfy), AI chat, and a per-workflow data store.
 * Every connector is a plain HTTPS call built from the step's fields. Secrets are referenced by NAME and are only
 * substituted inside the native HTTP layer, so tokens never reach logs, history or the screen. */
(function () {
  'use strict';
  const F = (globalThis.Flow = globalThis.Flow || {});
  const { FlowError } = F;
  const { def, NAME_FIELD } = F;

  /* ---------------- Cron ---------------- */
  const MON = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  const DOW = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
  const MACROS = { '@hourly': '0 * * * *', '@daily': '0 0 * * *', '@midnight': '0 0 * * *', '@weekly': '0 0 * * 0', '@monthly': '0 0 1 * *', '@yearly': '0 0 1 1 *', '@annually': '0 0 1 1 *' };
  const cerr = (m, hint) => { const e = new FlowError('E331', m); e.hint = hint || 'Format: minute hour day-of-month month day-of-week. Example: 0 9 * * 1-5 is 09:00 on weekdays.'; return e; };

  function field(src, min, max, names, label) {
    const set = new Set(); let star = false;
    const val = (t) => {
      let n;
      if (/^\d+$/.test(t)) n = Number(t);
      else if (names && names.indexOf(t.toLowerCase()) >= 0) n = names.indexOf(t.toLowerCase()) + (min === 1 ? 1 : 0);
      else throw cerr('"' + t + '" is not a valid ' + label + '.');
      if (label === 'weekday' && n === 7) n = 0;
      if (n < min || n > max) throw cerr(label + ' ' + n + ' is out of range (' + min + '-' + max + ').');
      return n;
    };
    for (const part of src.split(',')) {
      if (!part) throw cerr('Empty value in the ' + label + ' part.');
      const [range, stepS] = part.split('/');
      let step = 1;
      if (stepS !== undefined) { if (!/^\d+$/.test(stepS) || Number(stepS) < 1) throw cerr('The step after "/" must be a whole number of at least 1.'); step = Number(stepS); }
      let a, b;
      if (range === '*') { a = min; b = max; if (stepS === undefined && part === src) star = true; }
      else if (range.indexOf('-') > 0) { const [x, y] = range.split('-'); a = val(x); b = val(y); if (a > b) throw cerr('The range ' + range + ' goes backwards.'); }
      else { a = val(range); b = stepS !== undefined ? max : a; }
      for (let i = a; i <= b; i += step) set.add(label === 'weekday' && i === 7 ? 0 : i);
    }
    return { set, star };
  }
  const cache = new Map();
  function parse(expr) {
    if (typeof expr !== 'string') throw cerr('Cron text is required.');
    let src = expr.trim().replace(/\s+/g, ' ');
    if (cache.has(src)) return cache.get(src);
    if (MACROS[src.toLowerCase()]) src = MACROS[src.toLowerCase()];
    const p = src.split(' ');
    if (p.length !== 5) throw cerr('Cron needs 5 parts but has ' + (src ? p.length : 0) + '.');
    const m = field(p[0], 0, 59, null, 'minute'), h = field(p[1], 0, 23, null, 'hour'), dom = field(p[2], 1, 31, null, 'day of month'),
      mo = field(p[3], 1, 12, MON, 'month'), dw = field(p[4], 0, 7, DOW, 'weekday');
    const spec = { min: m.set, hour: h.set, dom: dom.set, mon: mo.set, dow: dw.set, domStar: dom.star, dowStar: dw.star, src };
    cache.set(expr.trim().replace(/\s+/g, ' '), spec);
    return spec;
  }
  function dayOk(spec, d) {
    const a = spec.dom.has(d.getDate()), b = spec.dow.has(d.getDay());
    if (spec.domStar && spec.dowStar) return true;
    if (spec.domStar) return b; if (spec.dowStar) return a; return a || b;
  }
  function matches(spec, d) { return spec.min.has(d.getMinutes()) && spec.hour.has(d.getHours()) && spec.mon.has(d.getMonth() + 1) && dayOk(spec, d); }
  /* First matching minute strictly after `from` (local time), or null within ~5 years. */
  function next(spec, from) {
    const t = new Date(from.getTime()); t.setSeconds(0, 0); t.setMinutes(t.getMinutes() + 1);
    const limit = t.getTime() + 5 * 366 * 86400000;
    while (t.getTime() < limit) {
      if (!spec.mon.has(t.getMonth() + 1)) { t.setMonth(t.getMonth() + 1, 1); t.setHours(0, 0, 0, 0); continue; }
      if (!dayOk(spec, t)) { t.setDate(t.getDate() + 1); t.setHours(0, 0, 0, 0); continue; }
      if (!spec.hour.has(t.getHours())) { t.setHours(t.getHours() + 1, 0, 0, 0); continue; }
      if (!spec.min.has(t.getMinutes())) { t.setMinutes(t.getMinutes() + 1, 0, 0); continue; }
      return t;
    }
    return null;
  }
  const pad = (n) => String(n).padStart(2, '0');
  function describe(expr) {
    let src; try { parse(expr); src = MACROS[String(expr).trim().toLowerCase()] || String(expr).trim().replace(/\s+/g, ' '); } catch (e) { return 'Invalid schedule'; }
    const p = src.split(' ');
    let m;
    if ((m = /^\*\/(\d+)$/.exec(p[0])) && p.slice(1).every((x) => x === '*')) return 'Every ' + m[1] + ' minutes';
    if (p[0] === '*' && p.slice(1).every((x) => x === '*')) return 'Every minute';
    if (/^\d+$/.test(p[0]) && p.slice(1).every((x) => x === '*')) return p[0] === '0' ? 'Every hour' : 'Every hour at :' + pad(p[0]);
    if (/^\d+$/.test(p[0]) && /^\d+$/.test(p[1]) && p[3] === '*') {
      const at = pad(p[1]) + ':' + pad(p[0]);
      if (p[2] === '*' && p[4] === '*') return 'Every day at ' + at;
      if (p[2] === '*' && (p[4] === '1-5' || p[4].toLowerCase() === 'mon-fri')) return 'Weekdays at ' + at;
      if (p[2] === '*' && (p[4] === '0,6' || p[4] === '6,0' || p[4].toLowerCase() === 'sat,sun')) return 'Weekends at ' + at;
      if (p[2] === '*' && /^[0-7]$/.test(p[4])) return 'Every ' + ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'][Number(p[4])] + ' at ' + at;
      if (/^\d+$/.test(p[2]) && p[4] === '*') return 'Day ' + p[2] + ' of every month at ' + at;
    }
    return 'Cron ' + src;
  }
  F.cron = { parse, matches, next, describe, pad };

  /* ---------------- Connector registry ---------------- */
  F.CONNECTORS = {}; F.CONNECTOR_FNS = {}; F.TRIGGER_FS = {};
  const ph = (name) => '\u0001SECRET:' + name + '\u0001';
  F.ph = ph;
  const SECRET = (k, label, help, req) => ({ k, t: 'secret', label, req: req !== false, ph: 'secret name', help });
  const str = (v) => (v === undefined || v === null ? '' : String(v));
  const need = (v, label) => { if (v === undefined || v === null || String(v).trim() === '') throw new FlowError('C002', '"' + label + '" is empty.'); return String(v); };
  const trim = (s, n) => (s.length > n ? s.slice(0, n - 1) + '…' : s);

  function connector(m, impl) {
    m.targets = ['device']; m.sideEffects = m.sideEffects || ['network'];
    m.fields.push(Object.assign(NAME_FIELD('Save result as', !!m.saveRequired), { req: !!m.saveRequired }));
    def(m);
    F.CONNECTORS[m.type] = impl;
    if (m.fn) F.CONNECTOR_FNS[m.fn] = m.type;
  }
  const json = (o) => JSON.stringify(o);
  const jh = (h) => Object.assign({ 'Content-Type': 'application/json' }, h || {});

  /* Telegram */
  connector({ type: 'telegram.send', kind: 'action', category: 'Messaging', label: 'Send Telegram', icon: 'send', fn: 'telegram.send',
    doc: 'Sends a message from your Telegram bot to a chat or channel.',
    fields: [
      SECRET('token', 'Bot token secret', 'Create a bot with @BotFather, store its token in Settings → Secrets, and type the secret name here.'),
      { k: 'chat', label: 'Chat ID', t: 'text', req: true, ph: '123456789 or @channelname', help: 'Your chat ID, a group ID, or @channel. Use trigger.chat to reply to a Telegram trigger.' },
      { k: 'text', label: 'Message', t: 'longtext', req: true, ph: 'Use ${variable} to insert values' },
      { k: 'format', label: 'Format', t: 'select', def: 'plain', opts: [['plain', 'plain'], ['HTML', 'HTML'], ['MarkdownV2', 'MarkdownV2']] },
    ],
    summary: (c) => 'Telegram → ' + trim(F.exprText(c.chat) || '?', 14) },
  { label: 'Telegram',
    build: (c) => { const b = { chat_id: need(c.chat, 'Chat ID'), text: need(c.text, 'Message'), disable_web_page_preview: true }; if (c.format && c.format !== 'plain') b.parse_mode = c.format;
      return { method: 'POST', url: 'https://api.telegram.org/bot' + ph(c.token) + '/sendMessage', headers: jh(), body: json(b) }; },
    parse: (j) => { if (!j || j.ok !== true) throw new FlowError('C010', 'Telegram refused the message: ' + str(j && j.description)); return { ok: true, messageId: j.result && j.result.message_id }; } });

  /* Slack */
  connector({ type: 'slack.send', kind: 'action', category: 'Messaging', label: 'Send Slack', icon: 'send', fn: 'slack.send',
    doc: 'Posts a message to a Slack channel through an Incoming Webhook.',
    fields: [
      SECRET('webhook', 'Webhook URL secret', 'In Slack create an Incoming Webhook, store its full URL in Settings → Secrets, and type the secret name here.'),
      { k: 'text', label: 'Message', t: 'longtext', req: true, ph: 'Use ${variable} to insert values' },
      { k: 'username', label: 'Display name', t: 'text', help: 'Optional. Some workspaces ignore this.' },
    ],
    summary: (c) => 'Slack: ' + trim(F.exprText(c.text) || '?', 18) },
  { label: 'Slack',
    build: (c) => { const b = { text: need(c.text, 'Message') }; if (c.username) b.username = String(c.username); return { method: 'POST', url: ph(c.webhook), headers: jh(), body: json(b) }; },
    parse: (j, resp) => { if (String(resp.body).trim() !== 'ok') throw new FlowError('C010', 'Slack answered: ' + trim(str(resp.body), 120)); return { ok: true }; } });

  /* Discord */
  connector({ type: 'discord.send', kind: 'action', category: 'Messaging', label: 'Send Discord', icon: 'send', fn: 'discord.send',
    doc: 'Posts a message to a Discord channel through a webhook.',
    fields: [
      SECRET('webhook', 'Webhook URL secret', 'Channel settings → Integrations → Webhooks. Store the URL in Settings → Secrets, and type the secret name here.'),
      { k: 'content', label: 'Message', t: 'longtext', req: true, ph: 'Up to 2000 characters' },
      { k: 'username', label: 'Display name', t: 'text', help: 'Optional.' },
    ],
    summary: (c) => 'Discord: ' + trim(F.exprText(c.content) || '?', 16) },
  { label: 'Discord',
    build: (c) => { const t = need(c.content, 'Message'); if (t.length > 2000) throw new FlowError('C003', 'Discord messages are limited to 2000 characters; this one has ' + t.length + '.', null, 'Shorten it with substring logic or split it into two steps.');
      const b = { content: t }; if (c.username) b.username = String(c.username); return { method: 'POST', url: ph(c.webhook), headers: jh(), body: json(b) }; },
    parse: () => ({ ok: true }) });

  /* WhatsApp Cloud API */
  connector({ type: 'whatsapp.send', kind: 'action', category: 'Messaging', label: 'Send WhatsApp', icon: 'send', fn: 'whatsapp.send',
    doc: 'Sends a WhatsApp text through Meta\'s WhatsApp Business Cloud API. Free-form text only reaches people who messaged your number in the last 24 hours.',
    fields: [
      SECRET('token', 'Access token secret', 'The permanent token of your Meta app, stored in Settings → Secrets.'),
      { k: 'phoneId', label: 'Phone number ID', t: 'text', req: true, ph: '1098765432109876', help: 'From Meta developer dashboard → WhatsApp → API setup (not your phone number).' },
      { k: 'to', label: 'To', t: 'text', req: true, ph: '923001234567', help: 'International format, digits only. Use trigger.from to answer someone.' },
      { k: 'text', label: 'Message', t: 'longtext', req: true },
    ],
    summary: (c) => 'WhatsApp → ' + trim(F.exprText(c.to) || '?', 14) },
  { label: 'WhatsApp',
    build: (c) => { const id = need(c.phoneId, 'Phone number ID'); if (!/^\d+$/.test(id)) throw new FlowError('C003', 'The phone number ID must be digits only.');
      return { method: 'POST', url: 'https://graph.facebook.com/v21.0/' + id + '/messages', headers: jh({ Authorization: 'Bearer ' + ph(c.token) }),
        body: json({ messaging_product: 'whatsapp', to: need(c.to, 'To').replace(/[^\d]/g, ''), type: 'text', text: { body: need(c.text, 'Message') } }) }; },
    parse: (j) => { const id = j && j.messages && j.messages[0] && j.messages[0].id; if (!id) throw new FlowError('C010', 'WhatsApp did not accept the message.'); return { ok: true, messageId: id }; } });

  /* ntfy push */
  connector({ type: 'ntfy.send', kind: 'action', category: 'Messaging', label: 'Send push (ntfy)', icon: 'bell', fn: 'ntfy.send',
    doc: 'Sends a push notification to any phone through ntfy.sh or your own ntfy server.',
    fields: [
      { k: 'topic', label: 'Topic', t: 'text', req: true, ph: 'my-private-topic', help: 'Anyone who knows the topic name can read it on ntfy.sh. Make it hard to guess.' },
      { k: 'message', label: 'Message', t: 'longtext', req: true },
      { k: 'title', label: 'Title', t: 'text' },
      { k: 'priority', label: 'Priority', t: 'select', def: 'default', opts: [['min', 'min'], ['low', 'low'], ['default', 'default'], ['high', 'high'], ['max', 'max']] },
      { k: 'server', label: 'Server', t: 'text', def: 'https://ntfy.sh', ph: 'https://ntfy.sh' },
      SECRET('token', 'Access token secret', 'Only for protected topics on your own server.', false),
    ],
    summary: (c) => 'ntfy ' + trim(F.exprText(c.topic) || '?', 16) },
  { label: 'ntfy',
    build: (c) => { const server = String(c.server || 'https://ntfy.sh').replace(/\/+$/, ''); if (!/^https?:\/\//i.test(server)) throw new FlowError('C003', 'The server must start with http:// or https://.');
      const pr = { min: 1, low: 2, default: 3, high: 4, max: 5 }[c.priority || 'default'];
      const b = { topic: need(c.topic, 'Topic'), message: need(c.message, 'Message'), priority: pr }; if (c.title) b.title = String(c.title);
      return { method: 'POST', url: server, headers: jh(c.token ? { Authorization: 'Bearer ' + ph(c.token) } : {}), body: json(b) }; },
    parse: (j) => { if (!j || !j.id) throw new FlowError('C010', 'ntfy did not confirm the message.'); return { ok: true, id: j.id }; } });

  /* AI chat */
  const PROVIDERS = [['openai', 'OpenAI-compatible'], ['anthropic', 'Anthropic'], ['gemini', 'Google Gemini']];
  connector({ type: 'ai.chat', kind: 'action', category: 'AI', label: 'AI chat', icon: 'chip', fn: 'ai.chat', saveRequired: true,
    doc: 'Asks an AI model a question and stores the reply. Works with OpenAI, Anthropic, Gemini, and any OpenAI-compatible service such as OpenRouter, Groq or your own server.',
    fields: [
      { k: 'provider', label: 'Provider', t: 'select', req: true, def: 'openai', opts: PROVIDERS },
      SECRET('key', 'API key secret', 'Store your API key in Settings → Secrets and type its name here.'),
      { k: 'model', label: 'Model', t: 'text', req: true, ph: 'gpt-4o-mini, claude-sonnet-4-5, gemini-2.0-flash', help: 'The exact model name from your provider.' },
      { k: 'prompt', label: 'Prompt', t: 'longtext', req: true, ph: 'Use ${trigger.text} to include a message' },
      { k: 'system', label: 'Instructions', t: 'longtext', help: 'Optional. How the AI should behave.' },
      { k: 'maxTokens', label: 'Max reply tokens', t: 'number', min: 1, max: 8192, help: 'Optional. Anthropic needs a limit; 1024 is used when empty.' },
      { k: 'baseUrl', label: 'Base URL', t: 'text', ph: 'https://api.openai.com/v1', help: 'Optional, OpenAI-compatible only. Example: https://openrouter.ai/api/v1' },
      { k: 'timeout', label: 'Timeout (s)', t: 'number', def: 60, min: 5, max: 60 },
    ],
    summary: (c) => 'ask ' + trim(str(c.model) || 'AI', 16) + ': ' + trim(F.exprText(c.prompt) || '?', 14) },
  { label: 'The AI service', timeout: (c) => c.timeout,
    build: (c) => {
      const prompt = need(c.prompt, 'Prompt'), model = need(c.model, 'Model'), sys = c.system ? String(c.system) : '', mt = c.maxTokens ? Math.round(Number(c.maxTokens)) : null;
      if (mt !== null && !(mt >= 1 && mt <= 8192)) throw new FlowError('C003', 'Max reply tokens must be between 1 and 8192.');
      if (c.provider === 'anthropic') return { method: 'POST', url: 'https://api.anthropic.com/v1/messages', headers: jh({ 'x-api-key': ph(c.key), 'anthropic-version': '2023-06-01' }),
        body: json(Object.assign({ model, max_tokens: mt || 1024, messages: [{ role: 'user', content: prompt }] }, sys ? { system: sys } : {})) };
      if (c.provider === 'gemini') { if (!/^[A-Za-z0-9._-]+$/.test(model)) throw new FlowError('C003', 'The model name has characters that are not allowed.');
        return { method: 'POST', url: 'https://generativelanguage.googleapis.com/v1beta/models/' + model + ':generateContent', headers: jh({ 'x-goog-api-key': ph(c.key) }),
          body: json(Object.assign({ contents: [{ role: 'user', parts: [{ text: prompt }] }] }, sys ? { systemInstruction: { parts: [{ text: sys }] } } : {}, mt ? { generationConfig: { maxOutputTokens: mt } } : {})) }; }
      const base = String(c.baseUrl || 'https://api.openai.com/v1').replace(/\/+$/, ''); if (!/^https?:\/\//i.test(base)) throw new FlowError('C003', 'The base URL must start with http:// or https://.');
      const msgs = (sys ? [{ role: 'system', content: sys }] : []).concat([{ role: 'user', content: prompt }]);
      const b = { model, messages: msgs }; if (mt) b[/^https:\/\/api\.openai\.com\//.test(base + '/') ? 'max_completion_tokens' : 'max_tokens'] = mt;
      return { method: 'POST', url: base + '/chat/completions', headers: jh({ Authorization: 'Bearer ' + ph(c.key) }), body: json(b) };
    },
    parse: (j, resp, c) => {
      let text = '';
      if (c.provider === 'anthropic') text = ((j && j.content) || []).filter((x) => x && x.type === 'text').map((x) => x.text).join('');
      else if (c.provider === 'gemini') text = (((j && j.candidates && j.candidates[0] && j.candidates[0].content && j.candidates[0].content.parts) || []).map((x) => x.text || '')).join('');
      else text = str(j && j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content);
      if (!text) throw new FlowError('C011', 'The AI answered with no text.', null, 'The model may have refused or hit its token limit. Try a larger limit or another prompt.');
      return { text, model: str((j && j.model) || c.model) };
    } });

  /* ---- AI with a model file on this phone: no key, no account, no internet ---- */
  connector({ type: 'ai.local', kind: 'action', category: 'AI', label: 'AI (on this phone)', icon: 'chip', fn: 'ai.local', saveRequired: true, sideEffects: ['compute'],
    doc: 'Runs a model file you imported (Settings → Local models) directly on the phone. Free, private and works offline. It is slower than a cloud model: expect a few words per second from a small model. The first run in a session also loads the file into memory. The result has text, tokens, seconds and model.',
    fields: [
      { k: 'model', label: 'Model', t: 'text', req: true, chips: 'models', ph: 'name of an imported model', help: 'Pick one you imported. Flow already checked what kind of model it is when you imported it.' },
      { k: 'system', label: 'System prompt', t: 'longtext', help: 'Standing instructions: who the AI is and how it should answer.' },
      { k: 'prompt', label: 'Prompt', t: 'longtext', req: true },
      { k: 'maxTokens', label: 'Max reply tokens', t: 'number', def: 128, min: 1, max: 2048, help: 'Longer replies take proportionally longer.' },
      { k: 'temperature', label: 'Creativity (0 to 1.5)', t: 'number', def: 0.7, min: 0, max: 1.5 },
      { k: 'image', label: 'Picture (base64)', t: 'expr', help: 'Only for a model with a linked picture adapter. Base64 text or a data: link.' },
      { k: 'audio', label: 'Audio (base64)', t: 'expr', help: 'Only for a model with a linked audio adapter.' },
      { k: 'timeout', label: 'Give up after (seconds)', t: 'number', def: 120, min: 5, max: 600 },
    ],
    summary: (c) => 'local AI: ' + trim(F.exprText(c.model) || '?', 18) },
  { label: 'Local AI', async: true,
    run: async (c, io) => {
      if (!io.localAI || !io.localAI.available()) throw new FlowError('L004', 'Local models need the Flow app on a phone with WebAssembly support.');
      const mt = c.maxTokens === undefined ? 128 : Number(c.maxTokens); if (!(mt >= 1 && mt <= 2048)) throw new FlowError('C003', 'Max reply tokens must be between 1 and 2048.');
      const tp = c.temperature === undefined ? 0.7 : Number(c.temperature); if (!(tp >= 0 && tp <= 1.5)) throw new FlowError('C003', 'Creativity must be between 0 and 1.5.');
      return io.localAI.run({ model: need(c.model, 'Model'), system: c.system, prompt: need(c.prompt, 'Prompt'), maxTokens: mt, temperature: tp, image: c.image, audio: c.audio, timeout: c.timeout === undefined ? 120 : Number(c.timeout) });
    } });

  /* ---- Free, no-account ways to message: open the real app with the text filled in (you tap Send) ---- */
  const digits = (v, label) => { const d = need(v, label).replace(/[^\d]/g, ''); if (d.length < 6 || d.length > 15) throw new FlowError('C003', '"' + label + '" must be a phone number with country code, for example 923001234567.'); return d; };
  /* Presses the Send button of the app a step just opened, using Screen control. Tries each known button, then the word “Send”. */
  F.SEND_BUTTONS = {
    whatsapp: [{ id: 'com.whatsapp:id/send' }, { id: 'com.whatsapp.w4b:id/send' }],
    messages: [{ id: 'com.google.android.apps.messaging:id/send_message_button_icon' }, { text: 'Send SMS', exact: false }, { text: 'Send MMS', exact: false }],
    generic: [],
  };
  F.autoTapSend = async (io, known, waitMs) => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const end = Date.now() + (waitMs || 20000); await sleep(1500);
    for (let i = 0; Date.now() < end; i++) {
      const cands = (known || []).concat(i >= 12 ? [{ text: 'Send', exact: true }] : []);
      for (const t of cands) {
        try { const r = await io.device(Object.assign({ action: 'ui.click', timeoutSeconds: 0 }, t)); if (r && r.clicked) { await sleep(700); return true; } } catch (e) { if (e && /D070|D071/.test(String(e.code))) throw e; }
      }
      await sleep(500);
    }
    throw new FlowError('C040', 'The app opened, but Flow could not find its Send button.', null, 'Check that the phone is unlocked, the app is installed, the number has an account there, and Screen control is on. Use “Read the screen” to see what was showing.');
  };
  /* Attachment fields shared by every step that can send a file: the file name first, and where it lives only once a file is named. */
  F.ATTACH_FIELDS = (label, help) => [
    { k: 'path', label: label || 'Attachment', t: 'text', ph: 'photos/door.jpg', help: help || 'Optional. A picture, video, recording or any file to send along. Use a name, or a variable from an earlier step such as ${photo.path}.' },
    { k: 'where', label: 'Attachment is in', t: 'select', def: 'flow', opts: [['flow', 'Flow’s own folder'], ['downloads', 'Downloads'], ['documents', 'Documents'], ['pictures', 'Pictures'], ['custom', 'A folder I pick…']], when: { path: '*' }, help: 'Photos and recordings made by Flow are in Flow’s own folder.' },
    { k: 'folder', label: 'Folder', t: 'text', pick: 'folder', when: { path: '*', where: 'custom' }, req: true, ph: 'Tap Choose to pick a folder' },
  ];
  F.attachment = (c) => (str(c.path).trim() ? { where: c.where || 'flow', folder: c.folder || '', path: str(c.path).trim() } : null);
  F.SEND_BUTTONS.gmail = [{ id: 'com.google.android.gm:id/send' }, { text: 'Send', exact: true }];
  const OPEN_NOTE = ' This opens the app with everything filled in and you tap Send, so it works when Flow is on screen. Android usually blocks apps from opening other apps in the background.';
  const isAuto = (c) => c.autoSend === 'true' || c.autoSend === true;
  const AUTO_FIELD = (what) => ({ k: 'autoSend', label: 'Send button', t: 'select', def: '', opts: [['', 'I tap Send myself'], ['true', 'Flow taps Send for me']], help: 'Flow presses ' + what + '’s Send button using Screen control (Android’s Accessibility service), only in the chat or draft it just opened. Needs Screen control on, and the phone awake and unlocked.' });
  connector({ type: 'whatsapp.open', kind: 'action', category: 'Messaging', label: 'WhatsApp chat (free)', icon: 'send', fn: 'whatsapp.open', sideEffects: ['ui'],
    doc: 'Opens a WhatsApp chat with your message already typed, and can attach a picture, video, recording or any file. Free: no account or API key. Choose “Flow taps Send for me” and Flow presses WhatsApp’s Send button itself (needs Screen control switched on in Settings → Connections and access). Otherwise you tap Send yourself. Works with WhatsApp Business when that is the one installed.' + OPEN_NOTE,
    fields: [
      { k: 'to', label: 'To', t: 'text', req: true, ph: '923001234567', help: 'International format, digits only.' },
      { k: 'text', label: 'Message', t: 'longtext', help: 'Needed unless you attach a file. With a file it becomes the caption.' },
    ].concat(F.ATTACH_FIELDS(), [AUTO_FIELD('WhatsApp')]),
    summary: (c) => 'WhatsApp chat → ' + trim(F.exprText(c.to) || '?', 14) + (c.path ? ' + file' : '') + (isAuto(c) ? ' (auto-send)' : '') },
  { label: 'WhatsApp', async: true, run: async (c, io) => {
    const auto = isAuto(c), att = F.attachment(c), to = digits(c.to, 'To');
    if (!att) need(c.text, 'Message');
    if (auto) await io.device({ action: 'ui.read' }); // fails early, with the right hint, when Screen control is off
    if (att) await io.device(Object.assign({ action: 'share.file', package: 'com.whatsapp', to, text: str(c.text) }, att));
    else io.openUrl('https://wa.me/' + to + '?text=' + encodeURIComponent(str(c.text)));
    if (auto) await F.autoTapSend(io, F.SEND_BUTTONS.whatsapp);
    return { opened: true, sent: auto };
  } });
  connector({ type: 'sms.compose', kind: 'action', category: 'Messaging', label: 'SMS draft', icon: 'send', fn: 'sms.compose', sideEffects: ['ui'],
    doc: 'Opens your messaging app (Google Messages or the phone’s own) with a text ready to send, and can attach a picture, video or file as a picture message (MMS). Uses your normal SMS plan. No account needed. Choose “Flow taps Send for me” to press Send as well (Google Messages).' + OPEN_NOTE,
    fields: [
      { k: 'to', label: 'To', t: 'text', req: true, ph: '+923001234567' },
      { k: 'text', label: 'Message', t: 'longtext', help: 'Needed unless you attach a file.' },
    ].concat(F.ATTACH_FIELDS(), [AUTO_FIELD('the messaging app')]),
    summary: (c) => 'SMS → ' + trim(F.exprText(c.to) || '?', 16) + (c.path ? ' + file' : '') },
  { label: 'SMS', async: true, run: async (c, io) => {
    const to = need(c.to, 'To').replace(/[^\d+]/g, ''); if (to.length < 3) throw new FlowError('C003', '"To" must be a phone number.');
    const att = F.attachment(c), auto = isAuto(c); if (!att) need(c.text, 'Message');
    if (auto) await io.device({ action: 'ui.read' });
    if (att) await io.device(Object.assign({ action: 'share.file', package: 'sms:default', to, text: str(c.text) }, att));
    else io.openUrl('sms:' + to + '?body=' + encodeURIComponent(str(c.text)));
    if (auto) await F.autoTapSend(io, F.SEND_BUTTONS.messages);
    return { opened: true, sent: auto };
  } });
  connector({ type: 'email.compose', kind: 'action', category: 'Messaging', label: 'Email draft', icon: 'send', fn: 'email.compose', sideEffects: ['ui'],
    doc: 'Opens your email app (Gmail or any other) with a message ready to send, and can attach a picture, video or file. Free and works with any email app. Choose “Flow taps Send for me” to press Send in Gmail. To send with no app opening at all, use “Send email (SMTP)”.' + OPEN_NOTE,
    fields: [
      { k: 'to', label: 'To', t: 'text', req: true, ph: 'name@example.com' },
      { k: 'subject', label: 'Subject', t: 'text' },
      { k: 'body', label: 'Message', t: 'longtext' },
    ].concat(F.ATTACH_FIELDS(), [AUTO_FIELD('Gmail')]),
    summary: (c) => 'Email → ' + trim(F.exprText(c.to) || '?', 18) + (c.path ? ' + file' : '') },
  { label: 'Email', async: true, run: async (c, io) => { const to = need(c.to, 'To').trim(); if (!/^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(to)) throw new FlowError('C003', '"To" must be one email address.');
    const att = F.attachment(c), auto = isAuto(c);
    if (auto) await io.device({ action: 'ui.read' });
    if (att) await io.device(Object.assign({ action: 'share.file', email: true, to, subject: str(c.subject), text: str(c.body) }, att));
    else io.openUrl('mailto:' + to + '?subject=' + encodeURIComponent(str(c.subject)) + '&body=' + encodeURIComponent(str(c.body)));
    if (auto) await F.autoTapSend(io, F.SEND_BUTTONS.gmail);
    return { opened: true, sent: auto }; } });
  connector({ type: 'phone.dial', kind: 'action', category: 'Phone', label: 'Dial number', icon: 'phone', fn: 'phone.dial', sideEffects: ['ui'],
    doc: 'Opens the phone dialer with a number typed in. It never places the call by itself.' + OPEN_NOTE,
    fields: [{ k: 'number', label: 'Number', t: 'text', req: true, ph: '+923001234567' }],
    summary: (c) => 'dial ' + trim(F.exprText(c.number) || '?', 18) },
  { label: 'Dialer', run: (c, io) => { const n = need(c.number, 'Number').replace(/[^\d+*#]/g, ''); if (n.length < 2) throw new FlowError('C003', '"Number" must be a phone number.'); io.openUrl('tel:' + n); return { opened: true }; } });

  /* ---- More services (each is one HTTPS call with a stored key) ---- */
  connector({ type: 'email.resend', kind: 'action', category: 'Messaging', label: 'Send email (Resend)', icon: 'send', fn: 'email.resend',
    doc: 'Sends a real email through Resend, which has a free plan. A new account can only send from onboarding@resend.dev to your own address until you verify a domain.',
    fields: [
      SECRET('key', 'API key secret', 'Create a key at resend.com and store it in Settings → Secrets.'),
      { k: 'from', label: 'From', t: 'text', req: true, def: 'onboarding@resend.dev', ph: 'Name <you@yourdomain.com>' },
      { k: 'to', label: 'To', t: 'text', req: true, ph: 'name@example.com' },
      { k: 'subject', label: 'Subject', t: 'text', req: true },
      { k: 'text', label: 'Message', t: 'longtext', req: true },
    ],
    summary: (c) => 'email → ' + trim(F.exprText(c.to) || '?', 18) },
  { label: 'Resend',
    build: (c) => ({ method: 'POST', url: 'https://api.resend.com/emails', headers: jh({ Authorization: 'Bearer ' + ph(c.key) }), body: json({ from: need(c.from, 'From'), to: [need(c.to, 'To')], subject: need(c.subject, 'Subject'), text: need(c.text, 'Message') }) }),
    parse: (j) => { if (!j || !j.id) throw new FlowError('C010', 'Resend did not accept the email.'); return { ok: true, id: j.id }; } });
  connector({ type: 'pushover.send', kind: 'action', category: 'Messaging', label: 'Send push (Pushover)', icon: 'bell', fn: 'pushover.send',
    doc: 'Sends a push notification with Pushover (a one-time purchase per platform, with a free trial).',
    fields: [
      SECRET('token', 'App token secret', 'Create an application at pushover.net and store its token.'),
      SECRET('user', 'User key secret', 'Your user key from the Pushover dashboard, stored as a secret.'),
      { k: 'message', label: 'Message', t: 'longtext', req: true },
      { k: 'title', label: 'Title', t: 'text' },
    ],
    summary: (c) => 'pushover: ' + trim(F.exprText(c.message) || '?', 16) },
  { label: 'Pushover',
    build: (c) => ({ method: 'POST', url: 'https://api.pushover.net/1/messages.json', headers: jh(), body: json(Object.assign({ token: ph(c.token), user: ph(c.user), message: need(c.message, 'Message') }, c.title ? { title: String(c.title) } : {})) }),
    parse: (j) => { if (!j || j.status !== 1) throw new FlowError('C010', 'Pushover did not accept the message.'); return { ok: true }; } });
  connector({ type: 'github.issue', kind: 'action', category: 'Network', label: 'GitHub issue', icon: 'code', fn: 'github.issue',
    doc: 'Opens a new issue in a GitHub repository.',
    fields: [
      SECRET('token', 'Token secret', 'A personal access token with permission to write issues, stored in Settings → Secrets.'),
      { k: 'repo', label: 'Repository', t: 'text', req: true, ph: 'owner/name' },
      { k: 'title', label: 'Title', t: 'text', req: true },
      { k: 'body', label: 'Description', t: 'longtext' },
    ],
    summary: (c) => 'issue in ' + trim(F.exprText(c.repo) || '?', 18) },
  { label: 'GitHub',
    build: (c) => { const r = need(c.repo, 'Repository'); if (!/^[\w.-]+\/[\w.-]+$/.test(r)) throw new FlowError('C003', 'The repository must look like owner/name.');
      return { method: 'POST', url: 'https://api.github.com/repos/' + r + '/issues', headers: jh({ Authorization: 'Bearer ' + ph(c.token), Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'Flow' }), body: json(Object.assign({ title: need(c.title, 'Title') }, c.body ? { body: String(c.body) } : {})) }; },
    parse: (j) => { if (!j || !j.number) throw new FlowError('C010', 'GitHub did not create the issue.'); return { ok: true, number: j.number, url: j.html_url }; } });
  connector({ type: 'airtable.add', kind: 'action', category: 'Data', label: 'Airtable record', icon: 'database', fn: 'airtable.add',
    doc: 'Adds a row to an Airtable table.',
    fields: [
      SECRET('token', 'Token secret', 'A personal access token with data.records:write on that base, stored as a secret.'),
      { k: 'base', label: 'Base ID', t: 'text', req: true, ph: 'appXXXXXXXXXXXXXX' },
      { k: 'table', label: 'Table name or ID', t: 'text', req: true, ph: 'Tasks' },
      { k: 'fields', label: 'Fields', t: 'kv', req: true, help: 'Column name and value pairs.' },
    ],
    summary: (c) => 'add row to ' + trim(F.exprText(c.table) || '?', 16) },
  { label: 'Airtable',
    build: (c) => { const base = need(c.base, 'Base ID'); if (!/^app[A-Za-z0-9]+$/.test(base)) throw new FlowError('C003', 'The base ID starts with "app".');
      if (!c.fields || typeof c.fields !== 'object') throw new FlowError('C002', '"Fields" is empty.');
      return { method: 'POST', url: 'https://api.airtable.com/v0/' + base + '/' + encodeURIComponent(need(c.table, 'Table')), headers: jh({ Authorization: 'Bearer ' + ph(c.token) }), body: json({ fields: c.fields }) }; },
    parse: (j) => { if (!j || !j.id) throw new FlowError('C010', 'Airtable did not add the row.'); return { ok: true, id: j.id }; } });

  /* ---- RSS / Atom reader ---- */
  const ent = (t) => t.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/<[^>]+>/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
  const tag = (blk, name) => { const m = new RegExp('<' + name + '(?:\\s[^>]*)?>([\\s\\S]*?)</' + name + '>', 'i').exec(blk); return m ? ent(m[1]) : ''; };
  function parseFeed(xml, limit) {
    const items = []; const re = /<(item|entry)(?:\s[^>]*)?>([\s\S]*?)<\/\1>/gi; let m;
    while ((m = re.exec(xml)) && items.length < limit) {
      const b = m[2]; let link = tag(b, 'link'); if (!link) { const a = /<link[^>]*href=["']([^"']+)["']/i.exec(b); link = a ? a[1] : ''; }
      items.push({ title: tag(b, 'title'), link, date: tag(b, 'pubDate') || tag(b, 'updated') || tag(b, 'published') || tag(b, 'dc:date'), summary: trim(tag(b, 'description') || tag(b, 'summary') || tag(b, 'content'), 500) });
    }
    return items;
  }
  F.parseFeed = parseFeed;
  F.kit = { connector, SECRET, str, need, trim, json, jh };
  connector({ type: 'rss.read', kind: 'action', category: 'Network', label: 'Read RSS feed', icon: 'globe', fn: 'rss.read', saveRequired: true,
    doc: 'Reads a news or blog feed (RSS or Atom) and saves the newest items as a list. Each item has title, link, date and summary.',
    fields: [
      { k: 'url', label: 'Feed address', t: 'text', req: true, ph: 'https://example.com/feed.xml' },
      { k: 'limit', label: 'How many items', t: 'number', def: 10, min: 1, max: 50 },
    ],
    summary: (c) => 'feed ' + trim((F.exprText(c.url) || '?').replace(/^https?:\/\//, ''), 24) },
  { label: 'The feed',
    build: (c) => { const u = need(c.url, 'Feed address'); if (!/^https?:\/\//i.test(u)) throw new FlowError('C003', 'The feed address must start with http:// or https://.'); return { method: 'GET', url: u, headers: { Accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml, */*' }, body: null }; },
    parse: (j, resp, c) => { const items = parseFeed(String(resp.body), Math.min(50, Math.max(1, Math.round(Number(c.limit) || 10)))); if (!items.length) throw new FlowError('C012', 'No items were found. This address may not be an RSS or Atom feed.'); return items; } });

  /* Data store (per workflow, survives between runs) */
  def({ type: 'data.remember', kind: 'action', category: 'Data', label: 'Remember', icon: 'database', fn: 'remember', local: true,
    doc: 'Saves a value under a name so later runs of this workflow can read it (counters, last seen item, a chat history).',
    fields: [{ k: 'key', label: 'Name', t: 'text', req: true, ph: 'counter' }, { k: 'value', label: 'Value', t: 'expr', req: true, ph: 'count + 1' }, { k: 'scope', label: 'Share with', t: 'select', def: 'workflow', opts: [['workflow', 'this workflow only'], ['shared', 'all my workflows']], help: 'Shared values can be read by any workflow that uses the same name.' }],
    summary: (c) => 'remember ' + trim(str(c.key) || '?', 12) + ' = ' + trim(F.exprText(c.value) || '?', 14) });
  def({ type: 'data.recall', kind: 'action', category: 'Data', label: 'Recall', icon: 'database', fn: 'recall', local: true,
    doc: 'Reads a value saved by Remember in an earlier run. Empty if nothing was saved yet.',
    fields: [{ k: 'key', label: 'Name', t: 'text', req: true, ph: 'counter' }, { k: 'fallback', label: 'If missing', t: 'expr', ph: '0', help: 'Optional value to use when nothing is saved yet. Empty means null.' }, NAME_FIELD('Save as', true), { k: 'scope', label: 'Share with', t: 'select', def: 'workflow', opts: [['workflow', 'this workflow only'], ['shared', 'all my workflows']], help: 'Shared values can be read by any workflow that uses the same name.' }],
    summary: (c) => 'set ' + (c.saveAs || '?') + ' = recall ' + trim(str(c.key) || '?', 12) });
  /* ---- Tables: small lists of records kept on this phone ---- */
  const TBL = { k: 'table', label: 'Table', t: 'text', req: true, ph: 'customers', help: 'Letters, digits, _ . - (max 40). Tables are shared by all your workflows.' };
  const WHERE = { k: 'where', label: 'Match rows where', t: 'expr', ph: '{ status: "new" }', help: 'A record. A row matches when every field is equal. Empty matches all rows.' };
  def({ type: 'table.insert', kind: 'action', category: 'Data', label: 'Table: add row', icon: 'database', fn: 'table.insert', local: true,
    doc: 'Adds a row (a record) to a table on this phone. The row gets an _id and _created. Up to 5,000 rows per table and 20 tables.',
    fields: [TBL, { k: 'row', label: 'Row', t: 'expr', req: true, ph: '{ name: trigger.from, amount: 10 }' }, NAME_FIELD('Save row as')], summary: (c) => 'add row to ' + trim(str(c.table) || '?', 14) });
  def({ type: 'table.find', kind: 'action', category: 'Data', label: 'Table: find rows', icon: 'database', fn: 'table.find', local: true, saveRequired: true,
    doc: 'Finds rows in a table. Gives rows (a list of records) and count.',
    fields: [TBL, WHERE, { k: 'sort', label: 'Sort by', t: 'text', ph: '-_created', help: 'A field name; start with - for descending. Default: oldest first.' }, { k: 'limit', label: 'At most', t: 'number', def: 100, min: 1, max: 5000 }, NAME_FIELD('Save rows as', true)], summary: (c) => 'find in ' + trim(str(c.table) || '?', 14) });
  def({ type: 'table.update', kind: 'action', category: 'Data', label: 'Table: change rows', icon: 'database', fn: 'table.update', local: true,
    doc: 'Changes fields of every matching row. Gives changed (how many).',
    fields: [TBL, Object.assign({}, WHERE, { req: true, help: 'A record. Use { _id: row._id } to change one row.' }), { k: 'set', label: 'Set fields', t: 'expr', req: true, ph: '{ status: "done" }' }, NAME_FIELD('Save result as')], summary: (c) => 'change rows in ' + trim(str(c.table) || '?', 14) });
  def({ type: 'table.delete', kind: 'action', category: 'Data', label: 'Table: delete rows', icon: 'database', fn: 'table.delete', local: true,
    doc: 'Deletes every matching row. An empty "Match" is refused; to empty a table write { } and set "Delete everything" to yes.',
    fields: [TBL, WHERE, { k: 'all', label: 'Delete everything if nothing is matched', t: 'select', def: 'no', opts: [['no', 'No'], ['yes', 'Yes']] }, NAME_FIELD('Save result as')], summary: (c) => 'delete rows in ' + trim(str(c.table) || '?', 14) });
  def({ type: 'data.forget', kind: 'action', category: 'Data', label: 'Forget', icon: 'database', fn: 'forget', local: true,
    doc: 'Deletes a value saved by Remember, for example to reset a counter.',
    fields: [{ k: 'key', label: 'Name', t: 'text', req: true, ph: 'counter' }, { k: 'scope', label: 'Share with', t: 'select', def: 'workflow', opts: [['workflow', 'this workflow only'], ['shared', 'all my workflows']], help: 'Shared values can be read by any workflow that uses the same name.' }],
    summary: (c) => 'forget ' + trim(str(c.key) || '?', 16) });
  F.CONNECTOR_FNS.forget = 'data.forget';
  ['insert', 'find', 'update', 'delete'].forEach((k) => { F.CONNECTOR_FNS['table.' + k] = 'table.' + k; });
  F.CONNECTOR_FNS.remember = 'data.remember'; F.CONNECTOR_FNS.recall = 'data.recall';

  /* Triggers */
  def({ type: 'trigger.cron', kind: 'trigger', category: 'Triggers', label: 'Cron schedule', icon: 'calendar', fn: null,
    doc: 'Starts on a cron schedule (minute, hour, day, month, weekday) in this phone\'s time zone.',
    fields: [
      { k: 'expr', label: 'Schedule', t: 'cron', req: true, def: '0 9 * * 1-5' },
      { k: 'catchUp', label: 'If the phone missed a run', t: 'select', def: 'skip', opts: [['skip', 'skip it'], ['once', 'run once when back']] },
    ],
    summary: (c) => F.cron.describe(c.expr) });
  def({ type: 'trigger.telegram', kind: 'trigger', category: 'Triggers', label: 'Telegram message', icon: 'send', fn: null, sideEffects: ['network'],
    doc: 'Starts when your Telegram bot receives a text message. Flow checks for new messages every few seconds while it is running. Available in the run as trigger.text, trigger.chat, trigger.from and trigger.name.',
    fields: [
      SECRET('token', 'Bot token secret', 'Create a bot with @BotFather and store its token in Settings → Secrets.'),
      { k: 'chat', label: 'Only this chat', t: 'text', ph: '123456789', help: 'Optional. Ignore messages from every other chat. Strongly recommended, a bot can be messaged by anyone who finds it.' },
      { k: 'pollSeconds', label: 'Check every (s)', t: 'number', def: 10, min: 5, max: 300 },
    ],
    summary: (c) => 'Telegram message' + (c.chat ? ' from ' + trim(str(c.chat), 12) : '') });

  /* Execution helpers shared with the engine */
  F.connectorResult = function (type, resp, cfg) {
    const impl = F.CONNECTORS[type];
    let j = null; try { j = JSON.parse(resp.body); } catch (e) { j = null; }
    if (!(resp.status >= 200 && resp.status < 300)) {
      const msg = (j && (j.description || (j.error && (j.error.message || j.error)) || j.message)) || trim(str(resp.body).replace(/\s+/g, ' '), 140) || 'no details';
      throw new FlowError('C' + resp.status, impl.label + ' answered ' + resp.status + ': ' + (typeof msg === 'string' ? msg : JSON.stringify(msg)),
        null, resp.status === 401 || resp.status === 403 ? 'Check that the secret holds a valid, current token.' : resp.status === 429 ? 'Too many requests. Wait a moment or slow the workflow down.' : '');
    }
    return impl.parse(j, resp, cfg);
  };
})();
