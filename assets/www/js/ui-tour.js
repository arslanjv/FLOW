/* First-run introduction (skippable slides, shown once) and the guided, tap-along walkthrough that follows it. */
(function () {
  'use strict';
  const F = globalThis.Flow, U = F.ui, { h, icon, clear } = U;
  const get = (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } };
  const put = (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* ignore */ } };
  const vis = (el) => { if (!el) return false; const r = el.getBoundingClientRect(); return r.width > 2 && r.height > 2 && r.bottom > 0 && r.top < innerHeight; };
  const find = (sel) => { const list = typeof sel === 'function' ? [sel()] : Array.from(document.querySelectorAll(sel)); return list.find(vis) || null; };

  /* ---------- intro slides ---------- */
  function intro(done) {
    const chip = (t, k) => h('div', { class: 'ichip ' + k }, t);
    const slides = [
      { ic: 'graph', t: 'Automate your phone', d: 'Tell Flow what should happen and when. It does the rest, even while you use something else.' },
      { ic: 'bell', t: 'When this, do that', d: 'Every workflow has one trigger and a list of steps.', extra: h('div', { class: 'idiagram' }, chip('When: you shake the phone', 'tr'), h('div', { class: 'iarrow' }), chip('Turn the volume up', 'st'), chip('Flash the light', 'st'), chip('Send a text', 'st')) },
      { ic: 'shield', t: 'Private by design', d: 'Works offline. No account. Secrets are encrypted by Android. Before a workflow runs by itself, Flow tells you what it can do.' },
      { ic: 'check', t: 'Take a one-minute tour?', d: 'A guided walkthrough shows where everything is. You tap along, and can stop any time.', last: true },
    ];
    let i = 0; const root = h('div', { class: 'intro', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Welcome to Flow' }); document.body.appendChild(root);
    const finish = (tour) => { root.remove(); put('flow.introDone', '1'); done(tour); };
    const draw = () => {
      clear(root); const s = slides[i];
      add(root, [
        h('div', { class: 'itop' }, i < slides.length - 1 ? h('button', { class: 'btn small', onclick: () => finish(false) }, 'Skip') : h('span')),
        h('div', { class: 'ibody' }, h('div', { class: 'ihero' }, icon(s.ic, 44)), h('h1', null, s.t), h('p', null, s.d), s.extra || null),
        h('div', { class: 'idots', 'aria-hidden': 'true' }, slides.map((_, k) => h('span', { class: k === i ? 'on' : '' }))),
        h('div', { class: 'ifoot' },
          s.last ? [h('button', { class: 'btn', onclick: () => finish(false) }, 'Not now'), h('button', { class: 'btn primary', onclick: () => finish(true) }, 'Start the tour')]
            : [i ? h('button', { class: 'btn', onclick: () => { i--; draw(); } }, 'Back') : h('span'), h('button', { class: 'btn primary', onclick: () => { i++; draw(); } }, 'Next')])]);
    };
    const add = (el, kids) => kids.flat().forEach((k) => k && el.appendChild(k));
    draw();
  }

  /* ---------- coach marks ---------- */
  let active = null;
  function coach(steps, onEnd) {
    if (active) active.stop(true);
    const dim = ['t', 'l', 'r', 'b'].map((k) => h('div', { class: 'tdim ' + k }));
    const block = h('div', { class: 'tblock' });
    const ring = h('div', { class: 'tring' }); const finger = h('div', { class: 'tfinger', 'aria-hidden': 'true' });
    const fsvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); fsvg.setAttribute('viewBox', '0 0 24 24'); fsvg.setAttribute('width', '34'); fsvg.setAttribute('height', '34'); finger.appendChild(fsvg);
    fsvg.innerHTML = '<path d="M9 11V5.5a1.5 1.5 0 0 1 3 0V11m0-1.5a1.5 1.5 0 0 1 3 0V11m0-.5a1.5 1.5 0 0 1 3 0V15a6 6 0 0 1-6 6h-1.2a6 6 0 0 1-4.6-2.2L4 15.5a1.5 1.5 0 0 1 2.3-1.9L9 16" fill="#fff" stroke="#222" stroke-width="1.3" stroke-linejoin="round" stroke-linecap="round"/>';
    const card = h('div', { class: 'tcard', role: 'dialog', 'aria-live': 'polite' });
    const root = h('div', { class: 'tour' }, ...dim, block, ring, finger, card); document.body.appendChild(root);
    let idx = -1, target = null, raf = 0, stopped = false, tapHandler = null;
    const stop = (silent) => { if (stopped) return; stopped = true; cancelAnimationFrame(raf); if (tapHandler) document.removeEventListener('click', tapHandler, true); root.remove(); active = null; if (!silent && onEnd) onEnd(idx >= steps.length - 1 || idx < 0 ? 'done' : 'skipped'); };
    active = { stop };
    const place = () => {
      if (stopped) return; const s = steps[idx];
      const W = innerWidth, H = innerHeight;
      if (target && !document.body.contains(target)) target = null;
      let r = target ? target.getBoundingClientRect() : null;
      if (r) { const pad = s.pad == null ? 6 : s.pad; r = { left: Math.max(0, r.left - pad), top: Math.max(0, r.top - pad), right: Math.min(W, r.right + pad), bottom: Math.min(H, r.bottom + pad) }; }
      if (!r) { dim.forEach((d) => { d.style.cssText = 'left:0;top:0;width:100%;height:100%'; }); dim.slice(1).forEach((d) => { d.style.display = 'none'; }); dim[0].style.display = 'block'; ring.style.display = finger.style.display = block.style.display = 'none'; card.style.cssText = 'left:50%;top:50%;transform:translate(-50%,-50%)'; }
      else {
        dim.forEach((d) => { d.style.display = 'block'; });
        dim[0].style.cssText = 'left:0;top:0;width:100%;height:' + r.top + 'px';
        dim[3].style.cssText = 'left:0;top:' + r.bottom + 'px;width:100%;height:' + Math.max(0, H - r.bottom) + 'px';
        dim[1].style.cssText = 'left:0;top:' + r.top + 'px;width:' + r.left + 'px;height:' + (r.bottom - r.top) + 'px';
        dim[2].style.cssText = 'left:' + r.right + 'px;top:' + r.top + 'px;width:' + Math.max(0, W - r.right) + 'px;height:' + (r.bottom - r.top) + 'px';
        ring.style.cssText = 'display:block;left:' + r.left + 'px;top:' + r.top + 'px;width:' + (r.right - r.left) + 'px;height:' + (r.bottom - r.top) + 'px';
        const tap = s.mode === 'tap';
        block.style.cssText = tap ? 'display:none' : 'display:block;left:' + r.left + 'px;top:' + r.top + 'px;width:' + (r.right - r.left) + 'px;height:' + (r.bottom - r.top) + 'px';
        finger.style.cssText = tap ? 'display:block;left:' + Math.min(W - 40, (r.left + r.right) / 2 - 6) + 'px;top:' + Math.min(H - 40, (r.top + r.bottom) / 2 - 4) + 'px' : 'display:none';
        const below = H - r.bottom, above = r.top; const ch = card.offsetHeight || 150;
        const top = below >= ch + 16 || below >= above ? Math.min(H - ch - 12, r.bottom + 14) : Math.max(12, r.top - ch - 14);
        card.style.cssText = 'left:50%;transform:translateX(-50%);top:' + Math.max(12, top) + 'px';
      }
      raf = requestAnimationFrame(place);
    };
    const show = (k) => {
      idx = k; if (k >= steps.length) { stop(false); return; }
      const s = steps[k]; if (tapHandler) { document.removeEventListener('click', tapHandler, true); tapHandler = null; }
      if (s.before) s.before();
      let tries = 0;
      const go = () => {
        if (stopped) return;
        const el = s.sel ? find(s.sel) : null;
        if (s.sel && !el) { if (++tries > 50) { if (s.optional) return show(k + 1); stop(false); return; } setTimeout(go, 100); return; }
        target = el; if (el && s.scroll !== false) { try { el.scrollIntoView({ block: 'center', inline: 'nearest' }); } catch (e) { /* ignore */ } }
        const last = k === steps.length - 1;
        clear(card);
        card.appendChild(h('div', { class: 'tstep' }, 'Step ' + (k + 1) + ' of ' + steps.length));
        card.appendChild(h('h3', null, s.title)); card.appendChild(h('p', null, s.text));
        const tapNote = s.mode === 'tap' ? h('div', { class: 'thint' }, 'Tap the highlighted button to continue') : null; if (tapNote) card.appendChild(tapNote);
        card.appendChild(h('div', { class: 'tbtns' }, last ? h('span') : h('button', { class: 'btn small', onclick: () => stop(false) }, 'Skip tour'),
          s.mode === 'tap' ? h('span') : h('button', { class: 'btn primary small', onclick: () => show(k + 1) }, last ? 'Finish' : 'Next')));
        if (s.mode === 'tap' && el) { tapHandler = (e) => { if (el.contains(e.target)) { document.removeEventListener('click', tapHandler, true); tapHandler = null; setTimeout(() => show(k + 1), s.after || 350); } }; document.addEventListener('click', tapHandler, true); }
        cancelAnimationFrame(raf); place();
      };
      go();
    };
    show(0);
    return active;
  }

  const q = (s) => s;
  const STEPS = [
    { title: 'Let’s build one together', text: 'This takes about a minute. You will tap the glowing spots, and Flow will explain each part.' },
    { sel: '.topbar .btn.primary', mode: 'tap', title: 'Start here', text: 'New creates a workflow. Tap it.' },
    { sel: '.newwf .quickrow', title: 'Three ways to begin', text: 'Blank is empty, FlowScript lets you write it as text, Import brings in a backup or a friend’s workflow.' },
    { sel: '.newwf .search', title: 'Search the examples', text: 'Type what you want, like “shake”, “battery” or “photo”.' },
    { sel: '.newwf .chips', title: 'Or browse by group', text: 'Swipe sideways to see every group of examples.' },
    { sel: '.newwf .pal', mode: 'tap', title: 'Pick an example', text: '“Works now” means no account is needed. Tap this one to preview it.' },
    { sel: '.tplprev .plan', title: 'What it does, in order', text: 'The first line is the trigger: what starts it. The rest are steps that run one after another.' },
    { sel: '.tplprev .btn.primary', mode: 'tap', title: 'Create it', text: 'Use this example to make your own copy.' },
    { sel: '.node', title: 'This is a step', text: 'The top one is the trigger. Tap any step to change its settings. Drag to move it, pinch to zoom.' },
    { sel: '.canvas-tools .btn.primary', title: 'Add step', text: 'Opens the step picker. Search it, or browse the groups. “Do at the same time” runs several steps together.' },
    { sel: '.tabbar [data-tab=outline]', title: 'Outline', text: 'The same workflow as a simple list. Often easier on a small screen.' },
    { sel: '.tabbar [data-tab=code]', title: 'Code', text: 'The same workflow as FlowScript text. Edit either one; they stay in sync.' },
    { sel: 'button[aria-label="Test run"]', title: 'Test run', text: 'Runs it once right now, even when it is switched off. Careful with steps that text or call people.' },
    { sel: '.iconbtn[aria-label=Back]', mode: 'tap', title: 'Back to your list', text: 'Changes save by themselves. Tap back.' },
    { sel: '.card.wf', title: 'Your workflow', text: 'Tap the card to edit it. The three dots offer duplicate, share and delete.' },
    { sel: '.card.wf .switch', title: 'The switch', text: 'Turns it on so it runs by itself. Flow first shows what it will be able to do on your phone.' },
    { sel: 'nav [data-tab=runs]', mode: 'tap', title: 'Runs', text: 'Every run is recorded. Tap Runs.' },
    { title: 'The run history', text: 'Tap a run to see its log, step by step, and why something failed. Failed background runs also send you a notification.' },
    { sel: 'nav [data-tab=settings]', mode: 'tap', title: 'Settings', text: 'Background running, backups, advanced steps and help live here. Tap Settings.' },
    { title: 'You are ready', text: 'Replay this tour any time from Settings → Help and about → Replay the tour.' },
  ];
  function startTour() {
    U.goHome && U.goHome();
    coach(STEPS, () => { put('flow.tourDone', '1'); });
  }
  function firstRun() {
    if (get('flow.introDone')) return;
    let existing = false; try { existing = F.store.index().length > 0; } catch (e) { /* ignore */ }
    if (existing) { put('flow.introDone', '1'); put('flow.tourDone', '1'); return; } // upgraded from an older version: nothing forced on them
    intro((tour) => { if (tour) setTimeout(startTour, 350); else put('flow.tourDone', '1'); });
  }
  F.tour = { firstRun, startTour, intro: () => intro((t) => { if (t) setTimeout(startTour, 350); }) };
})();
