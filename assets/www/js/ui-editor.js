/* Workflow editor: canvas, outline, node configuration, palette, undo/redo, run.
 * The IR is the single source of truth; every view renders from it. */
(function () {
  'use strict';
  const F = (globalThis.Flow = globalThis.Flow || {});
  const FAN = (n) => n.type === 'flow.parallel' || n.type === 'logic.switch'; // nodes with a row of optional branches
  const U = F.ui;
  const { h, icon, add, clear, sheet, toast } = U;
  const { MANIFESTS } = F;
  const W = F.NODE_W, H = F.NODE_H;

  function catOf(type) { return MANIFESTS[type] ? MANIFESTS[type].category : 'Flow'; }
  function labelOf(n) { return MANIFESTS[n.type] ? MANIFESTS[n.type].label : n.type; }
  function summaryOf(n) { try { return MANIFESTS[n.type] ? MANIFESTS[n.type].summary(n.config || {}) : 'Unavailable in this version'; } catch (e) { return ''; } }
  function tile(n) { return h('div', { class: 'tile k-' + catOf(n.type).replace(/\W+/g, '') }, icon(MANIFESTS[n.type] ? MANIFESTS[n.type].icon : 'alert')); }

  function openEditor(wfId, opts) {
    opts = opts || {};
    const stored = F.store.getWorkflow(wfId);
    if (!stored) { toast('That workflow no longer exists.'); return; }
    const E = new Editor(JSON.parse(JSON.stringify(stored)), opts);
    return E;
  }

  class Editor {
    constructor(ir, opts) {
      this.ir = ir; this.tab = opts.tab || F.defaultTab(); this.selected = null;
      this.undo = []; this.redo = []; this.lastUndoKey = null; this.lastUndoAt = 0;
      this.vp = { x: 20, y: 20, k: 1 }; this.fitted = false;
      this.val = null; this.live = {}; this.liveExec = null; this.running = false;
      this.connectFrom = null; this.codeDirty = false; this.codeSrc = null;
      this.ensureLayout();
      this.root = h('div', { class: 'screen', style: { zIndex: 10 } });
      document.getElementById('app').appendChild(this.root);
      this.saveDebounced = U.debounce(() => this.save(), 500);
      this.validateDebounced = U.debounce(() => { this.revalidate(); this.renderChrome(); this.paintBadges(); this.onValidated && this.onValidated(); }, 120);
      this.popBack = U.pushBack(() => this.back());
      this.unsub = F.store.on((ev, data) => { if (ev === 'execs' && data) this.onExec(data); });
      this.build();
      this.revalidate();
      this.renderChrome();
      this.showTab(this.tab);
    }

    /* ---------- model ---------- */
    ensureLayout() {
      this.ir.ui = this.ir.ui || {}; this.ir.ui.layout = this.ir.ui.layout || {};
      const missing = this.ir.nodes.filter((n) => !this.ir.ui.layout[n.id]);
      if (missing.length) {
        const auto = F.autoLayout(this.ir);
        if (missing.length === this.ir.nodes.length) this.ir.ui.layout = auto;
        else missing.forEach((n) => { this.ir.ui.layout[n.id] = auto[n.id]; });
      }
    }
    snapshot() { return JSON.stringify(this.ir); }
    mutate(key, fn) {
      const now = Date.now();
      if (!(key && key === this.lastUndoKey && now - this.lastUndoAt < 1500)) {
        this.undo.push(this.snapshot()); if (this.undo.length > 100) this.undo.shift();
        this.redo = [];
      }
      this.lastUndoKey = key || null; this.lastUndoAt = now;
      fn(this.ir);
      this.ensureLayout();
      this.live = {};
      this.afterChange();
    }
    afterChange(skipRender) {
      this.saveDebounced();
      this.validateDebounced();
      if (!skipRender) this.renderView();
      this.renderChrome();
    }
    doUndo() { if (!this.undo.length) return; this.redo.push(this.snapshot()); this.ir = JSON.parse(this.undo.pop()); this.lastUndoKey = null; this.codeDirty = false; this.afterChange(); this.revalidate(); this.renderChrome(); }
    doRedo() { if (!this.redo.length) return; this.undo.push(this.snapshot()); this.ir = JSON.parse(this.redo.pop()); this.lastUndoKey = null; this.codeDirty = false; this.afterChange(); this.revalidate(); this.renderChrome(); }
    revalidate() { this.val = F.validate(this.ir, { secrets: F.N.secretList() }); return this.val; }
    save() {
      try { F.store.saveWorkflow(this.ir); } catch (e) { toast(e.message); return; }
      if (F.store.isEnabled(this.ir.workflow.id) && !this.revalidate().ok) { F.store.setEnabled(this.ir.workflow.id, false); toast('This workflow has problems, so it was switched off.'); }
      else F.triggers.sync();
    }
    node(id) { return F.nodeById(this.ir, id); }
    parentOf(id) { const e = this.ir.edges.find((x) => x.to.node === id); return e ? e.from : null; }
    diagsFor(id) { return (this.val ? this.val.diagnostics : []).filter((d) => d.nodeId === id); }

    canConnect(from, port, to) {
      if (from === to) return { ok: false, reason: 'A step cannot lead to itself.' };
      const t = this.node(to), f = this.node(from);
      if (!t || !f) return { ok: false, reason: 'Unknown step.' };
      if (t.kind === 'trigger') return { ok: false, reason: 'A trigger starts the workflow, so nothing can come before it.' };
      const inc = this.ir.edges.find((e) => e.to.node === to);
      if (inc && !(inc.from.node === from && inc.from.port === port)) return { ok: false, reason: 'This step already follows another step. Each step can have only one step before it. Disconnect that one first.' };
      // would the target reach the source?
      const seen = new Set(); const st = [to];
      while (st.length) { const c = st.pop(); if (c === from) return { ok: false, reason: 'That would make the workflow loop back on itself. Use Repeat or For each to loop.' }; if (seen.has(c)) continue; seen.add(c); this.ir.edges.forEach((e) => { if (e.from.node === c) st.push(e.to.node); }); }
      return { ok: true };
    }
    freePort(id) {
      const n = this.node(id); if (!n) return null;
      const ports = F.portsOf(n);
      const next = ports.find((p) => p.id === 'next');
      const pref = FAN(n) ? ports.map((p) => p.id) : ['next'].concat(ports.map((p) => p.id).filter((p) => p !== 'next'));
      for (const p of pref) if (ports.some((x) => x.id === p) && !F.edgeFrom(this.ir, id, p)) return p;
      return next ? 'next' : (ports[0] ? ports[0].id : null);
    }
    insertNode(type, target, config) {
      const m = MANIFESTS[type];
      if (m.kind === 'trigger' && this.ir.nodes.some((n) => n.kind === 'trigger')) { toast('A workflow can have only one trigger.'); return null; }
      let newId = null;
      this.mutate(null, (ir) => {
        const n = F.makeNode(ir, type, config); ir.nodes.push(n); newId = n.id;
        if (target && target.from) {
          const old = F.edgeFrom(ir, target.from, target.port);
          F.connect(ir, target.from, target.port, n.id);
          if (old) {
            const hasNext = F.portsOf(n).some((p) => p.id === 'next');
            if (hasNext) F.connect(ir, n.id, 'next', old.to.node);
          }
          const pos = ir.ui.layout[target.from] || { x: 24, y: 24 };
          const pIdx = Math.max(0, F.portsOf(F.nodeById(ir, target.from)).findIndex((p) => p.id === target.port));
          ir.ui.layout[n.id] = { x: pos.x + (target.port === 'next' ? 0 : pIdx * (W + 28)), y: pos.y + H + 46 };
          if (old) this.pushDownBelow(ir, n.id, H + 46);
        } else {
          const c = this.viewCenter();
          ir.ui.layout[n.id] = { x: Math.round(c.x - W / 2), y: Math.round(c.y - H / 2) };
        }
        this.resolveOverlap(ir, n.id);
      });
      this.select(newId);
      return newId;
    }
    pushDownBelow(ir, afterId, dy) {
      // shift the chain that follows the inserted node down so nothing overlaps
      const seen = new Set([afterId]); const st = ir.edges.filter((e) => e.from.node === afterId).map((e) => e.to.node);
      while (st.length) { const c = st.pop(); if (seen.has(c)) continue; seen.add(c); const p = ir.ui.layout[c]; if (p) p.y += dy; ir.edges.forEach((e) => { if (e.from.node === c) st.push(e.to.node); }); }
    }
    resolveOverlap(ir, id) {
      const p = ir.ui.layout[id]; if (!p) return;
      for (let i = 0; i < 40; i++) {
        const hit = ir.nodes.some((o) => o.id !== id && ir.ui.layout[o.id] && Math.abs(ir.ui.layout[o.id].x - p.x) < W - 8 && Math.abs(ir.ui.layout[o.id].y - p.y) < H - 6);
        if (!hit) break; p.x += 24; p.y += 24;
      }
    }
    deleteNode(id) {
      const n = this.node(id); if (!n) return;
      const kids = F.portsOf(n).filter((p) => p.id !== 'next' && F.edgeFrom(this.ir, id, p.id));
      const run = (subtree) => {
        this.mutate(null, (ir) => {
          if (subtree) {
            const del = new Set(); const st = [id];
            while (st.length) { const c = st.pop(); if (del.has(c)) continue; del.add(c); const cn = F.nodeById(ir, c); if (!cn) continue; ir.edges.forEach((e) => { if (e.from.node === c && !(c === id && e.from.port === 'next')) st.push(e.to.node); }); }
            const nxt = F.edgeFrom(ir, id, 'next'); const inc = ir.edges.find((e) => e.to.node === id);
            del.forEach((d) => F.removeNode(ir, d, false));
            if (inc && nxt && !del.has(nxt.to.node)) F.connect(ir, inc.from.node, inc.from.port, nxt.to.node);
          } else F.removeNode(ir, id, true);
        });
        if (this.selected === id) this.selected = null;
      };
      if (kids.length) {
        return U.choiceDialog('Delete "' + labelOf(n) + '"?', 'This step has steps inside it.', [
          { key: 'all', label: 'Delete it and everything inside', cls: 'danger' }, { key: 'one', label: 'Delete only this step (inner steps become unconnected)' },
        ]).then((k) => { if (k) run(k === 'all'); });
      }
      run(false);
    }
    select(id) { this.selected = id; this.paintSelection(); }

    /* ---------- chrome ---------- */
    build() {
      const R = this.root;
      this.backBtn = h('button', { class: 'iconbtn', 'aria-label': 'Back', onclick: () => this.back() }, icon('back'));
      this.titleEl = h('button', { class: 'title', onclick: () => this.rename(), 'aria-label': 'Rename workflow' });
      this.chip = h('button', { class: 'status-chip', onclick: () => this.openProblems() });
      this.runBtn = h('button', { class: 'iconbtn', 'aria-label': 'Test run', onclick: () => (this.running ? this.cancelRun() : this.runNow()) });
      this.moreBtn = h('button', { class: 'iconbtn', 'aria-label': 'More', onclick: () => this.openMore() }, icon('more'));
      this.tabbar = h('div', { class: 'tabbar', role: 'tablist' },
        ...[['canvas', 'graph', 'Canvas'], ['outline', 'outline', 'Outline'], ['code', 'code', 'Code']].map(([k, ic, l]) => h('button', { role: 'tab', dataset: { tab: k }, onclick: () => this.switchTab(k) }, icon(ic, 18), l)));
      this.tabbar.appendChild(this.chip);
      this.pane = h('div', { class: 'pane' });
      add(R, [h('div', { class: 'editor-head' }, this.backBtn, this.titleEl, this.runBtn, this.moreBtn), this.tabbar, this.pane]);
    }
    renderChrome() {
      this.titleEl.replaceChildren(h('b', null, this.ir.workflow.name), h('span', null, F.triggerSummary(this.ir) + ' · rev ' + this.ir.workflow.revision));
      const v = this.val; const e = v ? v.errors.length : 0, w = v ? v.warnings.length : 0;
      this.chip.className = 'status-chip ' + (e ? 'err' : w ? 'warn' : 'ok');
      this.chip.replaceChildren(icon(e ? 'alert' : w ? 'alert' : 'check', 15), e ? e + (e === 1 ? ' problem' : ' problems') : w ? w + (w === 1 ? ' warning' : ' warnings') : 'Valid');
      this.chip.setAttribute('aria-label', 'Validation: ' + this.chip.textContent);
      this.runBtn.replaceChildren(icon(this.running ? 'stop' : 'play'));
      this.runBtn.style.color = this.running ? 'var(--err)' : 'var(--accent)';
      this.tabbar.querySelectorAll('[data-tab]').forEach((b) => b.setAttribute('aria-selected', b.dataset.tab === this.tab ? 'true' : 'false'));
      if (this.undoBtn) { this.undoBtn.disabled = !this.undo.length; this.redoBtn.disabled = !this.redo.length; }
    }
    switchTab(t) {
      if (t === this.tab) return;
      const go = () => { this.tab = t; this.showTab(t); };
      if (this.tab === 'code' && this.code && this.code.dirty()) { this.code.leave(go); return; }
      go();
    }
    showTab(t) {
      this.tab = t; clear(this.pane); this.code = null; this.onValidated = null;
      if (t === 'canvas') this.buildCanvas(); else if (t === 'outline') this.buildOutline(); else F.ui.buildCode(this);
      this.renderChrome();
    }
    renderView() { if (this.tab === 'canvas') this.renderCanvas(); else if (this.tab === 'outline') this.renderOutline(); }
    back() {
      const done = () => { this.saveDebounced.flush(); this.close(); };
      if (this.tab === 'code' && this.code && this.code.dirty()) { this.code.leave(done); return; }
      done();
    }
    close() {
      this.popBack(); this.unsub(); this.saveDebounced.flush();
      try { if (!this.revalidate().errors.length || true) { const c = F.store.commitRevision(JSON.parse(JSON.stringify(this.ir))); this.ir.workflow.revision = c.workflow.revision; } } catch (e) { /* ignore */ }
      this.root.remove();
      if (F.ui.refreshHome) F.ui.refreshHome();
    }
    async rename() {
      const n = await U.promptDialog('Rename workflow', this.ir.workflow.name, 'Workflow name');
      if (n) this.mutate(null, (ir) => { ir.workflow.name = n; });
    }

    /* ---------- canvas ---------- */
    buildCanvas() {
      this.viewport = h('div', { class: 'viewport', role: 'application', 'aria-label': 'Workflow canvas. Use the Outline tab for a list view.' });
      this.world = h('div', { class: 'world' });
      this.edgesSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); this.edgesSvg.setAttribute('class', 'edges');
      this.world.appendChild(this.edgesSvg);
      this.nodesLayer = h('div'); this.world.appendChild(this.nodesLayer);
      this.viewport.appendChild(this.world);
      this.undoBtn = h('button', { class: 'iconbtn', 'aria-label': 'Undo', onclick: () => this.doUndo() }, icon('undo'));
      this.redoBtn = h('button', { class: 'iconbtn', 'aria-label': 'Redo', onclick: () => this.doRedo() }, icon('redo'));
      const tools = h('div', { class: 'canvas-tools' },
        h('div', { class: 'grp' }, this.undoBtn, this.redoBtn),
        h('button', { class: 'btn primary', onclick: () => this.openPalette(this.defaultTarget()) }, icon('plus', 18), 'Add step'),
        h('div', { class: 'grp' },
          h('button', { class: 'iconbtn', 'aria-label': 'Fit to screen', onclick: () => this.fit() }, icon('fit')),
          h('button', { class: 'iconbtn', 'aria-label': 'Auto-arrange', onclick: () => this.autoArrange() }, icon('wand'))));
      this.hint = h('div', { class: 'hint hide' });
      this.minimap = h('div', { class: 'minimap hide', 'aria-hidden': 'true' });
      add(this.pane, [this.viewport, this.minimap, this.hint, tools]);
      this.bindGestures();
      this.renderCanvas();
      requestAnimationFrame(() => { if (!this.fitted) { this.fit(); this.fitted = true; } else this.applyVp(); });
      this.onValidated = () => this.paintBadges();
    }
    defaultTarget() {
      const sel = this.selected && this.node(this.selected);
      if (sel) { const p = this.freePort(sel.id); if (p && F.portsOf(sel).some((x) => x.id === p)) return { from: sel.id, port: p }; }
      // otherwise: after the last node of the main chain
      const trig = this.ir.nodes.find((n) => n.kind === 'trigger'); if (!trig) return null;
      let cur = trig.id; const seen = new Set();
      for (;;) { seen.add(cur); const e = F.edgeFrom(this.ir, cur, 'next'); if (!e || seen.has(e.to.node)) break; cur = e.to.node; }
      const n = this.node(cur);
      return n && F.portsOf(n).some((p) => p.id === 'next') ? { from: cur, port: 'next' } : null;
    }
    viewCenter() { const r = this.viewport ? this.viewport.getBoundingClientRect() : { width: 360, height: 500 }; return { x: (r.width / 2 - this.vp.x) / this.vp.k, y: (r.height / 2 - this.vp.y) / this.vp.k }; }
    applyVp() {
      this.world.style.transform = 'translate(' + this.vp.x + 'px,' + this.vp.y + 'px) scale(' + this.vp.k + ')';
      this.viewport.style.backgroundPosition = this.vp.x + 'px ' + this.vp.y + 'px';
      this.viewport.style.backgroundSize = 24 * this.vp.k + 'px ' + 24 * this.vp.k + 'px';
      this.paintMinimap();
    }
    bounds() {
      const L = this.ir.ui.layout; const ids = this.ir.nodes.filter((n) => L[n.id]);
      if (!ids.length) return { x: 0, y: 0, w: 300, h: 300 };
      let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
      ids.forEach((n) => { const p = L[n.id]; x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x + W); y1 = Math.max(y1, p.y + H + 22); });
      return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
    }
    fit() {
      const r = this.viewport.getBoundingClientRect(); const b = this.bounds();
      const k = Math.max(0.4, Math.min(1, (r.width - 32) / b.w, (r.height - 150) / b.h));
      this.vp.k = k; this.vp.x = (r.width - b.w * k) / 2 - b.x * k; this.vp.y = Math.max(16, (r.height - 110 - b.h * k) / 2) - b.y * k + 16;
      this.applyVp();
    }
    focusNode(id) {
      const p = this.ir.ui.layout[id]; if (!p || !this.viewport) return;
      const r = this.viewport.getBoundingClientRect();
      this.vp.x = r.width / 2 - (p.x + W / 2) * this.vp.k; this.vp.y = r.height / 3 - (p.y + H / 2) * this.vp.k; this.applyVp();
    }
    autoArrange() { this.mutate(null, (ir) => { ir.ui.layout = F.autoLayout(ir); }); this.fit(); toast('Steps rearranged.'); }
    visPorts(n) {
      const ports = F.portsOf(n); if (!FAN(n)) return ports;
      let free = false;
      return ports.filter((p) => { if (p.id === 'next' || p.id === 'default' || F.edgeFrom(this.ir, n.id, p.id)) return true; if (free) return false; free = true; return true; });
    }
    wOf(n) { return FAN(n) ? Math.max(W, (this.visPorts(n).length + 1) * 48) : W; }
    portX(n, id) { const ports = this.visPorts(n); const i = ports.findIndex((p) => p.id === id); return (this.wOf(n) * (i + 1)) / (ports.length + 1); }
    edgePath(e) {
      const L = this.ir.ui.layout; const a = this.node(e.from.node), b = this.node(e.to.node);
      if (!a || !b || !L[a.id] || !L[b.id]) return null;
      const x1 = L[a.id].x + this.portX(a, e.from.port), y1 = L[a.id].y + H, x2 = L[b.id].x + this.wOf(b) / 2, y2 = L[b.id].y;
      const dy = Math.max(30, Math.abs(y2 - y1) / 2);
      return { d: 'M' + x1 + ' ' + y1 + ' C' + x1 + ' ' + (y1 + dy) + ' ' + x2 + ' ' + (y2 - dy) + ' ' + x2 + ' ' + y2, mx: (x1 + x2) / 2, my: (y1 + y2) / 2 };
    }
    renderCanvas() {
      if (!this.nodesLayer) return;
      clear(this.nodesLayer); this.nodeEls = {};
      if (this.canvasHint) { this.canvasHint.remove(); this.canvasHint = null; }
      if (!this.ir.nodes.length && this.viewport) { this.canvasHint = h('div', { class: 'canvashint', onpointerdown: (e) => e.stopPropagation(), ontouchstart: (e) => e.stopPropagation(), onwheel: (e) => e.stopPropagation() }, icon('plus', 28), h('h2', null, 'Start with a trigger'), h('p', null, 'A trigger decides when this workflow runs.'), h('button', { class: 'btn primary', onclick: () => this.openPalette(this.defaultTarget()) }, 'Choose a trigger')); this.viewport.appendChild(this.canvasHint); }
      const L = this.ir.ui.layout;
      for (const n of this.ir.nodes) {
        const p = L[n.id] || { x: 0, y: 0 };
        const m = MANIFESTS[n.type];
        const el = h('div', { class: 'node', dataset: { id: n.id }, style: { left: p.x + 'px', top: p.y + 'px' }, role: 'button', tabindex: '0', 'aria-label': labelOf(n) + '. ' + summaryOf(n) });
        add(el, [tile(n), h('div', { class: 'txt' }, h('div', { class: 'nm' }, labelOf(n)), h('div', { class: 'sm' }, summaryOf(n))), h('div', { class: 'rs' }, icon('check'))]);
        if (n.kind !== 'trigger') el.appendChild(h('div', { class: 'port in', dataset: { port: 'in' } }));
        const ports = m ? this.visPorts(n) : []; const NW = this.wOf(n); if (NW !== W) el.style.width = NW + 'px';
        ports.forEach((pt, i) => {
          const used = !!F.edgeFrom(this.ir, n.id, pt.id);
          el.appendChild(h('div', { class: 'port out' + (used ? ' used' : ''), dataset: { port: pt.id }, style: { left: (NW * (i + 1)) / (ports.length + 1) - 7 + 'px' }, role: 'button', 'aria-label': 'Connect from ' + (pt.label || 'next') }));
          if (pt.label && ports.length > 1) el.appendChild(h('div', { class: 'plabel', style: { left: (NW * (i + 1)) / (ports.length + 1) + 'px' } }, n.type === 'flow.parallel' ? pt.label.replace(/^at once /, '').replace(/^after all$/, 'after') : pt.label));
        });
        el.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); this.select(n.id); this.openConfig(n.id); } });
        this.nodesLayer.appendChild(el); this.nodeEls[n.id] = el;
      }
      this.renderEdges(); this.paintSelection(); this.paintBadges(); this.paintLive(); this.paintMinimap();
    }
    renderEdges() {
      const svg = this.edgesSvg; clear(svg);
      for (const e of this.ir.edges) {
        const p = this.edgePath(e); if (!p) continue;
        const sel = this.selEdge === e.id;
        svg.appendChild(Object.assign(document.createElementNS('http://www.w3.org/2000/svg', 'path'), {}));
        const path = svg.lastChild; path.setAttribute('d', p.d); if (sel) path.setAttribute('class', 'sel');
        const hit = document.createElementNS('http://www.w3.org/2000/svg', 'path'); hit.setAttribute('d', p.d); hit.setAttribute('class', 'hit'); hit.dataset.edge = e.id;
        svg.appendChild(hit);
      }
    }
    paintSelection() {
      if (this.nodeEls) for (const id in this.nodeEls) this.nodeEls[id].classList.toggle('sel', id === this.selected);
      if (this.tab === 'outline') this.renderOutline();
    }
    paintBadges() {
      if (!this.nodeEls || !this.val) return;
      for (const id in this.nodeEls) {
        const el = this.nodeEls[id]; const old = el.querySelector('.badge'); if (old) old.remove();
        const ds = this.diagsFor(id); const er = ds.filter((d) => d.severity === 'error').length;
        if (ds.length) el.appendChild(h('div', { class: 'badge' + (er ? '' : ' warn'), title: ds[0].message }, er ? er : '!'));
      }
    }
    paintLive() { if (!this.nodeEls) return; for (const id in this.nodeEls) { const s = this.live[id]; if (s) this.nodeEls[id].dataset.rs = s; else delete this.nodeEls[id].dataset.rs; } }
    paintMinimap() {
      if (!this.minimap) return;
      const many = this.ir.nodes.length > 7; this.minimap.classList.toggle('hide', !many); if (!many) return;
      clear(this.minimap); const b = this.bounds(); const s = Math.min(84 / b.w, 112 / b.h);
      const L = this.ir.ui.layout;
      this.ir.nodes.forEach((n) => { const p = L[n.id]; if (p) this.minimap.appendChild(h('i', { style: { left: 4 + (p.x - b.x) * s + 'px', top: 4 + (p.y - b.y) * s + 'px', width: W * s + 'px', height: H * s + 'px' } })); });
      const r = this.viewport.getBoundingClientRect();
      this.minimap.appendChild(h('b', { style: { left: 4 + (-this.vp.x / this.vp.k - b.x) * s + 'px', top: 4 + (-this.vp.y / this.vp.k - b.y) * s + 'px', width: r.width / this.vp.k * s + 'px', height: r.height / this.vp.k * s + 'px' } }));
    }
    bindGestures() {
      const vpEl = this.viewport; const ptrs = new Map(); let mode = null, start = null, pinch = null, drag = null, conn = null, moved = false;
      const worldPt = (cx, cy) => { const r = vpEl.getBoundingClientRect(); return { x: (cx - r.left - this.vp.x) / this.vp.k, y: (cy - r.top - this.vp.y) / this.vp.k }; };
      vpEl.addEventListener('wheel', (e) => { e.preventDefault(); const k0 = this.vp.k; const k = Math.max(0.3, Math.min(2, k0 * (e.deltaY < 0 ? 1.1 : 0.9))); const r = vpEl.getBoundingClientRect(); const mx = e.clientX - r.left, my = e.clientY - r.top; this.vp.x = mx - (mx - this.vp.x) * (k / k0); this.vp.y = my - (my - this.vp.y) * (k / k0); this.vp.k = k; this.applyVp(); }, { passive: false });
      vpEl.addEventListener('pointerdown', (e) => {
        vpEl.setPointerCapture(e.pointerId); ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), k: this.vp.k, cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2, vx: this.vp.x, vy: this.vp.y }; mode = 'pinch'; drag = null; conn = null; this.removeLive(); return; }
        moved = false; start = { x: e.clientX, y: e.clientY, vx: this.vp.x, vy: this.vp.y };
        const portEl = e.target.closest && e.target.closest('.port.out'); const nodeEl = e.target.closest && e.target.closest('.node'); const hit = e.target.dataset && e.target.dataset.edge;
        if (portEl && nodeEl) { mode = 'conn'; conn = { from: nodeEl.dataset.id, port: portEl.dataset.port }; }
        else if (nodeEl) { mode = 'node'; const id = nodeEl.dataset.id; const p = this.ir.ui.layout[id]; drag = { id, ox: p.x, oy: p.y, snap: this.snapshot() }; }
        else if (hit) { mode = 'edge'; start.edge = hit; }
        else mode = 'pan';
      });
      vpEl.addEventListener('pointermove', (e) => {
        if (!ptrs.has(e.pointerId)) return; ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (mode === 'pinch' && ptrs.size >= 2 && pinch) {
          const [a, b] = [...ptrs.values()]; const d = Math.hypot(a.x - b.x, a.y - b.y); const k = Math.max(0.3, Math.min(2, pinch.k * d / pinch.d));
          const r = vpEl.getBoundingClientRect(); const cx = (a.x + b.x) / 2 - r.left, cy = (a.y + b.y) / 2 - r.top; const px = pinch.cx - r.left, py = pinch.cy - r.top;
          this.vp.x = cx - (px - pinch.vx) * (k / pinch.k); this.vp.y = cy - (py - pinch.vy) * (k / pinch.k); this.vp.k = k; this.applyVp(); return;
        }
        if (!start) return;
        const dx = e.clientX - start.x, dy = e.clientY - start.y;
        if (!moved && Math.hypot(dx, dy) > 7) moved = true;
        if (mode === 'pan' && moved) { this.vp.x = start.vx + dx; this.vp.y = start.vy + dy; this.applyVp(); }
        else if (mode === 'node' && moved) {
          const p = this.ir.ui.layout[drag.id]; p.x = Math.round(drag.ox + dx / this.vp.k); p.y = Math.round(drag.oy + dy / this.vp.k);
          const el = this.nodeEls[drag.id]; el.style.left = p.x + 'px'; el.style.top = p.y + 'px'; this.renderEdges(); this.paintMinimap();
        } else if (mode === 'conn' && moved) {
          this.removeLive(); const a = this.node(conn.from); const L = this.ir.ui.layout[a.id]; const w = worldPt(e.clientX, e.clientY);
          const x1 = L.x + this.portX(a, conn.port), y1 = L.y + H; const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
          path.setAttribute('class', 'live'); path.setAttribute('d', 'M' + x1 + ' ' + y1 + ' C' + x1 + ' ' + (y1 + 40) + ' ' + w.x + ' ' + (w.y - 40) + ' ' + w.x + ' ' + w.y); this.edgesSvg.appendChild(path);
          const under = document.elementFromPoint(e.clientX, e.clientY); const tn = under && under.closest && under.closest('.node');
          for (const id in this.nodeEls) this.nodeEls[id].classList.toggle('target', !!tn && tn.dataset.id === id && this.canConnect(conn.from, conn.port, id).ok);
        }
      });
      const end = (e) => {
        ptrs.delete(e.pointerId);
        if (mode === 'pinch') { if (ptrs.size < 2) { mode = null; pinch = null; } return; }
        if (ptrs.size) return;
        if (mode === 'node') {
          if (moved) { this.undo.push(drag.snap); this.redo = []; this.ir.ui.manual = true; this.afterChange(true); this.renderEdges(); }
          else { this.onNodeTap(drag.id); }
        } else if (mode === 'conn') {
          this.removeLive(); for (const id in this.nodeEls) this.nodeEls[id].classList.remove('target');
          if (moved) { const under = document.elementFromPoint(e.clientX, e.clientY); const tn = under && under.closest && under.closest('.node'); if (tn) this.tryConnect(conn.from, conn.port, tn.dataset.id); }
          else this.toggleConnectMode(conn.from, conn.port);
        } else if (mode === 'edge' && !moved) this.onEdgeTap(start.edge, e);
        else if (mode === 'pan' && !moved) { this.clearConnectMode(); this.selEdge = null; this.hidePop(); this.select(null); this.renderEdges(); }
        mode = null; start = null; drag = null; conn = null;
      };
      vpEl.addEventListener('pointerup', end); vpEl.addEventListener('pointercancel', end);
    }
    removeLive() { const l = this.edgesSvg.querySelector('path.live'); if (l) l.remove(); }
    onNodeTap(id) {
      if (this.connectFrom) { const { from, port } = this.connectFrom; this.clearConnectMode(); this.tryConnect(from, port, id); return; }
      this.select(id); this.openConfig(id);
    }
    toggleConnectMode(from, port) {
      if (this.connectFrom && this.connectFrom.from === from && this.connectFrom.port === port) { this.clearConnectMode(); return; }
      this.connectFrom = { from, port };
      this.hint.classList.remove('hide'); clear(this.hint); add(this.hint, [icon('link', 18), h('div', { class: 'grow' }, 'Tap the step this should lead to'), h('button', { class: 'btn small', onclick: () => this.clearConnectMode() }, 'Cancel')]);
      for (const id in this.nodeEls) { const ok = this.canConnect(from, port, id).ok; this.nodeEls[id].classList.toggle('target', ok); this.nodeEls[id].classList.toggle('dim', !ok && id !== from); }
    }
    clearConnectMode() { this.connectFrom = null; if (this.hint) this.hint.classList.add('hide'); if (this.nodeEls) for (const id in this.nodeEls) this.nodeEls[id].classList.remove('target', 'dim'); }
    tryConnect(from, port, to) {
      const r = this.canConnect(from, port, to);
      if (!r.ok) { toast(r.reason, { high: true, ms: 4800 }); return false; }
      this.mutate(null, (ir) => F.connect(ir, from, port, to));
      return true;
    }
    onEdgeTap(edgeId, ev) {
      this.selEdge = edgeId; this.renderEdges(); this.hidePop();
      const e = this.ir.edges.find((x) => x.id === edgeId); if (!e) return;
      const r = this.viewport.getBoundingClientRect();
      this.pop = h('div', { class: 'popover', style: { left: Math.max(8, Math.min(r.width - 150, ev.clientX - r.left - 70)) + 'px', top: Math.max(8, ev.clientY - r.top - 54) + 'px' } },
        h('button', { class: 'btn small danger', onclick: () => { this.hidePop(); this.selEdge = null; this.mutate(null, (ir) => { ir.edges = ir.edges.filter((x) => x.id !== edgeId); }); } }, icon('x', 16), 'Disconnect'));
      this.viewport.parentNode.appendChild(this.pop);
    }
    hidePop() { if (this.pop) { this.pop.remove(); this.pop = null; } }

    /* ---------- outline (accessible list view) ---------- */
    buildOutline() {
      this.outlineEl = h('div', { class: 'outline' });
      this.pane.appendChild(this.outlineEl); this.renderOutline();
      this.onValidated = () => this.renderOutline();
    }
    renderOutline() {
      if (!this.outlineEl) return;
      const top = this.outlineEl.scrollTop; clear(this.outlineEl);
      const trig = this.ir.nodes.find((n) => n.kind === 'trigger');
      if (!trig) {
        add(this.outlineEl, [h('div', { class: 'empty' }, icon('plus', 28), h('h2', null, 'Start with a trigger'), h('p', null, 'Every workflow begins with one trigger that decides when it runs.'), h('button', { class: 'btn primary', onclick: () => this.openPalette(null, 'Triggers') }, 'Choose a trigger'))]);
      } else this.renderChainOutline(trig.id, this.outlineEl, new Set());
      const orphans = this.ir.nodes.filter((n) => { const seen = new Set(); F.walk(this.ir, (x) => seen.add(x.id)); return !seen.has(n.id); });
      if (orphans.length) {
        add(this.outlineEl, [h('div', { class: 'section-label' }, 'Not connected (these never run)'), ...orphans.map((n) => this.stepRow(n))]);
      }
      this.outlineEl.scrollTop = top;
    }
    stepRow(n) {
      const ds = this.diagsFor(n.id); const er = ds.some((d) => d.severity === 'error');
      return h('button', { class: 'ostep' + (this.selected === n.id ? ' sel' : ''), onclick: () => { this.select(n.id); this.openConfig(n.id); }, 'aria-label': labelOf(n) + '. ' + summaryOf(n) + (ds.length ? '. ' + ds[0].message : '') },
        tile(n), h('div', { class: 'grow' }, h('div', { class: 'nm' }, labelOf(n)), h('div', { class: 'sm' }, summaryOf(n)), ds.length ? h('div', { style: { fontSize: '12px', color: er ? 'var(--err)' : 'var(--warn)', marginTop: '2px' } }, ds[0].message) : null), this.live[n.id] ? h('span', { class: 'pill ' + (this.live[n.id] === 'FAILED' ? 'err' : this.live[n.id] === 'RUNNING' ? 'run' : 'ok') }, this.live[n.id].toLowerCase()) : icon('chevron', 18));
    }
    renderChainOutline(id, into, seen) {
      let cur = id; let last = null;
      while (cur && !seen.has(cur)) {
        seen.add(cur); const n = this.node(cur); if (!n) break; last = n;
        into.appendChild(this.stepRow(n));
        let freeShown = false;
        for (const p of F.portsOf(n)) {
          if (p.id === 'next') continue;
          if (FAN(n) && p.id !== 'default' && !F.edgeFrom(this.ir, cur, p.id)) { if (freeShown) continue; freeShown = true; }
          const box = h('div', { class: 'obranch' }, h('div', { class: 'bl' }, p.label || p.id));
          const e = F.edgeFrom(this.ir, cur, p.id);
          if (e) this.renderChainOutline(e.to.node, box, seen);
          else box.appendChild(this.addBtn({ from: cur, port: p.id }));
          into.appendChild(box);
        }
        const nx = F.edgeFrom(this.ir, cur, 'next');
        cur = nx ? nx.to.node : null;
        if (!cur) break;
      }
      if (last && F.portsOf(last).some((p) => p.id === 'next') && !F.edgeFrom(this.ir, last.id, 'next')) into.appendChild(this.addBtn({ from: last.id, port: 'next' }));
      else if (last && F.portsOf(last).some((p) => p.id !== 'next') === false && MANIFESTS[last.type] && MANIFESTS[last.type].kind === 'terminal') { /* terminal: nothing can follow */ }
      // chains ending in a branching node get the add button on that node's next
    }
    addBtn(target) { return h('button', { class: 'oadd', onclick: () => this.openPalette(target) }, icon('plus', 16), 'Add step'); }

    /* ---------- palette ---------- */
    openPalette(target, cat) {
      const hasTrigger = this.ir.nodes.some((n) => n.kind === 'trigger');
      let adv = !!F.store.settings().showAdvanced;
      const pool = (all) => Object.values(MANIFESTS).filter((m) => !m.hidden && (all || adv || !F.isAdvanced(m.type)) && !(m.kind === 'trigger' && hasTrigger));
      const visible = () => pool(false);
      const hiddenAdv = (cats) => (adv ? [] : pool(true).filter((m) => F.isAdvanced(m.type) && (!cats || cats.indexOf(m.category) >= 0)));
      const setAdv = (v) => { adv = v; F.store.saveSettings({ showAdvanced: v }); draw(); };
      const advCard = (cats) => { const hid = hiddenAdv(cats); if (adv) return h('button', { class: 'advnote', onclick: () => setAdv(false) }, 'Hide advanced steps'); if (!hid.length) return null; return h('button', { class: 'advcard', onclick: () => setAdv(true) }, h('div', { class: 'grow' }, h('div', { class: 't' }, hid.length + ' advanced step' + (hid.length === 1 ? ' is' : 's are') + ' hidden'), h('div', { class: 'd' }, hid.slice(0, 5).map((m) => m.label).join(', ') + (hid.length > 5 ? '…' : '')) ), h('span', { class: 'advgo' }, 'Show')); };
      const famOf = (m) => F.FAMILIES.find((f) => f.cats.indexOf(m.category) >= 0) || F.FAMILIES[0];
      let q = '', view = cat ? (F.FAMILIES.find((f) => f.cats.indexOf(cat) >= 0) || {}).id || 'home' : 'home';
      if (!hasTrigger && !cat) view = 'home';
      const recent = () => { try { return JSON.parse(localStorage.getItem('flow.recentSteps') || '[]').filter((t) => MANIFESTS[t] && !MANIFESTS[t].hidden && !(MANIFESTS[t].kind === 'trigger' && hasTrigger)).slice(0, 6); } catch (e) { return []; } };
      const remember = (t) => { try { localStorage.setItem('flow.recentSteps', JSON.stringify([t].concat(JSON.parse(localStorage.getItem('flow.recentSteps') || '[]').filter((x) => x !== t)).slice(0, 12))); } catch (e) { /* ignore */ } };
      const oneLine = (m) => { const t = String(m.doc || '').replace(/\s+/g, ' '); const first = (t.match(/^.*?[.!?](\s|$)/) || [t])[0].trim(); return first.length > 96 ? first.slice(0, 93).replace(/\s+\S*$/, '') + '…' : first; };
      const listEl = h('div', { class: 'palbody' });
      const search = h('input', { class: 'input', placeholder: 'Search all steps: “battery”, “email”, “photo”…', 'aria-label': 'Search steps', oninput: (e) => { q = e.target.value.trim().toLowerCase(); draw(); } });
      const sh = sheet({ title: 'Add a step', tall: true, content: [h('div', { class: 'search' }, icon('search', 18), search), listEl] });
      if (listEl.parentNode) listEl.parentNode.classList.add('fixbody');
      const pick = (m) => { remember(m.type); sh.close(); this.addFromPalette(m.type, target); };
      const row = (m, showFam) => h('button', { class: 'pal', onclick: () => pick(m) }, h('div', { class: 'tile k-' + m.category.replace(/\W+/g, '') }, icon(m.icon)),
        h('div', { class: 'grow' }, h('div', { class: 't' }, m.label), h('div', { class: 'd' }, oneLine(m))), showFam ? h('span', { class: 'palcat' }, m.category) : (F.isAdvanced(m.type) ? h('span', { class: 'palcat adv' }, 'Advanced') : null));
      const score = (m, words) => { const hay = (m.label + ' ' + m.type + ' ' + m.category + ' ' + m.doc).toLowerCase(); let sc = 0; for (const w of words) { if (!hay.includes(w)) return -1; sc += m.label.toLowerCase().startsWith(w) ? 6 : m.label.toLowerCase().includes(w) ? 4 : m.type.toLowerCase().includes(w) ? 3 : 1; } return sc; };
      const draw = () => {
        clear(listEl);
        if (q) {
          const words = q.split(/\s+/).filter(Boolean);
          const res = visible().map((m) => [score(m, words), m]).filter((x) => x[0] >= 0).sort((x, y) => y[0] - x[0] || x[1].label.localeCompare(y[1].label));
          if (!res.length) { listEl.appendChild(h('div', { class: 'empty' }, 'No step matches “' + q + '”. Try a shorter word, or browse the groups.')); const ac = !adv && pool(true).some((m) => F.isAdvanced(m.type) && score(m, words) >= 0) ? h('button', { class: 'advcard', onclick: () => setAdv(true) }, h('div', { class: 'grow' }, h('div', { class: 't' }, 'Advanced steps match'), h('div', { class: 'd' }, pool(true).filter((m) => F.isAdvanced(m.type) && score(m, words) >= 0).slice(0, 4).map((m) => m.label).join(', '))), h('span', { class: 'advgo' }, 'Show')) : null; if (ac) listEl.appendChild(ac); return; }
          listEl.appendChild(h('div', { class: 'palsub' }, res.length + (res.length === 1 ? ' step' : ' steps')));
          res.slice(0, 60).forEach((x) => listEl.appendChild(row(x[1], true)));
          if (res.length > 60) listEl.appendChild(h('div', { class: 'empty' }, 'Showing the best 60. Type more to narrow it down.'));
          if (!adv && pool(true).some((m) => F.isAdvanced(m.type) && score(m, words) >= 0)) listEl.appendChild(advCard(null));
          return;
        }
        if (view !== 'home') {
          const fam = F.FAMILIES.find((f) => f.id === view);
          const strip = h('div', { class: 'palchips', role: 'tablist', 'aria-label': 'Step groups' });
          const mk = (label, id, on) => h('button', { class: 'pchip' + (on ? ' on' : ''), role: 'tab', 'aria-selected': on ? 'true' : 'false', onclick: () => { view = id; draw(); } }, label);
          const allChip = mk('All', 'home', false); allChip.classList.add('pall');
          F.FAMILIES.forEach((f) => { if (f.id === 'start' && hasTrigger) return; if (!visible().some((m) => f.cats.indexOf(m.category) >= 0)) return; strip.appendChild(mk(f.title, f.id, f.id === view)); });
          listEl.appendChild(h('div', { class: 'palhead2' }, h('div', { class: 'palrow' }, allChip, strip), h('div', { class: 'palhead-d' }, fam.hint)));
          setTimeout(() => { const on = strip.querySelector('.on'); if (on) { try { strip.scrollLeft += on.getBoundingClientRect().left - strip.getBoundingClientRect().left - 4; } catch (e) { /* ignore */ } } }, 30);
          fam.cats.forEach((c) => {
            const ms = visible().filter((m) => m.category === c); if (!ms.length) return;
            if (fam.cats.length > 1) listEl.appendChild(h('div', { class: 'palsub' }, c));
            ms.forEach((m) => listEl.appendChild(row(m, false)));
          });
          { const ac = advCard(fam.cats); if (ac) listEl.appendChild(ac); }
          return;
        }
        if (!hasTrigger) {
          const tf = F.FAMILIES[0]; const n = visible().filter((m) => m.kind === 'trigger').length;
          listEl.appendChild(h('button', { class: 'startcard', onclick: () => { view = 'start'; draw(); } }, h('div', { class: 'tile fam-start' }, icon('play')), h('div', { class: 'grow' }, h('div', { class: 't' }, 'Start with a trigger'), h('div', { class: 'd' }, 'Every workflow needs one thing that makes it run: ' + tf.hint)), h('span', { class: 'palcat' }, n)));
        }
        const rc = recent();
        if (rc.length) { listEl.appendChild(h('div', { class: 'palsub' }, 'Recently used')); const w = h('div', { class: 'chips scroll', style: { margin: '0 0 10px' } }); rc.forEach((t) => w.appendChild(h('button', { class: 'chip', onclick: () => pick(MANIFESTS[t]) }, MANIFESTS[t].label))); listEl.appendChild(w); }
        listEl.appendChild(h('div', { class: 'palsub' }, 'Browse by what you want to do'));
        const grid = h('div', { class: 'famgrid' });
        F.FAMILIES.filter((f) => f.id !== 'start').forEach((f) => {
          const ms = visible().filter((m) => f.cats.indexOf(m.category) >= 0); if (!ms.length) return;
          grid.appendChild(h('button', { class: 'fam', onclick: () => { view = f.id; draw(); } }, h('div', { class: 'tile fam-' + f.id }, icon(f.icon)), h('div', { class: 't' }, f.title), h('div', { class: 'd' }, f.hint), h('div', { class: 'n' }, ms.length + ' steps')));
        });
        listEl.appendChild(grid);
        { const ac = advCard(null); if (ac) listEl.appendChild(ac); }
      };
      draw();
    }
    addFromPalette(type, target) {
      const m = MANIFESTS[type];
      if (target && target.from) {
        const old = F.edgeFrom(this.ir, target.from, target.port);
        if (m.kind === 'terminal' && old && target.port === 'next') { /* terminal in the middle: the following chain would be cut off */
          U.confirmDialog('Insert "' + m.label + '" here?', 'Nothing can run after it, so the steps that follow will become unconnected.', 'Insert').then((ok) => { if (ok) this.finishAdd(type, target); });
          return;
        }
      }
      this.finishAdd(type, target);
    }
    finishAdd(type, target) {
      const id = this.insertNode(type, target); if (!id) return;
      const m = MANIFESTS[type];
      if (this.tab === 'canvas') setTimeout(() => this.focusNode(id), 30);
      if (m.fields.length) this.openConfig(id);
    }

    /* ---------- configuration sheet ---------- */
    varsBefore(id) {
      const out = new Set(['trigger']); let cur = id; const guard = new Set();
      while (cur && !guard.has(cur)) {
        guard.add(cur); const p = this.parentOf(cur); if (!p) break;
        const pn = this.node(p.node); const c = pn.config || {};
        if (c.saveAs) out.add(c.saveAs); if (pn.type === 'transform.set' && c.name) out.add(c.name);
        if (pn.type === 'loop.foreach' && p.port === 'body') out.add(c.item);
        if (pn.type === 'error.try' && p.port === 'catch') out.add(c.errorVar);
        cur = p.node;
      }
      return [...out];
    }
    openConfig(id) {
      const n = this.node(id); if (!n) return;
      const m = MANIFESTS[n.type];
      if (this.cfgSheet) this.cfgSheet.close(true);
      const body = h('div'); const errs = {};
      const sh = sheet({ title: m ? m.label : n.type, content: body, onClose: () => { this.cfgSheet = null; this.paintBadges(); } });
      this.cfgSheet = sh;
      const refreshErrors = () => { for (const k in errs) { const ds = this.diagsFor(id).filter((d) => d.field === k); errs[k].textContent = ds.length ? ds[0].message : ''; errs[k].style.display = ds.length ? '' : 'none'; const inp = errs[k].parentNode.querySelector('.input,.textarea'); if (inp) inp.classList.toggle('invalid', ds.length > 0); } };
      const prevValidated = this.onValidated; this.onValidated = () => { prevValidated && prevValidated(); refreshErrors(); };
      if (!m) {
        add(body, [h('div', { class: 'banner err' }, icon('alert', 18), h('div', null, 'This step type ("' + n.type + '") is not available in this version, so the workflow cannot run. The step was kept exactly as imported. Delete it or update Flow.'))]);
      } else {
        { const full = String(m.doc || ''); const cut = full.search(/[.!?](\s|$)/); const first = cut > 0 ? full.slice(0, cut + 1) : full; const rest = full.slice(first.length).trim();
          const dEl = h('p', { class: 'muted stepdoc' }, first);
          if (rest) { const more = h('button', { class: 'linkbtn', onclick: () => { const open = more.dataset.o !== '1'; more.dataset.o = open ? '1' : '0'; dEl.firstChild.textContent = open ? full + ' ' : first + ' '; more.textContent = open ? 'Less' : 'More'; } }, 'More'); dEl.textContent = ''; dEl.appendChild(document.createTextNode(first + ' ')); dEl.appendChild(more); }
          add(body, [dEl]); }
        const vars = this.varsBefore(id);
        const missing = F.ui.missingAccess ? F.ui.missingAccess(n.type) : [];
        if (missing.length) add(body, [h('div', { class: 'banner warn', style: { display: 'block' } }, h('div', { style: { fontWeight: 600, marginBottom: '4px' } }, 'Android switch needed'), ...missing.map((x) => h('div', { style: { margin: '6px 0' } }, h('div', { class: 'muted' }, x.how), h('button', { class: 'btn small', style: { marginTop: '6px' }, onclick: async () => { await F.ui.ensureAccess(x.kind); this.openConfig(id); } }, 'How to turn on: ' + x.label))))]);
        const wraps = [];
        const showHide = () => { const cfg = this.node(id).config || {}; wraps.forEach(([f, w]) => { w.style.display = F.whenOk(m, cfg, f) ? '' : 'none'; }); };
        const ADV = { 'If this step fails': 1, 'Only when': 1 };
        const advBox = h('div', { class: 'moreopts' }); let advCount = 0, advSet = false, advSec = null;
        let lastSec = null; for (const f of m.fields) {
          const inAdv = f.section ? !!ADV[f.section] : (advSec !== null && ADV[advSec]);
          if (f.section) advSec = f.section;
          if (f.section && f.section !== lastSec) { lastSec = f.section; if (!ADV[f.section]) body.appendChild(h('div', { class: 'section-label', style: { margin: '22px 0 6px' } }, f.section)); else advBox.appendChild(h('div', { class: 'section-label', style: { margin: '14px 0 6px' } }, f.section)); }
          const w = this.fieldEditor(n, f, vars, errs, () => { this.afterChange(true); this.renderLight(); showHide(); }); if (f.when) wraps.push([f, w]);
          if (inAdv) { advBox.appendChild(w); advCount++; { const cv = (n.config || {})[f.k]; if (cv !== undefined && cv !== '' && cv !== f.def && cv !== 0 && cv !== 'stop' && cv !== 'any') advSet = true; } } else body.appendChild(w);
        }
        if (advCount) { const det = h('details', { class: 'moredet' }, h('summary', null, 'More options'), advBox); if (advSet) det.open = true; body.appendChild(det); }
        showHide();
        // connections
        const ports = m.ports;
        if (ports.length) {
          const box = h('div', { style: { marginTop: '18px' } });
          body.appendChild(box);
          const drawConn = () => {
            clear(box);
            let freeShown = false;
            ports.forEach((p) => {
              if (FAN(n) && p.id !== 'next' && p.id !== 'default' && !F.edgeFrom(this.ir, id, p.id)) { if (freeShown) return; freeShown = true; }
              const e = F.edgeFrom(this.ir, id, p.id); const t = e ? this.node(e.to.node) : null;
              box.appendChild(h('div', { class: 'field' }, h('div', { class: 'lbl' }, ({ next: ports.length > 1 ? 'After' : 'Then', true: 'Then', false: 'Else', body: 'Each time', try: 'Try', catch: 'On error', default: 'Otherwise' })[p.id] || (/^c\d$/.test(p.id) ? 'Case ' + p.id.slice(1) : p.id)),
                h('button', { class: 'picker', onclick: () => this.pickTarget(id, p.id, drawConn) }, h('span', null, t ? labelOf(t) + ' · ' + summaryOf(t) : 'Nothing (ends here)'), icon('chevron', 18))));
            });
          };
          drawConn();
        }
        if (n.type === 'http.request' && F.curlImport) {
          const ta = h('textarea', { rows: 4, placeholder: "curl -X POST https://api.example.com/items -H 'Content-Type: application/json' -d '{\"a\":1}'", style: { width: '100%', fontFamily: 'monospace' } });
          const res = h('div', { class: 'muted', style: { marginTop: '6px', whiteSpace: 'pre-wrap' } });
          body.appendChild(h('details', { class: 'moredet' }, h('summary', null, 'Fill from a curl command'),
            h('div', { class: 'muted', style: { margin: '0 0 8px' } }, 'Paste a curl command (browser Network tab → Copy as cURL).'), ta,
            h('button', { class: 'btn small', style: { marginTop: '8px' }, onclick: () => {
              try { const r = F.curlImport(ta.value); this.mutate('curl:' + n.id, (ir) => { const nn = F.nodeById(ir, n.id); const keep = {}; ['saveAs', 'timeout', 'retries', 'retryTimes', 'retryWait', 'ifFails'].forEach((k) => { if (nn.config[k] !== undefined) keep[k] = nn.config[k]; }); nn.config = Object.assign(keep, r.config); });
                this.openConfig(n.id); toast('Filled in.' + (r.warnings.length ? ' ' + r.warnings.join(' ') : '')); } catch (e) { res.textContent = e.message; }
            } }, 'Fill in the step'), res));
        }
        if (n.kind !== 'trigger' && F.engine && F.engine.testStep) {
          const usesVars = JSON.stringify(n.config || {}).indexOf('$expr') >= 0;
          const ta = h('textarea', { rows: 3, placeholder: '{"name": "Ali"}', style: { width: '100%', fontFamily: 'monospace' } });
          const res = h('div', { class: 'tryres', style: { display: 'none' } });
          const showRes = (ok, t) => { res.style.display = ''; res.className = 'tryres ' + (ok ? 'good' : 'bad'); res.textContent = t; };
          const go = async () => {
            let vv = {}; try { if (ta.value.trim()) vv = JSON.parse(ta.value); } catch (e) { showRes(false, 'Those values are not in the right shape. Example: {"name": "Ali"}'); return; }
            if (!(await U.confirmDialog('Try “' + labelOf(n) + '” now?', 'Flow will do just this step, once, for real: ' + summaryOf(n) + '. The rest of the workflow does not run.', 'Do it'))) return;
            showRes(true, 'Running…');
            try { const x = await F.engine.testStep(this.ir, id, vv); const st = x.nodes[id] || {};
              if (x.status === 'SUCCEEDED') { const o = st.output; const empty = o === undefined || o === null || o === '' || (typeof o === 'object' && Object.keys(o).length === 0); showRes(true, 'It worked.' + (empty ? '' : ' Result: ' + F.display(o))); } else showRes(false, 'It did not work: ' + (st.error ? st.error.message : (x.error ? x.error.message : 'unknown problem'))); } catch (e) { showRes(false, 'Could not run it: ' + e.message); }
          };
          body.appendChild(h('div', { class: 'trybox' }, h('button', { class: 'btn', onclick: go }, icon('play', 18), 'Try it now'), h('span', { class: 'muted' }, 'Does just this step, once.'),
            usesVars ? h('details', { class: 'moredet', style: { flexBasis: '100%' } }, h('summary', null, 'This step uses earlier results. Pretend values (optional)'), h('div', { class: 'muted', style: { margin: '6px 0' } }, 'Write what the earlier steps would have saved, for example {"name": "Ali"}.'), ta) : null, res));
        }
        const acts = h('div', { class: 'row', style: { marginTop: '22px', flexWrap: 'wrap' } });
        if (n.kind !== 'trigger' && ports.some((p) => p.id === 'next')) acts.appendChild(h('button', { class: 'btn', onclick: () => { sh.close(); this.duplicateNode(id); } }, icon('copy', 18), 'Duplicate'));
        acts.appendChild(h('button', { class: 'btn danger', onclick: () => { sh.close(); this.deleteNode(id); } }, icon('trash', 18), 'Delete'));
        body.appendChild(acts);
      }
      if (!m) body.appendChild(h('button', { class: 'btn danger', style: { marginTop: '16px' }, onclick: () => { sh.close(); this.deleteNode(id); } }, icon('trash', 18), 'Delete step'));
      refreshErrors();
    }
    renderLight() {
      // update cards without rebuilding sheet
      if (this.tab === 'canvas' && this.nodeEls) {
        for (const n of this.ir.nodes) { const el = this.nodeEls[n.id]; if (!el) continue; const sm = el.querySelector('.sm'); if (sm) sm.textContent = summaryOf(n); }
      } else if (this.tab === 'outline') this.renderOutline();
    }
    duplicateNode(id) {
      const n = this.node(id); const p = this.freePortAfter(id);
      const newId = this.insertNode(n.type, { from: id, port: 'next' }, JSON.parse(JSON.stringify(n.config || {})));
      if (newId) toast('Duplicated.');
    }
    freePortAfter(id) { return 'next'; }
    pickTarget(id, port, redraw) {
      const cands = this.ir.nodes.filter((n) => this.canConnect(id, port, n.id).ok);
      const cur = F.edgeFrom(this.ir, id, port);
      const body = h('div');
      const sh = sheet({ title: 'Choose the next step', content: body });
      add(body, [h('button', { class: 'pal', onclick: () => { sh.close(); this.mutate(null, (ir) => { ir.edges = ir.edges.filter((e) => !(e.from.node === id && e.from.port === port)); }); redraw(); } }, h('div', { class: 'tile' }, icon('stop')), h('div', { class: 'grow' }, h('div', { class: 't' }, 'Nothing'), h('div', { class: 'd' }, 'End this branch here'))),
        h('button', { class: 'pal', onclick: () => { sh.close(); this.openPalette({ from: id, port }); } }, h('div', { class: 'tile k-Triggers' }, icon('plus')), h('div', { class: 'grow' }, h('div', { class: 't' }, 'Add a new step'), h('div', { class: 'd' }, 'Create it here and connect it'))),
        ...cands.map((n) => h('button', { class: 'pal', onclick: () => { sh.close(); this.tryConnect(id, port, n.id); redraw(); } }, tile(n), h('div', { class: 'grow' }, h('div', { class: 't' }, labelOf(n) + (cur && cur.to.node === n.id ? ' (current)' : '')), h('div', { class: 'd mono' }, summaryOf(n)))))]);
    }

    fieldEditor(n, f, vars, errs, onChange) {
      const cfg = n.config = n.config || {};
      const wrap = h('div', { class: 'field' });
      const isExprVal = (v) => v && typeof v === 'object' && !Array.isArray(v) && '$expr' in v;
      const commit = (v) => { this.mutate('cfg:' + n.id + ':' + f.k, (ir) => { const nn = F.nodeById(ir, n.id); if (v === undefined) delete nn.config[f.k]; else nn.config[f.k] = v; }); n.config = this.node(n.id).config; onChange(); };
      const label = h('label', null, f.label + (f.req ? '' : ' (optional)'));
      wrap.appendChild(label);
      const err = h('div', { class: 'error', style: { display: 'none' } }); errs[f.k] = err;
      const helpEl = f.help ? h('div', { class: 'help' }, f.help) : null;
      const cur = () => this.node(n.id).config[f.k];
      if (f.t === 'select') {
        const v = cur() !== undefined ? cur() : (f.opts.length <= 3 ? f.def : cur());
        if (f.opts.length <= 3) {
          const seg = h('div', { class: 'seg', role: 'radiogroup' }, f.opts.map(([val, lab]) => h('button', { role: 'radio', 'aria-checked': v === val ? 'true' : 'false', onclick: () => { commit(val); seg.querySelectorAll('button').forEach((b) => b.setAttribute('aria-checked', b.dataset.v === val ? 'true' : 'false')); }, dataset: { v: val } }, lab)));
          wrap.appendChild(seg);
        } else {
          const btn = h('button', { class: 'picker' }, h('span', null, (f.opts.find((o) => o[0] === v) || [v, v || 'Choose…'])[1]), icon('chevron', 18));
          btn.onclick = () => { const b = h('div'); const s = sheet({ title: f.label, content: b }); f.opts.forEach(([val, lab]) => b.appendChild(h('button', { class: 'pal', onclick: () => { s.close(); commit(val); btn.firstChild.textContent = lab; } }, h('div', { class: 'grow' }, h('div', { class: 't' }, lab))))); };
          wrap.appendChild(btn);
        }
      } else if (f.t === 'days') {
        const chips = h('div', { class: 'chips' });
        const draw = () => { const sel = F.normDays(cur()); clear(chips); F.DAY_IDS.forEach((d) => chips.appendChild(h('button', { class: 'chip', 'aria-pressed': sel.includes(d) ? 'true' : 'false', onclick: () => { const s = new Set(F.normDays(cur())); if (s.has(d)) s.delete(d); else s.add(d); commit(F.DAY_IDS.filter((x) => s.has(x))); draw(); } }, d[0].toUpperCase() + d.slice(1)))); };
        draw(); wrap.appendChild(chips);
        wrap.appendChild(h('div', { class: 'row', style: { marginTop: '8px' } }, ...[['Every day', F.DAY_IDS], ['Weekdays', F.DAY_IDS.slice(0, 5)], ['Weekends', ['sat', 'sun']]].map(([l, d]) => h('button', { class: 'btn small', onclick: () => { commit(d.slice()); draw(); } }, l))));
      } else if (f.t === 'time') {
        wrap.appendChild(h('input', { class: 'input', type: 'time', value: cur() || '', oninput: (e) => commit(e.target.value || undefined) }));
      } else if (f.t === 'kv') {
        const box = h('div'); const v0 = cur();
        if (isExprVal(v0)) {
          wrap.appendChild(h('input', { class: 'input code', value: v0.$expr, oninput: (e) => commit({ $expr: e.target.value }) })); wrap.appendChild(h('div', { class: 'help' }, 'Headers come from an expression (set in FlowScript).'));
        } else {
          let rows = Object.keys(v0 || {}).map((k) => [k, (v0 || {})[k]]);
          const ser = () => { const o = {}; rows.forEach(([k, v]) => { if (k) o[k] = v; }); commit(Object.keys(o).length ? o : undefined); };
          const draw = () => { clear(box); rows.forEach((r, i) => { const show = isExprVal(r[1]) ? '=' + r[1].$expr : (r[1] == null ? '' : String(r[1])); box.appendChild(h('div', { class: 'kvrow' }, h('input', { class: 'input code', placeholder: 'Name', value: r[0], 'aria-label': 'Header name', oninput: (e) => { r[0] = e.target.value; ser(); } }), h('input', { class: 'input code', placeholder: 'Value', value: show, 'aria-label': 'Header value', oninput: (e) => { const t = e.target.value; r[1] = t.startsWith('=') ? { $expr: t.slice(1) } : t; ser(); } }), h('button', { class: 'iconbtn', 'aria-label': 'Remove', onclick: () => { rows.splice(i, 1); ser(); draw(); } }, icon('x', 18)))); }); box.appendChild(h('button', { class: 'btn small', onclick: () => { rows.push(['', '']); draw(); } }, icon('plus', 16), 'Add header')); };
          draw(); wrap.appendChild(box); wrap.appendChild(h('div', { class: 'help' }, 'Start a value with = to use an expression, e.g. ="Bearer " + secret("api")'));
        }
      } else if (f.t === 'cron') {
        const inp = h('input', { class: 'input code', value: cur() || '', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', 'aria-label': 'Cron schedule', placeholder: '0 9 * * 1-5' });
        const info = h('div', { class: 'help', style: { marginTop: '8px' } }); const nextEl = h('div', { class: 'help mono' });
        const show = () => {
          const t = inp.value.trim();
          try { const spec = F.cron.parse(t); info.textContent = F.cron.describe(t) + ' (this phone\'s time zone)'; info.style.color = ''; let d = new Date(); const out = [];
            for (let i = 0; i < 3; i++) { d = F.cron.next(spec, d); if (!d) break; out.push(d.toLocaleString([], { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })); }
            nextEl.textContent = out.length ? 'Next: ' + out.join(' · ') : 'This schedule never runs.'; }
          catch (e) { info.textContent = e.message; info.style.color = 'var(--err)'; nextEl.textContent = ''; }
        };
        inp.addEventListener('input', () => { commit(inp.value.trim() || undefined); show(); });
        wrap.appendChild(inp);
        const presets = [['Every 5 min', '*/5 * * * *'], ['Hourly', '0 * * * *'], ['Daily 09:00', '0 9 * * *'], ['Weekdays 09:00', '0 9 * * 1-5'], ['Mondays 08:00', '0 8 * * 1'], ['1st of month', '0 9 1 * *']];
        wrap.appendChild(h('div', { class: 'chips', style: { marginTop: '8px' } }, ...presets.map(([l, v]) => h('button', { class: 'chip', onclick: () => { inp.value = v; commit(v); show(); } }, l))));
        wrap.appendChild(info); wrap.appendChild(nextEl);
        wrap.appendChild(h('div', { class: 'help' }, 'Five parts: minute, hour, day of month, month, weekday. Use * for any, */5 for every 5, 1-5 for a range, mon-fri for names.'));
        show();
      } else if (f.t === 'secret') {
        const inp = h('input', { class: 'input code', value: cur() || '', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', 'aria-label': f.label, placeholder: 'secret name' });
        const chips = h('div', { class: 'chips', style: { marginTop: '8px' } });
        const draw = () => { clear(chips); const names = F.N.secretList(); names.forEach((nm) => chips.appendChild(h('button', { class: 'chip', 'aria-pressed': inp.value === nm ? 'true' : 'false', onclick: () => { inp.value = nm; commit(nm); draw(); } }, icon('key', 14), nm)));
          if (F.N.available && F.addSecret) chips.appendChild(h('button', { class: 'chip', onclick: () => F.addSecret(() => draw()) }, icon('plus', 14), 'New secret')); };
        inp.addEventListener('input', () => { commit(inp.value.trim() || undefined); draw(); });
        wrap.appendChild(inp); wrap.appendChild(chips); draw();
      } else {
        // text, longtext, number, expr, name
        const v0 = cur(); const exprAlways = f.t === 'expr';
        let exprMode = exprAlways || isExprVal(v0);
        const asText = (v) => (isExprVal(v) ? v.$expr : v === undefined || v === null ? '' : typeof v === 'object' ? JSON.stringify(v, null, 2) : String(v));
        const mono = exprAlways || f.t === 'name';
        const inputEl = (f.t === 'longtext' ? h('textarea', { class: 'textarea', rows: '3' }) : h('input', { class: 'input', inputmode: f.t === 'number' ? 'decimal' : 'text', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false' }));
        inputEl.value = asText(v0); if (f.ph) inputEl.placeholder = f.ph;
        const syncStyle = () => inputEl.classList.toggle('code', mono || exprMode);
        syncStyle();
        const toValue = (text) => {
          if (text === '') return undefined;
          if (exprMode) return { $expr: text };
          if (f.t === 'number') return /^-?\d+(\.\d+)?$/.test(text.trim()) ? Number(text) : text;
          return text;
        };
        inputEl.addEventListener('input', () => commit(toValue(inputEl.value)));
        inputEl.addEventListener('blur', () => { if (exprMode && inputEl.value) { try { const c = F.canon(inputEl.value); if (c !== inputEl.value) { inputEl.value = c; commit({ $expr: c }); } } catch (e) { /* keep raw */ } } });
        if (exprAlways || f.t === 'name') wrap.appendChild(inputEl);
        else {
          const fx = h('button', { class: 'fx', 'aria-pressed': exprMode ? 'true' : 'false', 'aria-label': 'Use an expression instead of fixed text', title: 'Expression', onclick: () => {
            const text = inputEl.value;
            if (!exprMode) { exprMode = true; const src = f.t === 'number' ? (text || '0') : F.quote(text); inputEl.value = src; commit({ $expr: src }); }
            else { exprMode = false; let lit = text; try { const a = F.parseExpression(text); if (a.type === 'Str' || a.type === 'Num') lit = String(a.v); } catch (e) { /* keep */ } inputEl.value = lit; commit(toValue(lit)); }
            fx.setAttribute('aria-pressed', exprMode ? 'true' : 'false'); syncStyle(); inputEl.placeholder = exprMode ? 'expression' : (f.ph || '');
          } }, 'ƒx');
          wrap.appendChild(h('div', { class: 'fxwrap' }, inputEl, fx));
        }
        if (f.pick && F.ui.pickerRow) wrap.appendChild(F.ui.pickerRow(f, inputEl, (val) => { inputEl.value = val === undefined ? '' : val; exprMode = false; syncStyle(); commit(val === undefined ? undefined : val); }, () => exprMode));
        if (exprAlways || exprMode) {
          const chips = h('div', { class: 'chips', style: { marginTop: '8px' } });
          vars.forEach((nm) => chips.appendChild(h('button', { class: 'chip var', onclick: () => { const s = inputEl.selectionStart ?? inputEl.value.length, e = inputEl.selectionEnd ?? s; inputEl.value = inputEl.value.slice(0, s) + nm + inputEl.value.slice(e); inputEl.focus(); inputEl.setSelectionRange(s + nm.length, s + nm.length); inputEl.dispatchEvent(new Event('input')); } }, nm)));
          if (vars.length) { wrap.appendChild(h('div', { class: 'help', style: { marginBottom: '2px' } }, 'Available variables (tap to insert):')); wrap.appendChild(chips); }
          const live = h('div', { class: 'error', style: { display: 'none' } });
          inputEl.addEventListener('input', () => { try { if (inputEl.value) F.parseExpression(inputEl.value); live.style.display = 'none'; } catch (e) { live.textContent = e.message; live.style.display = ''; } });
          wrap.appendChild(live);
        }
      }
      if (f.chips === 'models' && F.localAI) {
        const mc = h('div', { class: 'chips', style: { marginTop: '8px' } });
        const names = F.localAI.names();
        names.forEach((nm) => mc.appendChild(h('button', { class: 'chip', onclick: () => { const el = wrap.querySelector('input'); if (el) { el.value = nm; commit(nm); } } }, icon('chip', 14), nm)));
        if (!names.length) mc.appendChild(h('div', { class: 'help' }, 'No models imported yet. Import a .gguf file in Settings → Local models.'));
        wrap.appendChild(mc);
      }
      if (helpEl) wrap.appendChild(helpEl);
      wrap.appendChild(err);
      return wrap;
    }

    /* ---------- problems, history, export, settings ---------- */
    openProblems() {
      const v = this.revalidate(); const body = h('div');
      if (!v.diagnostics.length) add(body, [h('div', { class: 'empty' }, icon('check', 28), h('h2', null, 'No problems'), h('p', null, 'This workflow can be switched on.'))]);
      v.diagnostics.forEach((d) => {
        const n = d.nodeId ? this.node(d.nodeId) : null;
        body.appendChild(h('button', { class: 'diag ' + d.severity, onclick: () => { sh.close(); if (n) { this.select(n.id); if (this.tab === 'canvas') this.focusNode(n.id); this.openConfig(n.id); } } },
          icon('alert', 18), h('div', { class: 'grow' }, h('div', null, d.message), n ? h('div', { class: 'h' }, labelOf(n)) : null, d.hint ? h('div', { class: 'h' }, d.hint) : null), h('span', { class: 'loc' }, d.code)));
      });
      const sh = sheet({ title: v.diagnostics.length ? v.errors.length + ' problems, ' + v.warnings.length + ' warnings' : 'Validation', content: body });
    }
    openMore() {
      const body = h('div', { class: 'list' });
      const item = (ic, t, d, fn, danger) => body.appendChild(h('button', { class: 'item', onclick: () => { sh.close(); fn(); } }, icon(ic, 20), h('div', { class: 'grow' }, h('div', { class: 't', style: danger ? { color: 'var(--err)' } : null }, t), d ? h('div', { class: 'd' }, d) : null)));
      item('edit', 'Rename', null, () => this.rename());
      item('settings', 'Run limits', 'Maximum run time and loop size', () => this.openSettings());
      item('history', 'Version history', 'Restore an earlier revision', () => this.openHistory());
      item('upload', 'Export', 'Share as file, JSON or FlowScript', () => F.ui.exportWorkflow(this.ir));
      item('copy', 'Duplicate workflow', null, () => { const c = JSON.parse(JSON.stringify(this.ir)); c.workflow.id = 'wf_' + F.rid(8); c.workflow.name += ' copy'; c.workflow.revision = 1; F.store.saveWorkflow(c); toast('Duplicated as "' + c.workflow.name + '".'); });
      item('trash', 'Delete workflow', null, async () => { if (await U.confirmDialog('Delete "' + this.ir.workflow.name + '"?', 'Its version history is removed too. Past run records are kept.', 'Delete', true)) { F.store.deleteWorkflow(this.ir.workflow.id); this.unsub(); this.popBack(); this.root.remove(); if (F.ui.refreshHome) F.ui.refreshHome(); } }, true);
      const sh = sheet({ title: 'Workflow', content: body });
    }
    openSettings() {
      const lim = (this.ir.settings = this.ir.settings || { limits: {} }).limits = this.ir.settings.limits || {};
      const mk = (label, key, def, min, max, help) => h('div', { class: 'field' }, h('label', null, label), h('input', { class: 'input', inputmode: 'numeric', value: String(lim[key] ?? def), oninput: (e) => { const v = Number(e.target.value); if (isFinite(v) && v >= min && v <= max) this.mutate('lim:' + key, (ir) => { ir.settings.limits[key] = Math.round(v); }); } }), h('div', { class: 'help' }, help));
      const body = h('div', null, mk('Maximum run time (seconds)', 'maxDurationSeconds', 120, 1, 3600, 'A run is stopped when it takes longer than this.'), mk('Maximum loop size', 'maxIterations', 100, 1, 10000, 'Repeat counts and lists longer than this stop the run.'),
        h('div', { class: 'field' }, h('div', { class: 'lbl' }, 'Where it runs'), h('div', { class: 'seg' }, h('button', { role: 'radio', 'aria-checked': 'true' }, 'On this phone'), h('button', { role: 'radio', 'aria-checked': 'false', disabled: true, style: { opacity: .4 } }, 'Cloud')), h('div', { class: 'help' }, 'Cloud and hybrid runs need a server, which this build does not include. Everything runs on this phone.')));
      sheet({ title: 'Run limits', content: body, onClose: () => this.revalidate() });
    }
    openHistory() {
      const revs = F.store.revisions(this.ir.workflow.id).slice().reverse(); const body = h('div');
      if (!revs.length) add(body, [h('div', { class: 'empty' }, 'No earlier revisions yet. One is saved each time you close the editor, run, or enable the workflow after changing it.')]);
      revs.forEach((r) => body.appendChild(h('button', { class: 'item card', style: { marginBottom: '8px', borderTop: '1px solid var(--line)' }, onclick: async () => { if (await U.confirmDialog('Restore revision ' + r.revision + '?', 'Your current version is kept in the history.', 'Restore')) { sh.close(); F.store.commitRevision(JSON.parse(JSON.stringify(this.ir))); this.mutate(null, (ir) => { const snap = JSON.parse(JSON.stringify(r.ir)); Object.keys(ir).forEach((k) => delete ir[k]); Object.assign(ir, snap); }); this.codeDirty = false; this.revalidate(); this.renderChrome(); if (this.tab === 'code') this.showTab('code'); toast('Restored revision ' + r.revision + '.'); } } },
        h('div', { class: 'grow' }, h('div', { class: 't' }, 'Revision ' + r.revision + (r.revision === this.ir.workflow.revision ? ' (current)' : '')), h('div', { class: 'd' }, U.fmtTime(r.savedAt) + ' · ' + r.ir.nodes.length + ' steps')), icon('chevron', 18))));
      const sh = sheet({ title: 'Version history', content: body });
    }

    /* ---------- run ---------- */
    async runNow() {
      if (this.tab === 'code' && this.code && this.code.dirty()) { this.code.leave(() => this.runNow()); return; }
      const v = this.revalidate(); this.renderChrome();
      if (!v.ok) { toast('Fix the problems before running.'); this.openProblems(); return; }
      if (v.permissions.includes('android.notifications') && F.N.available && !F.N.notificationsEnabled()) {
        const k = await U.choiceDialog('Allow notifications?', 'This workflow posts notifications, and Android has them turned off for Flow.', [{ key: 'allow', label: 'Allow notifications', cls: 'primary' }, { key: 'run', label: 'Run anyway (that step will fail)' }]);
        if (!k) return;
        if (k === 'allow') { const r = await F.N.allowNotifications(); toast(r.granted ? 'Notifications allowed. Running now.' : 'Notifications are still off. Running anyway; that step will fail.', { high: true }); }
      }
      this.saveDebounced.flush();
      const committed = F.store.commitRevision(JSON.parse(JSON.stringify(this.ir))); this.ir.workflow.revision = committed.workflow.revision;
      this.live = {}; this.liveExec = null; this.running = true; this.renderChrome(); this.paintLive();
      const exec = await F.engine.run(JSON.parse(JSON.stringify(this.ir)), { trigger: { type: 'manual', test: true } });
      this.running = false; this.renderChrome();
      const [label] = U.statusMeta(exec.status);
      toast('Run ' + label.toLowerCase() + (exec.error ? ': ' + exec.error.message : ''), { high: true, ms: 6000, action: { label: 'Details', fn: () => F.ui.openRun(exec.id) } });
    }
    cancelRun() { const e = F.engine.runningExec(this.ir.workflow.id); if (e) F.engine.cancel(e.id); }
    onExec(exec) {
      if (exec.workflowId !== this.ir.workflow.id) return;
      if (exec.status === 'RUNNING' && !this.liveExec) this.liveExec = exec.id;
      if (exec.id !== this.liveExec) return;
      const m = {}; for (const id in exec.nodes) m[id] = exec.nodes[id].status; this.live = m; this.running = ['RUNNING', 'QUEUED'].includes(exec.status);
      this.paintLive(); if (this.tab === 'outline') this.renderOutline(); this.renderChrome();
    }
  }

  F.ui.openEditor = openEditor;
  F.ui.catOf = catOf; F.ui.labelOf = labelOf; F.ui.summaryOf = summaryOf;
})();
