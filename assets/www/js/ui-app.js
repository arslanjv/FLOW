/* App shell: workflows list, runs, run detail, settings, import/export, boot. */
(function () {
  'use strict';
  const F = (globalThis.Flow = globalThis.Flow || {});
  const U = F.ui;
  const { h, icon, add, clear, sheet, toast } = U;
  const { store, N } = F;
  let tab = 'workflows';
  let rootEl, pageEl, navEl;

  const TEMPLATES = F.TEMPLATES;


  /* ---------- shell ---------- */
  function mount() {
    const app = document.getElementById('app');
    rootEl = h('div', { class: 'tabs-root' });
    pageEl = h('div', { class: 'screen', style: { zIndex: 1 } });
    navEl = h('nav', { class: 'nav', 'aria-label': 'Sections' },
      ...[['workflows', 'graph', 'Workflows'], ['runs', 'history', 'Runs'], ['settings', 'settings', 'Settings']].map(([k, ic, l]) => h('button', { dataset: { tab: k }, onclick: () => go(k) }, icon(ic), l)));
    add(rootEl, [pageEl, navEl]); app.appendChild(rootEl);
    go('workflows');
  }
  let shownTab = null, settingsPage = null;
  function go(t) {
    if (t !== 'settings') settingsPage = null;
    tab = t;
    navEl.querySelectorAll('button').forEach((b) => b.setAttribute('aria-current', b.dataset.tab === t ? 'true' : 'false'));
    render();
  }
  // Rebuild the current tab but keep the reading position, so flipping a switch does not throw the list back to the top.
  function render() {
    const sc = pageEl.querySelector('.page');
    const key = tab + ':' + settingsPage; const keep = shownTab === key && sc ? sc.scrollTop : 0;
    clear(pageEl); (tab === 'workflows' ? renderHome : tab === 'runs' ? renderRuns : renderSettings)();
    shownTab = key;
    const now = pageEl.querySelector('.page');
    if (now && keep) { now.scrollTop = keep; requestAnimationFrame(() => { if (now.isConnected) now.scrollTop = keep; }); }
  }
  U.refreshHome = () => { if (rootEl) render(); };

  function lastRunOf(id) { return store.execIndex().find((x) => x.workflowId === id); }

  /* ---------- workflows ---------- */
  function renderHome() {
    const idx = store.index();
    const page = h('div', { class: 'page' });
    add(pageEl, [h('div', { class: 'topbar' }, h('h1', null, 'Workflows'), h('button', { class: 'iconbtn', 'aria-label': 'Import', onclick: () => openImport() }, icon('download')), h('button', { class: 'btn primary', onclick: () => openNew() }, icon('plus', 18), 'New')), page]);
    const timed = idx.filter((x) => store.isEnabled(x.id)).map((x) => store.getWorkflow(x.id)).filter((ir) => ir && ir.nodes.some((n) => n.kind === 'trigger' && n.type !== 'trigger.manual'));
    if (timed.length && !store.settings().keepAlive && !localStorage.getItem('flow.hintBg')) {
      page.appendChild(h('div', { class: 'banner' }, icon('info', 20), h('div', { class: 'grow' }, 'Automatic triggers run while Flow is open or recently used. To keep them running, turn on “Keep running in background” in Settings.'),
        h('button', { class: 'iconbtn', style: { width: '28px', height: '28px' }, 'aria-label': 'Dismiss', onclick: () => { try { localStorage.setItem('flow.hintBg', '1'); } catch (e) { /* ignore */ } render(); } }, icon('x', 16))));
    }
    if (idx.length >= 2) { let t = 0; try { t = Number(localStorage.getItem('flow.lastBackup') || 0); } catch (e) { /* ignore */ }
      if (Date.now() - t > 30 * 86400000 && !sessionStorage.getItem('flow.nudged')) page.appendChild(h('div', { class: 'banner' }, icon('info', 20), h('div', { class: 'grow' }, t ? 'Your last backup is over a month old.' : 'You have not backed up your workflows yet. Erasing data or changing phones would lose them.'), h('button', { class: 'btn small', onclick: () => backupAll() }, 'Back up'), h('button', { class: 'iconbtn', style: { width: '28px', height: '28px' }, 'aria-label': 'Dismiss', onclick: () => { try { sessionStorage.setItem('flow.nudged', '1'); } catch (e) { /* ignore */ } render(); } }, icon('x', 16)))); }
    if (!idx.length) {
      welcome(page);
      return;
    }
    idx.forEach((it) => {
      const ir = store.getWorkflow(it.id); if (!ir) return;
      const on = store.isEnabled(it.id); const last = lastRunOf(it.id); const run = F.engine.isRunning(it.id);
      const v = F.validate(ir); const st = F.triggers.status[it.id];
      const trigKind = (ir.nodes.find((n) => n.kind === 'trigger') || {}).type;
      const sw = h('button', { class: 'switch', role: 'switch', 'aria-checked': on ? 'true' : 'false', 'aria-label': 'Enable ' + ir.workflow.name, onclick: (e) => { e.stopPropagation(); toggleEnabled(it.id); } });
      const card = h('div', { class: 'card wf', role: 'button', tabindex: '0', onclick: () => U.openEditor(it.id), onkeydown: (e) => { if (e.key === 'Enter') U.openEditor(it.id); } },
        h('div', { class: 'row' }, h('div', { class: 'grow' }, h('div', { class: 'name' }, ir.workflow.name), h('div', { class: 'meta' }, F.triggerSummary(ir) + ' · ' + ir.nodes.length + ' steps'), on && N.available && F.runtime ? (() => { const cv = F.runtime.coverage(ir); if (cv.level === 'manual') return null; const bad = cv.level === 'live' && F.runtime.mode() === 'efficient'; return h('div', { class: 'meta', style: bad ? { color: 'var(--warn)' } : null }, cv.text); })() : null, on && (st || '').startsWith('error') ? h('div', { class: 'meta', style: { color: 'var(--err)' } }, st.slice(7)) : null, on && (st || '').startsWith('needs:') && ACCESS[st.slice(6)] ? h('div', { style: { marginTop: '8px' } }, h('button', { class: 'btn small primary', onclick: async (e) => { e.stopPropagation(); await ensureAccess(st.slice(6)); F.triggers.sync(); render(); } }, 'Allow ' + ACCESS[st.slice(6)].label.toLowerCase())) : null),
          h('button', { class: 'iconbtn', 'aria-label': 'More options', onclick: (e) => { e.stopPropagation(); openWfMenu(it.id); } }, icon('more'))),
        h('div', { class: 'foot' },
          !v.ok ? h('span', { class: 'pill err' }, icon('alert', 14), v.errors.length + ' problem' + (v.errors.length > 1 ? 's' : '')) : on ? h('span', { class: 'pill ' + (st === 'armed' || trigKind === 'trigger.manual' ? 'ok' : (st || '').startsWith('error') ? 'err' : 'warn') }, h('span', { class: 'dot' }), trigKind === 'trigger.manual' ? 'On' : st === 'armed' ? 'Armed' : st === 'needs-app' ? 'Needs the app' : (st || '').startsWith('needs:') ? 'Needs permission' : (st || '').startsWith('error') ? 'Check settings' : 'On') : h('span', { class: 'pill' }, 'Off'),
          last ? h('span', { class: 'muted', style: { fontSize: '12.5px', display: 'flex', alignItems: 'center', gap: '6px' } }, U.statusPill(last.status), U.timeAgo(last.endedAt || last.startedAt || last.createdAt)) : h('span', { class: 'muted', style: { fontSize: '12.5px' } }, 'Never run'),
          h('span', { class: 'grow' }),
          h('button', { class: 'iconbtn', 'aria-label': run ? 'Stop' : 'Run now', style: { color: run ? 'var(--err)' : 'var(--accent)' }, onclick: (e) => { e.stopPropagation(); run ? F.engine.cancel(F.engine.runningExec(it.id).id) : runFromList(it.id); } }, icon(run ? 'stop' : 'play')), sw));
      page.appendChild(card);
    });
  }

  /* ---------- access Flow can ask for from inside the app ---------- */
  const ACCESS = {
    listener: { label: 'Notification access', why: 'To start a workflow from other apps’ notifications (WhatsApp, Telegram, Gmail…), Android needs “Notification access” switched on for Flow. Flow opens that page; switch Flow on and come back.', start: () => N.openListenerSettings(), done: (p) => !!p.listener, wait: 180000 },
    sms: { label: 'Text messages', why: 'To start a workflow when a text message arrives, Flow needs the SMS permission. Android will ask you now.', start: () => N.askPermissions('android.permission.RECEIVE_SMS'), done: (p) => !!p.sms, wait: 60000 },
    calls: { label: 'Phone calls', why: 'To react to calls, Flow needs to see the phone state (and the call log to know the number). Android will ask you now.', start: () => N.askPermissions('android.permission.READ_PHONE_STATE,android.permission.READ_CALL_LOG'), done: (p) => !!p.calls, wait: 60000 },
    location: { label: 'Location', why: 'To notice when you arrive at or leave a place, Flow needs your location. It stays on the phone. Choose “While using the app”, or “All the time” for reliable background checks.', start: () => N.askPermissions('android.permission.ACCESS_FINE_LOCATION'), done: (p) => !!p.location, wait: 60000 },
    bluetooth: { label: 'Bluetooth names', why: 'Android 12 and newer need this permission before Flow can tell which Bluetooth device connected.', start: () => N.askPermissions('android.permission.BLUETOOTH_CONNECT'), done: (p) => !!p.bluetooth, wait: 60000 },
    backgroundLocation: { label: 'Location all the time', why: 'Android hides the location from apps that are not on screen. For “Where am I” and place triggers to work while the screen is off (for example when a text arrives), choose “Allow all the time” on the page Android opens.', start: () => N.askPermissions('android.permission.ACCESS_BACKGROUND_LOCATION'), done: (p) => !!p.backgroundLocation, wait: 120000 },
    sendSms: { label: 'Send text messages', why: 'To send text messages from a workflow, Flow needs the SMS permission. Your carrier’s text rates apply. Android will ask you now.', start: () => N.askPermissions('android.permission.SEND_SMS'), done: (p) => !!p.sendSms, wait: 60000 },
    readSms: { label: 'Read text messages', why: 'To read your inbox from a workflow, Flow needs the Read SMS permission. Android will ask you now.', start: () => N.askPermissions('android.permission.READ_SMS'), done: (p) => !!p.readSms, wait: 60000 },
    contacts: { label: 'Contacts', why: 'To look up a name or number, Flow needs to read your contacts. They stay on the phone.', start: () => N.askPermissions('android.permission.READ_CONTACTS'), done: (p) => !!p.contacts, wait: 60000 },
    calendar: { label: 'Calendar', why: 'To read or add calendar events, Flow needs the Calendar permission. Android will ask you now.', start: () => N.askPermissions('android.permission.READ_CALENDAR,android.permission.WRITE_CALENDAR'), done: (p) => !!p.calendar, wait: 60000 },
    phoneActions: { label: 'Make and end calls', why: 'To place, answer or end calls from a workflow, Flow needs the Phone permission. Android will ask you now.', start: () => N.askPermissions('android.permission.CALL_PHONE,android.permission.ANSWER_PHONE_CALLS'), done: (p) => !!p.phoneActions, wait: 60000 },
    overlay: { label: 'Open apps from the background', why: 'Android 10 and newer stop apps from opening screens while they are not in front. Allowing “Display over other apps” for Flow lets workflows open apps, settings pages and maps by themselves. Flow opens that page; switch Flow on and come back.', start: () => N.device({ action: 'settings.open', page: 'overlay' }), done: (p) => !!p.overlay, wait: 600000 },
    usage: { label: 'App usage', why: 'To see how long an app was used, or which app is open, Android needs “Usage access” switched on for Flow. Flow opens that page; find Flow in the list, switch it on and come back.', start: () => N.device({ action: 'settings.open', page: 'usage_access' }), done: (p) => !!p.usage, wait: 600000 },
    writeSettings: { label: 'Change system settings', why: 'To change screen brightness and similar settings, Android needs “Modify system settings” switched on for Flow. Flow opens that page; switch it on and come back.', start: () => N.device({ action: 'settings.open', page: 'write_settings' }), done: (p) => !!p.writeSettings, wait: 600000 },
    dnd: { label: 'Do Not Disturb access', why: 'To change Do Not Disturb or silence the phone, Android needs “Do Not Disturb access” for Flow. Flow opens that page; switch Flow on and come back.', start: () => N.device({ action: 'settings.open', page: 'dnd_access' }), done: (p) => !!p.dnd, wait: 600000 },
    accessibility: { label: 'Screen control', why: 'To press buttons, type, go Home or Back and notice which app is open, Flow uses Android’s Accessibility service. Flow opens that page; switch Flow screen control on and come back. On Android 13 and newer, sideloaded apps first need App info → ⋮ → “Allow restricted settings”.', start: () => N.device({ action: 'settings.open', page: 'accessibility' }), done: (p) => !!p.accessibility, wait: 600000 },
    camera: { label: 'Camera', why: 'To take photos from a workflow, Flow needs the Camera permission. Android will ask you now.', start: () => N.askPermissions('android.permission.CAMERA'), done: (p) => !!p.camera, wait: 60000 },
    mic: { label: 'Microphone', why: 'To record audio from a workflow, Flow needs the Microphone permission. Android will ask you now.', start: () => N.askPermissions('android.permission.RECORD_AUDIO'), done: (p) => !!p.mic, wait: 60000 },
    shizuku: { label: 'Shizuku', why: 'This step uses Shizuku for rights Android does not give normal apps. Flow opens its Shizuku page: start Shizuku, then tap Allow Flow.', start: () => { settingsPage = 'shizuku'; tab = 'settings'; render(); }, done: (p) => !!p.shizuku, wait: 600000 },
    termux: { label: 'Run in Termux', why: 'To run commands in Termux, Android needs you to allow “Run commands in Termux” for Flow, and Termux needs allow-external-apps=true in ~/.termux/termux.properties.', start: () => N.askPermissions('com.termux.permission.RUN_COMMAND'), done: (p) => !!p.termux, wait: 60000 },
  };
  async function ensureAccess(kind, whyExtra) {
    if (!N.available) return true;
    const a = ACCESS[kind]; if (!a) return true;
    let p = N.permissions() || {}; if (a.done(p)) return true;
    const go = await U.confirmDialog(a.label + '?', (whyExtra ? whyExtra + ' ' : '') + a.why, 'Continue');
    if (!go) return false;
    try { await N.waitForReturn(() => a.start(), () => a.done(N.permissions() || {}), a.wait); } catch (e) { toast(e.message || 'Could not ask.'); }
    p = N.permissions() || {}; const ok = a.done(p);
    toast(ok ? a.label + ' allowed' : a.label + ' is still off. You can change it in Settings → Connections and access.', { ms: 4500 });
    F.triggers.sync(); render(); return ok;
  }
  U.ensureAccess = ensureAccess;
  /* Which phone switches a step (or trigger) still needs, with the plain-language way to turn each on. */
  U.missingAccess = function (type) {
    const m = F.MANIFESTS[type]; if (!m || !N.available) return [];
    const perm = N.permissions() || {}; const kinds = new Set((m.requires || []).filter((r) => r.startsWith('android.access.')).map((r) => r.slice(15)));
    const sp = F.NATIVE && F.NATIVE[type]; if (sp && sp.need) kinds.add(sp.need);
    return Array.from(kinds).filter((k) => ACCESS[k] && !ACCESS[k].done(perm)).map((k) => ({ kind: k, label: ACCESS[k].label, how: ACCESS[k].why }));
  };
  /* Android switches that are currently off, each with the plain-language way to turn it on. */
  U.accessOff = function (kinds) {
    if (!N.available) return []; const perm = N.permissions() || {};
    return (kinds || Object.keys(ACCESS)).filter((k) => ACCESS[k] && !ACCESS[k].done(perm)).map((k) => ({ key: k, label: ACCESS[k].label, howToTurnOn: ACCESS[k].why + ' In Flow: Settings → Connections and access → ' + ACCESS[k].label + '.' }));
  };
  U.accessHowTo = (kind) => (ACCESS[kind] ? ACCESS[kind].label + ': ' + ACCESS[kind].why + ' In Flow: Settings → Connections and access → ' + ACCESS[kind].label + '.' : '');
  function accessNeeds(ir, v) {
    const need = new Set();
    for (const n of ir.nodes) {
      const sp = F.NATIVE && F.NATIVE[n.type]; if (sp && sp.need) need.add(sp.need);
      if (n.type === 'trigger.system' && /^bluetooth/.test((n.config || {}).event || '')) need.add('bluetooth');
    }
    if (v && v.permissions.includes('android.termux')) need.add('termux');
    if (v) for (const p of v.permissions) if (p.startsWith('android.access.')) need.add(p.slice(15));
    if (need.has('location')) need.add('backgroundLocation');
    return Array.from(need);
  }
  /* Asks for notification access in the app, follows the person through Android if needed, and says whether it ended up allowed. */
  async function ensureNotifications(why) {
    if (!N.available) return true;
    const p = N.permissions(); if (!p || p.notifications) return true;
    const blocked = p.notifAppEnabled === false && !p.notifPromptable;
    const go = await U.confirmDialog('Allow notifications?', (why || 'This workflow posts notifications.') + (blocked ? ' Android has them switched off for Flow, so Flow will open the right Android page. Switch it on and come back; Flow carries on by itself.' : ' Android will ask you now.'), 'Continue');
    if (!go) return false;
    const r = await N.allowNotifications();
    toast(r.granted ? 'Notifications allowed' : 'Notifications are still off. You can change this in Settings → Permissions.', { ms: 4000 });
    render(); return !!r.granted;
  }
  U.ensureNotifications = ensureNotifications;
  async function runFromList(id) {
    const ir = store.getWorkflow(id); const v = F.validate(ir);
    if (!v.ok) { toast('This workflow has problems. Opening it.'); U.openEditor(id); return; }
    if (v.permissions.includes('android.notifications') && N.available && !N.notificationsEnabled()) { if (!(await ensureNotifications('This workflow posts notifications.'))) return; }
    if (v.permissions.includes('android.termux')) await ensureAccess('termux', 'This workflow runs a command in Termux.');
    for (const p of v.permissions) if (p.startsWith('android.access.')) await ensureAccess(p.slice(15), 'This workflow needs it.');
    const c = store.commitRevision(ir);
    const exec = await F.engine.run(c, { trigger: { type: 'manual' } });
    toast('Run ' + U.statusMeta(exec.status)[0].toLowerCase() + (exec.error ? ': ' + exec.error.message : ''), { ms: 6000, action: { label: 'Details', fn: () => openRun(exec.id) } });
    if (tab === 'workflows') render();
  }
  function lastBackupText() { let t = 0; try { t = Number(localStorage.getItem('flow.lastBackup') || 0); } catch (e) { /* ignore */ } return t ? 'Last backup ' + U.timeAgo(t) + '. One file with every workflow.' : 'Never backed up. One file with every workflow.'; }
  async function backupAll() {
    const all = store.index().map((x) => store.getWorkflow(x.id)).filter(Boolean); if (!all.length) return toast('No workflows to back up.');
    const ok = await U.download('flow-backup.json', 'application/json', JSON.stringify({ format: 'flow-bundle', version: 1, exportedAt: new Date().toISOString(), workflows: all }, null, 2));
    if (ok) { try { localStorage.setItem('flow.lastBackup', String(Date.now())); } catch (e) { /* ignore */ } toast('Backup saved. Secrets and settings are not included.'); render(); }
  }
  /* Before a workflow starts running by itself: say what it can do, and warn about private data reaching outbound steps. Asked once per change. */
  async function reviewSafety(ir) {
    const s = F.safety.summarize(ir); if (s.level === 'none') return true;
    const key = 'flow.ack:' + ir.workflow.id; const sig = JSON.stringify([s.can, s.flows.map((f) => f.text)]);
    try { if (localStorage.getItem(key) === sig) return true; } catch (e) { /* ignore */ }
    const ok = await U.dialog((el, done) => {
      add(el, [h('h2', null, 'Before “' + ir.workflow.name + '” runs by itself'),
        h('p', null, 'This is what it will be able to do on your phone:'),
        h('ul', { class: 'cando' }, s.can.map((t) => h('li', null, t))),
        s.flows.length ? h('div', { class: 'warnbox', role: 'alert' }, icon('alert', 18), h('div', null, h('b', null, 'Private data can leave this phone'), h('div', { class: 'muted' }, s.flows.slice(0, 4).map((f) => f.text).join('. ') + '. Only continue if you wrote or trust this workflow.'))) : null,
        h('div', { class: 'actions' }, h('button', { class: 'btn', onclick: () => done(false) }, 'Not now'), h('button', { class: 'btn primary', onclick: () => done(true) }, 'Switch on'))]);
    });
    if (ok) { try { localStorage.setItem(key, sig); } catch (e) { /* ignore */ } }
    return !!ok;
  }
  U.reviewSafety = reviewSafety;
  async function toggleEnabled(id) {
    if (store.isEnabled(id)) { store.setEnabled(id, false); render(); return; }
    const ir = store.getWorkflow(id); const v = F.validate(ir, { secrets: N.secretList() });
    if (!v.ok) { toast('Fix the problems first: ' + v.errors[0].message, { ms: 5000 }); U.openEditor(id, { tab: 'canvas' }); return; }
    const trig = ir.nodes.find((n) => n.kind === 'trigger');
    if (!(await reviewSafety(ir))) return;
    if (v.permissions.includes('android.notifications') && N.available && !N.notificationsEnabled()) await ensureNotifications('This workflow posts notifications, and it will run by itself.');
    for (const k of accessNeeds(ir, v)) await ensureAccess(k, 'This workflow needs it to run by itself.');
    const c = store.commitRevision(ir);
    store.setEnabled(c.workflow.id, true);
    if (trig && trig.type !== 'trigger.manual' && !store.settings().keepAlive && N.available) {
      const k = await U.choiceDialog('Keep triggers running?', 'Android may stop Flow soon after you leave it. Keep running in the background shows a permanent notification so triggers keep working.', [{ key: 'on', label: 'Keep running in background', cls: 'primary' }, { key: 'no', label: 'Only while Flow is open' }]);
      if (k === 'on') { try { N.keepAlive(true); store.saveSettings({ keepAlive: true }); } catch (e) { toast(e.message); } }
    }
    render();
  }
  function openWfMenu(id) {
    const ir = store.getWorkflow(id); const body = h('div', { class: 'list' });
    const item = (ic, t, fn, danger) => body.appendChild(h('button', { class: 'item', onclick: () => { sh.close(); fn(); } }, icon(ic, 20), h('div', { class: 't', style: danger ? { color: 'var(--err)' } : null }, t)));
    item('edit', 'Open', () => U.openEditor(id));
    item('copy', 'Duplicate', () => { const c = JSON.parse(JSON.stringify(ir)); c.workflow.id = 'wf_' + F.rid(8); c.workflow.name += ' copy'; c.workflow.revision = 1; store.saveWorkflow(c); });
    item('upload', 'Export', () => exportWorkflow(ir));
    item('trash', 'Delete', async () => { if (await U.confirmDialog('Delete "' + ir.workflow.name + '"?', 'Its version history is removed. Past run records are kept.', 'Delete', true)) store.deleteWorkflow(id); }, true);
    const sh = sheet({ title: ir.workflow.name, content: body });
  }

  function openNew() {
    const body = h('div', { class: 'newwf' });
    const sh = sheet({ title: 'New workflow', tall: true, content: body });
    let q = '', grp = 'All';
    const SETUP = { ready: ['Works now', 'ok'], account: ['Needs an account', 'warn'], advanced: ['Advanced', ''] };
    const tpl = (t) => { const inf = F.templateInfo(t); const [bl, bc] = SETUP[inf.setup];
      return h('button', { class: 'pal', onclick: () => previewTemplate(t, sh) }, h('div', { class: 'tile k-Phone' }, icon(t.icon)),
        h('div', { class: 'grow' }, h('div', { class: 't' }, t.title), h('div', { class: 'd' }, t.desc), h('div', { class: 'tmeta' }, h('span', { class: 'pill ' + bc }, bl), ' ', inf.steps.length + ' steps'))); };
    const quick = (ic, t, d, fn) => h('button', { class: 'quick', onclick: () => { sh.close(); fn(); } }, h('div', { class: 'tile' }, icon(ic)), h('div', { class: 't' }, t), h('div', { class: 'd' }, d));
    const list = h('div');
    const chips = h('div', { class: 'chips scroll' });
    const draw = () => {
      clear(chips); clear(list);
      ['All'].concat(F.TEMPLATE_GROUPS).forEach((g) => chips.appendChild(h('button', { class: 'chip' + (g === grp ? ' on' : ''), onclick: () => { grp = g; draw(); } }, g)));
      const words = q.split(/\s+/).filter(Boolean);
      const hit = (t) => words.every((w) => (t.title + ' ' + t.desc + ' ' + t.group).toLowerCase().includes(w));
      const adv = !!store.settings().showAdvanced;
      const pool = TEMPLATES.filter((t) => (grp === 'All' || t.group === grp) && hit(t) && (adv || !F.templateInfo(t).advanced));
      if (!pool.length) { list.appendChild(h('div', { class: 'empty' }, 'Nothing matches. Try another word or group.')); return; }
      (q || grp !== 'All' ? [grp !== 'All' ? grp : 'Results'] : F.TEMPLATE_GROUPS).forEach((g) => {
        const items = (q || grp !== 'All') ? pool : pool.filter((t) => t.group === g);
        if (!items.length) return;
        list.appendChild(h('div', { class: 'section-label' }, g + ' · ' + items.length));
        items.forEach((t) => list.appendChild(tpl(t)));
      });
    };
    const search = h('input', { class: 'input', placeholder: 'Search examples: “shake”, “email”, “photo”…', 'aria-label': 'Search examples', oninput: (e) => { q = e.target.value.trim().toLowerCase(); draw(); } });
    add(body, [
      h('div', { class: 'quickrow' },
        quick('plus', 'Blank', 'Empty. You pick the trigger.', () => createBlank()),
        quick('code', 'FlowScript', 'Write it as code.', () => createFromSource('workflow "New workflow" {\n    when manual\n    \n}\n', 'code')),
        quick('download', 'Import', 'File, JSON or text.', () => openImport())),
      h('div', { class: 'search' }, icon('search', 18), search), chips, list]);
    draw();
  }
  /* Shows an example before it is created: what it does in order, what it needs, what it can touch. */
  function previewTemplate(t, parentSheet) {
    const inf = F.templateInfo(t); const [bl, bc] = ({ ready: ['Works now', 'ok'], account: ['Needs an account', 'warn'], advanced: ['Advanced', ''] })[inf.setup];
    const body = h('div', { class: 'tplprev' },
      h('p', { class: 'muted', style: { margin: '0 0 10px' } }, t.desc),
      h('div', null, h('span', { class: 'pill ' + bc }, bl), inf.why.length ? h('span', { class: 'muted', style: { marginLeft: '8px', fontSize: '13px' } }, 'Needs ' + inf.why.join(', ') + ' before it runs.') : null),
      h('div', { class: 'section-label' }, 'What it does'),
      h('ol', { class: 'plan' }, inf.steps.map((s) => h('li', null, h('b', null, (s.trigger ? 'When: ' : '') + s.label), s.summary ? h('div', { class: 'muted' }, s.summary) : null))),
      inf.can.length ? h('div', { class: 'section-label' }, 'What it can do on your phone') : null,
      inf.can.length ? h('ul', { class: 'cando' }, inf.can.map((c) => h('li', null, c))) : null,
      h('div', { class: 'row', style: { marginTop: '14px' } }, h('button', { class: 'btn primary', style: { flex: 1 }, onclick: () => { sh2.close(); if (parentSheet) parentSheet.close(); createFromSource(t.src); } }, 'Use this example')));
    const sh2 = sheet({ title: t.title, tall: true, content: body });
  }
  U.previewTemplate = previewTemplate;
  const GOALS = [['meeting-silent', 'Silence my phone in meetings'], ['battery', 'Warn me when the battery is low'], ['s-bedtime', 'Wind down at bedtime'], ['missed-textback', 'Text back people I miss'], ['s-panic', 'Shake for a panic alarm'], ['find-phone', 'Find my phone by text'], ['arrive-home', 'Do something when I get home'], ['s-weather', 'Morning briefing']];
  function welcome(page) {
    const byId = (id) => TEMPLATES.find((t) => t.id === id);
    add(page, [h('div', { class: 'welcome' },
      h('h2', null, 'Private automation for your phone'),
      h('p', null, 'When something happens, Flow does something for you. It works offline, needs no account, and nothing leaves your phone unless a step you add sends it.'),
      h('div', { class: 'section-label' }, 'What do you want to do?'),
      h('div', { class: 'goals' }, GOALS.map(([id, text]) => { const t = byId(id); return t ? h('button', { class: 'goal', onclick: () => previewTemplate(t) }, icon(t.icon, 20), h('span', null, text)) : null; })),
      h('div', { class: 'row', style: { marginTop: '16px', gap: '8px' } }, h('button', { class: 'btn primary', onclick: () => openNew() }, 'Browse all ' + TEMPLATES.length + ' examples'), h('button', { class: 'btn', onclick: () => createBlank() }, 'Start blank')),
      h('button', { class: 'btn small', style: { marginTop: '10px' }, onclick: () => { settingsPage = 'howto'; tab = 'settings'; go('settings'); settingsPage = 'howto'; render(); } }, icon('info', 16), 'How Flow works'))]);
  }
  function createBlank() {
    const ir = F.newIR('New workflow');
    ir.ui.layout = {};
    store.saveWorkflow(ir); store.commitRevision(ir);
    render(); U.openEditor(ir.workflow.id, { tab: 'canvas' });
  }
  function createFromSource(src, tabName) {
    const r = F.compile(src);
    if (!r.ir) { toast('That template did not compile: ' + r.diagnostics[0].message); return; }
    r.ir.ui.layout = F.autoLayout(r.ir);
    store.saveWorkflow(r.ir); store.commitRevision(r.ir);
    render(); U.openEditor(r.ir.workflow.id, { tab: tabName || F.defaultTab() });
  }

  /* ---------- import / export ---------- */
  function openImport() {
    const ta = h('textarea', { class: 'textarea code', rows: '8', placeholder: 'Paste FlowScript or workflow JSON here', spellcheck: 'false', 'aria-label': 'Workflow text' });
    const body = h('div', null, h('p', { class: 'muted', style: { margin: '0 0 12px' } }, 'Imported workflows are always added switched off, and you review what they do first.'), ta,
      h('div', { class: 'row', style: { marginTop: '12px' } }, h('button', { class: 'btn', onclick: async () => { try { const f = await N.pickFile(); if (f.picked) { sh.close(); importText(f.content, f.name); } } catch (e) { if (!N.available) { toast('Choosing files needs the Android app. Paste the text instead.'); } else toast(e.message); } } }, icon('upload', 18), 'Choose file'), h('div', { class: 'grow' }), h('button', { class: 'btn primary', onclick: () => { if (ta.value.trim()) { sh.close(); importText(ta.value); } } }, 'Review')));
    const sh = sheet({ title: 'Import', content: body });
  }
  function extractInfo(ir) {
    const hosts = new Set(), secrets = new Set();
    JSON.stringify(ir.nodes.map((n) => n.config || {})).replace(/https?:\\?\/\\?\/([A-Za-z0-9.\-:]+)/g, (m, host) => { hosts.add(host); return m; }).replace(/secret\s*\(\s*\\?"([^"\\]+)/g, (m, nm) => { secrets.add(nm); return m; });
    return { hosts: [...hosts], secrets: [...secrets] };
  }
  async function importText(text, filename) {
    let irs = [];
    const t = text.trim();
    try {
      if (t.startsWith('{')) {
        const o = JSON.parse(t);
        if (!o.irVersion && (Array.isArray(o.nodes) && o.connections || (Array.isArray(o.workflows) && o.workflows[0] && o.workflows[0].nodes))) {
          const n = F.n8nImport(o);
          const c2 = F.compile(n.source);
          const note = n.warnings.length ? n.warnings.slice(0, 8).join('\n') + (n.warnings.length > 8 ? '\n… and ' + (n.warnings.length - 8) + ' more' : '') : 'Everything in it was converted.';
          await U.infoDialog('Converted from n8n', n.imported.length + ' step(s) converted, ' + n.skipped.length + ' not imported.\n\n' + note + '\n\nCheck what it does before switching it on.');
          if (!c2.ir) { U.infoDialog('Could not convert', c2.diagnostics[0].line + ':' + c2.diagnostics[0].col + '  ' + c2.diagnostics[0].message); return; }
          irs = [c2.ir];
        } else if (o.format === 'flow-bundle' && Array.isArray(o.workflows)) irs = o.workflows; else irs = [o];
      } else {
        const r = F.compile(t);
        if (!r.ir) { U.infoDialog('Could not read this FlowScript', r.diagnostics[0].line + ':' + r.diagnostics[0].col + '  ' + r.diagnostics[0].message + (r.diagnostics[0].hint ? ' ' + r.diagnostics[0].hint : '')); return; }
        irs = [r.ir];
      }
    } catch (e) { U.infoDialog('Could not read this file', e.message); return; }
    if (!irs.length) { U.infoDialog('Nothing to import', 'No workflows were found.'); return; }
    for (const ir of irs) {
      const v = F.validate(ir);
      if (ir.irVersion !== F.IR_VERSION) { await U.infoDialog('Cannot import "' + ((ir.workflow && ir.workflow.name) || filename || 'workflow') + '"', 'It uses workflow format version ' + ir.irVersion + ', but this app understands ' + F.IR_VERSION + '. Export it again from the app that made it, or update Flow.'); continue; }
      const info = extractInfo(ir); const body = h('div');
      add(body, [h('p', null, 'Review before adding. It will be switched off until you turn it on.'),
        h('dl', { class: 'kv' }, h('dt', null, 'Name'), h('dd', null, ir.workflow.name), h('dt', null, 'Starts'), h('dd', null, F.triggerSummary(ir)), h('dt', null, 'Steps'), h('dd', null, String(ir.nodes.length)),
          h('dt', null, 'Permissions'), h('dd', null, v.permissions.length ? v.permissions.map((p) => p.replace('android.', '')).join(', ') : 'none'),
          h('dt', null, 'Contacts'), h('dd', null, info.hosts.length ? info.hosts.join(', ') : 'no web addresses'),
          h('dt', null, 'Can do'), h('dd', null, (F.safety.summarize(ir).can.join('; ')) || 'nothing sensitive'), h('dt', null, 'Warnings'), h('dd', null, F.safety.summarize(ir).flows.map((f) => f.text).join('. ') || 'none found'),
          h('dt', null, 'Secrets'), h('dd', null, info.secrets.length ? info.secrets.join(', ') + ' (names only; you must store the values)' : 'none')),
        !v.ok ? h('div', { class: 'banner err', style: { marginTop: '12px' } }, icon('alert', 18), h('div', null, v.errors.length + ' problem(s): ' + v.errors[0].message + ' It can be imported to inspect and fix, but not switched on until valid.')) : null]);
      const ok = await U.dialog((el, done) => { add(el, [h('h2', null, 'Import workflow?'), body, h('div', { class: 'actions' }, h('button', { class: 'btn', onclick: () => done(false) }, 'Skip'), h('button', { class: 'btn primary', onclick: () => done(true) }, 'Add'))]); });
      if (!ok) continue;
      const c = JSON.parse(JSON.stringify(ir));
      if (store.getWorkflow(c.workflow.id)) { c.workflow.id = 'wf_' + F.rid(8); c.workflow.name += ' (imported)'; }
      c.workflow.revision = c.workflow.revision || 1; c.ui = c.ui || {}; if (!c.ui.layout || Object.keys(c.ui.layout).length < c.nodes.length) c.ui.layout = F.autoLayout(c);
      store.saveWorkflow(c); store.commitRevision(c);
      toast('Imported "' + c.workflow.name + '".');
    }
    render();
  }
  function exportWorkflow(ir) {
    const json = F.canonicalJSON(ir, true); const fs = F.decompile(ir).source; const safe = ir.workflow.name.replace(/[^A-Za-z0-9 _-]/g, '').trim().replace(/\s+/g, '-') || 'workflow';
    const body = h('div', { class: 'list' });
    const item = (ic, t, d, fn) => body.appendChild(h('button', { class: 'item', onclick: async () => { const r = await fn(); if (r !== false) { sh.close(); } } }, icon(ic, 20), h('div', { class: 'grow' }, h('div', { class: 't' }, t), h('div', { class: 'd' }, d))));
    item('download', 'Save as file (.flow.json)', 'Complete workflow, can be imported on another phone', async () => { const ok = await U.download(safe + '.flow.json', 'application/json', json); if (ok) toast('Saved.'); return ok; });
    item('download', 'Save FlowScript (.flow)', 'Readable text version', async () => { const ok = await U.download(safe + '.flow', 'text/plain', fs); if (ok) toast('Saved.'); return ok; });
    item('copy', 'Copy FlowScript', 'To paste anywhere', async () => { toast((await U.copyText(fs)) ? 'FlowScript copied.' : 'Could not copy.'); });
    item('copy', 'Copy JSON', 'Workflow IR', async () => { toast((await U.copyText(json)) ? 'JSON copied.' : 'Could not copy.'); });
    body.appendChild(h('div', { class: 'd', style: { padding: '10px 14px', color: 'var(--muted)', fontSize: '12.5px' } }, 'Secret values are never exported, only their names.'));
    const sh = sheet({ title: 'Export "' + ir.workflow.name + '"', content: body });
  }
  U.exportWorkflow = exportWorkflow;

  /* ---------- runs ---------- */
  function renderRuns() {
    const idx = store.execIndex(); const page = h('div', { class: 'page' });
    add(pageEl, [h('div', { class: 'topbar' }, h('h1', null, 'Runs'), idx.length ? h('button', { class: 'btn small', onclick: async () => { if (await U.confirmDialog('Clear run history?', 'All ' + idx.length + ' records are deleted.', 'Clear', true)) { store.clearExecs(); render(); } } }, 'Clear') : null), page]);
    if (!idx.length) { add(page, [h('div', { class: 'empty' }, icon('history', 36), h('h2', null, 'No runs yet'), h('p', null, 'Every run, manual or automatic, is recorded here with each step, its result and the log.'))]); return; }
    const list = h('div', { class: 'list' });
    const q = h('input', { type: 'search', class: 'input', placeholder: 'Search runs: name, status, tag, error', value: U.runQuery || '', style: { width: '100%', margin: '0 0 10px' } });
    const draw = () => { clear(list); const w = (U.runQuery || '').toLowerCase().split(/\s+/).filter(Boolean);
      const hit = idx.filter((x) => { const hay = [x.workflowName, x.status, x.trigger, x.err, (x.tags || []).join(' ')].join(' ').toLowerCase(); return w.every((t) => hay.includes(t)); });
      if (!hit.length) list.appendChild(h('div', { class: 'sec-note' }, 'No runs match.'));
      hit.forEach(row1); };
    q.addEventListener('input', () => { U.runQuery = q.value; draw(); });
    page.appendChild(q);
    const row1 = (x) => list.appendChild(h('button', { class: 'item', onclick: () => openRun(x.id) },
      h('div', { class: 'grow' }, h('div', { class: 't' }, x.workflowName), h('div', { class: 'd' }, (x.trigger || 'manual') + ' · ' + U.fmtTime(x.startedAt || x.createdAt) + (x.endedAt && x.startedAt ? ' · ' + U.fmtDur(x.endedAt - x.startedAt) : '')), x.tags && x.tags.length ? h('div', { class: 'd' }, 'Tags: ' + x.tags.join(', ')) : null), U.statusPill(x.status)));
    draw(); page.appendChild(list);
  }
  function openRun(id) {
    const root = h('div', { class: 'screen', style: { zIndex: 20 } }); document.getElementById('app').appendChild(root);
    const popBack = U.pushBack(() => close());
    let timer = null;
    const unsub = store.on((ev, d) => { if (ev === 'execs' && d && d.id === id) draw(); });
    const onRes = () => draw(); document.addEventListener('flow:resume', onRes);
    function close() { document.removeEventListener('flow:resume', onRes); popBack(); unsub(); clearInterval(timer); root.remove(); }
    const expanded = new Set();
    function draw() {
      const e = store.getExec(id);
      const top = (root.querySelector('.page') || {}).scrollTop || 0; clear(root);
      if (!e) { add(root, [h('div', { class: 'topbar' }, h('button', { class: 'iconbtn', onclick: close }, icon('back')), h('h1', null, 'Run not found'))]); return; }
      const ir = store.getWorkflow(e.workflowId); const live = ['RUNNING', 'QUEUED', 'VALIDATING'].includes(e.status);
      const page = h('div', { class: 'page no-nav' });
      add(root, [h('div', { class: 'topbar' }, h('button', { class: 'iconbtn', 'aria-label': 'Back', onclick: close }, icon('back')), h('h1', { style: { fontSize: '19px' } }, e.workflowName), U.statusPill(e.status)), page]);
      const dur = (e.endedAt || Date.now()) - (e.startedAt || e.createdAt);
      add(page, [
        e.error ? h('div', { class: 'banner err' }, icon('alert', 20), h('div', null, h('div', { style: { fontWeight: 600 } }, e.error.message), e.error.hint ? h('div', { class: 'muted', style: { marginTop: '4px' } }, e.error.hint) : null, h('div', { class: 'muted mono', style: { fontSize: '12px', marginTop: '4px' } }, e.error.code),
          e.error.code === 'P001' && N.available ? ((N.permissions() || {}).notifications ? h('div', { style: { marginTop: '8px', color: 'var(--ok)', fontWeight: 600 } }, 'Notifications are allowed now. Run the workflow again.') : h('button', { class: 'btn small primary', style: { marginTop: '10px' }, onclick: async () => { await N.allowNotifications(); draw(); } }, 'Allow notifications')) : null)) : null,
        e.status === 'PAUSED' ? h('div', { class: 'banner', style: { display: 'block' } }, 'Paused. It continues by itself at ' + U.fmtTime((store.pauses().find((p) => p.execId === id) || {}).at) + ', even if Flow is closed.') : null,
        e.tags && e.tags.length ? h('div', { class: 'muted', style: { margin: '8px 0' } }, 'Tags: ' + e.tags.join(', ')) : null,
        h('dl', { class: 'kv' }, h('dt', null, 'Started'), h('dd', null, U.fmtTime(e.startedAt || e.createdAt)), h('dt', null, 'Duration'), h('dd', null, U.fmtDur(dur)), h('dt', null, 'Trigger'), h('dd', null, (e.trigger && e.trigger.type) + (e.trigger && e.trigger.test ? ' (test)' : '')), h('dt', null, 'Revision'), h('dd', null, String(e.revision)), h('dt', null, 'Ran on'), h('dd', null, 'this phone')),
        h('div', { class: 'row', style: { margin: '14px 0 0' } }, live ? h('button', { class: 'btn danger', onclick: () => F.engine.cancel(id) }, icon('stop', 18), 'Cancel run') : null,
          e.status === 'PAUSED' ? h('button', { class: 'btn danger', onclick: () => { F.engine.cancel(id); } }, icon('stop', 18), 'Cancel the pause') : null,
          ir ? h('button', { class: 'btn', onclick: () => U.openEditor(e.workflowId) }, icon('edit', 18), 'Open workflow') : null,
          ir && !live ? h('button', { class: 'btn', onclick: async () => { const c = store.commitRevision(ir); const ex = await F.engine.run(c, { trigger: { type: 'manual' } }); close(); openRun(ex.id); } }, icon('play', 18), 'Run again') : null),
        e.res && U.usageCard ? h('div', { class: 'section-label' }, 'Resources used') : null,
        e.res && U.usageCard ? U.usageCard(e) : null,
        h('div', { class: 'section-label' }, 'Steps'),
      ]);
      const tl = h('div', { class: 'tl' });
      const order = e.nodeOrder && e.nodeOrder.length ? e.nodeOrder : Object.keys(e.nodes || {});
      order.forEach((nid) => {
        const s = e.nodes[nid]; const n = ir && F.nodeById(ir, nid);
        const open = expanded.has(nid);
        const det = [];
        if (s.input) det.push('input: ' + s.input);
        if (s.output !== undefined) det.push('output: ' + s.output);
        if (s.error) det.push('error: ' + s.error.message + (s.error.hint ? '\n' + s.error.hint : '') + ' [' + s.error.code + ']');
        tl.appendChild(h('button', { class: 'tstep', onclick: () => { open ? expanded.delete(nid) : expanded.add(nid); draw(); }, 'aria-expanded': open ? 'true' : 'false' },
          h('div', { class: 'st ' + s.status }, icon(s.status === 'FAILED' ? 'x' : s.status === 'SUCCEEDED' ? 'check' : s.status === 'RUNNING' ? 'play' : 'clock', 18)),
          h('div', { class: 'grow' }, h('div', { style: { fontWeight: 600 } }, (n ? U.labelOf(n) : nid) + (s.count > 1 ? ' ×' + s.count : '')),
            h('div', { class: 'muted', style: { fontSize: '12.5px' } }, (n ? U.summaryOf(n) : '') + (s.endedAt && s.startedAt ? ' · ' + U.fmtDur(s.endedAt - s.startedAt) : '') + (s.attempts > 1 ? ' · ' + s.attempts + ' attempts' : '') + (s.handled ? ' · error handled' : '')),
            open && det.length ? h('div', { class: 'det' }, det.join('\n')) : null)));
      });
      if (!order.length) tl.appendChild(h('div', { class: 'muted' }, 'No step ran.'));
      page.appendChild(tl);
      page.appendChild(h('div', { class: 'section-label' }, 'Log'));
      const lb = h('div', { class: 'logbox' });
      (e.logs || []).forEach((l) => {
        const msg = String(l.msg == null ? '' : l.msg); const row = h('div', { class: 'l-' + l.level }, h('span', { class: 'tt' }, (l.t / 1000).toFixed(2) + 's'));
        if (msg.length <= 400) { row.appendChild(document.createTextNode(msg)); lb.appendChild(row); return; }
        /* long values (a list of every app, a big JSON reply) are folded: first lines now, everything on tap, or copied/saved neatly */
        let pretty = msg; try { pretty = JSON.stringify(JSON.parse(msg), null, 2); } catch (er) { /* not JSON */ }
        const head = pretty.split('\n').slice(0, 6).join('\n').slice(0, 400);
        const body = h('span', null, head + ' …'); let open = false;
        const tog = h('button', { class: 'btn small', onclick: () => { open = !open; body.textContent = open ? pretty : head + ' …'; tog.textContent = open ? 'Show less' : 'Show all (' + pretty.length.toLocaleString() + ' characters)'; } }, 'Show all (' + pretty.length.toLocaleString() + ' characters)');
        const cp = h('button', { class: 'btn small', onclick: async () => toast((await U.copyText(pretty)) ? 'Copied' : 'Could not copy.') }, 'Copy');
        row.appendChild(body); row.appendChild(h('div', { class: 'logact' }, tog, cp)); lb.appendChild(row);
      });
      page.appendChild(lb);
      page.scrollTop = top;
    }
    draw();
    timer = setInterval(() => { const e = store.getExec(id); if (e && ['RUNNING', 'QUEUED'].includes(e.status)) draw(); }, 1000);
  }
  U.openRun = openRun;

  /* ---------- settings ---------- */
  /* shared building blocks for every settings page */
  const SROW = (t, d, right, onclick, ic, done) => h(onclick ? 'button' : 'div', { class: 'item' + (ic ? ' srow' : '') + (done ? ' done' : ''), onclick },
    ic ? h('span', { class: 'navic' }, icon(ic, 18)) : null, h('div', { class: 'grow' }, h('div', { class: 't' }, t), d ? h('div', { class: 'd' }, d) : null), right || null);
  const SWITCH = (on, fn) => h('button', { class: 'switch', role: 'switch', 'aria-checked': on ? 'true' : 'false', onclick: (e) => { e.stopPropagation(); fn(!on); } });
  const HERO = (tone, ic, t, d, frac) => h('div', { class: 'hero ' + (tone || '') }, h('span', { class: 'hero-ic' }, icon(ic, 22)), h('div', { class: 'grow' }, h('div', { class: 'hero-t' }, t), d ? h('div', { class: 'hero-d' }, d) : null, frac !== undefined ? h('div', { class: 'meter' }, h('i', { style: { width: Math.round(frac * 100) + '%' } })) : null));
  const CODEBOX = (text) => h('div', { class: 'codebox mono' }, h('span', null, text), h('button', { class: 'iconbtn', 'aria-label': 'Copy', onclick: async () => toast((await U.copyText(text)) ? 'Copied' : 'Could not copy.') }, icon('copy', 16)));
  const ACCESS_IC = { listener: 'bell', sms: 'message', calls: 'phone', location: 'map', backgroundLocation: 'map', bluetooth: 'wifi', sendSms: 'send', readSms: 'message', contacts: 'user', calendar: 'calendar', phoneActions: 'phone', overlay: 'app', usage: 'clock', writeSettings: 'settings', dnd: 'volume', accessibility: 'touch', termux: 'terminal' };

  function renderSettings() {
    const s = store.settings(); const perm = N.permissions(); const info = N.info();
    const row = SROW;
    const sw = SWITCH;
    const note = (t) => h('div', { class: 'sec-note' }, t);
    const pageEl2 = h('div', { class: 'page' });
    const open = (k) => { settingsPage = k; render(); };

    const BATTERY_ASK = async () => { try { await N.waitForReturn(() => N.openBatterySettings(), () => (N.permissions() || {}).batteryUnrestricted, 120000); render(); } catch (e) { toast(e.message); } };
    const NETWORK_BLOCK = () => h('div', null, h('div', { class: 'list' }, row('Allow private addresses', 'HTTP steps may reach 192.168.x.x, 10.x.x.x and localhost.', sw(s.allowPrivateNetwork, async (v) => { if (v && !(await U.confirmDialog('Allow private addresses?', 'Any workflow you switch on will be able to call devices on your local network.', 'Allow'))) return; store.saveSettings({ allowPrivateNetwork: v }); render(); }), null, 'globe', s.allowPrivateNetwork)),
      note('Off by default, so an imported workflow cannot look around your home network. Computer, Ollama and Home Assistant steps are always allowed.'));
    const DATA_BLOCK = () => h('div', { class: 'list' },
      row('Back up all workflows', lastBackupText(), icon('chevron', 16), () => backupAll(), 'upload'),
      row('Restore or import', 'Pick a backup file, or paste FlowScript or JSON', icon('chevron', 16), () => openImport(), 'download'),
      row('Run history to keep', s.keepRuns + ' runs', h('div', { class: 'seg', style: { width: '170px' } }, ...[50, 100, 300].map((n) => h('button', { role: 'radio', 'aria-checked': s.keepRuns === n ? 'true' : 'false', onclick: (e) => { e.stopPropagation(); store.saveSettings({ keepRuns: n }); render(); } }, String(n)))), null, 'history'),
      row('Erase all data', 'Workflows, history and settings on this phone', icon('chevron', 16), async () => { if (await U.confirmDialog('Erase everything?', 'All workflows, run history and settings are deleted. Secrets stay until you delete them in Secrets. This cannot be undone.', 'Erase', true)) { store.wipeAll(); toast('Erased.'); F.triggers.sync(); render(); } }, 'trash'));

    /* ---- sub pages ---- */
    const PAGES = {
      background: { title: 'Background and battery', body: () => {
        const nOk = perm && perm.notifications, bOk = perm && perm.batteryUnrestricted;
        const good = s.keepAlive && nOk && bOk;
        return [
          N.available ? HERO(good ? 'ok' : 'warn', good ? 'shield' : 'alert', good ? 'Ready to run in the background' : 'Not fully set up', good ? 'Timers and triggers keep working while you use other apps.' : 'Fix the items marked below so triggers keep working.') : null,
          h('div', { class: 'section-label' }, 'Keep Flow alive'),
          h('div', { class: 'list' },
            row('Keep running in background', 'Permanent notification so Android keeps your triggers alive.', sw(s.keepAlive, (v) => { try { if (N.available) N.keepAlive(v); store.saveSettings({ keepAlive: v }); render(); } catch (e) { toast(e.message); } }), null, 'power', s.keepAlive),
            s.keepAlive && N.available ? row('Keep the CPU awake', 'Timers run with the screen off. Uses more battery.', sw(!!(perm && perm.wakeLock), (v) => { try { N.setWakeLock(v); render(); } catch (e) { toast(e.message); } }), null, 'battery', perm && perm.wakeLock) : null,
            N.available && perm ? row('Unrestricted battery use', bOk ? 'Android will not pause Flow to save power.' : 'Android may pause Flow when the screen is off.', bOk ? h('span', { class: 'pill ok' }, h('span', { class: 'dot' }), 'Allowed') : h('button', { class: 'btn small primary', onclick: BATTERY_ASK }, 'Allow'), null, 'gauge', bOk) : null,
            N.available ? row('Phone maker settings', 'Autostart and battery pages for Xiaomi, Oppo, Samsung and others.', icon('chevron', 16), () => open('autostart'), 'rocket') : null),
          N.available ? h('div', { class: 'section-label' }, 'When Flow is closed') : null,
          N.available ? h('div', { class: 'list' }, h('div', { class: 'item' }, h('div', { class: 'grow' },
            h('div', { class: 'seg', role: 'radiogroup' }, ...[['live', 'Live'], ['efficient', 'Efficient · beta']].map(([k, l]) => h('button', { role: 'radio', 'aria-checked': (s.runtimeMode || 'live') === k ? 'true' : 'false', onclick: () => { store.saveSettings({ runtimeMode: k }); F.runtime.replan(); render(); } }, l))),
            h('div', { class: 'd', style: { marginTop: '8px' } }, (s.runtimeMode || 'live') === 'live'
              ? 'Flow stays running with a notification. Everything works. Uses more battery.'
              : 'No permanent notification. Flow wakes for schedules, texts and notifications, then sleeps. Shake, location, screen and server triggers need Live.')))) : null,
          N.available ? runtimeDiag() : null,
          h('div', { class: 'section-label' }, 'Alerts'),
          h('div', { class: 'list' },
            row('Notifications', !perm ? 'Available in the Android app' : nOk ? 'Workflows can notify you.' : perm.notifChannelBlocked ? 'The “Workflow notifications” channel is switched off in Android.' : 'Off. Steps that notify will fail.',
              !perm ? null : nOk ? h('span', { class: 'pill ok' }, h('span', { class: 'dot' }), 'Allowed') : h('button', { class: 'btn small primary', onclick: async () => { const r = await N.allowNotifications(); toast(r.granted ? 'Notifications allowed' : 'Still off in Android'); render(); } }, 'Allow'), null, 'bell', nOk),
            row('Tell me when an automatic run fails', 'Posts a notification with the error.', sw(s.notifyOnFailure, (v) => { store.saveSettings({ notifyOnFailure: v }); render(); }), null, 'alert', s.notifyOnFailure)),
          note('If Android stops Flow, triggers wait until you open it again. Missed runs are not replayed.')]; } },
      access: { title: 'Permissions and access', body: () => { const ks = Object.keys(ACCESS); const n = ks.filter((k) => perm && ACCESS[k].done(perm)).length;
        return [HERO(n === ks.length ? 'ok' : '', 'lock', n + ' of ' + ks.length + ' allowed', 'Flow asks when you switch a workflow on. You can also allow things here ahead of time.', n / ks.length), connectionsBlock('access')]; } },
      connections: { title: 'Connections', body: () => [connectionsBlock('server')] },
      telemetry: { title: 'Live telemetry', body: () => [U.telemetryPage(render)] },
      autostart: { title: 'Phone maker settings', body: () => [autostartPage()] },
      shizuku: { title: 'Shizuku', body: () => [shizukuPage()] },
      computer: { title: 'Computer, server and Termux', body: () => [connectionsBlock('computer')] },
      mcp: { title: 'AI assistants', body: () => [mcpPage()] },
      secrets: { title: 'Secrets', body: () => [secretsBlock()] },
      tables: { title: 'Tables', body: () => {
        const names = F.store.tables(); const box = h('div'); const list = h('div', { class: 'list' });
        if (!names.length) list.appendChild(SROW('No tables yet', 'Workflows create them with the "Table: add row" step.', null, null, 'database'));
        names.forEach((nm) => { const rows = F.store.tableRows(nm); list.appendChild(SROW(nm, rows.length + ' row' + (rows.length === 1 ? '' : 's'), icon('chevron', 16), () => {
          const pre = h('textarea', { readonly: 'readonly', rows: 14, style: { width: '100%', fontFamily: 'monospace', fontSize: '11px' } }); pre.value = JSON.stringify(rows.slice(-50), null, 1) + (rows.length > 50 ? '\n… newest 50 of ' + rows.length : '');
          sheet({ title: nm, tall: true, content: h('div', null, pre), footer: [h('button', { class: 'btn danger', onclick: async () => { if (await U.confirmDialog('Delete table "' + nm + '"?', 'All ' + rows.length + ' rows are removed.', 'Delete', true)) { F.store.deleteTable(nm); location.reload(); } } }, 'Delete table')] }); }, 'database')); });
        box.appendChild(list); box.appendChild(h('div', { class: 'sec-note' }, 'Small lists of records kept on this phone and shared by all workflows. Up to 20 tables of 5,000 rows.')); return [box]; } },
      signin: { title: 'Sign-in connections', body: () => [signInBlock()] },
      models: { title: 'Local AI models', body: () => [localModelsBlock()] },
      network: { title: 'Network', body: () => [NETWORK_BLOCK()] },
      report: { title: 'Problem report', body: () => {
        const mk = () => F.diag.build();
        const prev = h('textarea', { readonly: 'readonly', rows: 10, style: { display: 'none', width: '100%', fontFamily: 'monospace', fontSize: '11px' } });
        return [HERO('', 'info', 'Problem report', 'One text with the state of Flow, the background wake-up log, recent runs and errors. Share it with whoever is helping you fix a problem. Secret-looking text is masked; no secret values or file contents are included.'),
          h('div', { class: 'list' },
            row('Share report', 'Pick WhatsApp, Drive, email or any app', icon('chevron', 16), async () => { try { const r = await N.device({ action: 'share.text', text: mk(), subject: 'Flow problem report' }); if (r && r.ok === false) toast(r.error || 'Could not share'); } catch (e) { toast('Could not share: ' + e.message); } }, 'send'),
            row('Save as a file', 'A .txt file you can save to Files or Drive, or send', icon('chevron', 16), async () => { try { const r = await N.device({ action: 'share.textfile', text: mk(), name: 'Flow-report.txt', subject: 'Flow problem report' }); if (r && r.ok === false) toast(r.error || 'Could not save'); } catch (e) { toast('Could not save: ' + e.message); } }, 'download'),
            row('Copy report', 'Then paste it into the chat', icon('chevron', 16), () => { try { N.clipboardSet(mk()); toast('Report copied'); } catch (e) { try { navigator.clipboard.writeText(mk()); toast('Report copied'); } catch (e2) { toast('Could not copy'); } } }, 'copy'),
            row('Preview', 'Look at what is included', icon('chevron', 16), () => { const t = mk(); prev.value = t.slice(0, 6000) + (t.length > 6000 ? '\n… (' + t.length + ' characters in total)' : ''); prev.style.display = 'block'; }, 'doc')),
          h('div', { style: { margin: '12px 0' } }, prev),
          note('Tip: do the thing that goes wrong first, then open this page right away, so the report contains it.')]; } },
      data: { title: 'Data and history', body: () => [DATA_BLOCK()] },
      howto: { title: 'How Flow works', body: () => [h('div', { class: 'howto' },
        ...[['A workflow', 'One trigger (what starts it) followed by steps (what it does), in order.'],
          ['Triggers', 'What starts a workflow: a time, a text, a notification, a button, a shake, the battery, a website changing. Without one it runs only when you tap Run.'],
          ['Steps', 'What it does: send a message, change a setting, call a web service. “Do at the same time” runs several steps together.'],
          ['Using results', 'A step can save its result under a name. Later steps use it as ${name} in text, or as name in a condition such as battery.level < 20.'],
          ['Only when', 'Add conditions to a trigger so it runs only at the right time, on a charger, with the screen off, and so on.'],
          ['Remembering', 'Workflows can keep a value between runs, and Tables hold lists of records.'],
          ['Waiting', 'A step can pause a workflow for minutes or days. It carries on by itself, even if Flow was closed.'],
          ['Trying a step', 'Open a step and tap “Try it now” to do just that step once.'],
          ['Running by itself', 'Switch a workflow on and Flow shows what it can do first. Triggers keep working in the background only if you allow it in Settings → Background and battery.'],
          ['Your data', 'Everything stays on this phone. Secrets are encrypted by Android and never shown to the workflow editor. Flow only goes online if a step you added does.']]
          .map(([t, d]) => h('div', { class: 'item' }, h('div', { class: 'grow' }, h('div', { class: 't' }, t), h('div', { class: 'd' }, d)))),
        h('div', { class: 'section-label' }, 'Words you may meet'),
        ...[['Branch', 'One path out of a step, such as “true” or “false”.'], ['Expression', 'A small calculation or condition, like light.value < 20.'], ['Intent', 'A message one Android app sends another. Advanced.'], ['Cron', 'A schedule written as five fields, such as 0 9 * * 1-5. Advanced.'], ['Webhook', 'A web address on this phone other devices can call to start a workflow. Advanced.']]
          .map(([t, d]) => h('div', { class: 'item' }, h('div', { class: 'grow' }, h('div', { class: 't' }, t), h('div', { class: 'd' }, d)))))] },
      about: { title: 'Help and about', body: () => [h('div', { class: 'list' },
        row('How Flow works', 'Triggers, steps and the words used', icon('chevron', 16), () => open('howto'), 'info'),
        row('Replay the tour', 'The guided walkthrough, step by step', icon('chevron', 16), () => { U.goHome(); setTimeout(() => F.tour.startTour(), 200); }, 'play'),
        row('Show the welcome slides', 'The introduction shown on first launch', icon('chevron', 16), () => F.tour.intro(), 'info'),
        row('FlowScript reference', 'Every statement and function', icon('chevron', 16), () => U.openReference(), 'code'),
        row('What Flow can do', 'Everything it supports, and its limits', icon('chevron', 16), () => openLimits(), 'info'),
        row('Version', info.sdk ? 'Android API ' + info.sdk : null, h('span', { class: 'muted mono' }, info.versionName || '1.0'), null, 'doc'))] },
    };

    if (settingsPage && PAGES[settingsPage]) {
      const pg = PAGES[settingsPage];
      add(pageEl, [h('div', { class: 'topbar' }, h('button', { class: 'iconbtn', 'aria-label': 'Back', onclick: () => { settingsPage = null; render(); } }, icon('back')), h('h1', { style: { fontSize: '21px' } }, pg.title)), pageEl2]);
      add(pageEl2, pg.body());
      return;
    }

    /* ---- home: a short list of places, with what each one currently says ---- */
    add(pageEl, [h('div', { class: 'topbar' }, h('h1', null, 'Settings')), pageEl2]);
    const problems = [];
    if (perm && !perm.notifications) problems.push(['Notifications are off', 'Steps that notify will fail.', 'background']);
    if (N.available && perm && !perm.batteryUnrestricted) problems.push(['Battery use is restricted', 'Android may pause Flow with the screen off.', 'background']);
    if (N.available && !s.keepAlive) problems.push(['Background running is off', 'Timers and triggers stop when you leave Flow.', 'background']);
    const allowed = Object.keys(ACCESS).filter((k) => perm && ACCESS[k].done(perm)).length, total = Object.keys(ACCESS).length;
    const nav = (ic, t, d, k) => h('button', { class: 'item navrow', onclick: () => open(k) }, h('span', { class: 'navic' }, icon(ic, 20)), h('div', { class: 'grow' }, h('div', { class: 't' }, t), h('div', { class: 'd' }, d)), icon('chevron', 18));
    const LA = F.localAI; const nModels = LA && LA.available() ? LA.list().length : 0;
    const nSecrets = N.secretList().length;
    add(pageEl2, [
      problems.length
        ? h('div', { class: 'attn' }, h('div', { class: 'attn-t' }, icon('info', 18), problems.length === 1 ? 'One thing needs your attention' : problems.length + ' things need your attention'),
            ...problems.slice(0, 3).map(([t, d, k]) => h('button', { class: 'attn-row', onclick: () => open(k) }, h('div', { class: 'grow' }, h('div', { class: 't' }, t), h('div', { class: 'd' }, d)), icon('chevron', 16))))
        : (N.available ? h('div', { class: 'attn ok' }, h('div', { class: 'attn-t' }, icon('shield', 18), 'Background running looks good')) : null),
      h('div', { class: 'section-label' }, 'Appearance'),
      h('div', { class: 'list' }, h('div', { class: 'item' }, h('div', { class: 'seg grow', role: 'radiogroup' }, ...[['auto', 'System'], ['dark', 'Dark'], ['light', 'Light']].map(([k, l]) => h('button', { role: 'radio', 'aria-checked': s.theme === k ? 'true' : 'false', onclick: () => { store.saveSettings({ theme: k }); U.applyTheme(); render(); } }, l))))),
      h('div', { class: 'section-label' }, 'Steps shown'),
      h('div', { class: 'list' }, row('Show advanced steps', 'Shell, screen control, webhooks, cron. For power users.', sw(!!s.showAdvanced, (v) => { store.saveSettings({ showAdvanced: v }); render(); }), null, 'settings', s.showAdvanced)),
      h('div', { class: 'section-label' }, 'This phone'),
      h('div', { class: 'list' },
        nav('clock', 'Background and battery', s.keepAlive ? 'Keeps running · ' + (perm && perm.batteryUnrestricted ? 'battery unrestricted' : 'battery may be limited') : 'Not kept running', 'background'),
        nav('pulse', 'Live telemetry', s.telemetryLive ? 'On · live CPU, memory, battery and per-run cost' : 'Off · see what Flow and each workflow use', 'telemetry'),
        N.available ? nav('terminal', 'Shizuku', 'Give Flow special permissions for good, without root', 'shizuku') : null,
        nav('lock', 'Permissions and access', N.available ? allowed + ' of ' + total + ' allowed' : 'Available in the Android app', 'access'),
        nav('link', 'Connections', (N.available && (N.webhookInfo() || {}).running) ? 'Built-in server is running' : 'Built-in server, token, Tasker', 'connections')),
      h('div', { class: 'section-label' }, 'Tools'),
      h('div', { class: 'list' },
        nav('code', 'Computer, server and Termux', 'Flow Agent and how to start it', 'computer'),
        nav('bot', 'AI assistants (MCP)', s.mcpEnabled ? 'On · ' + (F.mcp ? F.mcp.LEVEL_TEXT[F.mcp.policy().level] : '') + (F.mcp && F.mcp.pending().length ? ' · ' + F.mcp.pending().length + ' waiting for you' : '') : 'Let Claude, ChatGPT or Gemini build and run workflows', 'mcp'),
        nav('database', 'Tables', 'Records your workflows keep', 'tables'),
        nav('key', 'Sign-in connections', 'Google, Microsoft and other accounts', 'signin'),
        nav('key', 'Secrets', nSecrets ? nSecrets + ' stored' : 'Tokens and passwords, stored encrypted', 'secrets'),
        nav('database', 'Local AI models', nModels ? nModels + (nModels === 1 ? ' model' : ' models') : 'Run .gguf models on this phone', 'models'),
        nav('globe', 'Network', s.allowPrivateNetwork ? 'Private addresses allowed' : 'Private addresses blocked', 'network')),
      h('div', { class: 'section-label' }, 'More'),
      h('div', { class: 'list' },
        nav('alert', 'Problem report', 'Share a report when something goes wrong', 'report'),
        nav('download', 'Data and history', s.keepRuns + ' runs kept · back up, import, erase', 'data'),
        nav('info', 'Help and about', 'FlowScript reference · version ' + (info.versionName || '1.0'), 'about')),
      N.available ? h('button', { class: 'btn', style: { margin: '16px 0 0', width: '100%' }, onclick: () => N.quit() }, icon('power', 18), 'Quit Flow completely') : null]);

  }

  function runtimeDiag() {
    const info = N.runtimeInfo() || {}; const box = h('div');
    const fmt = (t) => new Date(t).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit' });
    box.appendChild(h('div', { class: 'section-label' }, 'Background wake-ups'));
    const list = h('div', { class: 'list' });
    list.appendChild(SROW('Exact alarms', info.exact ? 'Flow can wake at the exact minute.' : 'Android may delay wake-ups by several minutes. Allow “Alarms & reminders” for Flow.', info.exact ? h('span', { class: 'pill ok' }, icon('check', 14), 'On') : h('button', { class: 'btn small primary', onclick: () => N.exactAlarmSettings() }, 'Allow'), null, 'clock', info.exact));
    const next = (info.entries || []).slice().sort((a, b) => a.at - b.at)[0];
    list.appendChild(SROW('Next wake-up', next ? next.name + ' · ' + fmt(next.at) : 'Nothing is scheduled.', null, null, 'calendar'));
    list.appendChild(SROW('Test it', 'Sets an alarm for 60 seconds from now. Close Flow, lock the phone and check the log below.', h('button', { class: 'btn small', onclick: () => { N.runtimeTest(60); toast('Alarm set for 60 s. Close Flow and lock the phone.', { ms: 4500 }); } }, 'Start'), null, 'play'));
    box.appendChild(list);
    const log = info.log || [];
    box.appendChild(h('div', { class: 'section-label' }, 'Last wake-ups'));
    box.appendChild(log.length ? h('div', { class: 'list' }, ...log.slice(0, 8).map((l) => h('div', { class: 'item' }, h('div', { class: 'grow' }, h('div', { class: 't', style: { fontSize: '13.5px' } }, l.text), h('div', { class: 'd' }, fmt(l.t) + ' · ' + l.src))))) : h('div', { class: 'sec-note' }, 'No wake-ups yet.'));
    box.appendChild(h('div', { class: 'sec-note' }, 'Some phone makers stop background apps anyway. Use “Phone maker settings” above.'));
    return box;
  }

  /* ---------- phone-maker autostart / battery pages ---------- */
  function autostartPage() {
    const box = h('div'); const info = N.available ? (N.autostartInfo() || {}) : {};
    box.appendChild(HERO('', 'rocket', info.brand ? 'Your phone: ' + info.brand : 'Your phone', 'Some makers stop apps you have not opened for a while. Only their own switch fixes this, and you have to turn it on yourself.'));
    box.appendChild(h('div', { class: 'section-label' }, 'Open the right page'));
    box.appendChild(h('div', { class: 'list' },
      SROW('Autostart / app launch', info.hasAutostart ? 'Opens your phone’s own autostart page for Flow.' : 'No special page for this phone. Opens Flow’s app info instead.', icon('chevron', 16), async () => { const r = N.autostartOpen('autostart'); if (r && r.fallback) toast('Opened app info. Look for Battery or Autostart.', { ms: 5000 }); }, 'rocket'),
      SROW('Battery optimisation', 'Choose “Unrestricted” or “No restrictions” for Flow.', icon('chevron', 16), () => N.autostartOpen('battery'), 'battery')));
    box.appendChild(h('div', { class: 'section-label' }, 'What to switch on'));
    box.appendChild(h('div', { class: 'list' }, h('div', { class: 'steps' },
      h('div', null, h('span', null, 'Allow autostart (some makers call it “Auto-launch” or “Start in background”).')),
      h('div', null, h('span', null, 'Set battery use to Unrestricted. Not “Optimised”, not “Restricted”.')),
      h('div', null, h('span', null, 'In recent apps, lock Flow if your phone offers it, so “Clear all” does not close it.')))));
    box.appendChild(h('div', { class: 'sec-note' }, 'Flow cannot tell if these are on. After setting them, test with a workflow that runs in a minute or two.'));
    return box;
  }

  /* ---------- Shizuku: shell-level rights without root ---------- */
  const SHIZ_ITEMS = [
    ['background', 'Run in the background without limits', 'Battery exemption and background access. Helps when Android stops Flow with the screen off.'],
    ['alarms', 'Exact alarms', 'Lets timed workflows fire on the minute.'],
    ['restricted', 'Allow restricted settings', 'Android 13+ blocks Accessibility and Notification access for apps installed from a file. This lifts that.'],
    ['accessibility', 'Switch on Screen control', 'Turns on Flow’s Accessibility service for you (taps, typing, reading the screen).'],
    ['listener', 'Switch on Notification access', 'Lets workflows start from other apps’ notifications.'],
    ['overlay', 'Display over other apps', 'Needed for opening apps from the background and for camera or microphone with the screen off.'],
    ['camera', 'Camera and microphone', 'Allows both, including use while Flow is in the background.'],
    ['runtime', 'Texts, contacts, calendar, phone, location', 'Grants these permissions without separate prompts.'],
    ['secure', 'Change secure settings', 'Lets workflows change protected system settings (WRITE_SECURE_SETTINGS).'],
    ['writesettings', 'Modify system settings', 'Brightness and similar.'],
    ['dnd', 'Do Not Disturb access', ''],
    ['usage', 'Usage access', 'Lets Flow see which app is in front.'],
    ['logs', 'Read system logs', ''],
  ];
  function shizukuPage() {
    const box = h('div'); let st = null, busy = false, results = {};
    const paint = () => {
      clear(box); const state = st ? st.state : 'loading';
      const tone = state === 'ready' ? 'ok' : state === 'none' || state === 'stopped' || state === 'denied' ? 'warn' : '';
      const T = { loading: ['Checking…', ''], none: ['Shizuku is not installed', 'Shizuku is a free app that gives other apps extra rights. Install it from Google Play or shizuku.rikka.app, start it, then come back.'],
        stopped: ['Shizuku is installed but not running', 'Open Shizuku and start it (Android 11 and newer: “Wireless debugging”, no computer needed). Start it again after each restart.'],
        needs: ['Allow Flow in Shizuku', 'Shizuku is running. Tap Allow, then choose “Allow all the time” in the Shizuku prompt.'],
        denied: ['Shizuku said no', 'Open Shizuku → Authorized apps and switch Flow on, or tap Allow to ask again.'],
        ready: ['Shizuku is ready', 'Flow runs commands as ' + ((st && st.who) || 'shell') + '. Pick what to grant below.'] }[state];
      box.appendChild(HERO(tone, state === 'ready' ? 'shield' : 'alert', T[0], T[1]));
      const acts = [];
      if (state === 'none' || state === 'stopped') acts.push(h('button', { class: 'btn primary', onclick: async () => { const r = await N.device({ action: 'app.open', package: 'moe.shizuku.privileged.api' }).catch((e) => ({ ok: false, error: e.message })); if (r && r.ok === false) toast('Shizuku is not installed on this phone.'); } }, 'Open Shizuku'));
      if (state === 'needs' || state === 'denied') acts.push(h('button', { class: 'btn primary', onclick: async () => { try { await N.device({ action: 'shizuku.request' }); toast('Answer the prompt in Shizuku'); } catch (e) { toast(e.message || 'Could not ask Shizuku'); } setTimeout(refresh, 1500); } }, 'Allow Flow'));
      acts.push(h('button', { class: 'btn', onclick: refresh }, 'Check again'));
      box.appendChild(h('div', { class: 'row', style: { margin: '0 0 12px' } }, ...acts));
      if (state === 'ready') {
        box.appendChild(h('div', { class: 'section-label' }, 'Give Flow these for good'));
        box.appendChild(h('div', { class: 'list' }, ...SHIZ_ITEMS.map(([id, t, d]) => { const r = results[id];
          return SROW(t, r ? (r.ok ? 'Done' : 'Android refused: ' + (r.note || 'not supported on this phone')) : d, r ? h('span', { class: 'pill ' + (r.ok ? 'ok' : 'warn') }, r.ok ? 'Done' : 'Failed') : h('button', { class: 'btn small', disabled: busy, onclick: () => grant([id]) }, 'Grant'), null, null, r && r.ok); })));
        box.appendChild(h('div', { class: 'row', style: { margin: '12px 0' } }, h('button', { class: 'btn primary', disabled: busy, onclick: () => grant(SHIZ_ITEMS.map((x) => x[0])) }, busy ? 'Working…' : 'Grant everything')));
        box.appendChild(h('div', { class: 'section-label' }, 'In workflows'));
        box.appendChild(h('div', { class: 'sec-note' }, '“Run shell command” can run as Shizuku. Steps that need root (mobile data, NFC, input taps) use Shizuku automatically when the phone has no root. “Grant a permission (Shizuku)” gives any app a permission or app-operation setting.'));
      }
      box.appendChild(h('div', { class: 'sec-note' }, 'Shizuku must be running. Grants stay until you uninstall Flow. Flow only runs the fixed commands listed here and what your own workflows say.'));
    };
    async function grant(ids) {
      busy = true; paint();
      try { const r = await N.device({ action: 'shizuku.setup', items: ids }); (r.results || []).forEach((x) => { results[x.id] = x; }); toast('Done. Some items may need Flow to be reopened.'); }
      catch (e) { toast(e.message || 'Shizuku could not do that'); }
      busy = false; paint(); try { render && 0; } catch (e) { /* ignore */ }
    }
    async function refresh() { try { st = await N.shizukuStatus(); } catch (e) { st = { state: 'none' }; } paint(); }
    paint(); refresh();
    return box;
  }

  /* ---------- connections: built-in server, other apps, your computer, Termux ---------- */
  function connectionsBlock(part) {
    const s = store.settings(); const wrap = h('div');
    const row = SROW, sw = SWITCH;
    const perm = N.permissions() || {};
    const info = N.available ? (N.webhookInfo() || {}) : {};
    const host = s.hookLan && info.lan ? info.lan : '127.0.0.1';
    const base = 'http://' + host + ':' + (s.hookPort || 8765);
    const mono = (t) => h('div', { class: 'mono', style: { fontSize: '12px', wordBreak: 'break-all', padding: '8px 12px', background: 'var(--surface2, var(--surface))', borderRadius: '8px', margin: '0 0 8px' } }, t);
    const copyBtn = (label, text) => h('button', { class: 'btn small', onclick: async () => toast((await U.copyText(text)) ? label + ' copied' : 'Could not copy.') }, icon('copy', 16), label);

    wrap.appendChild(h('div', { class: 'list' },
      row('Built-in server', !N.available ? 'Available in the Android app.' : info.running ? 'Running on ' + base : 'Starts while a Webhook workflow is on.', info.running ? h('span', { class: 'pill ok' }, h('span', { class: 'dot' }), 'Running') : null, null, 'globe', info.running),
      N.available ? row('Let other devices reach it', s.hookLan ? 'Same-Wi-Fi devices can call it. Wi-Fi traffic is not encrypted.' : 'Only apps on this phone (Termux, Tasker).', sw(!!s.hookLan, (v) => { store.saveSettings({ hookLan: v }); F.triggers.sync(); render(); }), null, 'wifi') : null,
      N.available ? row('Port', 'Change it if another app uses it.', h('input', { class: 'input', type: 'number', value: String(s.hookPort || 8765), style: { width: '92px' }, onchange: (e) => { const n = Math.round(Number(e.target.value)); if (n >= 1025 && n <= 65535) { store.saveSettings({ hookPort: n }); F.triggers.sync(); render(); } else { toast('Use a port from 1025 to 65535.'); e.target.value = String(s.hookPort || 8765); } } })) : null,
      F.triggers.hookError ? row('Server problem', F.triggers.hookError, null, null, 'alert') : null));
    if (N.available && info.token) {
      wrap.appendChild(h('div', { class: 'section-label' }, 'Your token'));
      wrap.appendChild(h('div', null,
        h('div', { class: 'sec-note', style: { margin: '0 4px 6px' } }, 'Anything that knows it can start your webhook workflows.'),
        mono(info.token),
        h('div', { class: 'row', style: { gap: '8px', flexWrap: 'wrap' } },
          copyBtn('Copy token', info.token),
          copyBtn('Copy curl example', 'curl -X POST ' + base + '/hook/NAME -H "Authorization: Bearer ' + info.token + '" -H "Content-Type: application/json" -d \'{"text":"hello"}\''),
          h('button', { class: 'btn small', onclick: async () => { if (await U.confirmDialog('Make a new token?', 'The old token stops working at once. Update anything that uses it.', 'New token')) { N.webhookNewToken(); F.triggers.sync(); render(); } } }, 'New token'))));
      wrap.appendChild(h('div', { class: 'section-label' }, 'From Tasker or adb'));
      wrap.appendChild(mono('am broadcast -a app.flow.TRIGGER -p app.flow --es token ' + info.token + ' --es name my-event --es text "hello"'));
      wrap.appendChild(h('div', { class: 'row', style: { gap: '8px', margin: '0 0 8px' } }, copyBtn('Copy command', 'am broadcast -a app.flow.TRIGGER -p app.flow --es token ' + info.token + ' --es name my-event --es text "hello"')));
    }
    const accessRow = (k) => { const a = ACCESS[k]; const ok = a.done(perm);
      return row(a.label, N.available ? (ok ? null : a.why.split('. ')[0] + '.') : 'Available in the Android app.', !N.available ? null : ok ? h('span', { class: 'pill ok' }, icon('check', 14), 'On') : h('button', { class: 'btn small', onclick: () => ensureAccess(k) }, 'Allow'), null, ACCESS_IC[k] || 'lock', ok); };
    wrap.appendChild(h('div', { 'data-part': 'access' }));
    
    const GROUPS = [['Start workflows from the phone', ['listener', 'sms', 'calls', 'location', 'backgroundLocation', 'bluetooth']], ['Let workflows act on the phone', ['sendSms', 'readSms', 'contacts', 'calendar', 'phoneActions', 'overlay', 'usage', 'writeSettings', 'dnd', 'accessibility']], ['Other apps', ['termux']]];
    const seen = new Set();
    GROUPS.forEach(([label, keys]) => { const ks = keys.filter((k) => ACCESS[k]); ks.forEach((k) => seen.add(k)); if (!ks.length) return; wrap.appendChild(h('div', { class: 'section-label' }, label)); wrap.appendChild(h('div', { class: 'list' }, ...ks.map(accessRow))); });
    const rest = Object.keys(ACCESS).filter((k) => !seen.has(k)); if (rest.length) { wrap.appendChild(h('div', { class: 'section-label', style: { marginTop: '14px' } }, 'More')); wrap.appendChild(h('div', { class: 'list' }, ...rest.map(accessRow))); }
    wrap.appendChild(h('div', { 'data-part': 'computer' }));
    
    wrap.appendChild(HERO('', 'terminal', 'Flow Agent', 'A small Python file, no packages needed. It lets workflows run commands and call MCP tools on your computer, a Raspberry Pi, a server or Termux.'));
    wrap.appendChild(h('button', { class: 'btn primary', style: { width: '100%', margin: '6px 0 0' }, onclick: saveAgent }, icon('download', 18), 'Save file'));
    wrap.appendChild(h('div', { class: 'section-label' }, 'How to use it'));
    wrap.appendChild(h('div', { class: 'list' }, h('div', { class: 'steps' },
      h('div', null, h('span', null, 'Copy the file to the computer or into Termux.')),
      h('div', null, h('span', null, 'Run it. It prints an address and a token.', CODEBOX('python3 flow-agent.py'))),
      h('div', null, h('span', null, 'Store the token in Secrets, then use “Run on my computer” or “Call MCP tool” in a workflow.')))));
    wrap.appendChild(h('div', { class: 'sec-note' }, 'Computer, Ollama and Home Assistant steps may reach private addresses like 192.168.1.20. Other web steps follow the setting above.'));
    const out = h('div'); let cur = 'server';
    for (const c of Array.from(wrap.children)) { if (c.getAttribute && c.getAttribute('data-part')) { cur = c.getAttribute('data-part'); continue; } if (cur === part && !(c.dataset && c.dataset.drop)) out.appendChild(c); }
    return out;
  }

  /* ---------- AI assistants: Flow as an MCP server ---------- */
  function mcpPage() {
    const box = h('div'); const M = F.mcp;
    const paint = () => {
      clear(box); const s = store.settings(); const p = M.policy(); const info = N.available ? (N.webhookInfo() || {}) : {};
      const host = s.hookLan && info.lan ? info.lan : '127.0.0.1'; const base = 'http://' + host + ':' + (s.hookPort || 8765); const url = base + '/mcp'; const tok = info.mcpToken || '';
      const mono = (t) => h('div', { class: 'mono', style: { fontSize: '12px', wordBreak: 'break-all', padding: '8px 12px', background: 'var(--surface2, var(--surface))', borderRadius: '8px', margin: '0 0 8px' } }, t);
      const seg = (cur, opts, on) => h('div', { class: 'seg', role: 'radiogroup' }, ...opts.map(([k, l]) => h('button', { role: 'radio', 'aria-checked': cur === k ? 'true' : 'false', onclick: () => { on(k); F.triggers.sync(); paint(); } }, l)));
      const set = (o) => store.saveSettings(o);
      const pend = M.pending();
      box.appendChild(HERO(p.enabled ? 'ok' : '', 'bot', p.enabled ? 'AI assistants can connect' : 'AI assistants are off', 'An AI app (Claude, ChatGPT, Gemini, Cursor) can connect with a token and work with your workflows, within the limits you set below.'));
      box.appendChild(h('div', { class: 'list' }, SROW('Allow AI assistants', !N.available ? 'Needs the Android app. This page is a preview.' : p.enabled ? 'On. The built-in server answers at ' + url : 'Off. Nothing can connect.', SWITCH(!!s.mcpEnabled, (v) => { set({ mcpEnabled: v }); F.triggers.sync(); paint(); }), null, 'bot', !!s.mcpEnabled)));
      if (F.triggers.hookError) box.appendChild(h('div', { class: 'sec-note' }, 'Server problem: ' + F.triggers.hookError));
      if (pend.length) {
        box.appendChild(h('div', { class: 'section-label' }, 'Waiting for your answer'));
        box.appendChild(h('div', { class: 'list' }, ...pend.map((a) => h('div', { class: 'item', style: { flexDirection: 'column', alignItems: 'stretch', gap: '8px' } },
          h('div', null, h('div', { class: 't' }, 'Wants to ' + ({ run: 'run', enable: 'turn on', delete: 'delete' })[a.kind] + ' “' + a.name + '”'), h('div', { class: 'd' }, a.input ? 'With: ' + a.input : (a.kind === 'run' ? 'It can do what the workflow does: texts, camera, files and so on.' : a.kind === 'enable' ? 'It will then react to its trigger on its own.' : 'This cannot be undone.'))),
          h('div', { class: 'row', style: { gap: '8px', flexWrap: 'wrap' } },
            h('button', { class: 'btn small primary', onclick: () => { M.approve(a.id, 'once'); toast(a.kind === 'run' ? 'Allowed once' : 'Done'); paint(); } }, a.kind === 'run' ? 'Allow once' : 'Approve'),
            a.kind === 'run' ? h('button', { class: 'btn small', onclick: () => { M.approve(a.id, '15min'); toast('Allowed for 15 minutes'); paint(); } }, 'Allow for 15 min') : null,
            h('button', { class: 'btn small', onclick: () => { M.deny(a.id); paint(); } }, 'Deny'))))));
      }
      box.appendChild(h('div', { class: 'section-label' }, 'What they may do'));
      box.appendChild(h('div', { class: 'list' }, h('div', { class: 'item' }, h('div', { class: 'grow' },
        seg(p.level, [['read', 'Look only'], ['build', 'Build drafts'], ['run', 'Build and run']], (k) => set({ mcpLevel: k })),
        h('div', { class: 'd', style: { marginTop: '8px' } }, { read: 'They can list workflows, runs and steps, and check FlowScript. They cannot change anything.', build: 'They can also write workflows. New workflows are saved switched off, for you to review. They cannot run anything.', run: 'They can also run workflows, subject to the setting below.' }[p.level])))));
      if (rankOK(p.level, 'run')) {
        box.appendChild(h('div', { class: 'section-label' }, 'Running a workflow'));
        box.appendChild(h('div', { class: 'list' }, h('div', { class: 'item' }, h('div', { class: 'grow' },
          seg(p.run, [['ask', 'Ask me each time'], ['marked', 'Only ones I mark'], ['any', 'Any']], (k) => set({ mcpRun: k })),
          h('div', { class: 'd', style: { marginTop: '8px' } }, { ask: 'Every run needs your OK on this phone. Safest.', marked: 'Workflows with “AI may run” on run straight away. Anything else asks you.', any: 'They may run any workflow, including ones that send texts or take photos.' }[p.run])))));
      }
      box.appendChild(h('div', { class: 'section-label' }, 'Turning workflows on'));
      box.appendChild(h('div', { class: 'list' }, SROW('Let them switch workflows on', p.enable === 'allow' ? 'They can start a workflow that reacts on its own (schedules, messages). Not recommended.' : 'Off. They must ask you first.', SWITCH(p.enable === 'allow', (v) => { set({ mcpEnable: v ? 'allow' : 'ask' }); paint(); }), null, 'shield', p.enable === 'allow')));
      if (p.run === 'marked' && rankOK(p.level, 'run')) {
        const idx = store.index(); box.appendChild(h('div', { class: 'section-label' }, 'AI may run'));
        box.appendChild(idx.length ? h('div', { class: 'list' }, ...idx.map((x) => SROW(x.name, M.TOOLS && store.isEnabled(x.id) ? 'On' : 'Off', SWITCH(!!M.marked()[x.id], (v) => { M.setMarked(x.id, v); paint(); }), null, 'play', !!M.marked()[x.id]))) : h('div', { class: 'sec-note' }, 'No workflows yet.'));
      }
      box.appendChild(h('div', { class: 'section-label' }, 'Connect'));
      if (N.available && tok) {
        box.appendChild(h('div', { class: 'sec-note', style: { margin: '0 4px 6px' } }, 'Address'));
        box.appendChild(mono(url));
        box.appendChild(h('div', { class: 'sec-note', style: { margin: '0 4px 6px' } }, 'Token. Anyone who has it can use the access you allowed above. It is separate from your webhook token.'));
        box.appendChild(mono(tok));
        box.appendChild(h('div', { class: 'row', style: { gap: '8px', flexWrap: 'wrap', margin: '0 0 8px' } },
          h('button', { class: 'btn small', onclick: async () => toast((await U.copyText(url)) ? 'Address copied' : 'Could not copy.') }, icon('copy', 16), 'Copy address'),
          h('button', { class: 'btn small', onclick: async () => toast((await U.copyText(tok)) ? 'Token copied' : 'Could not copy.') }, icon('copy', 16), 'Copy token'),
          h('button', { class: 'btn small', onclick: async () => { if (await U.confirmDialog('Make a new token?', 'Every AI app that uses the old token stops working until you update it.', 'New token')) { N.mcpNewToken(); paint(); } } }, 'New token')));
        const rec = (title, d, text) => h('div', { class: 'item', style: { flexDirection: 'column', alignItems: 'stretch', gap: '6px' } }, h('div', { class: 't' }, title), h('div', { class: 'd' }, d), CODEBOX(text));
        const hdr = 'Authorization: Bearer ' + tok;
        box.appendChild(h('div', { class: 'section-label' }, 'Set up your AI app'));
        box.appendChild(h('div', { class: 'sec-note' }, 'The phone’s own address (127.0.0.1) only works on the phone. From a computer, either plug in USB and run “adb forward tcp:' + (s.hookPort || 8765) + ' tcp:' + (s.hookPort || 8765) + '” (then use 127.0.0.1 on the computer), or turn on “Let other devices reach it” under Connections and use the phone’s Wi-Fi address.'));
        box.appendChild(h('div', { class: 'list' },
          rec('Claude Code', 'Run on your computer.', 'claude mcp add --transport http flow ' + url + ' --header "' + hdr + '"'),
          rec('Gemini CLI', 'Add to ~/.gemini/settings.json.', JSON.stringify({ mcpServers: { flow: { httpUrl: url, headers: { Authorization: 'Bearer ' + tok } } } }, null, 1)),
          rec('Claude Desktop, Cursor, Windsurf and other stdio apps', 'Save the bridge file below on your computer, then add this to the app’s MCP config.', JSON.stringify({ mcpServers: { flow: { command: 'python3', args: ['/path/to/flow-mcp-bridge.py'], env: { FLOW_URL: url, FLOW_TOKEN: tok } } } }, null, 1)),
          rec('ChatGPT and claude.ai (web)', 'These reach Flow from the internet, so the phone must be exposed at an https address (for example with a Cloudflare or ngrok tunnel to port ' + (s.hookPort || 8765) + '). Then add a custom connector with this address. Only do this if you understand that anyone with the link can use the access you allowed.', 'https://YOUR-TUNNEL-ADDRESS/mcp?token=' + tok)));
        box.appendChild(h('button', { class: 'btn', style: { width: '100%', margin: '10px 0 0' }, onclick: saveBridge }, icon('download', 18), 'Save bridge file (flow-mcp-bridge.py)'));
      } else box.appendChild(h('div', { class: 'sec-note' }, N.available ? 'Turn the switch on to get your address and token.' : 'The address and token appear in the Android app.'));
      box.appendChild(h('div', { class: 'section-label' }, 'Good to know'));
      box.appendChild(h('div', { class: 'sec-note' }, 'The server runs only while Flow is open or kept running. The AI sees secret names, never their values.'));
      const log = M.log().slice(0, 12);
      box.appendChild(h('div', { class: 'section-label' }, 'Recent activity'));
      box.appendChild(log.length ? h('div', { class: 'list' }, ...log.map((l) => SROW(l.tool.replace('flow_', '').replace(/_/g, ' '), (l.summary || '') + ' · ' + new Date(l.t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }), h('span', { class: 'pill ' + (l.ok ? 'ok' : 'warn') }, l.ok ? 'OK' : 'No'), null, 'pulse', false))) : h('div', { class: 'sec-note' }, 'Nothing yet.'));
      if (log.length) box.appendChild(h('button', { class: 'btn small', style: { margin: '8px 0 0' }, onclick: () => { M.clearLog(); paint(); } }, 'Clear activity'));
    };
    const rankOK = (l, need) => ['read', 'build', 'run'].indexOf(l) >= ['read', 'build', 'run'].indexOf(need);
    paint();
    const t = setInterval(() => { if (!box.isConnected) { clearInterval(t); return; } const a = document.activeElement; if (a && a.tagName === 'INPUT') return; paint(); }, 2500);
    return box;
  }
  async function saveBridge() {
    let text = null;
    try { text = await new Promise((res, rej) => { const x = new XMLHttpRequest(); x.open('GET', 'flow-mcp-bridge.py'); x.onload = () => res(x.responseText); x.onerror = () => rej(new Error('read failed')); x.send(); }); } catch (e) { text = null; }
    if (!text || text.length < 300) { toast('Could not read the bridge file from the app.'); return; }
    const ok = await U.download('flow-mcp-bridge.py', 'text/x-python', text);
    toast(ok === false ? 'Could not save the file.' : 'flow-mcp-bridge.py saved. Copy it to your computer.', { ms: 6000 });
  }
  async function saveAgent() {
    let text = null;
    try { text = await new Promise((res, rej) => { const x = new XMLHttpRequest(); x.open('GET', 'flow-agent.py'); x.onload = () => res(x.responseText); x.onerror = () => rej(new Error('read failed')); x.send(); }); } catch (e) { text = null; }
    if (!text || text.length < 500) { toast('Could not read the agent file from the app.'); return; }
    const ok = await U.download('flow-agent.py', 'text/x-python', text);
    toast(ok === false ? 'Could not save the file.' : 'flow-agent.py saved. Copy it to your computer and run: python3 flow-agent.py', { ms: 6000 });
  }
  function secretsBlock() {
    const box = h('div'); const row = SROW;
    const draw = () => {
      clear(box); const names = N.secretList();
      const list = h('div', { class: 'list' });
      if (!N.available) list.appendChild(row('Secrets', 'Stored in the Android Keystore, so only available in the Android app.', null, null, 'lock'));
      names.forEach((nm) => list.appendChild(h('div', { class: 'item srow' }, h('span', { class: 'navic' }, icon('key', 18)), h('div', { class: 'grow mono' }, nm), h('button', { class: 'iconbtn', 'aria-label': 'Delete ' + nm, onclick: async () => { if (await U.confirmDialog('Delete secret "' + nm + '"?', 'Workflows using secret("' + nm + '") will fail until you add it again.', 'Delete', true)) { N.secretDelete(nm); draw(); } } }, icon('trash', 18)))));
      if (N.available) list.appendChild(row('Add a secret', null, icon('chevron', 16), () => addSecret(draw), 'plus'));
      box.appendChild(list);
      box.appendChild(h('div', { class: 'sec-note' }, 'Encrypted by Android. Never shown again, exported or logged. Use one in a step with secret("name").'));
    };
    draw(); return box;
  }
  /* ---------- local models (your own .gguf files, run on this phone) ---------- */
  const fmtSize = (b) => (b >= 1e9 ? (b / 1e9).toFixed(2) + ' GB' : b >= 1e6 ? Math.round(b / 1e6) + ' MB' : Math.max(1, Math.round(b / 1e3)) + ' KB');
  function localModelsBlock() {
    const box = h('div'); const LA = F.localAI; const row = SROW;
    const draw = () => {
      clear(box);
      if (!LA || !LA.available()) { box.appendChild(h('div', { class: 'list' }, row('Not supported', 'This device cannot run local models (needs WebAssembly and workers).', null, null, 'alert'))); return; }
      const list = h('div', { class: 'list' }); const all = LA.list();
      all.forEach((m) => {
        const sub = [m.label, m.quant, fmtSize(m.size)].filter(Boolean).join(' · ') + (m.adapter ? ' · linked to ' + m.adapter : '');
        const acts = h('div', { style: { display: 'flex', gap: '2px' } });
        if (m.kind === 'text') acts.appendChild(h('button', { class: 'iconbtn', 'aria-label': 'Try ' + m.name, onclick: () => tryModel(m) }, icon('play', 18)));
        acts.appendChild(h('button', { class: 'iconbtn', 'aria-label': 'Delete ' + m.name, onclick: async () => { if (await U.confirmDialog('Delete "' + m.name + '"?', 'The copy of the file kept inside Flow is removed. Your original file is not touched.', 'Delete', true)) { await LA.remove(m.name); toast('Deleted.'); draw(); } } }, icon('trash', 18)));
        list.appendChild(h('div', { class: 'item srow' }, h('span', { class: 'navic' }, icon('chip', 18)), h('div', { class: 'grow' }, h('div', { class: 't mono' }, m.name), h('div', { class: 'd muted', style: { fontSize: '12.5px' } }, sub)), acts));
      });
      list.appendChild(row('Import a model file', '.gguf files only', icon('chevron', 16), () => pickModel(draw), 'plus'));
      box.appendChild(list);
      box.appendChild(h('div', { class: 'sec-note' }, 'Runs on this phone, no internet needed. Only chat models work. Keep files under about 1.5 GB. Expect a few words per second.'));
    };
    draw(); return box;
  }
  function pickModel(done) {
    const inp = h('input', { type: 'file', style: { display: 'none' } }); document.body.appendChild(inp);
    inp.addEventListener('change', async () => {
      const f = inp.files && inp.files[0]; inp.remove(); if (!f) return;
      const busy = sheet({ title: 'Reading the file', content: h('div', { class: 'doc' }, h('p', null, 'Looking inside ' + f.name + ' to see what kind of model it is.')) });
      const info = await F.localAI.inspect(f); busy.close();
      confirmImport(f, info, done);
    });
    inp.click();
  }
  function confirmImport(f, info, done) {
    const body = h('div', null, h('div', { class: 'item', style: { marginBottom: '12px' } }, icon(info.supported ? 'check' : 'alert', 18), h('div', { class: 'grow' }, h('div', { class: 't' }, info.label), h('div', { class: 'd muted', style: { fontSize: '12.5px' } }, [info.arch, info.quant, fmtSize(f.size)].filter(Boolean).join(' · ')))), h('p', { class: 'muted' }, info.note));
    if (!info.supported) { sheet({ title: 'Cannot use this file', content: body }); return; }
    const nm = h('input', { class: 'input code', value: (info.name || f.name).replace(/\.gguf$/i, '').replace(/[^A-Za-z0-9_.-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40), autocapitalize: 'off', autocomplete: 'off', spellcheck: 'false', 'aria-label': 'Model name' });
    body.appendChild(h('div', { class: 'field' }, h('label', null, 'Name used in workflows'), nm));
    const status = h('div', { class: 'help' });
    body.appendChild(status);
    let linkTo = null;
    if (info.kind === 'adapter') {
      const texts = F.localAI.list().filter((m) => m.kind === 'text');
      if (texts.length) { body.appendChild(h('div', { class: 'help' }, 'Link it to the text model it belongs to:')); const chips = h('div', { class: 'chips' });
        texts.forEach((m) => chips.appendChild(h('button', { class: 'chip', 'aria-pressed': 'false', onclick: (e) => { linkTo = m.name; [...chips.children].forEach((c) => c.setAttribute('aria-pressed', c === e.currentTarget ? 'true' : 'false')); } }, m.name))); body.appendChild(chips); }
      else body.appendChild(h('div', { class: 'help' }, 'Import the text model first, then import this adapter and link it.'));
    }
    const go = h('button', { class: 'btn primary', onclick: async () => {
      go.disabled = true; status.textContent = 'Copying into Flow… large files take a minute.';
      try { const rec = await F.localAI.importFile(f, nm.value); if (linkTo) F.localAI.link(linkTo, rec.name); sh.close(); toast('Imported ' + rec.name); done && done(); }
      catch (e) { go.disabled = false; status.textContent = e.message; status.style.color = 'var(--err)'; }
    } }, 'Import');
    const sh = sheet({ title: 'Import model', content: body, footer: [go] });
  }
  function tryModel(m) {
    const prompt = h('textarea', { class: 'textarea', rows: '3', placeholder: 'Say hello in five words.' }); prompt.value = 'Say hello in five words.';
    const out = h('div', { class: 'mono', style: { whiteSpace: 'pre-wrap', margin: '12px 0', fontSize: '13px' } });
    const go = h('button', { class: 'btn primary', onclick: async () => {
      go.disabled = true; out.textContent = 'Loading the model and thinking… the first run in a session is the slowest.'; out.style.color = '';
      try { const r = await F.localAI.run({ model: m.name, prompt: prompt.value, maxTokens: 64, timeout: 300 }); out.textContent = (r.text || '(empty reply)') + '\n\n' + r.tokens + ' tokens in ' + r.seconds + ' s'; }
      catch (e) { out.textContent = e.message + (e.hint ? '\n' + e.hint : ''); out.style.color = 'var(--err)'; }
      go.disabled = false; } }, 'Run');
    sheet({ title: 'Try ' + m.name, content: h('div', null, h('div', { class: 'field' }, h('label', null, 'Prompt'), prompt), out), footer: [go] });
  }
  function addSecret(done) {
    const name = h('input', { class: 'input code', placeholder: 'api_token', autocapitalize: 'off', autocomplete: 'off', spellcheck: 'false', 'aria-label': 'Secret name' });
    const val = h('input', { class: 'input code', type: 'password', placeholder: 'Value', autocomplete: 'off', 'aria-label': 'Secret value' });
    const err = h('div', { class: 'error', style: { display: 'none' } });
    const sh = sheet({ title: 'Add a secret', content: h('div', null, h('div', { class: 'field' }, h('label', null, 'Name'), name, h('div', { class: 'help' }, 'Letters, digits, _ . - only. Use it as secret("name").')), h('div', { class: 'field' }, h('label', null, 'Value'), val), err),
      footer: [h('button', { class: 'btn primary', onclick: () => { try { if (!/^[A-Za-z0-9_.-]{1,64}$/.test(name.value)) throw new Error('Use letters, digits, _ . - (max 64) for the name.'); if (!val.value) throw new Error('Enter a value.'); N.secretSet(name.value, val.value); sh.close(); done(); toast('Secret saved.'); } catch (e) { err.textContent = e.message; err.style.display = ''; } } }, 'Save')] });
  }
  F.addSecret = addSecret;

  /* ---------- sign-in connections (OAuth2) ---------- */
  const SIGNIN = {
    google: { label: 'Google', authUrl: 'https://accounts.google.com/o/oauth2/v2/auth', tokenUrl: 'https://oauth2.googleapis.com/token', extra: 'access_type=offline&prompt=consent', host: '127.0.0.1',
      scopes: [['Gmail (read, send, organise)', 'https://www.googleapis.com/auth/gmail.modify'], ['Google Drive', 'https://www.googleapis.com/auth/drive'], ['Google Calendar', 'https://www.googleapis.com/auth/calendar'], ['Google Sheets', 'https://www.googleapis.com/auth/spreadsheets'], ['Google Docs', 'https://www.googleapis.com/auth/documents'], ['Contacts', 'https://www.googleapis.com/auth/contacts']],
      help: 'In Google Cloud Console: create a project, turn on the APIs you need, set up the consent screen (publish it to "In production", otherwise sign-in expires after 7 days), then create an OAuth client of type "Desktop app". Paste its client ID (and secret) here.' },
    microsoft: { label: 'Microsoft', authUrl: 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize', tokenUrl: 'https://login.microsoftonline.com/common/oauth2/v2.0/token', extra: '', host: 'localhost',
      scopes: [['Always needed (renewal)', 'offline_access'], ['Outlook mail', 'https://graph.microsoft.com/Mail.ReadWrite'], ['Send mail', 'https://graph.microsoft.com/Mail.Send'], ['Calendar', 'https://graph.microsoft.com/Calendars.ReadWrite'], ['OneDrive files', 'https://graph.microsoft.com/Files.ReadWrite'], ['Your profile', 'https://graph.microsoft.com/User.Read']],
      help: 'In Microsoft Entra (Azure) → App registrations: new registration, account type "any directory and personal accounts", platform "Mobile and desktop applications" with redirect http://localhost. Paste the Application (client) ID here. No secret is needed.' },
    custom: { label: 'Other service', authUrl: '', tokenUrl: '', extra: '', host: '127.0.0.1', scopes: [], help: 'Any OAuth2 service with a browser sign-in. It must allow a redirect to http://127.0.0.1 (loopback) and the PKCE method.' }
  };
  function addSignIn(done) {
    let kind = 'google'; const picked = new Set(['offline_access']);
    const mk = (ph, v, ex) => h('input', Object.assign({ class: 'input code', placeholder: ph, value: v || '', autocapitalize: 'off', autocomplete: 'off', spellcheck: 'false' }, ex || {}));
    const name = mk('google', 'google'), cid = mk('Client ID'), sec = mk('Client secret (only if the service gave you one)', '', { type: 'password' }), auth = mk('https://…/authorize'), tok = mk('https://…/token'), scopeBox = mk('space-separated scopes');
    const help = h('div', { class: 'help' }), chips = h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: '6px', margin: '6px 0' } }), custom = h('div'); const err = h('div', { class: 'error', style: { display: 'none' } });
    const status = h('div', { class: 'muted', style: { marginTop: '8px', whiteSpace: 'pre-wrap' } }); const paste = mk('Paste the address from the browser here'); const codeIn = mk('Paste only the sign-in code');
    const kinds = h('div', { style: { display: 'flex', gap: '6px', marginBottom: '8px' } });
    const draw = () => {
      const P = SIGNIN[kind]; clear(kinds); Object.keys(SIGNIN).forEach((k) => kinds.appendChild(h('button', { class: 'btn small' + (k === kind ? ' primary' : ''), onclick: () => { kind = k; picked.clear(); if (k === 'microsoft') picked.add('offline_access'); if (!name.value || ['google', 'microsoft', 'custom'].includes(name.value)) name.value = k; draw(); } }, P && SIGNIN[k].label)));
      help.textContent = P.help; clear(chips); P.scopes.forEach(([lab, sc]) => chips.appendChild(h('button', { class: 'btn small' + (picked.has(sc) ? ' primary' : ''), onclick: () => { picked.has(sc) ? picked.delete(sc) : picked.add(sc); draw(); } }, lab)));
      custom.style.display = kind === 'custom' ? 'block' : 'none'; chips.style.display = kind === 'custom' ? 'none' : 'flex';
    };
    const fail = (m) => { err.textContent = m; err.style.display = 'block'; };
    const start = async () => {
      err.style.display = 'none'; const P = SIGNIN[kind];
      const scope = kind === 'custom' ? scopeBox.value.trim() : [...picked].join(' ');
      if (!/^[A-Za-z0-9_.-]{1,64}$/.test(name.value)) return fail('The name may use letters, digits, _ . - only.'); if (!cid.value.trim()) return fail('Enter the client ID.'); if (!scope) return fail('Pick at least one thing to allow.');
      const r = await N.device({ action: 'oauth.start', name: name.value, authUrl: kind === 'custom' ? auth.value.trim() : P.authUrl, tokenUrl: kind === 'custom' ? tok.value.trim() : P.tokenUrl, clientId: cid.value.trim(), clientSecret: sec.value.trim(), scope, extra: P.extra, host: P.host });
      if (r && r.ok === false) return fail(r.error || 'Could not open the browser.');
      status.textContent = 'The browser opened. Sign in there, allow access, then come back to Flow. Waiting…';
      const t0 = Date.now(); const poll = async () => { const s = await N.device({ action: 'oauth.status', name: name.value }); if (s.ok) { status.textContent = 'Signed in. Use it in steps as oauth("' + name.value + '").'; toast('Signed in'); done && done(); return; } if (s.error && s.error !== 'waiting') { status.textContent = 'Failed: ' + s.error; return; } if (Date.now() - t0 < 300000 && document.body.contains(status)) setTimeout(poll, 1500); }; poll();
    };
    const finish = async () => { const r = await N.device({ action: 'oauth.complete', name: name.value, pasted: paste.value }); if (r && r.ok === false) return fail(r.error || 'Could not finish.'); status.textContent = 'Signed in.'; toast('Signed in'); done && done(); };
    const finishCode = async () => { const r = await N.device({ action: 'oauth.code', name: name.value, code: codeIn.value }); if (r && r.ok === false) return fail(r.error || 'Could not finish.'); status.textContent = 'Signed in.'; toast('Signed in'); done && done(); };
    const L = (t, el, hp) => h('div', { class: 'field' }, h('label', null, t), el, hp ? h('div', { class: 'help' }, hp) : null);
    draw();
    sheet({ title: 'Add a sign-in', tall: true, content: h('div', null, kinds, help, L('Name', name, 'Used in steps as oauth("name").'), L('Client ID', cid), L('Client secret', sec), custom, L('Allow', chips), err, status,
      L('If the browser cannot reach Flow', paste, 'After allowing access the browser may show an error page. Copy its address and paste it here, then press Finish. The address must be the one from this sign-in.'),
      h('details', { class: 'moredet' }, h('summary', null, 'Enter the code instead'), L('Sign-in code', codeIn, 'Only if the service shows you a code to copy, and no address. Press Sign in first, then paste the code here.'), h('button', { class: 'btn', onclick: finishCode }, 'Finish with code'))),
      footer: [h('button', { class: 'btn primary', onclick: start }, 'Sign in'), h('button', { class: 'btn', onclick: finish }, 'Finish')] });
    custom.appendChild(L('Sign-in address', auth)); custom.appendChild(L('Token address', tok)); custom.appendChild(L('Scopes', scopeBox)); draw();
  }
  function signInBlock() {
    const box = h('div');
    const draw = async () => {
      clear(box); const list = h('div', { class: 'list' });
      const r = N.available ? await N.device({ action: 'oauth.list' }) : { items: [] }; const items = (r && r.items) || [];
      items.forEach((c) => list.appendChild(h('div', { class: 'item srow' }, h('span', { class: 'navic' }, icon('key', 18)), h('div', { class: 'grow' }, h('div', { class: 'mono' }, c.name), h('div', { class: 'd' }, (c.canRenew ? 'Renews itself' : 'Cannot renew, sign in again when it stops') + ' · ' + String(c.scope || '').split(' ').map((x) => x.split('/').pop()).slice(0, 3).join(', '))),
        h('button', { class: 'iconbtn', 'aria-label': 'Remove ' + c.name, onclick: async () => { if (await U.confirmDialog('Remove "' + c.name + '"?', 'Workflows that use it will stop working until you sign in again.', 'Remove', true)) { await N.device({ action: 'oauth.delete', name: c.name }); draw(); } } }, icon('trash', 18)))));
      if (!N.available) list.appendChild(SROW('Sign-in connections', 'Only available in the Android app.', null, null, 'lock'));
      if (N.available) list.appendChild(SROW('Add a sign-in', 'Google, Microsoft or another service', icon('chevron', 16), () => addSignIn(draw), 'plus'));
      box.appendChild(list); box.appendChild(h('div', { class: 'sec-note' }, 'You sign in once in your browser. Flow keeps the tokens encrypted, renews them by itself, and never shows them to a workflow, a log or an AI assistant. In a step use oauth("name"), for example as the bearer token of an HTTP request.'));
    };
    draw(); return box;
  }
  function openLimits() {
    const ul = (items) => h('ul', { class: 'bul' }, ...items.map((t) => h('li', null, t)));
    const sec = (t, items) => [h('h3', null, t), ul(items)];
    sheet({ title: 'What Flow can do', tall: true, content: h('div', { class: 'doc' },
      ...sec('Start a workflow with', ['A schedule: every few minutes, daily at a time, or cron', 'A text message, call, or notification from any app', 'Phone events: charger, Wi-Fi, headphones, screen, airplane mode, phone restarted', 'Battery level, shaking the phone, arriving at or leaving a place', 'A home-screen button or widget', 'New email, Slack or Discord message, RSS item, website change, Telegram message', 'A web address on this phone (webhook), Tasker or adb, Android Share', 'Another workflow calling it, or another workflow failing']),
      ...sec('Only run when', ['Time of day, weekdays or weekends', 'Charging, battery level, Wi-Fi name', 'Screen on, off or unlocked; Do Not Disturb; headphones connected', 'A certain app is open; a saved value matches', 'You choose “all” or “any one” of them']),
      ...sec('Steps', ['Decide, repeat, handle errors, wait, or pause for hours or days and carry on', 'Work with lists, text, JSON, CSV, XML and Markdown', 'Remember values between runs; keep Tables of records', 'Web requests with retries and secrets; paste a curl command to fill one in', 'Send messages (Telegram, Slack, Discord, email and many more), or open WhatsApp, SMS and email ready to send', 'Google (Gmail, Sheets, Calendar, Drive), Microsoft, Notion, GitHub, Trello and many other services', 'AI: OpenAI-style services, Anthropic, Gemini, Ollama, or a model file on this phone', 'Phone controls: sound, flashlight, camera, files, apps, settings, calls']),
      ...sec('Accounts', ['Sign in to Google or Microsoft once in your browser. Flow renews the access itself and never shows it to a workflow', 'Secrets are encrypted by Android and shown only by name']),
      ...sec('Bring work in', ['Import a workflow from a file or from n8n (simple steps only)', 'Let an AI assistant build and run workflows through the AI assistants setting']),
      ...sec('When it works best', ['Keep Flow running in the background and set the battery to unrestricted', 'Some makers stop background apps anyway. See Background and battery', 'Missed runs are not replayed after Android stops Flow']),
      ...sec('Not included', ['Database servers (Postgres, MySQL, Redis) and MQTT', 'Receiving WhatsApp Business messages', 'Running in the cloud, accounts or sync between devices']),
      ...sec('Android limits', ['The clipboard can be read only while Flow is on screen', 'Opening links or showing a toast may be blocked in the background', 'Notifications, calls and texts each need your permission']))
    });
  }

  /* ---------- boot ---------- */
  function boot() {
    try { store.settings(); } catch (e) { /* ignore */ }
    U.applyTheme();
    const rec = F.engine.recoverInterrupted();
    if (F.runtime && F.runtime.headless) { F.runtime.bootHeadless(); return; } // started by Android for an alarm or event: no screen
    mount();
    F.triggers.sync();
    setTimeout(() => { try { F.tour && F.tour.firstRun(); } catch (e) { /* ignore */ } }, 300);
    store.on((ev) => { if (['workflows', 'execs', 'triggers'].includes(ev) && tab !== 'settings' && !document.querySelector('.screen[style*="z-index: 10"], .screen[style*="z-index: 20"]')) { clearTimeout(boot.t); boot.t = setTimeout(render, 150); } });
    if (rec) toast(rec + ' run(s) were interrupted when the app last closed and were marked as failed.', { ms: 5500 });
    const onBack = () => { if (N.permWaiter) N.permWaiter(); document.dispatchEvent(new Event('flow:resume')); F.triggers.sync(); };
    globalThis.__flowResume = onBack;
    document.addEventListener('visibilitychange', () => { if (!document.hidden) onBack(); });
    addEventListener('focus', onBack);
    document.addEventListener('flow:resume', () => { if (tab === 'settings') render(); });
    // backstop for the Android back button when no layer is open
    const prev = globalThis.__flowBack;
    globalThis.__flowBack = function () { if (prev()) return true; if (tab === 'settings' && settingsPage) { settingsPage = null; render(); return true; } if (tab !== 'workflows') { go('workflows'); return true; } return false; };
    matchMedia && matchMedia('(prefers-color-scheme: light)').addEventListener && matchMedia('(prefers-color-scheme: light)').addEventListener('change', () => U.applyTheme());
  }
  U.goHome = () => { settingsPage = null; go('workflows'); };
  U.boot = boot;
  if (typeof document !== 'undefined') document.addEventListener('DOMContentLoaded', boot);
})();
