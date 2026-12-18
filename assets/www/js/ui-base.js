/* UI foundation: DOM helper, icons, sheets, dialogs, toasts, back stack, theme. */
(function () {
  'use strict';
  const F = (globalThis.Flow = globalThis.Flow || {});
  const U = (F.ui = F.ui || {});

  /* h(): build DOM safely. Text is always set via textContent / text nodes, never innerHTML. */
  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    if (attrs) for (const k of Object.keys(attrs)) {
      const v = attrs[k];
      if (v === null || v === undefined || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
      else if (k === 'dataset') Object.assign(el.dataset, v);
      else if (v === true) el.setAttribute(k, '');
      else el.setAttribute(k, v);
    }
    add(el, kids);
    return el;
  }
  function add(el, kids) {
    for (const c of kids.flat(Infinity)) {
      if (c === null || c === undefined || c === false) continue;
      el.appendChild(c instanceof Node ? c : document.createTextNode(String(c)));
    }
  }
  const clear = (el) => { while (el.firstChild) el.removeChild(el.firstChild); return el; };

  /* Icons: fixed trusted SVG path data (24x24, stroke). */
  const P = {
    pulse: 'M3 12h4l2.5-7 4 14 2.5-7H21', rocket: 'M12 3c3 2 5 5 5 9l-2 4H9l-2-4c0-4 2-7 5-9zM9 16l-2 4 5-2 5 2-2-4M12 10v.01', gauge: 'M4 18a9 9 0 1 1 16 0M12 14l4-5',
    sun: 'M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4', volume: 'M4 9v6h4l5 4V5L8 9zM16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12', camera: 'M3 8h4l2-3h6l2 3h4v12H3zM12 17a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z', map: 'M12 21s7-6.2 7-11a7 7 0 1 0-14 0c0 4.8 7 11 7 11zM12 12a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z', user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0', power: 'M12 3v9M6.3 6.3a8 8 0 1 0 11.4 0', file: 'M6 3h8l4 4v14H6zM14 3v4h4', app: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z', touch: 'M9 11V5a2 2 0 0 1 4 0v6M13 10a2 2 0 0 1 4 0v3M9 11l-3-1a2 2 0 0 0-1 3l3 6h9l2-6v-3', mic: 'M12 15a3 3 0 0 0 3-3V6a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3zM6 11a6 6 0 0 0 12 0M12 17v4',
    mail: 'M3 6h18v12H3zM3 7l9 7 9-7', play: 'M7 4.5v15l12-7.5z', repeat: 'M17 2l4 4-4 4M3 11V9a3 3 0 0 1 3-3h15M7 22l-4-4 4-4M21 13v2a3 3 0 0 1-3 3H3', clock: 'M12 7v5l3 2M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z',
    battery: 'M3 8h15a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1zM22 11v2M6 11v2', wifi: 'M2 9a15 15 0 0 1 20 0M5 12.5a10 10 0 0 1 14 0M8.5 16a5 5 0 0 1 7 0M12 19.5h.01',
    branch: 'M6 3v12M18 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM18 9a9 9 0 0 1-9 9', loop: 'M21 12a9 9 0 1 1-3-6.7L21 8M21 3v5h-5',
    list: 'M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01', shield: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z', bell: 'M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.7 21a2 2 0 0 1-3.4 0',
    vibrate: 'M8 4h8a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1zM3 9v6M21 9v6', message: 'M21 12a8 8 0 0 1-11.6 7.1L3 21l1.9-6.4A8 8 0 1 1 21 12z',
    clipboard: 'M9 4h6v3H9zM8 5.5H6a1 1 0 0 0-1 1V20a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V6.5a1 1 0 0 0-1-1h-2', link: 'M10 14a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1M14 10a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1',
    globe: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18', variable: 'M8 4C5 4 5 8 5 12s0 8 3 8M16 4c3 0 3 4 3 8s0 8-3 8M9 9l6 6M15 9l-6 6',
    terminal: 'M4 17l6-5-6-5M12 19h8', bot: 'M5 9h14a1 1 0 0 1 1 1v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-8a1 1 0 0 1 1-1zM12 9V5M12 5h.01M9 14h.01M15 14h.01M2 13v3M22 13v3', hourglass: 'M6 3h12M6 21h12M7 3c0 5 5 6 5 9s-5 4-5 9M17 3c0 5-5 6-5 9s5 4 5 9', stop: 'M6 6h12v12H6z', alert: 'M12 9v4M12 17h.01M10.3 3.9L1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z',
    plus: 'M12 5v14M5 12h14', undo: 'M9 14L4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3', redo: 'M15 14l5-5-5-5M20 9H10a6 6 0 0 0 0 12h3', back: 'M15 5l-7 7 7 7', more: 'M12 5h.01M12 12h.01M12 19h.01',
    trash: 'M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3', copy: 'M9 9h11v11H9zM5 15H4V4h11v1', check: 'M5 12.5l4.5 4.5L19 7.5', x: 'M6 6l12 12M18 6L6 18',
    code: 'M8 7l-5 5 5 5M16 7l5 5-5 5M14 4l-4 16', graph: 'M5 5h5v5H5zM14 14h5v5h-5zM7.5 10v4.5H14', history: 'M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5M12 7v5l3 2', settings: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 0 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.9.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.5-1H3a2 2 0 0 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.9.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 0 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.9-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.9V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 0 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z',
    search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM21 21l-4.3-4.3', download: 'M12 4v11M7 11l5 5 5-5M4 20h16', upload: 'M12 16V5M7 9l5-5 5 5M4 20h16', key: 'M15 8a4 4 0 1 1-3.5 6L4 21v-3l2-1v-2l2-1 3.5-3.5A4 4 0 0 1 15 8zM16 7.5h.01',
    fit: 'M4 9V5a1 1 0 0 1 1-1h4M20 9V5a1 1 0 0 0-1-1h-4M4 15v4a1 1 0 0 0 1 1h4M20 15v4a1 1 0 0 1-1 1h-4', edit: 'M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4', chevron: 'M9 6l6 6-6 6', outline: 'M4 6h16M8 12h12M12 18h8',
    info: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 11v5M12 8h.01', lock: 'M6 11h12v9H6zM8 11V8a4 4 0 0 1 8 0v3', wand: 'M4 20l11-11M14 4v3M12.5 5.5h3M19 11v3M17.5 12.5h3M18 4l1 1', phone: 'M8 3h8a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zM11 18h2',
    send: 'M21 3L10 14M21 3l-7 18-4-7-7-4z', chip: 'M7 7h10v10H7zM10 10h4v4h-4zM9 3v4M15 3v4M9 17v4M15 17v4M3 9h4M3 15h4M17 9h4M17 15h4', calendar: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4', database: 'M4 6c0-1.7 3.6-3 8-3s8 1.3 8 3-3.6 3-8 3-8-1.3-8-3zM4 6v12c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3',
    doc: 'M7 3h8l4 4v14H7zM15 3v4h4M10 12h6M10 16h6', filter: 'M3 5h18l-7 8v6l-4-2v-4z', power: 'M12 3v9M6.3 6.8a8 8 0 1 0 11.4 0',
  };
  function icon(name, size) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('class', 'i'); svg.setAttribute('aria-hidden', 'true');
    if (size) { svg.style.width = size + 'px'; svg.style.height = size + 'px'; }
    const path = document.createElementNS(ns, 'path'); path.setAttribute('d', P[name] || P.info); svg.appendChild(path);
    return svg;
  }

  /* Back stack: topmost closable layer gets the Android back button first. */
  const backStack = [];
  function pushBack(fn) { const e = { fn }; backStack.push(e); return () => { const i = backStack.indexOf(e); if (i >= 0) backStack.splice(i, 1); }; }
  globalThis.__flowBack = function () {
    if (backStack.length) { const e = backStack[backStack.length - 1]; try { e.fn(); } catch (err) { /* ignore */ } return true; }
    return false;
  };

  /* Sheets */
  function sheet(opts) {
    const scrim = h('div', { class: 'scrim' });
    const closeBtn = h('button', { class: 'iconbtn', 'aria-label': 'Close' }, icon('x'));
    const body = h('div', { class: 'body' });
    const head = h('header', null, h('h2', null, opts.title || ''), ...(opts.actions || []), closeBtn);
    const foot = opts.footer ? h('div', { class: 'foot' }, opts.footer) : null;
    const el = h('div', { class: 'sheet' + (opts.tall ? ' tall' : ''), role: 'dialog', 'aria-modal': 'true', 'aria-label': opts.title || 'Panel' }, h('div', { class: 'grab' }), head, body, foot);
    add(body, [opts.content]);
    document.body.appendChild(scrim); document.body.appendChild(el);
    requestAnimationFrame(() => { scrim.classList.add('on'); el.classList.add('on'); });
    let closed = false;
    const popBack = pushBack(() => api.close());
    const api = {
      el, body, head, foot,
      setTitle(t) { head.querySelector('h2').textContent = t; },
      close(silent) {
        if (closed) return; closed = true; popBack();
        scrim.classList.remove('on'); el.classList.remove('on');
        setTimeout(() => { scrim.remove(); el.remove(); }, 250);
        if (!silent && opts.onClose) opts.onClose();
      },
    };
    const born = Date.now();
    scrim.addEventListener('click', () => { if (Date.now() - born > 450) api.close(); }); /* ignore the click a touch emits after the tap that opened this sheet */
    closeBtn.addEventListener('click', () => api.close());
    return api;
  }

  /* Dialogs */
  function dialog(build) {
    return new Promise((resolve) => {
      const scrim = h('div', { class: 'scrim d' });
      const el = h('div', { class: 'dialog', role: 'dialog', 'aria-modal': 'true' });
      document.body.appendChild(scrim); document.body.appendChild(el);
      let done = false;
      const popBack = pushBack(() => finish(null));
      function finish(v) { if (done) return; done = true; popBack(); scrim.classList.remove('on'); el.classList.remove('on'); setTimeout(() => { scrim.remove(); el.remove(); }, 180); resolve(v); }
      build(el, finish);
      requestAnimationFrame(() => { scrim.classList.add('on'); el.classList.add('on'); const f = el.querySelector('input,textarea'); if (f) f.focus(); });
      const born = Date.now(); scrim.addEventListener('click', () => { if (Date.now() - born > 450) finish(null); });
    });
  }
  function confirmDialog(title, body, okLabel, danger) {
    return dialog((el, done) => {
      add(el, [h('h2', null, title), h('p', null, body), h('div', { class: 'actions' },
        h('button', { class: 'btn', onclick: () => done(false) }, 'Cancel'),
        h('button', { class: 'btn ' + (danger ? 'danger' : 'primary'), onclick: () => done(true) }, okLabel || 'OK'))]);
    }).then((v) => !!v);
  }
  function infoDialog(title, body, label) {
    return dialog((el, done) => { add(el, [h('h2', null, title), h('p', null, body), h('div', { class: 'actions' }, h('button', { class: 'btn primary', onclick: () => done(true) }, label || 'OK'))]); });
  }
  function promptDialog(title, value, placeholder, okLabel) {
    return dialog((el, done) => {
      const inp = h('input', { class: 'input', value: value || '', placeholder: placeholder || '', maxlength: '80', autocomplete: 'off' });
      inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') done(inp.value.trim() || null); });
      add(el, [h('h2', null, title), inp, h('div', { class: 'actions' }, h('button', { class: 'btn', onclick: () => done(null) }, 'Cancel'), h('button', { class: 'btn primary', onclick: () => done(inp.value.trim() || null) }, okLabel || 'Save'))]);
      setTimeout(() => { inp.focus(); inp.select(); }, 60);
    });
  }
  // choose one of several actions; returns the chosen key or null
  function choiceDialog(title, body, choices) {
    return dialog((el, done) => {
      add(el, [h('h2', null, title), body ? h('p', null, body) : null, h('div', { class: 'stack' }, choices.map((c) => h('button', { class: 'btn ' + (c.cls || ''), onclick: () => done(c.key) }, c.label))), h('div', { class: 'actions' }, h('button', { class: 'btn ghost', onclick: () => done(null) }, 'Cancel'))]);
    });
  }

  /* Toast */
  let toastEl = null, toastTimer = null;
  function toast(msg, opts) {
    opts = opts || {};
    if (toastEl) { toastEl.remove(); clearTimeout(toastTimer); }
    const el = h('div', { class: 'toast' + (opts.high ? ' high' : ''), role: 'status' }, h('div', { class: 'grow' }, msg), opts.action ? h('button', { class: 'btn', onclick: () => { el.remove(); opts.action.fn(); } }, opts.action.label) : null);
    document.body.appendChild(el); toastEl = el;
    requestAnimationFrame(() => el.classList.add('on'));
    toastTimer = setTimeout(() => { el.classList.remove('on'); setTimeout(() => el.remove(), 220); }, opts.ms || 3600);
  }

  /* Helpers */
  function timeAgo(ts) {
    if (!ts) return '';
    const s = Math.max(0, Math.round((Date.now() - ts) / 1000));
    if (s < 10) return 'just now'; if (s < 60) return s + 's ago';
    const m = Math.round(s / 60); if (m < 60) return m + ' min ago';
    const hr = Math.round(m / 60); if (hr < 24) return hr + ' h ago';
    const d = Math.round(hr / 24); if (d < 7) return d + ' d ago';
    return new Date(ts).toLocaleDateString();
  }
  function fmtDur(ms) { if (ms == null) return ''; if (ms < 1000) return ms + ' ms'; if (ms < 60000) return (ms / 1000).toFixed(1) + ' s'; return Math.floor(ms / 60000) + ' min ' + Math.round((ms % 60000) / 1000) + ' s'; }
  function fmtTime(ts) { return ts ? new Date(ts).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' }) : ''; }
  function statusMeta(s) {
    return ({ SUCCEEDED: ['Succeeded', 'ok'], FAILED: ['Failed', 'err'], TIMED_OUT: ['Timed out', 'err'], CANCELLED: ['Cancelled', 'warn'], RUNNING: ['Running', 'run'], QUEUED: ['Queued', 'run'], VALIDATING: ['Starting', 'run'], WAITING: ['Waiting', 'run'], PAUSED: ['Paused', 'warn'] })[s] || [s, ''];
  }
  function statusPill(s) { const m = statusMeta(s); return h('span', { class: 'pill ' + m[1] }, h('span', { class: 'dot' }), m[0]); }
  function debounce(fn, ms) { let t; const d = (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; d.flush = () => { clearTimeout(t); fn(); }; return d; }
  function download(name, mime, content) {
    return F.N.available ? F.N.saveFile(name, mime, content).then((r) => !!r.saved) : (function () {
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([content], { type: mime })); a.download = name; document.body.appendChild(a); a.click(); a.remove(); return Promise.resolve(true);
    })();
  }
  async function copyText(t) {
    try { if (F.N.available) { F.N.clipboardSet(t); return true; } await navigator.clipboard.writeText(t); return true; } catch (e) { return false; }
  }

  /* Theme */
  function applyTheme() {
    const pref = F.store.settings().theme;
    const dark = pref === 'dark' || (pref === 'auto' && !(globalThis.matchMedia && matchMedia('(prefers-color-scheme: light)').matches));
    document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
    const bg = dark ? '#0f1216' : '#f5f3ee';
    try { localStorage.setItem('flow.boot', bg); } catch (e) { /* ignore */ }
    F.N.setBars(bg, !dark);
  }

  Object.assign(U, { h, add, clear, icon, sheet, dialog, confirmDialog, infoDialog, promptDialog, choiceDialog, toast, timeAgo, fmtDur, fmtTime, statusMeta, statusPill, debounce, download, copyText, applyTheme, pushBack });
})();
