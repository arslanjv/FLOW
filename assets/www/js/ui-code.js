/* FlowScript editor tab: highlighting, live diagnostics, autocomplete, apply-to-visual, reference. */
(function () {
  'use strict';
  const F = (globalThis.Flow = globalThis.Flow || {});
  const U = F.ui;
  const { h, icon, add, clear, sheet } = U;

  const KW = new Set(['workflow', 'when', 'every', 'at', 'on', 'set', 'if', 'else', 'for', 'each', 'in', 'repeat', 'times', 'try', 'catch', 'together', 'switch', 'case', 'default', 'run', 'wait', 'stop', 'fail', 'notify', 'log', 'toast', 'vibrate', 'open', 'and', 'or', 'not', 'function', 'return']);
  const LIT = new Set(['true', 'false', 'null', 'device', 'cloud', 'manual', 'trigger', 'weekdays', 'weekends', 'daily']);
  const TOKEN = /\/\/[^\n]*|#[^\n]*|\/\*[\s\S]*?(?:\*\/|$)|"(?:\\.|[^"\\\n])*"?|'(?:\\.|[^'\\\n])*'?|\d+(?:\.\d+)?|[A-Za-z_][A-Za-z0-9_.]*|\n|[ \t\r]+|./g;

  function highlight(src, diags) {
    const frag = document.createDocumentFragment();
    const bad = {}; (diags || []).forEach((d) => { if (d.severity === 'error') (bad[d.line] = bad[d.line] || []).push(d); });
    let line = 1, col = 1, m; TOKEN.lastIndex = 0;
    const push = (text, cls) => {
      const errs = bad[line];
      const hit = errs && errs.some((d) => col < (d.end || d.col + 1) && col + text.length > d.col) && /\S/.test(text);
      const span = h('span', { class: ((cls || '') + (hit ? ' t-err' : '')).trim() || null }, text);
      if (hit) span.style.textDecoration = 'underline wavy var(--err)';
      frag.appendChild(span);
    };
    while ((m = TOKEN.exec(src))) {
      const t = m[0];
      if (t === '\n') { frag.appendChild(document.createTextNode('\n')); line++; col = 1; continue; }
      let cls = '';
      if (t.startsWith('//') || t.startsWith('#') || t.startsWith('/*')) cls = 't-cm';
      else if (t[0] === '"' || t[0] === "'") {
        // split interpolations
        let i = 0; const parts = [];
        const re = /\$\{[^}]*\}?/g; let mm, last = 0;
        while ((mm = re.exec(t))) { if (mm.index > last) parts.push([t.slice(last, mm.index), 't-str']); parts.push([mm[0], 't-int']); last = mm.index + mm[0].length; }
        if (last < t.length) parts.push([t.slice(last), 't-str']);
        void i;
        parts.forEach(([x, c]) => { push(x, c); col += x.length; });
        continue;
      } else if (/^\d/.test(t)) cls = 't-num';
      else if (/^[A-Za-z_]/.test(t)) {
        const next = src[TOKEN.lastIndex];
        if (KW.has(t)) cls = 't-kw'; else if (LIT.has(t)) cls = 't-lit';
        else if (/^(phone|http|clipboard)\./.test(t) || t === 'phone') cls = 't-cap';
        else if (next === '(') cls = 't-fn';
      }
      push(t, cls); col += t.length;
    }
    frag.appendChild(document.createTextNode('\n'));
    return frag;
  }

  function buildCode(E) {
    let base = F.decompile(E.ir).source;
    let result = null;
    const wrap = h('div', { class: 'codewrap' });
    const applyBtn = h('button', { class: 'btn small primary', disabled: true, onclick: () => apply() }, icon('check', 16), 'Apply');
    const stat = h('div', { class: 'codestat' });
    const bar = h('div', { class: 'codebar' }, stat,
      h('span', { class: 'zoom' }, h('button', { class: 'btn small', 'aria-label': 'Smaller text', onclick: () => zoom(-1) }, 'A−'), h('button', { class: 'btn small', 'aria-label': 'Larger text', onclick: () => zoom(1) }, 'A+')),
      h('button', { class: 'btn small', onclick: () => format() }, 'Format'),
      h('button', { class: 'iconbtn', style: { width: '36px', height: '36px' }, 'aria-label': 'Language reference', onclick: () => openReference() }, icon('info', 20)),
      applyBtn);
    const gutter = h('div', { class: 'gutter', 'aria-hidden': 'true' });
    const pre = h('pre', { 'aria-hidden': 'true' });
    const ta = h('textarea', { spellcheck: 'false', autocapitalize: 'off', autocomplete: 'off', autocorrect: 'off', wrap: 'off', 'aria-label': 'FlowScript source code', inputmode: 'text' });
    ta.value = base;
    const area = h('div', { class: 'codearea' }, pre, ta);
    const editor = h('div', { class: 'editor' }, gutter, area);
    /* text size: A−/A+ buttons or a two-finger pinch; remembered */
    let fs = 13.5; try { fs = Number(localStorage.getItem('flow.codefs')) || 13.5; } catch (e) { /* ignore */ }
    const setFs = (v) => { fs = Math.max(9, Math.min(30, Math.round(v * 2) / 2)); editor.style.setProperty('--fs', fs + 'px'); editor.style.setProperty('--lh', Math.round(fs * 1.5) + 'px'); try { localStorage.setItem('flow.codefs', String(fs)); } catch (e) { /* ignore */ } };
    const zoom = (d) => setFs(fs + d * 1.5);
    setFs(fs);
    let pinch = null; const dist = (t) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
    editor.addEventListener('touchstart', (e) => { if (e.touches.length === 2) pinch = { d: dist(e.touches), fs }; }, { passive: true });
    editor.addEventListener('touchmove', (e) => { if (pinch && e.touches.length === 2) { e.preventDefault(); setFs(pinch.fs * dist(e.touches) / pinch.d); } }, { passive: false });
    editor.addEventListener('touchend', (e) => { if (e.touches.length < 2) pinch = null; }, { passive: true });
    const keys = h('div', { class: 'keys' });
    const diagBox = h('div', { class: 'diags hide' });
    add(wrap, [bar, editor, keys, diagBox]);
    E.pane.appendChild(wrap);

    const dirty = () => ta.value !== base;
    const compile = () => { result = F.compile(ta.value, { prevIR: E.ir, env: { secrets: F.N.secretList() } }); return result; };

    function paint() {
      const diags = result ? result.diagnostics : [];
      clear(pre); pre.appendChild(highlight(ta.value, diags));
      const n = ta.value.split('\n').length; const badLines = new Set(diags.filter((d) => d.severity === 'error').map((d) => d.line));
      clear(gutter); for (let i = 1; i <= n; i++) gutter.appendChild(h('div', { class: badLines.has(i) ? 'bad' : null }, String(i)));
      syncScroll();
    }
    function syncScroll() { pre.scrollTop = ta.scrollTop; pre.scrollLeft = ta.scrollLeft; gutter.scrollTop = ta.scrollTop; }
    ta.addEventListener('scroll', syncScroll);

    function status() {
      const r = result; if (!r) return;
      const errs = r.diagnostics.filter((d) => d.severity === 'error'), warns = r.diagnostics.filter((d) => d.severity === 'warning');
      stat.className = 'codestat ' + (errs.length ? 'err' : 'ok');
      stat.textContent = errs.length ? errs.length + (errs.length === 1 ? ' error' : ' errors') + ' · line ' + errs[0].line : (dirty() ? 'Ready to apply' : 'In sync') + (warns.length ? ' · ' + warns.length + ' warning(s)' : ' · ' + r.ir.nodes.length + ' steps');
      applyBtn.disabled = !(dirty() && !errs.length);
      clear(diagBox);
      diagBox.classList.toggle('hide', !r.diagnostics.length);
      r.diagnostics.forEach((d) => diagBox.appendChild(h('button', { class: 'diag ' + d.severity, onclick: () => jump(d) }, icon('alert', 16), h('span', { class: 'loc' }, d.line + ':' + d.col), h('div', { class: 'grow' }, h('div', null, d.message), d.hint ? h('div', { class: 'h' }, d.hint) : null))));
    }
    function jump(d) {
      const lines = ta.value.split('\n'); let pos = 0; for (let i = 0; i < d.line - 1; i++) pos += lines[i].length + 1; pos += d.col - 1;
      ta.focus(); ta.setSelectionRange(pos, pos + Math.max(1, (d.end || d.col + 1) - d.col)); ta.scrollTop = Math.max(0, (d.line - 4) * Math.round(fs * 1.5));
    }
    const recompute = U.debounce(() => { compile(); paint(); status(); }, 220);
    E.onValidated = () => {};

    function suggest() {
      clear(keys);
      const pos = ta.selectionStart; const before = ta.value.slice(0, pos); const w = (/[A-Za-z_][A-Za-z0-9_.]*$/.exec(before) || [''])[0];
      if (w.length >= 1 && !/["'][^"'\n]*$/.test(before.split('\n').pop())) {
        const lw = w.toLowerCase();
        const list = F.COMPLETIONS.filter((c) => c.label.toLowerCase().startsWith(lw) && c.label.toLowerCase() !== lw).slice(0, 7);
        list.forEach((c) => keys.appendChild(h('button', { class: 'sug', onclick: () => { ta.setRangeText(c.label, pos - w.length, pos, 'end'); ta.focus(); ta.dispatchEvent(new Event('input')); } }, c.label)));
        if (list.length) return;
      }
      ['    ', '{', '}', '(', ')', '[', ']', '"', '=', '<', '>', ':', ',', '.', '${', '+', '-', '/'].forEach((k) => keys.appendChild(h('button', { 'aria-label': k.trim() === '' ? 'Indent' : 'Insert ' + k, onclick: () => { const s = ta.selectionStart, e = ta.selectionEnd; ta.setRangeText(k, s, e, 'end'); if (k === '{' && false) return; ta.focus(); ta.dispatchEvent(new Event('input')); } }, k.trim() === '' ? '⇥' : k)));
    }
    ta.addEventListener('input', () => { paint(); recompute(); suggest(); });
    ta.addEventListener('click', suggest); ta.addEventListener('keyup', suggest);
    ta.addEventListener('beforeinput', (e) => {
      if (e.inputType !== 'insertLineBreak' && e.inputType !== 'insertParagraph') return;
      e.preventDefault();
      const s = ta.selectionStart, v = ta.value; const ls = v.lastIndexOf('\n', s - 1) + 1; const indent = (/^[ \t]*/.exec(v.slice(ls, s)) || [''])[0];
      const opens = v[s - 1] === '{', closes = v[s] === '}';
      let ins = '\n' + indent + (opens ? '    ' : '');
      let caret = ins.length;
      if (opens && closes) ins += '\n' + indent;
      ta.setRangeText(ins, s, ta.selectionEnd, 'preserve'); ta.setSelectionRange(s + caret, s + caret); ta.dispatchEvent(new Event('input'));
    });

    function apply() {
      compile();
      if (result.diagnostics.some((d) => d.severity === 'error')) { paint(); status(); U.toast('Fix the errors first.'); return false; }
      const nir = result.ir;
      E.mutate(null, (ir) => { Object.keys(ir).forEach((k) => delete ir[k]); Object.assign(ir, nir); });
      base = F.decompile(E.ir).source; ta.value = base; E.revalidate(); E.renderChrome();
      compile(); paint(); status();
      U.toast('Applied. The canvas and outline now match this code.');
      return true;
    }
    function format() {
      compile();
      if (!result.ir || result.diagnostics.some((d) => d.severity === 'error')) { U.toast('Fix the errors before formatting.'); return; }
      ta.value = F.decompile(result.ir).source; ta.dispatchEvent(new Event('input'));
    }
    function leave(then) {
      if (!dirty()) { then && then(); return true; }
      compile();
      if (!result.diagnostics.some((d) => d.severity === 'error')) { if (apply()) { then && then(); return true; } }
      U.choiceDialog('The code has errors', 'You cannot leave with errors without losing your code changes.', [{ key: 'stay', label: 'Keep editing', cls: 'primary' }, { key: 'discard', label: 'Discard code changes', cls: 'danger' }]).then((k) => { if (k === 'discard') { ta.value = base; then && then(); } });
      return false;
    }
    E.code = { dirty, leave };
    compile(); paint(); status(); suggest();
    // orphan note
    const dec = F.decompile(E.ir); if (dec.codeOnly.length) U.toast(dec.codeOnly.length + ' unconnected step(s) are kept in the visual editor and listed in a comment.', { high: true });
  }

  function openReference() {
    const pre = (t) => h('pre', null, t);
    const c = h('div', { class: 'doc' },
      h('p', null, 'FlowScript is the text form of a workflow. It compiles to exactly the same steps you see on the canvas.'),
      h('h3', null, 'Shape'), pre('workflow "Name" {\n    when manual          // one trigger, first\n    set n = 3\n    log "n is ${n}"\n}'),
      h('h3', null, 'Triggers (pick one)'), pre('when manual\nevery 15 minutes        // seconds (30+), minutes, hours, days\nat "08:30" on weekdays // or weekends, mon, tue ...\nwhen battery.level < 20  // or >\nwhen network.connects    // disconnects, changes'),
      h('h3', null, 'Variables and values'), pre('set count = 3\nset name = "Ada"\nset items = [1, 2, 3]\nset user = { name: "Ada", age: 36 }\nset text = "Hi ${name}!"      // ${...} inserts values'),
      h('p', null, 'Types are strict: "5" + 1 is an error. Convert with str() and num().'),
      h('h3', null, 'Reading the phone'), pre('set level = phone.battery.level\nset plugged = phone.battery.charging\nset online = phone.network.online\nset kind = phone.network.type   // wifi, cellular, none\nset clip = phone.clipboard'),
      h('p', null, 'These must be the whole right-hand side of a set.'),
      h('h3', null, 'Actions'), pre('notify "Hello"\nnotify { title: "Low battery" message: "Plug in" }\nlog "text"\ntoast "text"\nvibrate 300\nopen "https://example.com"\nclipboard.set "text"\nwait 5 seconds\nstop\nfail "something broke"'),
      h('h3', null, 'Web requests'), pre('set r = http.get("https://api.example.com/x")\nset r = http.post(url, { a: 1 }, headers: { Authorization: "Bearer " + secret("api") }, timeout: 20, retries: 2)\nif r.status == 200 { log r.json.name }'),
      h('p', null, 'Result fields: status, ok, body, headers, json. secret("name") reads a value stored in Settings → Secrets and works only in HTTP steps.'),
      h('h3', null, 'Logic'), pre('if level < 30 and not plugged {\n    notify "Plug in"\n} else {\n    log "fine"\n}\n\nrepeat 3 times { vibrate 100 }\n\nfor each item in r.json.items {\n    log item.name\n}\n\ntry {\n    set r = http.get(url)\n} catch error {\n    log error.message\n}'),
      h('h3', null, 'Functions'), pre('str num len upper lower trim contains startsWith endsWith\nreplace split join round floor ceil abs min max keys get append\nrange type now timestamp hour minute weekday random\njson.parse json.stringify'),
      h('h3', null, 'Other triggers'), pre('when webhook.received(name: "hook")\nwhen flow.called(inputs: "city, amount")  // another workflow calls it\nwhen phone.event(event: "boot")           // phone restarted\nwhen cron "30 7 * * 1-5"'),
      h('h3', null, 'Only when'), pre('every 5 minutes\nonly(from: "08:00", to: "22:00", days: "weekdays", charging: "yes",\n     screen: "on", dnd: "off", headphones: "yes", app: "instagram",\n     saved: "mode", is: "work", wifi: "Home", battery: 20, match: "all")'),
      h('p', null, 'Only the options you write count. match: "any" runs when at least one is true.'),
      h('h3', null, 'Any other step'), pre('set rows = table.find("log", where: { done: false }, limit: 5)\nflow.pause(amount: 2, unit: "hours")      // carries on later\nset r = flow.run(name: "Greeter", input: { name: "Ali" })\nset x = data.fromXml(text)\nset html = text.markdownToHtml(md)\nremember("count", 3)   set n = recall("count", 0)'),
      h('p', null, 'Every step in the step picker can be written as name(option: value). Open a step in the editor and use the Code tab to see its exact form. A result goes to a variable with set.'),
      h('p', null, 'Also: merge(a, b), matches(text, pattern), oauth("name") for signed-in accounts, secret("name") for secrets.'),
      h('h3', null, 'Not in this version'), h('p', null, 'Your own functions, several triggers, several workflows per file, and running in the cloud. They produce a clear error instead of being ignored.'));
    sheet({ title: 'FlowScript reference', tall: true, content: c });
  }

  F.ui.buildCode = buildCode; F.ui.openReference = openReference;
})();
