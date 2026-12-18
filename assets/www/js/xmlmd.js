/* N-38 XML and N-39 Markdown: small, dependency-free converters (no DOM, so they also run in tests).
   Own code, written from the XML 1.0 and Markdown basics. DOCTYPE and custom entities are ignored on purpose (no entity expansion). */
(function () {
  'use strict';
  const F = globalThis.Flow;
  const MAX = 2000000, DEPTH = 100;
  const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0' };
  const dec = (s) => String(s).replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] === '#') { const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : m; }
    return Object.prototype.hasOwnProperty.call(ENT, e.toLowerCase()) ? ENT[e.toLowerCase()] : m;
  });
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  /* ---------- XML -> value ---------- */
  function xmlParse(text, opts) {
    opts = opts || {};
    const src = String(text == null ? '' : text);
    if (src.length > MAX) throw new Error('The XML is too big (limit 2 MB).');
    let i = 0; const n = src.length;
    const stack = []; let cur;
    const fail = (m) => { throw new Error('XML problem near character ' + i + ': ' + m); };
    const add = (el, k, v) => { if (k in el.out) { if (!Array.isArray(el.out[k])) el.out[k] = [el.out[k]]; el.out[k].push(v); } else el.out[k] = v; };
    const finish = (el) => {
      const keys = Object.keys(el.out); const t = el.text.join('').replace(/^\s+|\s+$/g, '');
      if (!keys.length) return t;
      if (t) el.out['#text'] = t; return el.out;
    };
    const mk = (name) => ({ name, out: {}, text: [] });
    cur = mk('#root'); stack.push(cur);
    while (i < n) {
      if (src[i] !== '<') { const j = src.indexOf('<', i); const end = j < 0 ? n : j; cur.text.push(dec(src.slice(i, end))); i = end; continue; }
      if (src.startsWith('<!--', i)) { const j = src.indexOf('-->', i + 4); if (j < 0) fail('comment never closed'); i = j + 3; continue; }
      if (src.startsWith('<![CDATA[', i)) { const j = src.indexOf(']]>', i + 9); if (j < 0) fail('CDATA never closed'); cur.text.push(src.slice(i + 9, j)); i = j + 3; continue; }
      if (src.startsWith('<?', i)) { const j = src.indexOf('?>', i + 2); if (j < 0) fail('declaration never closed'); i = j + 2; continue; }
      if (src.startsWith('<!', i)) { /* DOCTYPE: skipped, may contain [ ... ] */ let d = 0, j = i; while (j < n) { if (src[j] === '[') d++; else if (src[j] === ']') d--; else if (src[j] === '>' && d <= 0) break; j++; } if (j >= n) fail('DOCTYPE never closed'); i = j + 1; continue; }
      if (src[i + 1] === '/') {
        const j = src.indexOf('>', i); if (j < 0) fail('closing tag never ended');
        const nm = src.slice(i + 2, j).trim(); if (stack.length < 2 || cur.name !== nm) fail('</' + nm + '> does not match <' + (cur.name || '?') + '>');
        const done = stack.pop(); cur = stack[stack.length - 1]; add(cur, done.name, finish(done)); i = j + 1; continue;
      }
      const m = /^<([A-Za-z_:][\w:.\-]*)/.exec(src.slice(i, i + 200)); if (!m) fail('unexpected "<"');
      i += m[0].length; const el = mk(m[1]);
      for (;;) {
        while (i < n && /\s/.test(src[i])) i++;
        if (src[i] === '>' || (src[i] === '/' && src[i + 1] === '>') || i >= n) break;
        const a = /^([A-Za-z_:][\w:.\-]*)\s*=\s*("([^"]*)"|'([^']*)')/.exec(src.slice(i, i + 4000)); if (!a) fail('bad attribute in <' + el.name + '>');
        if (!opts.ignoreAttributes) el.out['@' + a[1]] = dec(a[3] !== undefined ? a[3] : a[4]); i += a[0].length;
      }
      if (i >= n) fail('tag <' + el.name + '> never ended');
      if (src[i] === '/') { i += 2; add(cur, el.name, finish(el)); continue; }
      i++; if (stack.length >= DEPTH) fail('too deeply nested'); stack.push(el); cur = el;
    }
    if (stack.length !== 1) fail('<' + cur.name + '> is never closed');
    if (!Object.keys(cur.out).length) throw new Error('No XML element was found.');
    return cur.out;
  }

  /* ---------- value -> XML ---------- */
  const okName = (k) => /^[A-Za-z_][\w.\-]*$/.test(k);
  function xmlBuild(value, root, pretty) {
    let count = 0;
    const el = (name, v, d) => {
      if (!okName(name)) throw new Error('"' + name + '" cannot be used as an XML tag name.');
      if (++count > 100000) throw new Error('Too many XML elements.'); if (d > DEPTH) throw new Error('Too deeply nested.');
      const pad = pretty ? '  '.repeat(d) : '', nl = pretty ? '\n' : '';
      if (Array.isArray(v)) return v.map((x) => el(name, x, d)).join('');
      if (v === null || v === undefined) return pad + '<' + name + '/>' + nl;
      if (typeof v !== 'object') return pad + '<' + name + '>' + esc(v) + '</' + name + '>' + nl;
      let attrs = '', inner = '', txt = '';
      Object.keys(v).forEach((k) => {
        if (k[0] === '@') { if (!okName(k.slice(1))) throw new Error('Bad attribute name "' + k.slice(1) + '".'); attrs += ' ' + k.slice(1) + '="' + esc(v[k]) + '"'; }
        else if (k === '#text') txt = esc(v[k]); else inner += el(k, v[k], d + 1);
      });
      if (!inner && !txt) return pad + '<' + name + attrs + '/>' + nl;
      if (!inner) return pad + '<' + name + attrs + '>' + txt + '</' + name + '>' + nl;
      return pad + '<' + name + attrs + '>' + txt + nl + inner + pad + '</' + name + '>' + nl;
    };
    let out;
    if (root) out = el(root, value, 0);
    else { const ks = value && typeof value === 'object' && !Array.isArray(value) ? Object.keys(value) : []; if (ks.length !== 1) throw new Error('Give a root name, or an object with exactly one key.'); out = el(ks[0], value[ks[0]], 0); }
    return '<?xml version="1.0" encoding="UTF-8"?>' + (pretty ? '\n' : '') + out.replace(/\n$/, '');
  }

  /* ---------- Markdown -> HTML (safe subset: everything is escaped first) ---------- */
  const safeUrl = (u) => (/^(https?:|mailto:|#|\/)/i.test(u.trim()) ? u.trim() : '#');
  function inline(s) {
    const codes = []; s = s.replace(/`([^`]+)`/g, (m, c) => { codes.push('<code>' + esc(c) + '</code>'); return '\u0000' + (codes.length - 1) + '\u0000'; });
    s = esc(s);
    s = s.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (m, a, u) => '<img alt="' + a + '" src="' + esc(safeUrl(dec(u))) + '">');
    s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (m, t, u) => '<a href="' + esc(safeUrl(dec(u))) + '">' + t + '</a>');
    s = s.replace(/\*\*([^*]+)\*\*|__([^_]+)__/g, (m, a, b) => '<strong>' + (a || b) + '</strong>').replace(/(^|[^*\w])\*([^*\s][^*]*)\*/g, '$1<em>$2</em>').replace(/(^|[^_\w])_([^_\s][^_]*)_(?!\w)/g, '$1<em>$2</em>').replace(/~~([^~]+)~~/g, '<del>$1</del>');
    return s.replace(/\u0000(\d+)\u0000/g, (m, k) => codes[Number(k)]);
  }
  function mdToHtml(md) {
    const lines = String(md == null ? '' : md).slice(0, MAX).replace(/\r\n?/g, '\n').split('\n'); const out = []; let i = 0;
    while (i < lines.length) {
      const L = lines[i];
      if (/^\s*$/.test(L)) { i++; continue; }
      let m;
      if ((m = /^```(\w*)\s*$/.exec(L))) { const buf = []; i++; while (i < lines.length && !/^```\s*$/.test(lines[i])) buf.push(lines[i++]); i++; out.push('<pre><code' + (m[1] ? ' class="language-' + esc(m[1]) + '"' : '') + '>' + esc(buf.join('\n')) + '</code></pre>'); continue; }
      if ((m = /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(L))) { out.push('<h' + m[1].length + '>' + inline(m[2]) + '</h' + m[1].length + '>'); i++; continue; }
      if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(L)) { out.push('<hr>'); i++; continue; }
      if (/^>\s?/.test(L)) { const buf = []; while (i < lines.length && /^>\s?/.test(lines[i])) buf.push(lines[i++].replace(/^>\s?/, '')); out.push('<blockquote>' + mdToHtml(buf.join('\n')) + '</blockquote>'); continue; }
      if (/^\s*([-*+]|\d+[.)])\s+/.test(L)) {
        const ord = /^\s*\d+[.)]\s+/.test(L); const re = ord ? /^\s*\d+[.)]\s+(.*)$/ : /^\s*[-*+]\s+(.*)$/; const items = [];
        while (i < lines.length && re.test(lines[i])) { items.push('<li>' + inline(re.exec(lines[i])[1]) + '</li>'); i++; }
        out.push((ord ? '<ol>' : '<ul>') + items.join('') + (ord ? '</ol>' : '</ul>')); continue;
      }
      const buf = []; while (i < lines.length && !/^\s*$/.test(lines[i]) && !/^(#{1,6}\s|```|>|\s*([-*+]|\d+[.)])\s)/.test(lines[i])) buf.push(lines[i++]);
      if (!buf.length) { buf.push(lines[i++]); }
      out.push('<p>' + buf.map((x) => inline(x.replace(/\s+$/, ''))).join('<br>') + '</p>');
    }
    return out.join('\n');
  }

  /* ---------- HTML -> Markdown (common tags only; everything else is reduced to its text) ---------- */
  function htmlToMd(html) {
    let s = String(html == null ? '' : html).slice(0, MAX);
    s = s.replace(/<(script|style|head)[\s\S]*?<\/\1>/gi, '').replace(/<!--[\s\S]*?-->/g, '');
    const keep = []; s = s.replace(/<pre[^>]*>\s*(?:<code[^>]*>)?([\s\S]*?)(?:<\/code>)?\s*<\/pre>/gi, (m, c) => { keep.push('```\n' + dec(c.replace(/<[^>]+>/g, '')) + '\n```'); return '\n\n\u0001' + (keep.length - 1) + '\u0001\n\n'; });
    s = s.replace(/<h([1-6])[^>]*>([\s\S]*?)<\/h\1>/gi, (m, l, c) => '\n\n' + '#'.repeat(Number(l)) + ' ' + c.trim() + '\n\n');
    s = s.replace(/<(strong|b)\b[^>]*>([\s\S]*?)<\/\1>/gi, '**$2**').replace(/<(em|i)\b[^>]*>([\s\S]*?)<\/\1>/gi, '_$2_').replace(/<(del|s)\b[^>]*>([\s\S]*?)<\/\1>/gi, '~~$2~~').replace(/<code[^>]*>([\s\S]*?)<\/code>/gi, '`$1`');
    s = s.replace(/<a\b[^>]*href=["']([^"']*)["'][^>]*>([\s\S]*?)<\/a>/gi, '[$2]($1)').replace(/<img\b[^>]*?(?:alt=["']([^"']*)["'])?[^>]*?src=["']([^"']*)["'][^>]*>/gi, (m, a, u) => '![' + (a || '') + '](' + u + ')');
    s = s.replace(/<ol[^>]*>([\s\S]*?)<\/ol>/gi, (m, c) => { let k = 0; return '\n\n' + c.replace(/<li[^>]*>([\s\S]*?)<\/li>/gi, (x, t) => (++k) + '. ' + t.trim() + '\n') + '\n'; });
    s = s.replace(/<li[^>]*>([\s\S]*?)<\/li>/gi, '- $1\n').replace(/<\/?(ul)[^>]*>/gi, '\n');
    s = s.replace(/<blockquote[^>]*>([\s\S]*?)<\/blockquote>/gi, (m, c) => '\n\n' + c.replace(/<[^>]+>/g, '').trim().split('\n').map((x) => '> ' + x.trim()).join('\n') + '\n\n');
    s = s.replace(/<hr\s*\/?>/gi, '\n\n---\n\n').replace(/<br\s*\/?>/gi, '  \n').replace(/<\/(p|div|section|article|tr|table)>/gi, '\n\n');
    s = dec(s.replace(/<[^>]+>/g, '')).replace(/\u0001(\d+)\u0001/g, (m, k) => keep[Number(k)]);
    return s.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  }

  F.xml = { parse: xmlParse, build: xmlBuild };
  F.md = { toHtml: mdToHtml, fromHtml: htmlToMd };
})();
