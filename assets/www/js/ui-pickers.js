/* Pickers for fields that ask for an app, a file or a folder, so nobody has to type a package name or a path. */
(function () {
  'use strict';
  const F = globalThis.Flow, U = F.ui, N = F.N;
  const { h, icon, add, clear, sheet, toast } = U;

  const apps = { list: null, loading: null,
    load() {
      if (apps.list) return Promise.resolve(apps.list);
      if (!N.available) return Promise.resolve([]);
      if (!apps.loading) apps.loading = N.device({ action: 'app.list', which: 'launchable' }).then((r) => { apps.list = (r.items || []).slice().sort((a, b) => a.name.localeCompare(b.name)); return apps.list; }).catch((e) => { apps.loading = null; throw e; });
      return apps.loading;
    },
    nameOf(pkg) { const a = (apps.list || []).find((x) => x.package === pkg); return a ? a.name : ''; },
  };
  const names = { get(u) { try { return JSON.parse(localStorage.getItem('flow.picked') || '{}')[u] || ''; } catch (e) { return ''; } }, set(u, n) { try { const o = JSON.parse(localStorage.getItem('flow.picked') || '{}'); o[u] = n; localStorage.setItem('flow.picked', JSON.stringify(o)); } catch (e) { /* ignore */ } } };
  /* a readable name for a stored value */
  function labelFor(kind, v) {
    if (v === undefined || v === null || v === '' || typeof v === 'object') return '';
    v = String(v);
    if (kind === 'app') return apps.nameOf(v);
    if (/^content:\/\//.test(v)) {
      const n = names.get(v); if (n) return n;
      let t = v; try { t = decodeURIComponent(v.split('/').pop()); } catch (e) { /* keep */ }
      return t.replace(/^[^:]*:/, '') || 'Chosen item';
    }
    return '';
  }

  function openAppPicker(done) {
    const body = h('div'); const list = h('div', { class: 'list' });
    const q = h('input', { class: 'input', placeholder: 'Search apps', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', 'aria-label': 'Search apps' });
    add(body, [q, h('div', { style: { height: '10px' } }), list]);
    const sh = sheet({ title: 'Choose an app', content: body, tall: true });
    const draw = (all) => {
      clear(list); const t = q.value.trim().toLowerCase();
      const rows = all.filter((a) => !t || a.name.toLowerCase().includes(t) || a.package.toLowerCase().includes(t)).slice(0, 120);
      if (!rows.length) { list.appendChild(h('div', { class: 'item' }, h('div', { class: 'd' }, all.length ? 'No app matches.' : 'No apps found.'))); return; }
      rows.forEach((a) => list.appendChild(h('button', { class: 'item srow', onclick: () => { sh.close(); done(a.package, a.name); } }, h('span', { class: 'navic' }, icon('app', 18)), h('div', { class: 'grow' }, h('div', { class: 't' }, a.name), h('div', { class: 'd mono' }, a.package)))));
    };
    list.appendChild(h('div', { class: 'item' }, h('div', { class: 'd' }, 'Loading apps…')));
    apps.load().then((all) => { draw(all); q.addEventListener('input', () => draw(all)); }).catch((e) => { clear(list); list.appendChild(h('div', { class: 'item' }, h('div', { class: 'd' }, 'Could not read the app list: ' + (e && e.message ? e.message : e)))); });
  }

  function pickDoc(kind, done) {
    N.pickDocument(kind).then((r) => { if (!r.picked) return; names.set(r.uri, r.name || ''); done(r.uri, r.name || ''); }).catch((e) => toast(e && e.message ? e.message : 'Could not open the picker.'));
  }
  function openFlowFiles(done) {
    const body = h('div'); const sh = sheet({ title: 'Files in Flow’s folder', content: body });
    body.appendChild(h('div', { class: 'item' }, h('div', { class: 'd' }, 'Loading…')));
    N.device({ action: 'file.list', where: 'flow', path: '' }).then((r) => {
      clear(body); const items = r.items || [];
      if (!items.length) { body.appendChild(h('div', { class: 'empty' }, h('p', null, 'Flow’s folder has no files yet.'))); return; }
      body.appendChild(h('div', { class: 'list' }, ...items.filter((x) => !x.endsWith('/')).map((x) => h('button', { class: 'item', onclick: () => { sh.close(); done(x, x); } }, icon('file', 18), h('div', { class: 't' }, x)))));
    }).catch((e) => { clear(body); body.appendChild(h('div', { class: 'item' }, h('div', { class: 'd' }, e && e.message ? e.message : 'Could not list files.'))); });
  }

  U.pickerRow = function (f, inputEl, setValue, isExpr) {
    const kind = f.pick; const box = h('div', { class: 'pickrow' });
    const lab = h('div', { class: 'help pick-label' });
    const refresh = () => { const v = inputEl.value; const l = isExpr() ? '' : labelFor(kind, v); lab.textContent = l && l !== v ? l : ''; lab.style.display = lab.textContent ? '' : 'none'; };
    const set = (val) => { setValue(val); refresh(); };
    const need = () => { if (!N.available) { toast('Pickers work in the Android app. You can type a value here.'); return false; } return true; };
    const btns = [];
    if (kind === 'app') btns.push(h('button', { class: 'btn small', onclick: () => { if (need()) openAppPicker((pkg) => set(pkg)); } }, icon('app', 16), 'Choose app'));
    else if (kind === 'folder') btns.push(h('button', { class: 'btn small', onclick: () => { if (need()) pickDoc('folder', (u) => set(u)); } }, icon('file', 16), inputEl.value ? 'Change folder' : 'Choose folder'));
    else {
      btns.push(h('button', { class: 'btn small', onclick: () => { if (need()) pickDoc(kind === 'image' ? 'image' : 'file', (u) => set(u)); } }, icon('file', 16), kind === 'image' ? 'Choose picture' : 'Choose file'));
      btns.push(h('button', { class: 'btn small', onclick: () => { if (need()) openFlowFiles((n) => set(n)); } }, 'From Flow’s folder'));
    }
    if (inputEl.value) btns.push(h('button', { class: 'btn small', onclick: () => set(undefined) }, 'Clear'));
    box.appendChild(h('div', { class: 'row', style: { gap: '8px', flexWrap: 'wrap', marginTop: '8px' } }, ...btns));
    box.appendChild(lab); refresh();
    if (kind === 'app' && N.available && !apps.list) apps.load().then(refresh).catch(() => {});
    inputEl.addEventListener('input', refresh);
    return box;
  };
  U.apps = apps; F.apps = apps;
})();
