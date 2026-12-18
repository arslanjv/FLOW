/* Flow core: node manifest registry, Workflow IR model, validator, layout.
 * Pure logic, no DOM, no Android. Mirrors WORKFLOW-IR.md v0.1. */
(function () {
  'use strict';
  const F = (globalThis.Flow = globalThis.Flow || {});
  const { parseExpression, freeIds, collectCalls, calleePath, BUILTINS, RESERVED } = F;

  const IR_VERSION = '0.1';
  const NODE_VERSION = '1.0';
  const DAY_IDS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];

  /* ---------------- Node manifests ---------------- */
  const MANIFESTS = {};
  /* a field with `when: { where: 'custom' }` is only shown, and only checked, while that other field has that value ('*' means: has any value) */
  function whenOk(m, cfg, f) {
    return Object.keys(f.when).every((k) => { if (f.when[k] === '*') return !(cfg[k] === undefined || cfg[k] === ''); const of = m.fields.find((x) => x.k === k); let v = cfg[k]; if (v && typeof v === 'object' && '$expr' in v) return true; if (v === undefined || v === '') v = of ? of.def : undefined; return Array.isArray(f.when[k]) ? f.when[k].includes(v) : v === f.when[k]; });
  }
  const CATEGORIES = ['Triggers', 'Logic', 'Phone', 'Calls & texts', 'Device control', 'Screen control', 'Media & sound', 'Phone data', 'Computer', 'Network', 'Messaging', 'Google', 'Productivity', 'Dev', 'CRM & Sales', 'Smart home', 'AI', 'Data', 'Utility', 'Flow'];
  const nm = (s) => (s && typeof s === 'object' && '$expr' in s ? '\u0192 ' + s.$expr : s == null ? '' : String(s));
  function def(m) {
    m.version = NODE_VERSION;
    m.ports = m.ports || [{ id: 'next', label: '' }];
    m.targets = m.targets || ['device'];
    m.requires = m.requires || [];
    m.sideEffects = m.sideEffects || [];
    m.fields = m.fields || [];
    // Every ordinary step can be told to try again and to carry on when it still fails (n8n: Retry On Fail / On Error).
    if (m.kind === 'action' && !/^(logic\.|loop\.|error\.|flow\.(parallel|wait|run|fail|stop|nothing|log)|webhook\.respond)/.test(m.type) && !m.fields.some((f) => f.k === 'retryTimes')) {
      m.fields = m.fields.concat([
        { k: 'retryTimes', label: 'Try again if it fails', t: 'number', min: 0, max: 5, ph: '0', section: 'If this step fails', help: 'Extra tries, 0 to 5.' },
        { k: 'retryWait', label: 'Seconds between tries', t: 'number', min: 0, max: 60, ph: '2' },
        { k: 'ifFails', label: 'If it still fails', t: 'select', def: 'stop', opts: [['stop', 'Stop'], ['continue', 'Carry on']], help: '“Carry on” saves { failed: true, error } so a later step can check it.' }]);
    }
    // Every trigger except Manual and Error can be limited to certain situations (MacroDroid: constraints).
    if (m.kind === 'trigger' && !/^trigger\.(manual|error)$/.test(m.type) && !m.fields.some((f) => f.k === 'onlyFrom')) {
      m.fields = m.fields.concat([
        { k: 'onlyFrom', label: 'Only from (time)', t: 'text', ph: '08:00', section: 'Only when', help: 'Use with “until”. Example: 08:00 until 22:00. A window that crosses midnight (22:00 until 06:00) works too.' },
        { k: 'onlyTo', label: 'Only until (time)', t: 'text', ph: '22:00' },
        { k: 'onlyDays', label: 'Only on', t: 'select', opts: [['any', 'every day'], ['weekdays', 'Monday to Friday'], ['weekends', 'Saturday and Sunday']] },
        { k: 'onlyCharging', label: 'Charger', t: 'select', opts: [['any', 'does not matter'], ['yes', 'only while charging'], ['no', 'only while not charging']], help: 'Needs the Flow Android app to read the battery.' },
        { k: 'onlyBattery', label: 'Battery at least (%)', t: 'number', min: 0, max: 100, ph: '20' },
        { k: 'onlyWifi', label: 'Only on this Wi-Fi', t: 'text', ph: 'HomeWiFi', help: 'Part of the network name. Needs the Location permission on newer Android to read the name.' },
        { k: 'onlyScreen', label: 'Screen', t: 'select', opts: [['any', 'does not matter'], ['on', 'only while on'], ['off', 'only while off'], ['unlocked', 'only while unlocked']] },
        { k: 'onlyHeadphones', label: 'Headphones', t: 'select', opts: [['any', 'does not matter'], ['yes', 'only while connected'], ['no', 'only while not connected']], help: 'Wired or Bluetooth audio.' },
        { k: 'onlyDnd', label: 'Do Not Disturb', t: 'select', opts: [['any', 'does not matter'], ['on', 'only while on'], ['off', 'only while off']] },
        { k: 'onlyApp', label: 'Only while this app is open', t: 'text', ph: 'com.instagram.android', help: 'Package name or part of it. Needs Usage access.' },
        { k: 'onlyKey', label: 'Only when this saved value…', t: 'text', ph: 'mode' },
        { k: 'onlyValue', label: '…is exactly', t: 'text', ph: 'work', help: 'Set it with “Remember” in another workflow.' },
        { k: 'onlyMatch', label: 'Run when', t: 'select', def: 'all', opts: [['all', 'all of the above are true'], ['any', 'any one of the above is true']], help: 'Only the options you filled in count.' },
      ]);
    }
    MANIFESTS[m.type] = m;
  }
  const NAME_FIELD = (label, req) => ({ k: 'saveAs', label: label || 'Save result as', t: 'name', req: !!req, ph: 'variable name', help: 'Optional. Later steps can use this name in expressions.' });

  def({ type: 'trigger.manual', kind: 'trigger', category: 'Triggers', label: 'Manual', icon: 'play', doc: 'Starts when you tap Run (or Test).',
    summary: () => 'Run by hand' });
  def({ type: 'trigger.interval', kind: 'trigger', category: 'Triggers', label: 'Every interval', icon: 'repeat', doc: 'Starts repeatedly while the app is running.',
    fields: [
      { k: 'every', label: 'Every', t: 'number', req: true, def: 15, min: 1 },
      { k: 'unit', label: 'Unit', t: 'select', req: true, def: 'minutes', opts: [['seconds', 'seconds'], ['minutes', 'minutes'], ['hours', 'hours'], ['days', 'days']] },
    ],
    summary: (c) => 'Every ' + c.every + ' ' + c.unit });
  def({ type: 'trigger.daily', kind: 'trigger', category: 'Triggers', label: 'At a time of day', icon: 'clock', doc: 'Starts once a day at a set time, on the days you choose.',
    fields: [
      { k: 'time', label: 'Time', t: 'time', req: true, def: '08:30' },
      { k: 'days', label: 'Days', t: 'days', req: true, def: DAY_IDS.slice() },
    ],
    summary: (c) => 'At ' + c.time + ' ' + daysLabel(c.days) });
  def({ type: 'android.battery.threshold', kind: 'trigger', category: 'Triggers', label: 'Battery level', icon: 'battery', doc: 'Starts when the battery level crosses a threshold.',
    fields: [
      { k: 'operator', label: 'When level goes', t: 'select', req: true, def: 'less_than', opts: [['less_than', 'below'], ['greater_than', 'above']] },
      { k: 'value', label: 'Percent', t: 'number', req: true, def: 30, min: 1, max: 100 },
    ],
    summary: (c) => 'Battery ' + (c.operator === 'greater_than' ? 'above ' : 'below ') + c.value + '%' });
  def({ type: 'android.network.change', kind: 'trigger', category: 'Triggers', label: 'Network change', icon: 'wifi', doc: 'Starts when the phone goes online or offline.',
    fields: [{ k: 'event', label: 'When', t: 'select', req: true, def: 'connects', opts: [['connects', 'gets online'], ['disconnects', 'goes offline'], ['changes', 'changes in any way']] }],
    summary: (c) => 'Network ' + c.event });

  def({ type: 'logic.if', kind: 'condition', category: 'Logic', label: 'If / else', icon: 'branch', doc: 'Runs one branch when the condition is true, otherwise the other. "Next" runs afterwards.',
    ports: [{ id: 'true', label: 'then' }, { id: 'false', label: 'else' }, { id: 'next', label: 'after' }],
    fields: [{ k: 'condition', label: 'Condition', t: 'expr', req: true, ph: 'battery < 30', help: 'Must be true or false. Example: response.status == 200' }],
    summary: (c) => 'if ' + exprText(c.condition) });
  const SW_OPS = [['eq', 'equals'], ['ne', 'does not equal'], ['contains', 'contains'], ['starts', 'starts with'], ['ends', 'ends with'], ['regex', 'matches pattern'], ['gt', 'is greater than'], ['ge', 'is at least'], ['lt', 'is less than'], ['le', 'is at most']];
  const SW_FIELDS = [{ k: 'value', label: 'Value to check', t: 'expr', req: true, ph: 'response.status', help: 'The value every case is compared with.' },
    { k: 'all', label: 'When several cases match', t: 'select', def: 'first', opts: [['first', 'run only the first one'], ['all', 'run every one that matches, in order']] }];
  for (let i = 1; i <= 6; i++) {
    SW_FIELDS.push({ k: 'case' + i, label: 'Case ' + i + ' value', t: 'expr', req: i === 1, ph: i === 1 ? '200' : '', when: i === 1 ? undefined : { ['case' + (i - 1)]: '*' } });
    SW_FIELDS.push({ k: 'op' + i, label: 'Case ' + i + ' test', t: 'select', def: 'eq', opts: SW_OPS, when: { ['case' + i]: '*' } });
  }
  def({ type: 'logic.switch', kind: 'condition', category: 'Logic', label: 'Switch (many ways)', icon: 'branch', doc: 'Looks at one value and runs the branch of the first case that matches (or every case that matches). Nothing matched: the "otherwise" branch. "After" runs afterwards.',
    ports: [1, 2, 3, 4, 5, 6].map((i) => ({ id: 'c' + i, label: 'case ' + i })).concat([{ id: 'default', label: 'otherwise' }, { id: 'next', label: 'after' }]),
    fields: SW_FIELDS,
    summary: (c) => 'switch ' + exprText(c.value) });
  def({ type: 'loop.repeat', kind: 'loop', category: 'Logic', label: 'Repeat', icon: 'loop', doc: 'Runs the body a fixed number of times.',
    ports: [{ id: 'body', label: 'each time' }, { id: 'next', label: 'after' }],
    fields: [{ k: 'count', label: 'Times', t: 'number', req: true, def: 3, min: 1 }],
    summary: (c) => 'repeat ' + exprText(c.count) + ' times' });
  def({ type: 'loop.foreach', kind: 'loop', category: 'Logic', label: 'For each', icon: 'list', doc: 'Runs the body once for every item of a list.',
    ports: [{ id: 'body', label: 'each item' }, { id: 'next', label: 'after' }],
    fields: [
      { k: 'item', label: 'Item name', t: 'name', req: true, def: 'item', ph: 'item' },
      { k: 'list', label: 'List', t: 'expr', req: true, ph: 'response.json.items' },
    ],
    summary: (c) => 'for each ' + c.item + ' in ' + exprText(c.list) });
  def({ type: 'flow.parallel', kind: 'loop', category: 'Logic', label: 'Do at the same time', icon: 'branch', doc: 'Starts every connected branch at the same moment instead of one after another. "After all" runs once every branch has finished.',
    ports: [1, 2, 3, 4, 5, 6].map((i) => ({ id: 'p' + i, label: 'at once ' + i })).concat([{ id: 'next', label: 'after all' }]),
    fields: [{ k: 'onError', label: 'If a branch fails', t: 'select', def: 'report', opts: [['report', 'let the others finish, then report the error'], ['ignore', 'ignore it and carry on']] }],
    summary: (c) => 'together' + (c.onError === 'ignore' ? ' (ignore errors)' : '') });
  def({ type: 'error.try', kind: 'error', category: 'Logic', label: 'Try / catch', icon: 'shield', doc: 'Runs the try branch; if any step fails, runs the catch branch with the error available.',
    ports: [{ id: 'try', label: 'try' }, { id: 'catch', label: 'on error' }, { id: 'next', label: 'after' }],
    fields: [{ k: 'errorVar', label: 'Error name', t: 'name', req: true, def: 'error', ph: 'error', help: 'Has .message, .code and .node' }],
    summary: (c) => 'catch ' + c.errorVar });

  def({ type: 'android.notification.send', kind: 'action', category: 'Phone', label: 'Notification', icon: 'bell', doc: 'Posts a notification on this phone.',
    requires: ['android.notifications'], sideEffects: ['notification'],
    fields: [
      { k: 'title', label: 'Title', t: 'text', req: true, def: 'Flow' },
      { k: 'message', label: 'Message', t: 'longtext', req: true, ph: 'Use ${variable} to insert values' },
    ],
    summary: (c) => 'notify ' + qv(c.message) });
  def({ type: 'android.vibrate', kind: 'action', category: 'Phone', label: 'Vibrate', icon: 'vibrate', doc: 'Makes the phone vibrate for a moment: a quiet signal that something happened.', sideEffects: ['haptic'],
    fields: [{ k: 'ms', label: 'Milliseconds', t: 'number', req: true, def: 300, min: 10, max: 5000 }],
    summary: (c) => 'vibrate ' + exprText(c.ms) + ' ms' });
  def({ type: 'android.toast', kind: 'action', category: 'Phone', label: 'Show toast', icon: 'message', doc: 'Shows a short message on screen (only visible while the app is open).', sideEffects: ['ui'],
    fields: [{ k: 'message', label: 'Message', t: 'text', req: true }],
    summary: (c) => 'toast ' + qv(c.message) });
  def({ type: 'android.battery.read', kind: 'action', category: 'Phone', label: 'Read battery', icon: 'battery', doc: 'Reads the current battery state into a variable.',
    fields: [
      { k: 'field', label: 'Read', t: 'select', req: true, def: 'level', opts: [['level', 'level (0-100)'], ['charging', 'is charging (true/false)']] },
      NAME_FIELD('Save as', true),
    ],
    summary: (c) => 'set ' + (c.saveAs || '?') + ' = battery ' + c.field });
  def({ type: 'android.network.read', kind: 'action', category: 'Phone', label: 'Read network', icon: 'wifi', doc: 'Reads the current network state into a variable.',
    fields: [
      { k: 'field', label: 'Read', t: 'select', req: true, def: 'online', opts: [['online', 'is online (true/false)'], ['type', 'type (wifi, cellular, none)']] },
      NAME_FIELD('Save as', true),
    ],
    summary: (c) => 'set ' + (c.saveAs || '?') + ' = network ' + c.field });
  def({ type: 'android.clipboard.read', kind: 'action', category: 'Phone', label: 'Read clipboard', icon: 'clipboard', doc: 'Reads the clipboard text. Android only allows this while Flow is on screen.',
    fields: [NAME_FIELD('Save as', true)],
    summary: (c) => 'set ' + (c.saveAs || '?') + ' = clipboard' });
  def({ type: 'android.clipboard.write', kind: 'action', category: 'Phone', label: 'Copy to clipboard', icon: 'clipboard', doc: 'Puts text on the clipboard.', sideEffects: ['clipboard'],
    fields: [{ k: 'text', label: 'Text', t: 'longtext', req: true }],
    summary: (c) => 'copy ' + qv(c.text) });
  def({ type: 'android.open_url', kind: 'action', category: 'Phone', label: 'Open link', icon: 'link', doc: 'Opens a web link in the browser.', sideEffects: ['ui'],
    fields: [{ k: 'url', label: 'URL', t: 'text', req: true, ph: 'https://' }],
    summary: (c) => 'open ' + trunc(nm(c.url)) });

  def({ type: 'http.request', kind: 'action', category: 'Network', label: 'HTTP request', icon: 'globe', doc: 'Calls a web API. Result: status, ok, body, headers, json.',
    sideEffects: ['network'], targets: ['device', 'cloud'],
    fields: [
      { k: 'method', label: 'Method', t: 'select', req: true, def: 'GET', opts: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD'].map((m) => [m, m]) },
      { k: 'url', label: 'URL', t: 'text', req: true, ph: 'https://api.example.com/status' },
      { k: 'headers', label: 'Headers', t: 'kv', help: 'Use secret("name") in a value to insert a stored secret.' },
      { k: 'body', label: 'Body', t: 'longtext', help: 'Text, or JSON. Maps and lists are sent as JSON.' },
      { k: 'query', label: 'Query parameters', t: 'kv', help: 'Added to the URL and encoded for you, e.g. page = 2.' },
      { k: 'auth', label: 'Sign in with', t: 'select', def: 'none', opts: [['none', 'Nothing'], ['bearer', 'Token (Bearer)'], ['basic', 'Username and password']], help: 'Use secret("name") in the fields below so keys never sit in the workflow.' },
      { k: 'user', label: 'Username', t: 'text', when: { auth: 'basic' } },
      { k: 'password', label: 'Password', t: 'text', when: { auth: 'basic' }, ph: 'secret("api_password")' },
      { k: 'token', label: 'Token', t: 'text', when: { auth: 'bearer' }, ph: 'secret("api_token")' },
      { k: 'timeout', label: 'Timeout (s)', t: 'number', def: 15, min: 1, max: 60 },
      { k: 'retries', label: 'Retries', t: 'number', def: 0, min: 0, max: 5, help: 'Retries network errors and 5xx/429. Retrying POST/PATCH may send twice.' },
      { k: 'failOnError', label: 'Treat 4xx/5xx as a failure', t: 'select', def: 'no', opts: [['no', 'No, just give me the status'], ['yes', 'Yes, fail the step']] },
      { k: 'response', label: 'Read the answer as', t: 'select', def: 'auto', opts: [['auto', 'Automatic (JSON when it is JSON)'], ['text', 'Text only']] },
      { k: 'paginate', label: 'Get more pages', t: 'select', def: 'none', opts: [['none', 'No, one request'], ['nextUrl', 'Follow a "next page" link in the answer'], ['page', 'Count pages (page=1, 2, 3…)']], section: 'Many pages' },
      { k: 'nextPath', label: 'Where is the next link?', t: 'text', when: { paginate: 'nextUrl' }, ph: 'next  or  links.next', help: 'Path inside the JSON answer. Stops when it is empty.' },
      { k: 'pageParam', label: 'Page parameter name', t: 'text', when: { paginate: 'page' }, def: 'page', help: 'Stops when a page comes back empty.' },
      { k: 'itemsPath', label: 'Where is the list?', t: 'text', when: { paginate: ['nextUrl', 'page'] }, ph: 'items  (empty = the answer itself)', help: 'Lists from every page are joined into json.' },
      { k: 'maxPages', label: 'At most this many pages', t: 'number', def: 5, min: 1, max: 20, when: { paginate: ['nextUrl', 'page'] } },
      NAME_FIELD('Save response as'),
    ],
    summary: (c) => (c.method || 'GET') + ' ' + trunc(nm(c.url), 26) });

  def({ type: 'transform.set', kind: 'transform', category: 'Data', label: 'Set variable', icon: 'variable', doc: 'Computes a value and stores it in a variable.',
    fields: [
      { k: 'name', label: 'Variable', t: 'name', req: true, ph: 'name' },
      { k: 'value', label: 'Value', t: 'expr', req: true, ph: '"Hello " + name', help: 'Any expression: numbers, text, lists, maps, functions.' },
    ],
    summary: (c) => 'set ' + (c.name || '?') + ' = ' + trunc(exprText(c.value), 22) });

  def({ type: 'flow.log', kind: 'action', category: 'Flow', label: 'Log', icon: 'terminal', doc: 'Writes a line to this run\'s log.',
    fields: [{ k: 'message', label: 'Message', t: 'longtext', req: true }],
    summary: (c) => 'log ' + qv(c.message) });
  def({ type: 'flow.wait', kind: 'action', category: 'Flow', label: 'Wait', icon: 'hourglass', doc: 'Pauses the run for a set time before the next step.',
    fields: [{ k: 'seconds', label: 'Seconds', t: 'number', req: true, def: 5, min: 0 }],
    summary: (c) => 'wait ' + exprText(c.seconds) + ' s' });
  def({ type: 'flow.pause', kind: 'action', category: 'Flow', label: 'Pause and resume later', icon: 'hourglass', fn: 'flow.pause',
    doc: 'Ends this run for now and continues from the next step after the time you choose, even if Flow is closed or the phone restarted. Variables are kept. Only on the main path (not inside a loop or branch). Up to 30 days.',
    fields: [{ k: 'amount', label: 'Wait', t: 'number', req: true, def: 1, min: 0 }, { k: 'unit', label: 'Unit', t: 'select', def: 'hours', opts: [['minutes', 'minutes'], ['hours', 'hours'], ['days', 'days']] }],
    summary: (c) => 'pause ' + exprText(c.amount) + ' ' + (c.unit || 'hours') });
  def({ type: 'flow.stop', kind: 'terminal', category: 'Flow', label: 'Stop', icon: 'stop', doc: 'Ends the run successfully right here.', ports: [],
    summary: () => 'stop' });
  def({ type: 'flow.fail', kind: 'terminal', category: 'Flow', label: 'Fail', icon: 'alert', doc: 'Ends the run with an error (can be caught by Try / catch).', ports: [],
    fields: [{ k: 'message', label: 'Message', t: 'text', req: true, def: 'Something went wrong' }],
    summary: (c) => 'fail ' + qv(c.message) });

  function qv(v, n = 18) { return v && typeof v === 'object' && '$expr' in v ? '\u0192 ' + trunc(v.$expr, n) : '"' + trunc(v == null ? '' : v, n) + '"'; }
  function trunc(s, n = 18) { s = String(s == null ? '' : s); return s.length > n ? s.slice(0, n - 1) + '…' : s; }
  function exprText(v) { if (v && typeof v === 'object' && '$expr' in v) return v.$expr; if (typeof v === 'string') return F.quote(v); return v === undefined ? '' : JSON.stringify(v); }
  function daysLabel(d) {
    d = normDays(d);
    if (d.length === 7) return 'every day';
    if (d.join() === 'mon,tue,wed,thu,fri') return 'on weekdays';
    if (d.join() === 'sat,sun') return 'on weekends';
    return 'on ' + d.join(', ');
  }
  function normDays(d) {
    if (!Array.isArray(d)) return DAY_IDS.slice();
    const set = new Set();
    for (const x of d) {
      if (x === 'daily') DAY_IDS.forEach((y) => set.add(y));
      else if (x === 'weekdays') DAY_IDS.slice(0, 5).forEach((y) => set.add(y));
      else if (x === 'weekends') ['sat', 'sun'].forEach((y) => set.add(y));
      else set.add(x);
    }
    return DAY_IDS.filter((x) => set.has(x));
  }

  /* ---------------- IR helpers ---------------- */
  function rid(n) { let s = ''; const a = 'abcdefghijklmnopqrstuvwxyz0123456789'; for (let i = 0; i < n; i++) s += a[Math.floor(Math.random() * a.length)]; return s; }
  function newIR(name, id) {
    return {
      irVersion: IR_VERSION,
      workflow: { id: id || 'wf_' + rid(8), name: name || 'Untitled workflow', revision: 1 },
      settings: { execution: { mode: 'local', defaultTarget: 'device' }, limits: { maxDurationSeconds: 120, maxIterations: 100 } },
      nodes: [], edges: [],
      dependencies: [{ connector: 'android', version: '^1.0' }],
      ui: { layout: {} },
    };
  }
  function defaultConfig(type) {
    const m = MANIFESTS[type]; const c = {};
    if (!m) return c;
    for (const f of m.fields) if ('def' in f) c[f.k] = JSON.parse(JSON.stringify(f.def));
    return c;
  }
  function genNodeId(ir, type) {
    const base = type.split('.').pop().replace(/[^a-z0-9]/g, '');
    const used = new Set(ir.nodes.map((n) => n.id));
    for (let i = 1; ; i++) { const id = base + '_' + i; if (!used.has(id)) return id; }
  }
  function makeNode(ir, type, config, id) {
    const m = MANIFESTS[type];
    return {
      id: id || genNodeId(ir, type), kind: m ? m.kind : 'action', type, version: NODE_VERSION,
      config: Object.assign(defaultConfig(type), config || {}),
      execution: { target: 'device', requires: m ? m.requires.slice() : [] },
    };
  }
  const nodeById = (ir, id) => ir.nodes.find((n) => n.id === id);
  const portsOf = (n) => (MANIFESTS[n.type] ? MANIFESTS[n.type].ports : [{ id: 'next', label: '' }]);
  const edgeFrom = (ir, id, port) => ir.edges.find((e) => e.from.node === id && e.from.port === port);
  function connect(ir, from, port, to) {
    ir.edges = ir.edges.filter((e) => !(e.from.node === from && e.from.port === port));
    let i = 1; const used = new Set(ir.edges.map((e) => e.id));
    while (used.has('e' + i)) i++;
    ir.edges.push({ id: 'e' + i, type: 'control', from: { node: from, port }, to: { node: to, port: 'in' } });
  }
  function removeNode(ir, id, reconnect) {
    const incoming = ir.edges.find((e) => e.to.node === id);
    const outs = ir.edges.filter((e) => e.from.node === id);
    ir.nodes = ir.nodes.filter((n) => n.id !== id);
    ir.edges = ir.edges.filter((e) => e.from.node !== id && e.to.node !== id);
    if (ir.ui && ir.ui.layout) delete ir.ui.layout[id];
    if (reconnect && incoming) {
      const nxt = outs.find((e) => e.from.port === 'next');
      if (nxt) connect(ir, incoming.from.node, incoming.from.port, nxt.to.node);
    }
  }

  // Walk the structured graph depth-first from the trigger (deterministic order)
  function walk(ir, visit) {
    const seen = new Set();
    const trig = ir.nodes.find((n) => n.kind === 'trigger');
    if (!trig) return;
    function go(id, depth) {
      let cur = id;
      while (cur && !seen.has(cur)) {
        seen.add(cur);
        const n = nodeById(ir, cur);
        if (!n) return;
        visit(n, depth);
        const ports = portsOf(n).map((p) => p.id);
        const order = ports.filter((p) => p !== 'next');
        for (const p of order) { const e = edgeFrom(ir, cur, p); if (e) go(e.to.node, depth + 1); }
        const nx = edgeFrom(ir, cur, 'next');
        cur = nx ? nx.to.node : null;
      }
    }
    go(trig.id, 0);
  }

  // Structural signature: ignores ids, layout, revision — used for round-trip equality
  function signature(ir) {
    const trig = ir.nodes.find((n) => n.kind === 'trigger');
    const seen = new Set();
    function chain(id) {
      const out = [];
      let cur = id;
      while (cur && !seen.has(cur)) {
        seen.add(cur);
        const n = nodeById(ir, cur); if (!n) break;
        const item = { type: n.type, config: sortKeys(n.config || {}) };
        const m = MANIFESTS[n.type];
        for (const p of (m ? m.ports : [])) {
          if (p.id === 'next') continue;
          const e = edgeFrom(ir, cur, p.id);
          item['port:' + p.id] = e ? chain(e.to.node) : [];
        }
        out.push(item);
        const nx = edgeFrom(ir, cur, 'next');
        cur = nx ? nx.to.node : null;
      }
      return out;
    }
    return JSON.stringify({ name: ir.workflow.name, chain: trig ? chain(trig.id) : [] });
  }
  function sortKeys(v) {
    if (Array.isArray(v)) return v.map(sortKeys);
    if (v && typeof v === 'object') { const o = {}; Object.keys(v).sort().forEach((k) => { o[k] = sortKeys(v[k]); }); return o; }
    return v;
  }
  // Canonical, deterministic JSON for export (stable key + node + edge ordering)
  function canonicalJSON(ir, pretty) {
    const c = JSON.parse(JSON.stringify(ir));
    c.nodes.sort((a, b) => (a.id < b.id ? -1 : 1));
    c.edges.sort((a, b) => (a.id < b.id ? -1 : 1));
    return JSON.stringify(sortKeys(c), null, pretty ? 2 : 0);
  }

  /* ---------------- Validation ---------------- */
  function eachValueExpr(v, cb, path) {
    if (v && typeof v === 'object' && !Array.isArray(v) && '$expr' in v) { cb({ kind: 'expr', src: v.$expr, path }); return; }
    if (typeof v === 'string') { if (v.includes('${')) cb({ kind: 'template', src: v, path }); return; }
    if (Array.isArray(v)) { v.forEach((x, i) => eachValueExpr(x, cb, path + '[' + i + ']')); return; }
    if (v && typeof v === 'object') for (const k of Object.keys(v)) eachValueExpr(v[k], cb, path + '.' + k);
  }
  function exprFromValue(v) {
    // Return AST-like info for all expressions inside a config value
    const out = [];
    eachValueExpr(v, (x) => out.push(x), '');
    return out;
  }
  function templateExprs(s) {
    const out = []; let i = 0;
    for (;;) {
      const st = s.indexOf('${', i); if (st < 0) break;
      let depth = 0, j = st + 1, inStr = null;
      for (; j < s.length; j++) { const d = s[j]; if (inStr) { if (d === '\\') j++; else if (d === inStr) inStr = null; continue; } if (d === '"' || d === "'") { inStr = d; continue; } if (d === '{') depth++; else if (d === '}') { depth--; if (depth === 0) break; } }
      out.push(s.slice(st + 2, j)); i = j + 1;
    }
    return out;
  }
  function astsOfValue(v) {
    // returns [{ast}] or throws FlowError for the first bad expression
    const asts = [];
    eachValueExpr(v, (x) => {
      if (x.kind === 'expr') asts.push(parseExpression(x.src));
      else templateExprs(x.src).forEach((s) => asts.push(parseExpression(s)));
    }, '');
    return asts;
  }

  function validate(ir, env) {
    env = env || {};
    const diags = [];
    const add = (severity, code, message, nodeId, hint, field) => diags.push({ severity, code, message, nodeId: nodeId || null, hint: hint || '', field: field || null });
    const err = (c, m, n, h, f) => add('error', c, m, n, h, f);
    const warn = (c, m, n, h, f) => add('warning', c, m, n, h, f);
    const result = () => ({ ok: !diags.some((d) => d.severity === 'error'), errors: diags.filter((d) => d.severity === 'error'), warnings: diags.filter((d) => d.severity === 'warning'), diagnostics: diags, permissions: perms ? Array.from(perms) : [] });
    let perms = null;

    // Layer 1: schema
    if (!ir || typeof ir !== 'object') { err('E300', 'This is not a workflow document.'); return result(); }
    if (ir.irVersion !== IR_VERSION) { err('E301', 'This workflow uses IR version "' + ir.irVersion + '" but this app understands "' + IR_VERSION + '".', null, 'Export it again from the app that created it, or update Flow.'); return result(); }
    if (!ir.workflow || typeof ir.workflow.id !== 'string' || typeof ir.workflow.name !== 'string') err('E302', 'The workflow needs an id and a name.');
    if (!Array.isArray(ir.nodes) || !Array.isArray(ir.edges)) { err('E303', 'The workflow needs "nodes" and "edges" lists.'); return result(); }
    const lim = (ir.settings && ir.settings.limits) || {};
    const maxIter = typeof lim.maxIterations === 'number' ? lim.maxIterations : 100;
    if (typeof lim.maxDurationSeconds === 'number' && (lim.maxDurationSeconds < 1 || lim.maxDurationSeconds > 3600)) err('E382', 'Maximum run time must be between 1 and 3600 seconds.');
    if (maxIter < 1 || maxIter > 10000) err('E383', 'Maximum loop iterations must be between 1 and 10000.');

    const ids = new Set();
    for (const n of ir.nodes) {
      if (!n || typeof n.id !== 'string' || typeof n.type !== 'string') { err('E304', 'A node is missing its id or type.'); continue; }
      if (ids.has(n.id)) err('E305', 'Two nodes share the id "' + n.id + '".', n.id);
      ids.add(n.id);
    }
    perms = new Set();
    // Layer 4: manifests (done early so ports are known)
    for (const n of ir.nodes) {
      if (!n || typeof n.type !== 'string') continue;
      const m = MANIFESTS[n.type];
      if (!m) { err('E310', 'This step ("' + n.type + '") is not available in this version of Flow, so the workflow cannot run.', n.id, 'It was probably made by a newer version or a connector that is not installed. It was kept, not deleted.'); continue; }
      const major = String(n.version || '1.0').split('.')[0];
      if (major !== NODE_VERSION.split('.')[0]) err('E311', 'This step was saved with version ' + n.version + ' of "' + m.label + '", which this app cannot run safely.', n.id);
      (m.requires || []).forEach((r) => perms.add(r));
      const cfg = n.config || {};
      for (const f of m.fields) {
        if (f.when && !whenOk(m, cfg, f)) continue;
        const v = cfg[f.k];
        const empty = v === undefined || v === null || v === '' || (Array.isArray(v) && f.t === 'days' && v.length === 0);
        if (empty) { if (f.req) err('E320', '"' + f.label + '" is required for "' + m.label + '".', n.id, '', f.k); continue; }
        fieldCheck(n, m, f, v, cfg);
      }
    }
    function fieldCheck(n, m, f, v, cfg) {
      const isExprVal = v && typeof v === 'object' && !Array.isArray(v) && '$expr' in v;
      if (f.t === 'number') {
        if (typeof v !== 'number' && !isExprVal) { err('E322', '"' + f.label + '" must be a number.', n.id, '', f.k); return; }
        if (typeof v === 'number') {
          if (f.min != null && v < f.min) err('E323', '"' + f.label + '" must be at least ' + f.min + '.', n.id, '', f.k);
          if (f.max != null && v > f.max) err('E323', '"' + f.label + '" must be at most ' + f.max + '.', n.id, '', f.k);
        }
      } else if (f.t === 'select') {
        if (!f.opts.some((o) => o[0] === v)) err('E324', '"' + f.label + '" has an unknown value "' + v + '".', n.id, 'Choose one of: ' + f.opts.map((o) => o[0]).join(', '), f.k);
      } else if (f.t === 'time') {
        if (typeof v !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(v)) err('E325', '"' + f.label + '" must look like 08:30 (24-hour).', n.id, '', f.k);
      } else if (f.t === 'days') {
        if (!Array.isArray(v) || !v.every((d) => DAY_IDS.includes(d) || ['daily', 'weekdays', 'weekends'].includes(d))) err('E326', 'Days must be a list like ["mon","tue"].', n.id, '', f.k);
      } else if (f.t === 'name') {
        if (typeof v !== 'string' || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(v)) err('E327', '"' + f.label + '" must be a name using letters, digits and underscores (not starting with a digit).', n.id, '', f.k);
        else if (RESERVED.has(v) || BUILTINS[v]) err('E328', '"' + v + '" is a reserved word, choose another name.', n.id, '', f.k);
      } else if (f.t === 'secret') {
        if (typeof v !== 'string' || !/^[A-Za-z0-9_.-]{1,64}$/.test(v)) err('E330', '"' + f.label + '" must be the name of a stored secret (letters, digits, _ . -).', n.id, 'Add the value in Settings → Secrets, then type its name here.', f.k);
        else if (env.secrets && !env.secrets.includes(v)) warn('W372', 'The secret "' + v + '" is not stored on this phone yet.', n.id, 'Add it in Settings → Secrets.', f.k);
      } else if (f.t === 'cron') {
        if (typeof v !== 'string') err('E331', '"' + f.label + '" must be cron text like 0 9 * * 1-5.', n.id, '', f.k);
        else { try { F.cron.parse(v); } catch (e) { err('E331', e.message, n.id, e.hint || '', f.k); } }
      } else if (f.t === 'kv') {
        if (typeof v !== 'object' || Array.isArray(v)) err('E329', '"' + f.label + '" must be a set of name/value pairs.', n.id, '', f.k);
      }
      if (f.t === 'secret' || f.t === 'cron') return;
      if (f.t === 'expr') {
        const src = isExprVal ? v.$expr : (typeof v === 'string' ? v : null);
        if (src === null) { return; }
        try { parseExpression(src); } catch (e) { err('E321', 'In "' + f.label + '": ' + e.message, n.id, e.hint, f.k); }
      } else {
        try { astsOfValue(v); } catch (e) { err('E321', 'In "' + f.label + '": ' + e.message, n.id, e.hint, f.k); }
      }
    }

    // Layer 2: graph
    const trigs = ir.nodes.filter((n) => n && (n.kind === 'trigger' || (MANIFESTS[n.type] && MANIFESTS[n.type].kind === 'trigger')));
    if (trigs.length === 0) err('E340', 'The workflow needs a trigger to start it.', null, 'Add a Manual trigger to test by hand.');
    if (trigs.length > 1) err('E341', 'This version supports one trigger per workflow, but there are ' + trigs.length + '.', trigs[1].id, 'Remove the extra triggers or split them into separate workflows.');
    const outUsed = new Set(), incoming = {};
    for (const e of ir.edges) {
      if (!e || !e.from || !e.to) { err('E342', 'A connection is malformed.'); continue; }
      const a = nodeById(ir, e.from.node), b = nodeById(ir, e.to.node);
      if (!a || !b) { err('E343', 'A connection points to a step that does not exist.', (a || b || {}).id); continue; }
      const am = MANIFESTS[a.type];
      if (am && !am.ports.some((p) => p.id === e.from.port)) err('E344', '"' + am.label + '" has no output called "' + e.from.port + '".', a.id);
      if (e.to.port !== 'in') err('E345', 'Connections must end at the "in" input of a step.', b.id);
      const bm = MANIFESTS[b.type];
      if (bm && bm.kind === 'trigger') err('E346', 'A trigger cannot have something connected into it.', b.id);
      const key = e.from.node + ':' + e.from.port;
      if (outUsed.has(key)) err('E347', 'Output "' + e.from.port + '" of "' + (am ? am.label : a.type) + '" is connected twice.', a.id, 'Each output can lead to just one step. Use If / else to branch.');
      outUsed.add(key);
      incoming[b.id] = (incoming[b.id] || 0) + 1;
      if (incoming[b.id] > 1) err('E348', 'A step has more than one thing leading into it.', b.id, 'This version keeps workflows as simple chains with branches; merging is not supported.');
    }
    // cycles + reachability
    const reach = new Set();
    if (trigs.length >= 1) {
      const stack = [trigs[0].id];
      const state = {}; // 1 visiting 2 done
      const dfs = (id, path) => {
        if (state[id] === 1) { err('E349', 'The workflow loops back on itself.', id, 'Use Repeat or For each for loops instead of connecting backwards.'); return; }
        if (state[id] === 2) return;
        state[id] = 1; reach.add(id);
        for (const e of ir.edges) if (e.from && e.from.node === id && nodeById(ir, e.to && e.to.node)) dfs(e.to.node);
        state[id] = 2;
      };
      dfs(trigs[0].id);
      void stack;
      for (const n of ir.nodes) if (n && !reach.has(n.id) && n.id) warn('W341', 'This step is not connected to the trigger, so it will never run.', n.id, 'Connect it or delete it.');
    }

    // Layer 3: names and scope (structured traversal)
    if (diags.every((d) => d.code !== 'E349') && trigs.length >= 1) {
      const known = new Set(['trigger']);
      const checkRefs = (n, scope) => {
        const m = MANIFESTS[n.type]; if (!m) return;
        for (const f of m.fields) {
          const v = (n.config || {})[f.k];
          if (v === undefined || v === null) continue;
          let asts = [];
          try {
            if (f.t === 'expr') { const src = typeof v === 'string' ? v : v && v.$expr; if (typeof src === 'string') asts = [parseExpression(src)]; }
            else asts = astsOfValue(v);
          } catch (e) { continue; }
          for (const a of asts) {
            for (const id of freeIds(a)) if (!scope.has(id.name) && !(f.scope || []).includes(id.name)) err('E330', 'The variable "' + id.name + '" is used before it is set.', n.id, 'Add a "Set variable" or a "Read ..." step with Save as "' + id.name + '" before this step.', f.k);
            for (const c of collectCalls(a)) {
              const p = c.path;
              if (!p || !BUILTINS[p]) err('E331', 'Unknown function "' + (p || '?') + '".', n.id, 'Available: ' + Object.keys(BUILTINS).filter((k) => k !== 'secret' && k !== 'oauth').join(', '), f.k);
              else if (c.ast.args.some((x) => x.name)) err('E332', p + '() does not take named arguments.', n.id, '', f.k);
              else { const b = BUILTINS[p]; const cnt = c.ast.args.length; if (cnt < b.n[0] || cnt > b.n[1]) err('E333', p + '() needs ' + (b.n[0] === b.n[1] ? b.n[0] : b.n[0] + ' to ' + b.n[1]) + ' value(s), got ' + cnt + '.', n.id, '', f.k); }
            }
          }
        }
      };
      const run = (id, scope) => {
        let cur = id; const local = new Set(scope);
        const guard = new Set();
        while (cur && !guard.has(cur)) {
          guard.add(cur);
          const n = nodeById(ir, cur); if (!n) break;
          checkRefs(n, local);
          const cfg = n.config || {};
          const after = new Set(local);
          const sub = (port, extra) => { const e = edgeFrom(ir, cur, port); if (!e) return new Set(); const s = new Set(local); (extra || []).forEach((x) => s.add(x)); return run(e.to.node, s); };
          if (n.type === 'logic.if') { sub('true').forEach((x) => after.add(x)); sub('false').forEach((x) => after.add(x)); }
          else if (n.type === 'loop.repeat') sub('body').forEach((x) => after.add(x));
          else if (n.type === 'loop.foreach') { sub('body', [cfg.item]).forEach((x) => after.add(x)); }
          else if (n.type === 'flow.parallel') { for (let i = 1; i <= 6; i++) sub('p' + i).forEach((x) => after.add(x)); }
          else if (n.type === 'logic.switch') { for (let i = 1; i <= 6; i++) sub('c' + i).forEach((x) => after.add(x)); sub('default').forEach((x) => after.add(x)); }
          else if (n.type === 'error.try') { sub('try').forEach((x) => after.add(x)); sub('catch', [cfg.errorVar]).forEach((x) => after.add(x)); }
          if (n.type === 'transform.set' && cfg.name) after.add(cfg.name);
          if (cfg.saveAs) after.add(cfg.saveAs);
          after.forEach((x) => local.add(x));
          const nx = edgeFrom(ir, cur, 'next');
          cur = nx ? nx.to.node : null;
        }
        return local;
      };
      run(trigs[0].id, known);
    }

    // Layer 6: execution targets
    const dt = ir.settings && ir.settings.execution && ir.settings.execution.defaultTarget;
    if (dt && dt !== 'device') err('E360', 'Workflow target "' + dt + '" is not available in this build.', null, 'Cloud and hybrid execution need a server. Set the target to device.');
    for (const n of ir.nodes) {
      const t = n.execution && n.execution.target;
      if (t && t !== 'device') err('E361', 'This step is set to run on "' + t + '", which is not available in this build.', n.id, 'Only on-device execution is supported here. Change the step to run on the device.');
    }
    // Layer 7: policy (secrets only in HTTP; HTTP url scheme)
    for (const n of ir.nodes) {
      const m = MANIFESTS[n.type]; if (!m) continue;
      const s = JSON.stringify(n.config || {});
      if (/secret\s*\(/.test(s) && n.type !== 'http.request') err('E370', 'secret() can only be used in HTTP request steps, so secrets cannot leak into logs, notifications or the clipboard.', n.id);
      if (n.type === 'http.request') {
        const u = (n.config || {}).url;
        if (typeof u === 'string' && !u.includes('${') && !/^https?:\/\//i.test(u)) err('E371', 'The URL must start with http:// or https://.', n.id, '', 'url');
        else if (typeof u === 'string' && /^http:\/\//i.test(u)) warn('W371', 'This URL is not encrypted (http). Prefer https.', n.id, '', 'url');
        for (const x of exprFromValue(n.config)) {
          const names = []; const re = /secret\s*\(\s*"([^"]+)"/g; let mm; while ((mm = re.exec(x.src))) names.push(mm[1]);
          if (env.secrets) for (const nameS of names) if (!env.secrets.includes(nameS)) warn('W372', 'The secret "' + nameS + '" is not stored on this phone yet.', n.id, 'Add it in Settings → Secrets.');
        }
      }
    }
    // Layer 8: limits
    for (const n of ir.nodes) {
      const c = n.config || {};
      if (n.type === 'loop.repeat' && typeof c.count === 'number' && c.count > maxIter) err('E380', 'This loop repeats ' + c.count + ' times but the limit is ' + maxIter + '.', n.id, 'Lower the count or raise the limit in the workflow settings.', 'count');
      if (n.type === 'trigger.interval') {
        const secs = c.every * ({ seconds: 1, minutes: 60, hours: 3600, days: 86400 }[c.unit] || 1);
        if (typeof c.every === 'number' && secs < 30) err('E381', 'Intervals shorter than 30 seconds are not allowed.', n.id, '', 'every');
      }
    }
    return result();
  }

  /* ---------------- Auto layout ---------------- */
  const NODE_W = 188, NODE_H = 66, GAP_X = 28, GAP_Y = 46;
  function autoLayout(ir) {
    const layout = {};
    const placed = new Set();
    function chain(id, x, y) {
      // returns {w,h}
      let cur = id, cy = y, maxW = NODE_W;
      while (cur && !placed.has(cur)) {
        placed.add(cur);
        const n = nodeById(ir, cur); if (!n) break;
        layout[cur] = { x, y: cy };
        const branchPorts = portsOf(n).filter((p) => p.id !== 'next' && edgeFrom(ir, cur, p.id));
        let bx = x, bh = 0, rowW = 0;
        for (const p of branchPorts) {
          const e = edgeFrom(ir, cur, p.id);
          const r = chain(e.to.node, bx, cy + NODE_H + GAP_Y);
          bx += r.w + GAP_X; rowW += r.w + GAP_X; bh = Math.max(bh, r.h);
        }
        if (rowW) rowW -= GAP_X;
        maxW = Math.max(maxW, rowW);
        cy += NODE_H + (bh ? GAP_Y + bh : 0) + GAP_Y;
        const nx = edgeFrom(ir, cur, 'next');
        cur = nx ? nx.to.node : null;
      }
      return { w: maxW, h: cy - y - GAP_Y };
    }
    const trig = ir.nodes.find((n) => n.kind === 'trigger');
    let x = 24, y = 24;
    if (trig) { const r = chain(trig.id, x, y); y += r.h + GAP_Y + 20; }
    for (const n of ir.nodes) if (!placed.has(n.id)) { const r = chain(n.id, x, y); y += r.h + GAP_Y + 20; }
    return layout;
  }

  function triggerSummary(ir) {
    const t = ir.nodes.find((n) => n.kind === 'trigger');
    if (!t) return 'No trigger';
    const m = MANIFESTS[t.type];
    return m ? m.summary(t.config || {}) : t.type;
  }

  Object.assign(F, { whenOk, def, NAME_FIELD, IR_VERSION, NODE_VERSION, DAY_IDS, MANIFESTS, CATEGORIES, newIR, makeNode, defaultConfig, genNodeId, nodeById, portsOf, edgeFrom, connect, removeNode, walk, signature, canonicalJSON, sortKeys, validate, autoLayout, triggerSummary, normDays, daysLabel, exprText, eachValueExpr, NODE_W, NODE_H, rid, astsOfValue });
  if (typeof module !== 'undefined') module.exports = F;
})();
