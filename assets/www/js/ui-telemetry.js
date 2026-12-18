/* Live telemetry page and the per-run Resources card. Plain SVG, theme tokens only. */
(function () {
  'use strict';
  const F = globalThis.Flow, U = F.ui, { h, icon, clear } = U;
  const T = F.telemetry, store = F.store, N = F.N;
  const NS = 'http://www.w3.org/2000/svg';
  const svg = (tag, a, ...kids) => { const e = document.createElementNS(NS, tag); for (const k in a) e.setAttribute(k, a[k]); kids.forEach((c) => c && e.appendChild(c)); return e; };

  const fmtBytes = (b) => b == null ? '–' : b >= 1e9 ? (b / 1e9).toFixed(2) + ' GB' : b >= 1e6 ? (b / 1e6).toFixed(1) + ' MB' : b >= 1e3 ? Math.round(b / 1e3) + ' KB' : Math.round(b) + ' B';
  const fmtRate = (b) => b == null ? '–' : fmtBytes(b) + '/s';
  const mb = (kb) => kb == null ? '–' : (kb / 1024).toFixed(kb >= 10240 ? 0 : 1) + ' MB';
  const ms = (v) => v == null ? '–' : v >= 1000 ? (v / 1000).toFixed(v >= 10000 ? 0 : 1) + ' s' : Math.round(v) + ' ms';

  /* ring gauge: value 0..1 */
  function gauge(label, valueText, frac, sub) {
    const r = 30, c = 2 * Math.PI * r; const f = Math.max(0, Math.min(1, frac || 0));
    const arc = svg('circle', { cx: 36, cy: 36, r, fill: 'none', 'stroke-width': 7, 'stroke-linecap': 'round', stroke: 'var(--accent)', 'stroke-dasharray': c.toFixed(1), 'stroke-dashoffset': (c * (1 - f)).toFixed(1), transform: 'rotate(-90 36 36)', style: 'transition: stroke-dashoffset .5s' });
    const txt = h('div', { class: 'tg-v' }, valueText);
    const subEl = h('div', { class: 'tg-s' }, sub || '');
    const box = h('div', { class: 'tg' }, h('div', { class: 'tg-ring' }, svg('svg', { viewBox: '0 0 72 72', width: 72, height: 72 }, svg('circle', { cx: 36, cy: 36, r, fill: 'none', 'stroke-width': 7, stroke: 'var(--surface3)' }), arc), txt), h('div', { class: 'tg-l' }, label), subEl);
    box.set = (vt, fr, sb) => { txt.textContent = vt; const ff = Math.max(0, Math.min(1, fr || 0)); arc.setAttribute('stroke-dashoffset', (c * (1 - ff)).toFixed(1)); subEl.textContent = sb || ''; };
    return box;
  }
  /* sparkline over the ring buffer */
  function spark(title, pick, fmt, opts) {
    opts = opts || {};
    const W = 300, Hh = 54;
    const path = svg('path', { fill: 'none', stroke: 'var(--accent)', 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' });
    const area = svg('path', { fill: 'var(--accent)', opacity: 0.12 });
    const val = h('div', { class: 'ts-v' }, '–'); const rng = h('div', { class: 'ts-r' }, '');
    const box = h('div', { class: 'ts' }, h('div', { class: 'ts-h' }, h('div', { class: 'ts-t' }, title), val), svg('svg', { viewBox: '0 0 ' + W + ' ' + Hh, preserveAspectRatio: 'none', class: 'ts-svg' }, area, path), rng);
    box.update = (ring) => {
      const pts = ring.map(pick).map((v) => (typeof v === 'number' && isFinite(v) ? v : null));
      const vals = pts.filter((v) => v !== null);
      if (vals.length < 2) { val.textContent = vals.length ? fmt(vals[0]) : '–'; path.setAttribute('d', ''); area.setAttribute('d', ''); return; }
      const lo = opts.min !== undefined ? opts.min : Math.min(...vals), hiRaw = Math.max(...vals); const hi = opts.max !== undefined ? opts.max : Math.max(hiRaw, lo + (opts.floor || 1));
      const n = pts.length; let d = '', first = null, lastX = 0;
      pts.forEach((v, i) => { if (v === null) return; const x = (i / Math.max(1, n - 1)) * W, y = Hh - 4 - ((v - lo) / (hi - lo || 1)) * (Hh - 8); d += (d ? 'L' : 'M') + x.toFixed(1) + ' ' + y.toFixed(1); if (first === null) first = x; lastX = x; });
      path.setAttribute('d', d); area.setAttribute('d', d + 'L' + lastX.toFixed(1) + ' ' + Hh + 'L' + first.toFixed(1) + ' ' + Hh + 'Z');
      val.textContent = fmt(vals[vals.length - 1]); rng.textContent = 'last ' + Math.max(1, Math.round(((ring[ring.length - 1].t - ring[0].t) / 1000))) + ' s · peak ' + fmt(hiRaw);
    };
    return box;
  }

  /* per-workflow totals from stored runs */
  function consumers() {
    const by = new Map();
    for (const s of store.execIndex()) {
      const e = store.getExec(s.id); if (!e || !e.res) continue;
      const k = e.workflowId; const a = by.get(k) || { id: k, name: e.workflowName, runs: 0, cpu: 0, net: 0, dur: 0, heap: 0 };
      a.runs++; a.cpu += e.res.cpuMs || 0; a.net += (e.res.rx || 0) + (e.res.tx || 0); a.dur += e.res.durationMs || 0; a.name = e.workflowName; by.set(k, a);
    }
    return Array.from(by.values()).sort((x, y) => (y.cpu + y.dur / 50) - (x.cpu + x.dur / 50));
  }

  function livePage(requestRender) {
    const s = store.settings(); const wrap = h('div', { class: 'tele' });
    const sw = (on, fn) => h('button', { class: 'switch', role: 'switch', 'aria-checked': on ? 'true' : 'false', onclick: (e) => { e.stopPropagation(); fn(!on); } });
    const row = (t, d, right) => h('div', { class: 'item' }, h('div', { class: 'grow' }, h('div', { class: 't' }, t), d ? h('div', { class: 'd' }, d) : null), right);
    wrap.appendChild(h('div', { class: 'list' },
      row('Live telemetry', 'Samples once a second while Flow is on screen and keeps the last 5 minutes.', sw(!!s.telemetryLive, (v) => { store.saveSettings({ telemetryLive: v }); if (!v) T.stop(); requestRender(); })),
      row('Record resource use per run', 'Saves a small snapshot with every run so you can see later what it cost.', sw(s.recordUsage !== false, (v) => { store.saveSettings({ recordUsage: v }); requestRender(); }))));
    if (!N.available) wrap.appendChild(h('div', { class: 'd muted', style: { fontSize: '12.5px', margin: '8px 4px' } }, 'Phone numbers (CPU, memory, battery, network) come from the Android app. In a browser preview only timings are available.'));
    if (s.telemetryLive) {
      const gCpu = gauge('App CPU', '–', 0, 'this process'), gMem = gauge('App memory', '–', 0, ''), gRam = gauge('Phone memory', '–', 0, ''), gBat = gauge('Battery', '–', 0, '');
      const sCpu = spark('App CPU', (x) => x.cpuPct, (v) => v.toFixed(1) + ' %', { min: 0, floor: 5 });
      const sMem = spark('App memory', (x) => x.appPssKb && x.appPssKb / 1024, (v) => v.toFixed(0) + ' MB', { floor: 20 });
      const sNet = spark('App network (down + up)', (x) => x.rxBps !== undefined ? x.rxBps + (x.txBps || 0) : undefined, (v) => fmtRate(v), { min: 0, floor: 1024 });
      const sLag = spark('Engine delay', (x) => x.lag, (v) => Math.round(v) + ' ms', { min: 0, floor: 50 });
      const now = h('div', { class: 'tele-now' });
      wrap.appendChild(h('div', { class: 'section-label' }, 'Right now'));
      wrap.appendChild(h('div', { class: 'tg-grid' }, gCpu, gMem, gRam, gBat));
      wrap.appendChild(now);
      wrap.appendChild(h('div', { class: 'section-label' }, 'Last 5 minutes'));
      wrap.appendChild(h('div', { class: 'ts-grid' }, sCpu, sMem, sNet, sLag));
      wrap.appendChild(h('div', { class: 'd muted', style: { fontSize: '12.5px', margin: '8px 4px' } }, 'CPU and memory are for the Flow app process. Android hides the WebView process that draws the screen and runs workflows, so the real total is a little higher. “Engine delay” shows how late Flow’s timers fire: it rises when the phone is busy.'));
      const fill = (x) => {
        const ring = T.ring;
        gCpu.set(x.cpuPct === undefined ? '–' : x.cpuPct.toFixed(0) + '%', (x.cpuPct || 0) / 100, 'of one core');
        gMem.set(x.appPssKb ? Math.round(x.appPssKb / 1024) + ' MB' : '–', x.appPssKb && x.ramTotalKb ? x.appPssKb / x.ramTotalKb : 0, x.threads ? x.threads + ' threads' : '');
        const used = x.ramTotalKb ? 1 - x.ramFreeKb / x.ramTotalKb : 0;
        gRam.set(x.ramTotalKb ? Math.round(used * 100) + '%' : '–', used, x.ramTotalKb ? mb(x.ramFreeKb) + ' free' : '');
        gBat.set(x.battery === undefined ? '–' : Math.round(x.battery) + '%', (x.battery || 0) / 100, [x.charging ? 'charging' : 'on battery', x.tempC !== undefined ? x.tempC.toFixed(0) + '°C' : null, x.currentMa ? Math.abs(x.currentMa).toFixed(0) + ' mA' : null].filter(Boolean).join(' · '));
        [sCpu, sMem, sNet, sLag].forEach((c) => c.update(ring));
        clear(now);
        const run = Array.from({ length: 0 });
        const names = store.index().filter((w) => F.engine.isRunning(w.id)).map((w) => w.name);
        now.appendChild(h('div', { class: 'tele-chip' }, icon('play', 16), names.length ? names.length + ' running: ' + names.slice(0, 2).join(', ') + (names.length > 2 ? '…' : '') : 'No workflow running'));
        if (x.screenOn === false) now.appendChild(h('div', { class: 'tele-chip' }, icon('power', 16), 'Screen off'));
        if (x.idle) now.appendChild(h('div', { class: 'tele-chip' }, icon('clock', 16), 'Phone in Doze'));
        if (x.lowRam) now.appendChild(h('div', { class: 'tele-chip warn' }, icon('alert', 16), 'Phone is low on memory'));
      };
      const first = T.ring[T.ring.length - 1]; if (first) fill(first);
      const un = T.subscribe((x) => { if (!wrap.isConnected) { un(); return; } fill(x); });
      setTimeout(() => { if (wrap.isConnected) T.start(1000); else un(); }, 0); /* after the page is attached */
    }
    /* what each workflow costs, from saved runs */
    const cons = consumers();
    wrap.appendChild(h('div', { class: 'section-label' }, 'What your workflows cost'));
    if (!cons.length) wrap.appendChild(h('div', { class: 'tele-empty' }, icon('pulse', 22), h('div', null, 'Nothing recorded yet.'), h('div', { class: 'd' }, s.recordUsage === false ? 'Turn on “Record resource use per run” above.' : 'Run a workflow and its resource use appears here.')));
    else {
      const max = Math.max(1, ...cons.map((c) => c.cpu + c.dur / 50));
      const list = h('div', { class: 'list' });
      cons.slice(0, 8).forEach((c) => list.appendChild(h('div', { class: 'item cons' }, h('div', { class: 'grow' },
        h('div', { class: 't' }, c.name), h('div', { class: 'bar' }, h('i', { style: { width: Math.max(3, Math.round((c.cpu + c.dur / 50) / max * 100)) + '%' } })),
        h('div', { class: 'd' }, c.runs + (c.runs === 1 ? ' run' : ' runs') + ' · CPU ' + ms(c.cpu / c.runs) + ' per run · ' + ms(c.dur / c.runs) + ' long · ' + fmtBytes(c.net / c.runs) + ' network')))));
      wrap.appendChild(list);
    }
    const recent = store.execIndex().filter((x) => { const e = store.getExec(x.id); return e && e.res; }).slice(0, 6);
    if (recent.length) {
      wrap.appendChild(h('div', { class: 'section-label' }, 'Latest snapshots'));
      wrap.appendChild(h('div', { class: 'list' }, ...recent.map((x) => { const e = store.getExec(x.id); return h('button', { class: 'item', onclick: () => U.openRun(x.id) }, h('div', { class: 'grow' }, h('div', { class: 't' }, e.workflowName), h('div', { class: 'd' }, U.fmtTime(x.startedAt || x.createdAt) + ' · ' + ms(e.res.durationMs) + ' · CPU ' + ms(e.res.cpuMs) + ' · ' + mb(e.res.pssKb))), icon('chevron', 16)); })));
    }
    return wrap;
  }

  /* Resources card for the run detail */
  function usageCard(e) {
    const r = e.res; if (!r) return null;
    const cell = (l, v, hint) => h('div', { class: 'rc' }, h('div', { class: 'rc-v' }, v), h('div', { class: 'rc-l' }, l));
    const bat = r.battery && r.battery.from != null && r.battery.to != null ? (r.battery.from === r.battery.to ? 'no change' : (r.battery.to - r.battery.from > 0 ? '+' : '') + (r.battery.to - r.battery.from).toFixed(1) + ' %') : '–';
    const notes = [];
    if (r.overlap) notes.push('Another workflow was running at the same time, so these numbers may include its work.');
    if (r.simulated) notes.push('Recorded in a browser preview: only the timing is real.');
    notes.push('Approximate: measured for the Flow app process only. Battery changes over short runs are too small to measure.');
    return h('div', { class: 'rcard' },
      h('div', { class: 'rc-grid' }, cell('Duration', ms(r.durationMs)), cell('App CPU', r.cpuMs == null ? '–' : ms(r.cpuMs)), cell('Memory', mb(r.pssKb)), cell('Network', r.rx == null ? '–' : fmtBytes((r.rx || 0) + (r.tx || 0))), cell('Steps', String(r.steps)), cell('Battery', r.durationMs > 60000 ? bat : 'too short')),
      h('div', { class: 'd muted', style: { fontSize: '12.5px', marginTop: '10px' } }, notes.join(' ')));
  }

  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => { if (!document.hidden && T.listeners.size && !T.timer) T.start(1000); });
  Object.assign(U, { telemetryPage: livePage, usageCard });
})();
