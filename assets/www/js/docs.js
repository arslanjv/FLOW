/* Flow: turning data into documents. Convert, clean and read data, and save it as JSON, CSV, Markdown, text, HTML or PDF
 * in Flow's folder, Downloads, Documents or any folder the person picks. */
(function () {
  'use strict';
  const F = (globalThis.Flow = globalThis.Flow || {});
  const { FlowError, def } = F;
  const { str, trim } = F.kit;

  /* ---------------- formatting library ---------------- */
  const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
  const S = (v) => (v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v));
  const human = (k) => { const s = String(k).replace(/[_\-.]+/g, ' ').replace(/([a-z0-9])([A-Z])/g, '$1 $2').trim(); return s ? s[0].toUpperCase() + s.slice(1) : s; };
  /* turn a reading of text into data when it looks like JSON or CSV */
  function parseMaybe(v) {
    if (typeof v !== 'string') return v;
    const t = v.trim();
    if (/^[[{]/.test(t)) { try { return JSON.parse(t); } catch (e) { /* not JSON */ } }
    return v;
  }
  function flatten(v, prefix, out) {
    out = out || {};
    if (isObj(v)) { const ks = Object.keys(v); if (!ks.length && prefix) out[prefix] = ''; ks.forEach((k) => flatten(v[k], prefix ? prefix + '.' + k : k, out)); }
    else if (Array.isArray(v) && v.every((x) => x === null || typeof x !== 'object')) out[prefix || 'value'] = v.map(S).join('; ');
    else if (Array.isArray(v)) v.forEach((x, i) => flatten(x, (prefix || 'item') + '.' + (i + 1), out));
    else out[prefix || 'value'] = v;
    return out;
  }
  /* rows for table-like data: { cols, rows } where rows are arrays of display strings */
  function tableOf(v) {
    if (!Array.isArray(v)) v = [v];
    if (v.length && v.every(Array.isArray)) { const w = Math.max(...v.map((r) => r.length)); return { cols: Array.from({ length: w }, (_, i) => 'Column ' + (i + 1)), raw: v.map((r) => r.slice()), rows: v.map((r) => Array.from({ length: w }, (_, i) => S(r[i]))) }; }
    const recs = v.map((x) => (isObj(x) ? flatten(x) : { value: x }));
    const cols = []; recs.forEach((r) => Object.keys(r).forEach((k) => { if (!cols.includes(k)) cols.push(k); }));
    return { cols, raw: recs.map((r) => cols.map((c) => r[c])), rows: recs.map((r) => cols.map((c) => S(r[c]))) };
  }
  const isRecords = (a) => Array.isArray(a) && a.length > 0 && a.every((x) => isObj(x)) ;
  const isScalar = (x) => x === null || typeof x !== 'object';

  /* One walk produces blocks; Markdown, text, HTML and PDF are all drawn from the same blocks. */
  function blocks(v, title, opt) {
    opt = opt || {}; const out = [];
    const label = opt.rawKeys ? String : human;
    if (title) out.push({ t: 'h', l: 1, text: String(title) });
    function walk(x, lvl) {
      if (Array.isArray(x)) {
        if (!x.length) { out.push({ t: 'p', text: 'None' }); return; }
        if (x.every(Array.isArray) || isRecords(x)) { const t = tableOf(x); out.push({ t: 'table', cols: t.cols.map(label), rows: t.rows }); return; }
        if (x.every(isScalar)) { out.push({ t: 'ul', items: x.map(S) }); return; }
        x.forEach((it, i) => { out.push({ t: 'h', l: Math.min(lvl, 4), text: 'Item ' + (i + 1) }); walk(it, Math.min(lvl + 1, 4)); });
        return;
      }
      if (isObj(x)) {
        const ks = Object.keys(x); const simple = ks.filter((k) => isScalar(x[k]) || (Array.isArray(x[k]) && x[k].every(isScalar) && x[k].length <= 6));
        if (simple.length) out.push({ t: 'kv', pairs: simple.map((k) => [label(k), Array.isArray(x[k]) ? x[k].map(S).join(', ') : S(x[k])]) });
        ks.filter((k) => !simple.includes(k)).forEach((k) => { out.push({ t: 'h', l: Math.min(lvl, 4), text: label(k) }); walk(x[k], Math.min(lvl + 1, 4)); });
        return;
      }
      out.push({ t: 'p', text: S(x) });
    }
    walk(v, title ? 2 : 1);
    return out;
  }
  /* markdown or plain text with simple structure (# headings, - bullets, | tables, ``` code) into blocks, for PDF */
  function blocksFromText(text, title) {
    const out = []; if (title) out.push({ t: 'h', l: 1, text: String(title) });
    const lines = String(text).replace(/\r\n?/g, '\n').split('\n'); let i = 0; let para = [];
    const flush = () => { if (para.length) { out.push({ t: 'p', text: para.join(' ') }); para = []; } };
    while (i < lines.length) {
      const L = lines[i];
      if (/^```/.test(L)) { flush(); const code = []; i++; while (i < lines.length && !/^```/.test(lines[i])) code.push(lines[i++]); i++; out.push({ t: 'code', text: code.join('\n') }); continue; }
      let m;
      if ((m = /^(#{1,4})\s+(.*)$/.exec(L))) { flush(); out.push({ t: 'h', l: m[1].length, text: m[2].replace(/[*_`]/g, '') }); i++; continue; }
      if (/^\s*[-*•]\s+/.test(L)) { flush(); const items = []; while (i < lines.length && /^\s*[-*•]\s+/.test(lines[i])) items.push(lines[i++].replace(/^\s*[-*•]\s+/, '').replace(/[*_`]/g, '')); out.push({ t: 'ul', items }); continue; }
      if (/^\s*\|.*\|\s*$/.test(L)) {
        flush(); const rows = []; while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) rows.push(lines[i++].trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim().replace(/[*_`]/g, '')));
        const body = rows.filter((r) => !r.every((c) => /^:?-{2,}:?$/.test(c))); if (body.length) out.push({ t: 'table', cols: body[0], rows: body.slice(1) }); continue;
      }
      if (!L.trim()) { flush(); i++; continue; }
      para.push(L.replace(/[*_`]/g, '').trim()); i++;
    }
    flush(); return out;
  }
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const mdCell = (s) => String(s).replace(/\|/g, '\\|').replace(/\n/g, ' ');
  function toMd(bs) {
    const o = [];
    for (const b of bs) {
      if (b.t === 'h') o.push('#'.repeat(b.l) + ' ' + b.text, '');
      else if (b.t === 'p') o.push(b.text, '');
      else if (b.t === 'ul') { b.items.forEach((x) => o.push('- ' + x)); o.push(''); }
      else if (b.t === 'kv') { b.pairs.forEach(([k, v]) => o.push('- **' + k + ':** ' + v)); o.push(''); }
      else if (b.t === 'code') o.push('```', b.text, '```', '');
      else if (b.t === 'table') { o.push('| ' + b.cols.map(mdCell).join(' | ') + ' |', '| ' + b.cols.map(() => '---').join(' | ') + ' |'); b.rows.forEach((r) => o.push('| ' + r.map(mdCell).join(' | ') + ' |')); o.push(''); }
    }
    return o.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
  }
  function toTxt(bs) {
    const o = [];
    for (const b of bs) {
      if (b.t === 'h') { o.push(b.text); o.push((b.l === 1 ? '=' : '-').repeat(Math.min(60, b.text.length)), ''); }
      else if (b.t === 'p') o.push(b.text, '');
      else if (b.t === 'ul') { b.items.forEach((x) => o.push('  • ' + x)); o.push(''); }
      else if (b.t === 'kv') { const w = Math.min(28, Math.max(...b.pairs.map((p) => p[0].length))); b.pairs.forEach(([k, v]) => o.push(k.padEnd(w) + '  ' + v)); o.push(''); }
      else if (b.t === 'code') o.push(b.text, '');
      else if (b.t === 'table') {
        const w = b.cols.map((c, i) => Math.min(30, Math.max(c.length, ...b.rows.map((r) => (r[i] || '').length))));
        const line = (r) => r.map((c, i) => String(c).slice(0, 30).padEnd(w[i])).join('  ').trimEnd();
        o.push(line(b.cols), w.map((n) => '-'.repeat(n)).join('  ')); b.rows.forEach((r) => o.push(line(r))); o.push('');
      }
    }
    return o.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
  }
  function toHtml(bs, title) {
    const css = 'body{font:16px/1.5 system-ui,sans-serif;max-width:860px;margin:2rem auto;padding:0 1rem;color:#1c1b1f}table{border-collapse:collapse;width:100%;margin:1rem 0;font-size:14px}th,td{border:1px solid #d0cfd4;padding:6px 10px;text-align:left;vertical-align:top}th{background:#f1eff4}pre{background:#f1eff4;padding:12px;border-radius:8px;overflow:auto}dl{display:grid;grid-template-columns:max-content 1fr;gap:4px 16px}dt{font-weight:600}dd{margin:0}';
    const o = [];
    for (const b of bs) {
      if (b.t === 'h') o.push('<h' + b.l + '>' + esc(b.text) + '</h' + b.l + '>');
      else if (b.t === 'p') o.push('<p>' + esc(b.text) + '</p>');
      else if (b.t === 'ul') o.push('<ul>' + b.items.map((x) => '<li>' + esc(x) + '</li>').join('') + '</ul>');
      else if (b.t === 'kv') o.push('<dl>' + b.pairs.map(([k, v]) => '<dt>' + esc(k) + '</dt><dd>' + esc(v) + '</dd>').join('') + '</dl>');
      else if (b.t === 'code') o.push('<pre>' + esc(b.text) + '</pre>');
      else if (b.t === 'table') o.push('<table><thead><tr>' + b.cols.map((c) => '<th>' + esc(c) + '</th>').join('') + '</tr></thead><tbody>' + b.rows.map((r) => '<tr>' + r.map((c) => '<td>' + esc(c) + '</td>').join('') + '</tr>').join('') + '</tbody></table>');
    }
    return '<!doctype html>\n<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' + esc(title || 'Report') + '</title><style>' + css + '</style></head><body>\n' + o.join('\n') + '\n</body></html>\n';
  }
  function toCsv(v, delim) {
    delim = delim || ',';
    const t = tableOf(Array.isArray(v) ? v : isObj(v) ? [v] : [{ value: v }]);
    const q = (x) => { const s = S(x); return new RegExp('[" \\n\\r' + (delim === '\t' ? '\\t' : delim) + ']').test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
    const head = Array.isArray(v) && v.length && v.every(Array.isArray) ? [] : [t.cols.map(q).join(delim)];
    return head.concat(t.raw.map((r) => r.map(q).join(delim))).join('\n') + '\n';
  }
  function toYaml(v, ind) {
    ind = ind || 0; const pad = '  '.repeat(ind);
    const sc = (x) => (x === null ? 'null' : typeof x === 'string' ? (/^[\w][\w .\-/@:+]*$/.test(x) && !/^(true|false|null|yes|no|[\d.]+)$/i.test(x) && !/:\s|\s$/.test(x) ? x : JSON.stringify(x)) : String(x));
    if (Array.isArray(v)) { if (!v.length) return pad + '[]\n'; return v.map((x) => (isScalar(x) ? pad + '- ' + sc(x) + '\n' : pad + '-\n' + toYaml(x, ind + 1))).join(''); }
    if (isObj(v)) { const ks = Object.keys(v); if (!ks.length) return pad + '{}\n'; return ks.map((k) => (isScalar(v[k]) ? pad + k + ': ' + sc(v[k]) + '\n' : (Array.isArray(v[k]) && !v[k].length ? pad + k + ': []\n' : pad + k + ':\n' + toYaml(v[k], ind + 1)))).join(''); }
    return pad + sc(v) + '\n';
  }

  const FORMATS = [['json', 'JSON (readable)'], ['jsonc', 'JSON (compact)'], ['csv', 'CSV table'], ['tsv', 'TSV table'], ['md', 'Markdown report'], ['txt', 'Plain text report'], ['html', 'HTML page'], ['yaml', 'YAML'], ['xml', 'XML'], ['pdf', 'PDF document']];
  const EXT = { json: 'json', jsonc: 'json', csv: 'csv', tsv: 'tsv', md: 'md', txt: 'txt', html: 'html', yaml: 'yaml', xml: 'xml', pdf: 'pdf' };
  const MIME = { json: 'application/json', csv: 'text/csv', tsv: 'text/tab-separated-values', md: 'text/markdown', txt: 'text/plain', html: 'text/html', yaml: 'text/yaml', xml: 'application/xml', pdf: 'application/pdf' };
  const fromName = (name) => { const m = /\.([a-z0-9]+)$/i.exec(String(name || '')); const e = m ? m[1].toLowerCase() : ''; return ({ json: 'json', csv: 'csv', tsv: 'tsv', md: 'md', markdown: 'md', txt: 'txt', text: 'txt', html: 'html', htm: 'html', yaml: 'yaml', yml: 'yaml', xml: 'xml', pdf: 'pdf', log: 'txt' })[e] || 'txt'; };

  /* data (any shape) to the chosen format. For pdf this returns the blocks. */

  /* XML out: records become child elements, lists repeat the element, attributes use "@name" keys and text "#text" (what parseXml produces). */
  const xmlEsc = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const xmlName = (k) => { let n = String(k).replace(/[^A-Za-z0-9_.-]/g, '_'); if (!/^[A-Za-z_]/.test(n)) n = '_' + n; return n; };
  function toXml(v, title) {
    const root = xmlName(title || 'root');
    const el = (name, x, ind) => {
      const pad = '  '.repeat(ind);
      if (Array.isArray(x)) return x.map((it) => el(name, it, ind)).join('');
      if (x === null || x === undefined) return pad + '<' + name + '/>\n';
      if (typeof x !== 'object') return pad + '<' + name + '>' + xmlEsc(x) + '</' + name + '>\n';
      const keys = Object.keys(x); const attrs = keys.filter((k) => k[0] === '@').map((k) => ' ' + xmlName(k.slice(1)) + '="' + xmlEsc(x[k]) + '"').join('');
      const kids = keys.filter((k) => k[0] !== '@' && k !== '#text'); const text = x['#text'] !== undefined ? xmlEsc(x['#text']) : '';
      if (!kids.length) return pad + '<' + name + attrs + (text === '' ? '/>' : '>' + text + '</' + name + '>') + '\n';
      return pad + '<' + name + attrs + '>' + (text ? text : '') + '\n' + kids.map((k) => el(xmlName(k), x[k], ind + 1)).join('') + pad + '</' + name + '>\n';
    };
    const body = Array.isArray(v) ? v.map((it) => el('item', it, 1)).join('') : (v && typeof v === 'object' ? Object.keys(v).filter((k) => k[0] !== '@' && k !== '#text').map((k) => el(xmlName(k), v[k], 1)).join('') : '  ' + xmlEsc(v) + '\n');
    return '<?xml version="1.0" encoding="UTF-8"?>\n<' + root + '>\n' + body + '</' + root + '>\n';
  }
  /* XML in: small tolerant parser. Attributes become "@name", text "#text" (only when mixed with attributes or children), repeated tags become lists. */
  const XENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
  const xmlDec = (t) => t.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => { if (e[0] === '#') { try { return String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)); } catch (x) { return m; } } return XENT[e] !== undefined ? XENT[e] : m; });
  function parseXml(src) {
    if (String(src).length > 5 * 1024 * 1024) throw new FlowError('R130', 'That XML is larger than 5 MB.');
    const re = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!DOCTYPE[^>]*>|<!\[CDATA\[([\s\S]*?)\]\]>|<\/([^\s>]+)\s*>|<([^\s\/>!?]+)((?:"[^"]*"|'[^']*'|[^'">])*?)(\/?)>|([^<]+)/g;
    const root = { name: '#root', attrs: {}, kids: [], text: '' }; const stack = [root]; let m;
    while ((m = re.exec(src))) {
      const cur = stack[stack.length - 1];
      if (m[1] !== undefined) cur.text += m[1];
      else if (m[2]) { if (stack.length < 2 || cur.name !== m[2]) throw new FlowError('R131', 'The XML is not well formed: </' + m[2] + '> does not match <' + cur.name + '>.'); stack.pop(); }
      else if (m[3]) {
        if (stack.length > 60) throw new FlowError('R131', 'The XML is nested too deeply.');
        const el = { name: m[3], attrs: {}, kids: [], text: '' }; const ar = /([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g; let a; while ((a = ar.exec(m[4] || ''))) el.attrs[a[1]] = xmlDec(a[2] !== undefined ? a[2] : a[3]);
        cur.kids.push(el); if (!m[5]) stack.push(el);
      } else if (m[6] !== undefined) cur.text += xmlDec(m[6]);
    }
    if (stack.length !== 1) throw new FlowError('R131', 'The XML is not well formed: <' + stack[stack.length - 1].name + '> is never closed.');
    const num = (t) => t;
    const conv = (el) => {
      const text = el.text.trim(); const ak = Object.keys(el.attrs);
      if (!el.kids.length && !ak.length) return text;
      const o = {}; ak.forEach((k) => { o['@' + k] = el.attrs[k]; });
      el.kids.forEach((k) => { const v = conv(k); if (k.name in o) { if (!Array.isArray(o[k.name]) || !o['\u0000a' + k.name]) { o[k.name] = [o[k.name]]; o['\u0000a' + k.name] = 1; } o[k.name].push(v); } else o[k.name] = v; });
      Object.keys(o).forEach((k) => { if (k[0] === '\u0000') delete o[k]; });
      if (text) o['#text'] = text; return o;
    };
    if (root.kids.length !== 1) throw new FlowError('R131', 'The XML needs exactly one outer element.');
    const top = root.kids[0]; const out = {}; out[top.name] = conv(top); return out;
  }
  F.fmt && 0; // (F.fmt is assigned below)
  function convert(data, to, o) {
    o = o || {}; const looksText = typeof data === 'string';
    const v = parseMaybe(data); const textual = looksText && typeof v === 'string';
    switch (to) {
      case 'json': return JSON.stringify(v, null, 2) + '\n';
      case 'jsonc': return JSON.stringify(v);
      case 'csv': return toCsv(textual ? F.BUILTINS.csvParse.f([v]) : v, ',');
      case 'tsv': return toCsv(textual ? F.BUILTINS.csvParse.f([v]) : v, '\t');
      case 'yaml': return toYaml(v);
      case 'xml': return toXml(v, o.title);
      case 'md': return textual ? (o.title ? '# ' + o.title + '\n\n' : '') + v.replace(/\s+$/, '') + '\n' : toMd(blocks(v, o.title, o));
      case 'txt': return textual ? (o.title ? o.title + '\n' + '='.repeat(Math.min(60, String(o.title).length)) + '\n\n' : '') + v.replace(/\s+$/, '') + '\n' : toTxt(blocks(v, o.title, o));
      case 'html': return toHtml(textual ? blocksFromText(v, o.title) : blocks(v, o.title, o), o.title);
      case 'pdf': return textual ? blocksFromText(v, o.title) : blocks(v, o.title, o);
      default: throw new FlowError('R300', 'Unknown format “' + to + '”.');
    }
  }

  /* ---------------- cleaning ---------------- */
  const NULLISH = /^(null|n\/a|na|none|nil|undefined|-|--)$/i;
  function cleanValue(v, o) {
    if (typeof v === 'string') {
      let s = o.trim === 'no' ? v : v.replace(/\s+/g, ' ').trim();
      if (o.blanks !== 'no' && NULLISH.test(s.trim())) return null;
      if (o.types !== 'no') { if (/^-?\d+(\.\d+)?$/.test(s) && !/^0\d/.test(s) && s.length < 16) return Number(s); if (/^(true|false)$/i.test(s)) return s.toLowerCase() === 'true'; }
      return s;
    }
    return v;
  }
  function keyStyle(k, how) {
    if (how === 'lower') return k.toLowerCase();
    if (how === 'snake') return k.replace(/([a-z0-9])([A-Z])/g, '$1_$2').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, '').toLowerCase();
    if (how === 'title') return human(k);
    return k;
  }
  function clean(input, o) {
    let v = parseMaybe(input);
    if (typeof v === 'string') v = F.BUILTINS.csvParse.f([v]);
    const single = isObj(v); const list = single ? [v] : v;
    if (!Array.isArray(list)) throw new FlowError('R102', 'Clean data needs a list of records, one record, or JSON / CSV text.', null, 'For example the result of Read Sheets, Read a file or an HTTP step.');
    let rows = list.map((r) => (isObj(r) ? r : { value: r }));
    if (o.flatten === 'yes') rows = rows.map((r) => flatten(r));
    const keep = String(o.keep || '').split(',').map((s) => s.trim()).filter(Boolean);
    const ren = isObj(o.rename) ? o.rename : {};
    const mapKey = (k) => (Object.prototype.hasOwnProperty.call(ren, k) ? String(ren[k]) : keyStyle(k, o.keys));
    rows = rows.map((r) => { const out = {}; for (const k of Object.keys(r)) { if (keep.length && !keep.includes(k)) continue; out[mapKey(k)] = cleanValue(r[k], o); } return out; });
    if (keep.length) rows = rows.map((r) => { const out = {}; keep.forEach((k) => { const nk = mapKey(k); if (nk in r) out[nk] = r[nk]; }); return out; });
    if (o.emptyRows !== 'no') rows = rows.filter((r) => Object.values(r).some((x) => x !== null && x !== undefined && x !== ''));
    if (o.emptyCols === 'yes') { const used = new Set(); rows.forEach((r) => Object.keys(r).forEach((k) => { if (r[k] !== null && r[k] !== undefined && r[k] !== '') used.add(k); })); rows = rows.map((r) => { const out = {}; Object.keys(r).forEach((k) => { if (used.has(k)) out[k] = r[k]; }); return out; }); }
    if (o.dedupe === 'yes') { const seen = new Set(); rows = rows.filter((r) => { const k = JSON.stringify(r); if (seen.has(k)) return false; seen.add(k); return true; }); }
    return single ? (rows[0] || {}) : rows;
  }

  Object.assign(F.BUILTINS, {
    'json.pretty': { n: [1, 1], f: (a) => JSON.stringify(parseMaybe(a[0]), null, 2) },
    flattenKeys: { n: [1, 1], f: (a) => flatten(parseMaybe(a[0])) },
    toCsv: { n: [1, 1], f: (a) => toCsv(parseMaybe(a[0]), ',') },
    toMarkdown: { n: [1, 2], f: (a) => convert(a[0], 'md', { title: a[1] }) },
    toText: { n: [1, 2], f: (a) => convert(a[0], 'txt', { title: a[1] }) },
    toHtml: { n: [1, 2], f: (a) => convert(a[0], 'html', { title: a[1] }) },
    toYaml: { n: [1, 1], f: (a) => toYaml(parseMaybe(a[0])) },
  });
  F.fmt = { toXml, parseXml, convert, clean, flatten, tableOf, blocks, blocksFromText, toMd, toTxt, toHtml, toCsv, toYaml, parseMaybe, human, FORMATS, EXT, MIME, fromName };

  /* ---------------- nodes ---------------- */
  const NAME = (req) => ({ k: 'saveAs', label: 'Save result as', t: 'name', req: !!req, ph: 'variable name', help: 'Later steps can use this name in expressions.' });
  const sel = (k, label, opts, d, help) => ({ k, label, t: 'select', def: d === undefined ? opts[0][0] : d, opts, help });
  const yn = (k, label, d, help) => sel(k, label, [['yes', 'Yes'], ['no', 'No']], d, help);
  function run(m, impl) {
    m.kind = 'action'; m.targets = ['device']; m.sideEffects = m.sideEffects || []; m.fields = (m.fields || []).concat([NAME(m.saveRequired)]);
    m.requires = m.requires || [];
    def(m); F.CONNECTORS[m.type] = { label: m.label, run: impl, async: true }; F.CONNECTOR_FNS[m.fn] = m.type;
  }
  const FOLDER_FIELDS = (what) => [
    sel('where', 'Where', [['flow', 'Flow’s own folder'], ['downloads', 'Downloads'], ['documents', 'Documents'], ['custom', 'A folder I pick…']], 'flow', 'Downloads and Documents are for saving new files. To read files other apps made, pick a folder.'),
    { k: 'folder', label: 'Folder', t: 'text', pick: 'folder', when: { where: 'custom' }, req: true, ph: 'Tap Choose to pick a folder', help: 'Flow keeps access to this folder until you remove it in Android settings.' },
  ];
  F.FOLDER_FIELDS = FOLDER_FIELDS;

  run({ type: 'data.convert', category: 'Data', label: 'Convert data', icon: 'repeat', fn: 'data.convert', saveRequired: true,
    doc: 'Turns data into text in another format: readable JSON, CSV, Markdown, a plain-text report, HTML or YAML. A record or list from an earlier step becomes a neat table or outline. Use the result in an email, a message or Save as a file.',
    fields: [{ k: 'data', label: 'Data', t: 'expr', req: true, ph: 'items' }, sel('to', 'Convert to', FORMATS.filter((f) => f[0] !== 'pdf'), 'json'), { k: 'title', label: 'Title', t: 'text', ph: 'Optional heading for reports' }],
    summary: (c) => 'to ' + (c.to || 'json') },
  async (c) => { const out = convert(c.data, c.to || 'json', { title: c.title }); return { text: out, length: out.length, format: c.to || 'json' }; });
  run({ type: 'data.base64', category: 'Data', label: 'Text to / from base64', icon: 'repeat', fn: 'data.base64', saveRequired: true,
    doc: 'Turns text into base64 (to send in a web request or keep in a variable), or base64 back into text. Gives text and length.',
    fields: [{ k: 'data', label: 'Text', t: 'expr', req: true, ph: 'note' }, sel('mode', 'Do', [['encode', 'text → base64'], ['decode', 'base64 → text']], 'encode')],
    summary: (c) => (c.mode === 'decode' ? 'from' : 'to') + ' base64' },
  async (c) => {
    const t = typeof c.data === 'string' ? c.data : JSON.stringify(c.data); let out;
    if (c.mode === 'decode') { let bin; try { bin = atob(t.replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/')); } catch (e) { throw new FlowError('R120', 'That is not valid base64 text.'); } const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); try { out = new TextDecoder('utf-8', { fatal: true }).decode(u); } catch (e) { throw new FlowError('R120', 'That base64 is not text (it is binary data).', null, 'Use “Unpack” for zip data.'); } }
    else { const u = new TextEncoder().encode(t); let b = ''; for (let i = 0; i < u.length; i += 0x8000) b += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); out = btoa(b); }
    return { text: out, length: out.length };
  });

  run({ type: 'data.parse', category: 'Data', label: 'Read data from text', icon: 'list', fn: 'data.parse', saveRequired: true,
    doc: 'Turns text (from a file, a web request or a message) into real data you can filter, sort and save: JSON, CSV, tab- or semicolon-separated tables, XML (attributes become “@name”), the tables in an HTML page, or just a list of lines. “Automatic” decides by looking at the text.',
    fields: [{ k: 'text', label: 'Text', t: 'expr', req: true, ph: 'file.text' }, sel('as', 'It is', [['auto', 'Automatic'], ['json', 'JSON'], ['csv', 'CSV with a header row'], ['csvraw', 'CSV without a header row'], ['tsv', 'Tab-separated with a header row'], ['delim', 'Table with another separator'], ['xml', 'XML'], ['htmltable', 'A table in an HTML page'], ['lines', 'A list of lines']], 'auto'),
      { k: 'delimiter', label: 'Separator', t: 'text', ph: ';', when: { as: 'delim' }, help: 'One character, for example ; or |.' }, { k: 'table', label: 'Which table', t: 'number', def: 1, min: 1, max: 50, when: { as: 'htmltable' }, help: '1 = the first table on the page.' }],
    summary: (c) => 'read ' + (c.as || 'auto') },
  async (c) => {
    const t = typeof c.text === 'string' ? c.text : JSON.stringify(c.text); const as = c.as || 'auto';
    const csv = (hdr, d) => F.BUILTINS.csvParse.f([t, hdr, d]);
    if (as === 'json' || (as === 'auto' && /^\s*[[{]/.test(t))) { try { return { data: JSON.parse(t) }; } catch (e) { if (as === 'json') throw new FlowError('R104', 'That text is not valid JSON: ' + e.message); } }
    if (as === 'xml' || (as === 'auto' && /^\s*(<\?xml|<[A-Za-z_][^>]*>)/.test(t) && !/^\s*<(!doctype html|html)/i.test(t))) return { data: parseXml(t) };
    if (as === 'lines') { const l = t.split(/\r?\n/); while (l.length && l[l.length - 1] === '') l.pop(); return { data: l, count: l.length }; }
    if (as === 'htmltable') {
      const tables = F.html.select(F.html.parse(t), 'table'); const idx = Math.max(1, Number(c.table) || 1) - 1; if (!tables[idx]) throw new FlowError('R132', 'The page has ' + tables.length + ' table' + (tables.length === 1 ? '' : 's') + ', not ' + (idx + 1) + '.');
      const rows = []; const walkRows = (n) => { for (const k of n.kids) { if (!k.tag) continue; if (k.tag === 'tr') rows.push(k.kids.filter((x) => x.tag === 'td' || x.tag === 'th').map((x) => F.html.text(x, true).replace(/\s+/g, ' ').trim())); else if (k.tag !== 'table') walkRows(k); } };
      walkRows(tables[idx]); if (!rows.length) return { data: [], count: 0 };
      const head = rows[0].map((h, i) => h || 'column' + (i + 1)); const d = rows.slice(1).map((r) => { const o = {}; head.forEach((h, i) => { o[h] = r[i] === undefined ? '' : r[i]; }); return o; }); return { data: d, count: d.length };
    }
    const delim = as === 'tsv' ? '\t' : as === 'delim' ? String(c.delimiter || '') : ',';
    if (as === 'delim' && delim.length !== 1) throw new FlowError('R133', 'The separator must be exactly one character.');
    const d = csv(as === 'csvraw' ? false : true, delim); return { data: d, count: d.length };
  });

  run({ type: 'data.clean', category: 'Data', label: 'Clean data', icon: 'list', fn: 'data.clean', saveRequired: true,
    doc: 'Tidies a list of records (or JSON / CSV text): trims spaces, turns "N/A" and blanks into empty, turns numeric text into numbers, drops empty rows, removes duplicates, renames or keeps only some columns.',
    fields: [{ k: 'data', label: 'Data', t: 'expr', req: true, ph: 'items' }, yn('trim', 'Trim spaces', 'yes'), yn('blanks', 'Treat N/A, null, - as empty', 'yes'), yn('types', 'Turn numeric text into numbers', 'yes'),
      yn('emptyRows', 'Drop empty rows', 'yes'), yn('emptyCols', 'Drop empty columns', 'no'), yn('dedupe', 'Remove duplicate rows', 'no'), yn('flatten', 'Flatten nested records', 'no', 'address.city becomes one column.'),
      sel('keys', 'Column names', [['keep', 'leave as they are'], ['lower', 'lower case'], ['snake', 'snake_case'], ['title', 'Title Case']], 'keep'),
      { k: 'keep', label: 'Keep only these columns', t: 'text', ph: 'name, email, city', help: 'Optional. Names separated by commas, in the order you want.' }, { k: 'rename', label: 'Rename columns', t: 'kv', help: 'Old name on the left, new name on the right.' }],
    summary: (c) => 'clean data' },
  async (c) => { const d = clean(c.data, c); return { data: d, count: Array.isArray(d) ? d.length : 1 }; });

  run({ type: 'file.save_bytes', category: 'Phone data', label: 'Save raw bytes as a file', icon: 'file', fn: 'file.save_bytes', sideEffects: ['device'], saveRequired: false,
    doc: 'Saves base64 data as a real binary file, for example the zip made by “Compress”. Choose Flow’s folder, Downloads, Documents or a folder you pick.',
    fields: [{ k: 'base64', label: 'Base64 data', t: 'expr', req: true, ph: 'zip.base64' }, { k: 'name', label: 'File name', t: 'text', req: true, ph: 'backup.zip' }].concat(FOLDER_FIELDS(), [
      sel('exists', 'If the file exists', [['replace', 'replace it'], ['number', 'keep both (add a number)']], 'replace')]),
    summary: (c) => 'save bytes ' + trim(str(c.name), 20) },
  async (c, io) => {
    const b = c.base64; const text = typeof b === 'string' ? b : b && typeof b.base64 === 'string' ? b.base64 : null; if (!text) throw new FlowError('R101', 'Give the base64 text, for example zip.base64.');
    const name = String(c.name || '').trim(); if (!name) throw new FlowError('D001', 'Give the file a name.');
    const r = await io.device({ action: 'file.save', path: name, where: c.where || 'flow', folder: c.folder || '', exists: c.exists || 'replace', format: 'bytes', base64: text, mime: '' }); delete r.ok; return r;
  });
  run({ type: 'file.save', category: 'Phone data', label: 'Save data as a file', icon: 'file', fn: 'file.save', sideEffects: ['device'], saveRequired: false,
    doc: 'Saves data as a real file: JSON, CSV, Markdown, plain text, HTML, YAML or a formatted PDF. Choose Flow’s folder, Downloads, Documents or any folder you pick. Lists become tables, records become tidy sections. “Automatic” follows the file name ending (.pdf, .csv, .md …).',
    fields: [{ k: 'data', label: 'Data or text', t: 'expr', req: true, ph: 'items' }, { k: 'name', label: 'File name', t: 'text', req: true, ph: 'report.pdf', help: 'The ending decides the format when Format is Automatic. Use ${…} for dates, for example report-${today}.pdf.' },
      sel('format', 'Format', [['auto', 'Automatic (from the file name)']].concat(FORMATS), 'auto')].concat(FOLDER_FIELDS(), [
      { k: 'title', label: 'Title', t: 'text', ph: 'Optional heading for reports and PDFs' },
      sel('exists', 'If the file exists', [['replace', 'replace it'], ['number', 'keep both (add a number)'], ['append', 'add to the end (text formats)']], 'replace')]),
    summary: (c) => 'save ' + trim(str(c.name), 22) },
  async (c, io) => {
    let fmt = c.format && c.format !== 'auto' ? c.format : F.fmt.fromName(c.name);
    let name = String(c.name || '').trim(); if (!name) throw new FlowError('D001', 'Give the file a name.');
    if (!/\.[A-Za-z0-9]{1,5}$/.test(name)) name += '.' + EXT[fmt];
    const out = convert(c.data, fmt, { title: c.title });
    const req = { action: 'file.save', path: name, where: c.where || 'flow', folder: c.folder || '', exists: c.exists || 'replace', mime: MIME[fmt] || 'text/plain', format: fmt };
    if (fmt === 'pdf') { req.blocks = out; req.title = c.title || ''; } else req.text = out;
    const r = await io.device(req); delete r.ok; return r;
  });
})();
