/* Flow expression engine: lexer, parser, printer, evaluator.
 * No eval / Function. Strict typing: no silent string<->number conversion.
 * Shared by FlowScript, the IR validator and the runtime. */
(function () {
  'use strict';
  const F = (globalThis.Flow = globalThis.Flow || {});

  class FlowError extends Error {
    constructor(code, message, loc, hint) {
      super(message);
      this.name = 'FlowError';
      this.code = code;
      this.loc = loc || null; // {line,col,end}
      this.hint = hint || '';
    }
  }

  const RESERVED = new Set([
    'workflow', 'when', 'every', 'at', 'on', 'set', 'if', 'else', 'for', 'each', 'in', 'repeat', 'times',
    'try', 'catch', 'together', 'run', 'device', 'cloud', 'return', 'function', 'wait', 'stop', 'fail', 'notify', 'log',
    'toast', 'vibrate', 'open', 'and', 'or', 'not', 'true', 'false', 'null', 'trigger',
  ]);

  /* ---------------- Lexer ---------------- */
  function lex(src) {
    const toks = [];
    let i = 0, line = 1, lineStart = 0, nl = false;
    const n = src.length;
    const loc = (p, e) => ({ line, col: p - lineStart + 1, end: e - lineStart + 1 });
    while (i < n) {
      const c = src[i];
      if (c === '\n') { i++; line++; lineStart = i; nl = true; continue; }
      if (c === ' ' || c === '\t' || c === '\r') { i++; continue; }
      if (c === '/' && src[i + 1] === '/') { while (i < n && src[i] !== '\n') i++; continue; }
      if (c === '#') { while (i < n && src[i] !== '\n') i++; continue; }
      if (c === '/' && src[i + 1] === '*') {
        const start = i, sl = line, sc = i - lineStart + 1;
        i += 2;
        while (i < n && !(src[i] === '*' && src[i + 1] === '/')) {
          if (src[i] === '\n') { line++; lineStart = i + 1; nl = true; }
          i++;
        }
        if (i >= n) throw new FlowError('E001', 'This comment is never closed.', { line: sl, col: sc, end: sc + 2 }, 'End it with */');
        i += 2; continue;
      }
      const start = i;
      if (/[0-9]/.test(c)) {
        while (i < n && /[0-9]/.test(src[i])) i++;
        if (src[i] === '.' && /[0-9]/.test(src[i + 1] || '')) { i++; while (i < n && /[0-9]/.test(src[i])) i++; }
        toks.push({ t: 'num', v: parseFloat(src.slice(start, i)), nl, pos: start, end: i, ...loc(start, i) });
        nl = false; continue;
      }
      if (/[A-Za-z_]/.test(c)) {
        while (i < n && /[A-Za-z0-9_]/.test(src[i])) i++;
        toks.push({ t: 'id', v: src.slice(start, i), nl, pos: start, end: i, ...loc(start, i) });
        nl = false; continue;
      }
      if (c === '"' || c === "'") {
        const q = c; i++;
        let out = '';
        const sl = line, sc = start - lineStart + 1;
        for (;;) {
          if (i >= n || src[i] === '\n') throw new FlowError('E002', 'This text is missing its closing quote.', { line: sl, col: sc, end: sc + 1 }, 'Add ' + q + ' at the end of the text.');
          const ch = src[i];
          if (ch === q) { i++; break; }
          if (ch === '\\') {
            const nx = src[i + 1];
            const map = { n: '\n', t: '\t', '\\': '\\', '"': '"', "'": "'", r: '\r' };
            if (nx in map) { out += map[nx]; i += 2; continue; }
            throw new FlowError('E003', 'Unknown escape \\' + (nx || ''), { line, col: i - lineStart + 1, end: i - lineStart + 3 }, 'Supported: \\n \\t \\\\ \\" \\\'');
          }
          if (ch === '$' && src[i + 1] === '{') {
            // copy interpolation verbatim, matching braces and nested strings
            let depth = 0, j = i + 1, inStr = null;
            for (; j < n; j++) {
              const d = src[j];
              if (d === '\n') break;
              if (inStr) { if (d === '\\') j++; else if (d === inStr) inStr = null; continue; }
              if (d === '"' || d === "'") { inStr = d; continue; }
              if (d === '{') depth++;
              else if (d === '}') { depth--; if (depth === 0) break; }
            }
            if (j >= n || src[j] !== '}') throw new FlowError('E004', 'This ${ ... } is never closed.', { line, col: i - lineStart + 1, end: i - lineStart + 3 }, 'Add a } after the expression.');
            out += src.slice(i, j + 1);
            i = j + 1; continue;
          }
          out += ch; i++;
        }
        toks.push({ t: 'str', v: out, nl, pos: start, end: i, ...loc(start, i) });
        nl = false; continue;
      }
      const two = src.slice(i, i + 2);
      if (['==', '!=', '<=', '>='].includes(two)) {
        i += 2; toks.push({ t: 'op', v: two, nl, pos: start, end: i, ...loc(start, i) }); nl = false; continue;
      }
      if ('+-*/%()[]{},:.=<>;'.includes(c)) {
        i++; toks.push({ t: 'op', v: c, nl, pos: start, end: i, ...loc(start, i) }); nl = false; continue;
      }
      throw new FlowError('E005', 'Unexpected character "' + c + '".', { line, col: i - lineStart + 1, end: i - lineStart + 2 }, '');
    }
    toks.push({ t: 'eof', v: '', nl: true, pos: n, end: n, line, col: n - lineStart + 1 });
    return toks;
  }

  /* ---------------- Parser ---------------- */
  class Parser {
    constructor(toks) { this.toks = toks; this.i = 0; this.depth = 0; }
    get tok() { return this.toks[this.i]; }
    peek(k = 1) { return this.toks[Math.min(this.i + k, this.toks.length - 1)]; }
    next() { return this.toks[this.i++]; }
    isOp(v) { const t = this.tok; return t.t === 'op' && t.v === v; }
    isId(v) { const t = this.tok; return t.t === 'id' && t.v === v; }
    err(code, msg, tok, hint) {
      tok = tok || this.tok;
      return new FlowError(code, msg, { line: tok.line, col: tok.col, end: tok.col + Math.max(1, tok.end - tok.pos) }, hint);
    }
    describe(t) { return t.t === 'eof' ? 'the end of the program' : t.t === 'str' ? 'text' : '"' + t.v + '"'; }
    expectOp(v, why) {
      if (!this.isOp(v)) throw this.err('E010', 'Expected "' + v + '"' + (why ? ' ' + why : '') + ' but found ' + this.describe(this.tok) + '.', this.tok);
      return this.next();
    }
    // newline-aware continuation
    cont() { return this.depth > 0 || !this.tok.nl; }

    parseExpr() { return this.parseOr(); }
    parseOr() {
      let l = this.parseAnd();
      while (this.tok.t === 'id' && this.tok.v === 'or' && this.cont()) { this.next(); l = { type: 'Binary', op: 'or', l, r: this.parseAnd() }; }
      return l;
    }
    parseAnd() {
      let l = this.parseCmp();
      while (this.tok.t === 'id' && this.tok.v === 'and' && this.cont()) { this.next(); l = { type: 'Binary', op: 'and', l, r: this.parseCmp() }; }
      return l;
    }
    parseCmp() {
      let l = this.parseAdd();
      if (this.tok.t === 'op' && ['==', '!=', '<', '<=', '>', '>='].includes(this.tok.v) && this.cont()) {
        const op = this.next().v;
        l = { type: 'Binary', op, l, r: this.parseAdd() };
        if (this.tok.t === 'op' && ['==', '!=', '<', '<=', '>', '>='].includes(this.tok.v) && this.cont())
          throw this.err('E011', 'Comparisons cannot be chained.', this.tok, 'Combine them with "and", e.g. a < b and b < c.');
      }
      return l;
    }
    parseAdd() {
      let l = this.parseMul();
      while (this.tok.t === 'op' && (this.tok.v === '+' || this.tok.v === '-') && this.cont()) {
        const op = this.next().v; l = { type: 'Binary', op, l, r: this.parseMul() };
      }
      return l;
    }
    parseMul() {
      let l = this.parseUnary();
      while (this.tok.t === 'op' && ['*', '/', '%'].includes(this.tok.v) && this.cont()) {
        const op = this.next().v; l = { type: 'Binary', op, l, r: this.parseUnary() };
      }
      return l;
    }
    parseUnary() {
      if (this.tok.t === 'id' && this.tok.v === 'not') { this.next(); return { type: 'Unary', op: 'not', arg: this.parseUnary() }; }
      if (this.isOp('-')) { this.next(); return { type: 'Unary', op: '-', arg: this.parseUnary() }; }
      return this.parsePostfix();
    }
    parsePostfix() {
      let e = this.parsePrimary();
      for (;;) {
        if (this.isOp('.') && this.cont()) {
          this.next();
          if (this.tok.t !== 'id') throw this.err('E012', 'Expected a field name after ".".', this.tok);
          e = { type: 'Member', obj: e, prop: this.next().v };
        } else if (this.isOp('[') && !this.tok.nl) {
          this.next(); this.depth++;
          const idx = this.parseExpr();
          this.depth--; this.expectOp(']', 'to close the index');
          e = { type: 'Index', obj: e, idx };
        } else if (this.isOp('(') && !this.tok.nl && (e.type === 'Id' || e.type === 'Member')) {
          const open = this.next(); this.depth++;
          const args = [];
          while (!this.isOp(')')) {
            if (this.tok.t === 'eof') throw this.err('E013', 'This "(" is never closed.', open, 'Add a ")".');
            let name = null;
            if (this.tok.t === 'id' && this.peek().t === 'op' && this.peek().v === ':') { name = this.next().v; this.next(); }
            args.push({ name, value: this.parseExpr() });
            if (this.isOp(',')) this.next(); else if (!this.isOp(')')) throw this.err('E010', 'Expected "," or ")" but found ' + this.describe(this.tok) + '.', this.tok);
          }
          this.depth--; this.next();
          e = { type: 'Call', callee: e, args };
        } else break;
      }
      return e;
    }
    parsePrimary() {
      const t = this.tok;
      if (t.t === 'num') { this.next(); return { type: 'Num', v: t.v }; }
      if (t.t === 'str') { this.next(); return { type: 'Str', v: t.v }; }
      if (t.t === 'id') {
        if (t.v === 'true' || t.v === 'false') { this.next(); return { type: 'Bool', v: t.v === 'true' }; }
        if (t.v === 'null') { this.next(); return { type: 'Null' }; }
        if (RESERVED.has(t.v) && t.v !== 'trigger')
          throw this.err('E014', '"' + t.v + '" is a FlowScript keyword and cannot be used as a value here.', t);
        this.next(); return { type: 'Id', name: t.v, loc: { line: t.line, col: t.col, end: t.col + (t.end - t.pos) } };
      }
      if (t.t === 'op' && t.v === '(') {
        this.next(); this.depth++;
        const e = this.parseExpr();
        this.depth--; this.expectOp(')', 'to close the group');
        return e;
      }
      if (t.t === 'op' && t.v === '[') {
        this.next(); this.depth++;
        const items = [];
        while (!this.isOp(']')) {
          if (this.tok.t === 'eof') throw this.err('E013', 'This "[" is never closed.', t, 'Add a "]".');
          items.push(this.parseExpr());
          if (this.isOp(',')) this.next(); else if (!this.isOp(']')) throw this.err('E010', 'Expected "," or "]" but found ' + this.describe(this.tok) + '.', this.tok);
        }
        this.depth--; this.next();
        return { type: 'List', items };
      }
      if (t.t === 'op' && t.v === '{') return this.parseMapLiteral();
      throw this.err('E015', 'Expected a value but found ' + this.describe(t) + '.', t);
    }
    // key: value pairs separated by commas or newlines; also used for object blocks
    parseMapLiteral() {
      const open = this.next(); this.depth++;
      const entries = [];
      while (!this.isOp('}')) {
        if (this.tok.t === 'eof') throw this.err('E013', 'This "{" is never closed.', open, 'Add a "}".');
        const k = this.tok;
        if (k.t !== 'str' && k.t !== 'id') throw this.err('E016', 'Expected a key (a name or text) but found ' + this.describe(k) + '.', k);
        this.next(); this.expectOp(':', 'after the key');
        entries.push({ key: k.v, value: this.parseExpr(), loc: { line: k.line, col: k.col, end: k.col + (k.end - k.pos) } });
        if (this.isOp(',')) this.next();
      }
      this.depth--; this.next();
      return { type: 'Map', entries };
    }
  }

  const exprCache = new Map();
  function parseExpression(src) {
    if (exprCache.has(src)) return exprCache.get(src);
    const p = new Parser(lex(src));
    const ast = p.parseExpr();
    if (p.tok.t !== 'eof') throw p.err('E017', 'Unexpected ' + p.describe(p.tok) + ' after the expression.', p.tok);
    if (exprCache.size > 500) exprCache.clear();
    exprCache.set(src, ast);
    return ast;
  }

  /* ---------------- Printer (canonical form) ---------------- */
  const PREC = { or: 1, and: 2, '==': 3, '!=': 3, '<': 3, '<=': 3, '>': 3, '>=': 3, '+': 4, '-': 4, '*': 5, '/': 5, '%': 5 };
  function quote(s) {
    return '"' + s.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n').replace(/\t/g, '\\t').replace(/\r/g, '\\r') + '"';
  }
  function print(a, parentPrec = 0) {
    switch (a.type) {
      case 'Num': return String(a.v);
      case 'Str': return quote(a.v);
      case 'Bool': return a.v ? 'true' : 'false';
      case 'Null': return 'null';
      case 'Id': return a.name;
      case 'Member': return print(a.obj, 9) + '.' + a.prop;
      case 'Index': return print(a.obj, 9) + '[' + print(a.idx) + ']';
      case 'Call': return print(a.callee, 9) + '(' + a.args.map((x) => (x.name ? x.name + ': ' : '') + print(x.value)).join(', ') + ')';
      case 'List': return '[' + a.items.map((x) => print(x)).join(', ') + ']';
      case 'Map': return '{ ' + a.entries.map((e) => (/^[A-Za-z_][A-Za-z0-9_]*$/.test(e.key) ? e.key : quote(e.key)) + ': ' + print(e.value)).join(', ') + ' }';
      case 'Unary': { const s = (a.op === 'not' ? 'not ' : '-') + print(a.arg, 6); return parentPrec > 6 ? '(' + s + ')' : s; }
      case 'Binary': {
        const p = PREC[a.op];
        const s = print(a.l, p) + ' ' + a.op + ' ' + print(a.r, p + 1);
        return p < parentPrec ? '(' + s + ')' : s;
      }
    }
    return '?';
  }
  function canon(src) { return print(parseExpression(src)); }

  /* ---------------- Evaluator ---------------- */
  const SECRET_RE = /\u0001(?:SECRET|OTOKEN|GTOKEN):[A-Za-z0-9_.:-]+\u0001/g;
  const BAD_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
  const hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  const isMap = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

  function typeName(v) {
    if (v === null || v === undefined) return 'nothing (null)';
    if (Array.isArray(v)) return 'a list';
    if (typeof v === 'object') return 'a map';
    if (typeof v === 'string') return 'text';
    if (typeof v === 'number') return 'a number';
    if (typeof v === 'boolean') return 'true/false';
    return typeof v;
  }
  function display(v) {
    if (v === null || v === undefined) return '';
    if (typeof v === 'string') return v;
    if (typeof v === 'number') return Number.isInteger(v) ? String(v) : String(Math.round(v * 1e9) / 1e9);
    if (typeof v === 'boolean') return v ? 'true' : 'false';
    try { return JSON.stringify(v); } catch (e) { return '[unprintable]'; }
  }
  function deepEq(a, b) {
    if (a === b) return true;
    if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') return false;
    if (Array.isArray(a) !== Array.isArray(b)) return false;
    const ka = Object.keys(a), kb = Object.keys(b);
    if (ka.length !== kb.length) return false;
    return ka.every((k) => hasOwn(b, k) && deepEq(a[k], b[k]));
  }
  const MAX_STR = 1000000;

  const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

  /* Regular expressions: case-insensitive, size-limited, and no nested repeats that can freeze the phone. */
  function mkRegex(fn, pat, flags) {
    if (typeof pat !== 'string' || !pat) throw new FlowError('R102', fn + '() needs the pattern as text, for example "(\\d+) items".');
    if (pat.length > 200) throw new FlowError('R103', 'The pattern is too long (200 characters at most).');
    if (/\((?:[^()\\]|\\.)*[+*](?:[^()\\]|\\.)*\)[+*{]/.test(pat)) throw new FlowError('R103', 'This pattern repeats a repeat, which can hang the phone. Simplify it.', null, 'For example write (\\d+) instead of (\\d+)+.');
    try { return new RegExp(pat, flags); } catch (e) { throw new FlowError('R104', 'The pattern is not valid: ' + e.message.replace(/^Invalid regular expression: /, '')); }
  }
  const reText = (fn, v) => { if (v === null || v === undefined) return ''; const t = String(v); return t.length > 100000 ? t.slice(0, 100000) : t; };


  /* SHA-256 and HMAC (pure JS, so expressions stay synchronous) */
  const K256 = (function () { const k = []; let n = 2; while (k.length < 64) { let p = true; for (let i = 2; i * i <= n; i++) if (n % i === 0) { p = false; break; } if (p) k.push(Math.floor((Math.pow(n, 1 / 3) % 1) * 4294967296)); n++; } return k; })();
  function utf8(str) { return Array.from(new TextEncoder().encode(String(str))); }
  function sha256Bytes(bytes) {
    const H = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
    const m = bytes.slice(); const bl = m.length * 8; m.push(0x80); while (m.length % 64 !== 56) m.push(0);
    for (let i = 7; i >= 0; i--) m.push(i > 3 ? 0 : (bl >>> (i * 8)) & 255);
    const rr = (x, n) => (x >>> n) | (x << (32 - n));
    for (let o = 0; o < m.length; o += 64) {
      const w = new Array(64);
      for (let i = 0; i < 16; i++) w[i] = (m[o + i * 4] << 24) | (m[o + i * 4 + 1] << 16) | (m[o + i * 4 + 2] << 8) | m[o + i * 4 + 3];
      for (let i = 16; i < 64; i++) { const s0 = rr(w[i - 15], 7) ^ rr(w[i - 15], 18) ^ (w[i - 15] >>> 3), s1 = rr(w[i - 2], 17) ^ rr(w[i - 2], 19) ^ (w[i - 2] >>> 10); w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0; }
      let [a, b, c, d, e, f, g, h] = H;
      for (let i = 0; i < 64; i++) {
        const S1 = rr(e, 6) ^ rr(e, 11) ^ rr(e, 25), ch = (e & f) ^ (~e & g), t1 = (h + S1 + ch + K256[i] + w[i]) | 0;
        const S0 = rr(a, 2) ^ rr(a, 13) ^ rr(a, 22), mj = (a & b) ^ (a & c) ^ (b & c), t2 = (S0 + mj) | 0;
        h = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
      }
      H[0] = (H[0] + a) | 0; H[1] = (H[1] + b) | 0; H[2] = (H[2] + c) | 0; H[3] = (H[3] + d) | 0; H[4] = (H[4] + e) | 0; H[5] = (H[5] + f) | 0; H[6] = (H[6] + g) | 0; H[7] = (H[7] + h) | 0;
    }
    const out = []; H.forEach((x) => { out.push((x >>> 24) & 255, (x >>> 16) & 255, (x >>> 8) & 255, x & 255); }); return out;
  }
  const hexOf = (b) => b.map((x) => x.toString(16).padStart(2, '0')).join('');
  function hmac256(key, msg) {
    let k = utf8(key); if (k.length > 64) k = sha256Bytes(k); while (k.length < 64) k.push(0);
    return sha256Bytes(k.map((x) => x ^ 0x5c).concat(sha256Bytes(k.map((x) => x ^ 0x36).concat(utf8(msg)))));
  }
  F.sha256 = (t) => hexOf(sha256Bytes(utf8(t)));

  /* MD5, SHA-1, SHA-512, generic HMAC and TOTP (pure JS and synchronous, like sha256). MD5 and SHA-1 are for checksums and old APIs only, not for security. */
  function md5Bytes(bytes) {
    const S = [7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21];
    const K = []; for (let i = 0; i < 64; i++) K.push(Math.floor(Math.abs(Math.sin(i + 1)) * 4294967296) | 0);
    const m = bytes.slice(); const bl = bytes.length * 8; m.push(0x80); while (m.length % 64 !== 56) m.push(0);
    for (let i = 0; i < 8; i++) m.push(i < 4 ? (bl >>> (i * 8)) & 255 : 0);
    let a0 = 0x67452301, b0 = 0xefcdab89 | 0, c0 = 0x98badcfe | 0, d0 = 0x10325476;
    for (let o = 0; o < m.length; o += 64) {
      const M = []; for (let i = 0; i < 16; i++) M.push(m[o + i * 4] | (m[o + i * 4 + 1] << 8) | (m[o + i * 4 + 2] << 16) | (m[o + i * 4 + 3] << 24));
      let A = a0, B = b0, C = c0, D = d0;
      for (let i = 0; i < 64; i++) {
        let f, g;
        if (i < 16) { f = (B & C) | (~B & D); g = i; } else if (i < 32) { f = (D & B) | (~D & C); g = (5 * i + 1) % 16; } else if (i < 48) { f = B ^ C ^ D; g = (3 * i + 5) % 16; } else { f = C ^ (B | ~D); g = (7 * i) % 16; }
        const F2 = (f + A + K[i] + M[g]) | 0; A = D; D = C; C = B; B = (B + ((F2 << S[i]) | (F2 >>> (32 - S[i])))) | 0;
      }
      a0 = (a0 + A) | 0; b0 = (b0 + B) | 0; c0 = (c0 + C) | 0; d0 = (d0 + D) | 0;
    }
    const out = []; [a0, b0, c0, d0].forEach((x) => { for (let i = 0; i < 4; i++) out.push((x >>> (i * 8)) & 255); }); return out;
  }
  function sha1Bytes(bytes) {
    const m = bytes.slice(); const bl = bytes.length * 8; m.push(0x80); while (m.length % 64 !== 56) m.push(0);
    for (let i = 7; i >= 0; i--) m.push(i > 3 ? 0 : (bl >>> (i * 8)) & 255);
    let h0 = 0x67452301, h1 = 0xefcdab89 | 0, h2 = 0x98badcfe | 0, h3 = 0x10325476, h4 = 0xc3d2e1f0 | 0;
    const rl = (x, n) => (x << n) | (x >>> (32 - n));
    for (let o = 0; o < m.length; o += 64) {
      const w = []; for (let i = 0; i < 16; i++) w.push((m[o + i * 4] << 24) | (m[o + i * 4 + 1] << 16) | (m[o + i * 4 + 2] << 8) | m[o + i * 4 + 3]);
      for (let i = 16; i < 80; i++) w.push(rl(w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16], 1));
      let a = h0, b = h1, c = h2, d = h3, e = h4;
      for (let i = 0; i < 80; i++) {
        let f, k;
        if (i < 20) { f = (b & c) | (~b & d); k = 0x5a827999; } else if (i < 40) { f = b ^ c ^ d; k = 0x6ed9eba1; } else if (i < 60) { f = (b & c) | (b & d) | (c & d); k = 0x8f1bbcdc | 0; } else { f = b ^ c ^ d; k = 0xca62c1d6 | 0; }
        const t = (rl(a, 5) + f + e + k + w[i]) | 0; e = d; d = c; c = rl(b, 30); b = a; a = t;
      }
      h0 = (h0 + a) | 0; h1 = (h1 + b) | 0; h2 = (h2 + c) | 0; h3 = (h3 + d) | 0; h4 = (h4 + e) | 0;
    }
    const out = []; [h0, h1, h2, h3, h4].forEach((x) => out.push((x >>> 24) & 255, (x >>> 16) & 255, (x >>> 8) & 255, x & 255)); return out;
  }
  const K512 = (function () {
    const out = []; let n = 2;
    const cbrtFrac = (p) => { // first 64 bits of the fractional part of cbrt(p), exactly, with BigInt integer cube root
      let lo = 0n, hi = 1n << 70n; const target = BigInt(p) << 192n; // cbrt(p) * 2^64 = cbrt(p * 2^192)
      while (lo < hi) { const mid = (lo + hi + 1n) >> 1n; if (mid * mid * mid <= target) lo = mid; else hi = mid - 1n; }
      return lo & ((1n << 64n) - 1n);
    };
    while (out.length < 80) { let pr = true; for (let i = 2; i * i <= n; i++) if (n % i === 0) { pr = false; break; } if (pr) out.push(cbrtFrac(n)); n++; }
    return out;
  })();
  const H512 = (function () {
    const out = []; let n = 2;
    const sqrtFrac = (p) => { let lo = 0n, hi = 1n << 70n; const target = BigInt(p) << 128n; while (lo < hi) { const mid = (lo + hi + 1n) >> 1n; if (mid * mid <= target) lo = mid; else hi = mid - 1n; } return lo & ((1n << 64n) - 1n); };
    while (out.length < 8) { let pr = true; for (let i = 2; i * i <= n; i++) if (n % i === 0) { pr = false; break; } if (pr) out.push(sqrtFrac(n)); n++; }
    return out;
  })();
  function sha512Bytes(bytes) {
    const M64 = (1n << 64n) - 1n; const rr = (x, n) => ((x >> BigInt(n)) | (x << BigInt(64 - n))) & M64;
    const m = bytes.slice(); const bl = BigInt(bytes.length) * 8n; m.push(0x80); while (m.length % 128 !== 112) m.push(0);
    for (let i = 0; i < 8; i++) m.push(0); for (let i = 7; i >= 0; i--) m.push(Number((bl >> BigInt(i * 8)) & 255n));
    const H = H512.slice();
    for (let o = 0; o < m.length; o += 128) {
      const w = []; for (let i = 0; i < 16; i++) { let v = 0n; for (let j = 0; j < 8; j++) v = (v << 8n) | BigInt(m[o + i * 8 + j]); w.push(v); }
      for (let i = 16; i < 80; i++) { const s0 = rr(w[i - 15], 1) ^ rr(w[i - 15], 8) ^ (w[i - 15] >> 7n), s1 = rr(w[i - 2], 19) ^ rr(w[i - 2], 61) ^ (w[i - 2] >> 6n); w.push((w[i - 16] + s0 + w[i - 7] + s1) & M64); }
      let [a, b, c, d, e, f, g, h] = H;
      for (let i = 0; i < 80; i++) {
        const S1 = rr(e, 14) ^ rr(e, 18) ^ rr(e, 41), ch = (e & f) ^ (~e & M64 & g), t1 = (h + S1 + ch + K512[i] + w[i]) & M64;
        const S0 = rr(a, 28) ^ rr(a, 34) ^ rr(a, 39), mj = (a & b) ^ (a & c) ^ (b & c), t2 = (S0 + mj) & M64;
        h = g; g = f; f = e; e = (d + t1) & M64; d = c; c = b; b = a; a = (t1 + t2) & M64;
      }
      [a, b, c, d, e, f, g, h].forEach((x, i) => { H[i] = (H[i] + x) & M64; });
    }
    const out = []; H.forEach((x) => { for (let i = 7; i >= 0; i--) out.push(Number((x >> BigInt(i * 8)) & 255n)); }); return out;
  }
  const HASHES = { md5: [md5Bytes, 64], sha1: [sha1Bytes, 64], sha256: [sha256Bytes, 64], sha512: [sha512Bytes, 128] };
  function hmacBytes(algo, key, msg) {
    const h = HASHES[algo]; if (!h) throw new FlowError('R102', 'hmac() algorithm must be md5, sha1, sha256 or sha512.');
    const [fn, block] = h; let k = typeof key === 'string' ? utf8(key) : key.slice(); if (k.length > block) k = fn(k); while (k.length < block) k.push(0);
    const m = typeof msg === 'string' ? utf8(msg) : msg;
    return fn(k.map((x) => x ^ 0x5c).concat(fn(k.map((x) => x ^ 0x36).concat(m))));
  }
  function b32bytes(t) { const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'; let bits = 0, val = 0; const out = []; for (const ch of String(t).toUpperCase().replace(/[\s=-]/g, '')) { const i = A.indexOf(ch); if (i < 0) throw new FlowError('R102', 'totp() secret must be a base32 text such as "JBSWY3DPEHPK3PXP".'); val = (val << 5) | i; bits += 5; if (bits >= 8) { out.push((val >>> (bits - 8)) & 255); bits -= 8; } } return out; }
  function totp(secret, digits, period, algo, at) {
    const counter = Math.floor((at === undefined ? Date.now() : at) / 1000 / period); const msg = []; let c = BigInt(counter); for (let i = 7; i >= 0; i--) msg.push(Number((c >> BigInt(i * 8)) & 255n));
    const h = hmacBytes(algo, b32bytes(secret), msg); const o = h[h.length - 1] & 15;
    const bin = ((h[o] & 0x7f) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3];
    return String(bin % Math.pow(10, digits)).padStart(digits, '0');
  }
  F.hashHex = (algo, text) => hexOf(HASHES[algo][0](utf8(text)));
  function csvRows(text, delim) {
    delim = delim || ','; const rows = []; let row = [], cell = '', q = false; const t = String(text);
    for (let i = 0; i < t.length && rows.length < 20000; i++) {
      const ch = t[i];
      if (q) { if (ch === '"') { if (t[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch; }
      else if (ch === '"') q = true;
      else if (ch === delim) { row.push(cell); cell = ''; }
      else if (ch === '\n' || ch === '\r') { if (ch === '\r' && t[i + 1] === '\n') i++; row.push(cell); cell = ''; if (row.length > 1 || row[0] !== '') rows.push(row); row = []; }
      else cell += ch;
    }
    if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
    return rows;
  }

  const BUILTINS = {
    str: { n: [1, 1], f: (a) => display(a[0]) },
    num: { n: [1, 1], f: (a, c) => {
      if (typeof a[0] === 'number') return a[0];
      if (typeof a[0] === 'string' && a[0].trim() !== '' && isFinite(Number(a[0]))) return Number(a[0]);
      throw new FlowError('R101', 'num() cannot turn ' + typeName(a[0]) + (typeof a[0] === 'string' ? ' "' + a[0].slice(0, 30) + '"' : '') + ' into a number.');
    } },
    len: { n: [1, 1], f: (a) => {
      if (typeof a[0] === 'string' || Array.isArray(a[0])) return a[0].length;
      if (isMap(a[0])) return Object.keys(a[0]).length;
      throw new FlowError('R102', 'len() needs text, a list or a map, not ' + typeName(a[0]) + '.');
    } },
    upper: { n: [1, 1], f: (a) => reqStr('upper', a[0]).toUpperCase() },
    lower: { n: [1, 1], f: (a) => reqStr('lower', a[0]).toLowerCase() },
    trim: { n: [1, 1], f: (a) => reqStr('trim', a[0]).trim() },
    contains: { n: [2, 2], f: (a) => {
      if (typeof a[0] === 'string') return a[0].includes(reqStr('contains', a[1]));
      if (Array.isArray(a[0])) return a[0].some((x) => deepEq(x, a[1]));
      if (isMap(a[0])) return hasOwn(a[0], reqStr('contains', a[1]));
      throw new FlowError('R102', 'contains() needs text, a list or a map as its first value.');
    } },
    startsWith: { n: [2, 2], f: (a) => reqStr('startsWith', a[0]).startsWith(reqStr('startsWith', a[1])) },
    endsWith: { n: [2, 2], f: (a) => reqStr('endsWith', a[0]).endsWith(reqStr('endsWith', a[1])) },
    replace: { n: [3, 3], f: (a) => reqStr('replace', a[0]).split(reqStr('replace', a[1])).join(reqStr('replace', a[2])) },
    split: { n: [2, 2], f: (a) => reqStr('split', a[0]).split(reqStr('split', a[1])) },
    join: { n: [2, 2], f: (a) => {
      if (!Array.isArray(a[0])) throw new FlowError('R102', 'join() needs a list as its first value.');
      return a[0].map(display).join(reqStr('join', a[1]));
    } },
    round: { n: [1, 2], f: (a) => { const d = a.length > 1 ? reqNum('round', a[1]) : 0; const m = Math.pow(10, d); return Math.round(reqNum('round', a[0]) * m) / m; } },
    floor: { n: [1, 1], f: (a) => Math.floor(reqNum('floor', a[0])) },
    ceil: { n: [1, 1], f: (a) => Math.ceil(reqNum('ceil', a[0])) },
    abs: { n: [1, 1], f: (a) => Math.abs(reqNum('abs', a[0])) },
    min: { n: [2, 2], f: (a) => Math.min(reqNum('min', a[0]), reqNum('min', a[1])) },
    max: { n: [2, 2], f: (a) => Math.max(reqNum('max', a[0]), reqNum('max', a[1])) },
    keys: { n: [1, 1], f: (a) => { if (!isMap(a[0])) throw new FlowError('R102', 'keys() needs a map.'); return Object.keys(a[0]); } },
    get: { n: [2, 3], f: (a) => {
      const d = a.length > 2 ? a[2] : null;
      if (isMap(a[0])) return hasOwn(a[0], a[1]) && a[0][a[1]] !== null ? a[0][a[1]] : d;
      if (Array.isArray(a[0])) { const v = a[0][reqNum('get', a[1])]; return v === undefined ? d : v; }
      return d;
    } },
    append: { n: [2, 2], f: (a) => { if (!Array.isArray(a[0])) throw new FlowError('R102', 'append() needs a list as its first value.'); return a[0].concat([a[1]]); } },
    range: { n: [1, 2], f: (a) => {
      const s = a.length > 1 ? reqNum('range', a[0]) : 0, e = a.length > 1 ? reqNum('range', a[1]) : reqNum('range', a[0]);
      if (e - s > 1000) throw new FlowError('R103', 'range() is limited to 1000 items.');
      const out = []; for (let i = s; i < e; i++) out.push(i); return out;
    } },
    type: { n: [1, 1], f: (a) => (a[0] === null ? 'null' : Array.isArray(a[0]) ? 'list' : typeof a[0] === 'object' ? 'map' : typeof a[0] === 'number' ? 'number' : typeof a[0] === 'string' ? 'text' : 'boolean') },
    now: { n: [0, 0], f: () => new Date().toISOString() },
    timestamp: { n: [0, 0], f: () => Date.now() },
    hour: { n: [0, 0], f: () => new Date().getHours() },
    minute: { n: [0, 0], f: () => new Date().getMinutes() },
    weekday: { n: [0, 0], f: () => DAYS[new Date().getDay()] },
    random: { n: [2, 2], f: (a) => { const lo = Math.ceil(reqNum('random', a[0])), hi = Math.floor(reqNum('random', a[1])); return lo + Math.floor(Math.random() * (hi - lo + 1)); } },
    'json.parse': { n: [1, 1], f: (a) => { try { return JSON.parse(reqStr('json.parse', a[0])); } catch (e) { throw new FlowError('R104', 'json.parse() could not read that text as JSON: ' + e.message); } } },
    'json.stringify': { n: [1, 1], f: (a) => JSON.stringify(a[0]) },
    slice: { n: [2, 3], f: (a) => {
      if (typeof a[0] !== 'string' && !Array.isArray(a[0])) throw new FlowError('R102', 'slice() needs text or a list as its first value.');
      return a[0].slice(reqNum('slice', a[1]), a.length > 2 ? reqNum('slice', a[2]) : undefined);
    } },
    indexOf: { n: [2, 2], f: (a) => {
      if (typeof a[0] === 'string') return a[0].indexOf(reqStr('indexOf', a[1]));
      if (Array.isArray(a[0])) return a[0].findIndex((x) => deepEq(x, a[1]));
      throw new FlowError('R102', 'indexOf() needs text or a list as its first value.');
    } },
    reverse: { n: [1, 1], f: (a) => { if (!Array.isArray(a[0])) throw new FlowError('R102', 'reverse() needs a list.'); return a[0].slice().reverse(); } },
    sort: { n: [1, 1], f: (a) => {
      if (!Array.isArray(a[0])) throw new FlowError('R102', 'sort() needs a list.');
      const nums = a[0].every((x) => typeof x === 'number'), strs = a[0].every((x) => typeof x === 'string');
      if (!nums && !strs) throw new FlowError('R102', 'sort() needs a list of only numbers or only text.');
      return a[0].slice().sort(nums ? (x, y) => x - y : (x, y) => (x < y ? -1 : x > y ? 1 : 0));
    } },
    unique: { n: [1, 1], f: (a) => { if (!Array.isArray(a[0])) throw new FlowError('R102', 'unique() needs a list.'); const out = []; a[0].forEach((x) => { if (!out.some((y) => deepEq(x, y))) out.push(x); }); return out; } },
    sum: { n: [1, 1], f: (a) => { if (!Array.isArray(a[0]) || !a[0].every((x) => typeof x === 'number')) throw new FlowError('R102', 'sum() needs a list of numbers.'); return a[0].reduce((p, c) => p + c, 0); } },
    avg: { n: [1, 1], f: (a) => { if (!Array.isArray(a[0]) || !a[0].length || !a[0].every((x) => typeof x === 'number')) throw new FlowError('R102', 'avg() needs a list of numbers with at least one item.'); return a[0].reduce((p, c) => p + c, 0) / a[0].length; } },
    padStart: { n: [2, 3], f: (a) => reqStr('padStart', a[0]).padStart(reqNum('padStart', a[1]), a.length > 2 ? reqStr('padStart', a[2]) : ' ') },
    formatDate: { n: [2, 3], f: (a) => {
      const d = toDate('formatDate', a[0]); const tz = a.length > 2 ? reqStr('formatDate', a[2]) : null; const q = dparts(d, tz, 'formatDate');
      const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']; const LONGD = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
      const p2 = (n) => String(n).padStart(2, '0'); const h12 = q.hour % 12 === 0 ? 12 : q.hour % 12;
      const off = q.offsetMinutes; const sg = off < 0 ? '-' : '+'; const ab = Math.abs(off);
      const map = { YYYY: q.year, YY: p2(q.year % 100), MMMM: MONTHS[q.month - 1], MMM: MONTHS[q.month - 1].slice(0, 3), MM: p2(q.month), M: q.month, DD: p2(q.day), D: q.day, dddd: LONGD[q.weekdayNumber % 7], ddd: DAYS[q.weekdayNumber % 7], HH: p2(q.hour), H: q.hour, hh: p2(h12), h: h12, mm: p2(q.minute), ss: p2(q.second), SSS: String(q.ms).padStart(3, '0'), A: q.hour < 12 ? 'AM' : 'PM', a: q.hour < 12 ? 'am' : 'pm', ZZ: sg + p2(Math.floor(ab / 60)) + p2(ab % 60), Z: sg + p2(Math.floor(ab / 60)) + ':' + p2(ab % 60) };
      return reqStr('formatDate', a[1]).replace(/\[([^\]]*)\]|YYYY|YY|MMMM|MMM|MM|M|DD|D|dddd|ddd|HH|H|hh|h|mm|ss|SSS|A|a|ZZ|Z/g, (t, lit) => (lit !== undefined ? lit : String(map[t])));
    } },
    dateAdd: { n: [3, 3], f: (a) => {
      const d = toDate('dateAdd', a[0]); const n = reqNum('dateAdd', a[1]); const u = reqStr('dateAdd', a[2]);
      const mult = { seconds: 1000, minutes: 60000, hours: 3600000, days: 86400000, weeks: 604800000 }[u];
      if (mult) return new Date(d.getTime() + n * mult).toISOString();
      if (u === 'months' || u === 'years') { if (!Number.isInteger(n)) throw new FlowError('R102', 'dateAdd() adds whole ' + u + ' only.'); const x = new Date(d.getTime()); const day = x.getDate(); x.setDate(1); if (u === 'months') x.setMonth(x.getMonth() + n); else x.setFullYear(x.getFullYear() + n); const last = new Date(x.getFullYear(), x.getMonth() + 1, 0).getDate(); x.setDate(Math.min(day, last)); return x.toISOString(); }
      throw new FlowError('R102', 'dateAdd() unit must be seconds, minutes, hours, days, weeks, months or years.');
    } },
    dateStart: { n: [2, 2], f: (a) => dateEdge('dateStart', a, false) },
    dateEnd: { n: [2, 2], f: (a) => dateEdge('dateEnd', a, true) },
    dateParts: { n: [1, 2], f: (a) => { const d = toDate('dateParts', a[0]); const q = dparts(d, a.length > 1 ? reqStr('dateParts', a[1]) : null, 'dateParts'); const start = Date.UTC(q.year, 0, 1); const doy = Math.round((Date.UTC(q.year, q.month - 1, q.day) - start) / 86400000) + 1; return { year: q.year, month: q.month, day: q.day, hour: q.hour, minute: q.minute, second: q.second, weekday: DAYS[q.weekdayNumber % 7], weekdayNumber: q.weekdayNumber, dayOfYear: doy, offsetMinutes: q.offsetMinutes, iso: d.toISOString(), timestamp: d.getTime() }; } },
    dateParse: { n: [2, 2], f: (a) => {
      const text = reqStr('dateParse', a[0]); const pat = reqStr('dateParse', a[1]); const names = []; let re = '';
      const toks = pat.match(/YYYY|YY|MM|DD|HH|hh|mm|ss|A|a|[^YMDHhmsAa]+|./g) || [];
      for (const t of toks) { if (/^(YYYY|YY|MM|DD|HH|hh|mm|ss)$/.test(t)) { names.push(t); re += '(\\d{' + (t === 'YYYY' ? 4 : 2) + '})'; } else if (t === 'A' || t === 'a') { names.push('A'); re += '([AaPp][Mm])'; } else re += t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
      const m = new RegExp('^\\s*' + re + '\\s*$').exec(text); if (!m) throw new FlowError('R105', 'dateParse() could not match "' + text + '" to the pattern "' + pat + '".', null, 'Use YYYY MM DD HH mm ss, for example "DD/MM/YYYY HH:mm".');
      const v = { YYYY: 1970, MM: 1, DD: 1, HH: 0, mm: 0, ss: 0 }; let pm = null;
      names.forEach((n, i) => { const x = m[i + 1]; if (n === 'YY') v.YYYY = 2000 + Number(x); else if (n === 'hh') v.HH = Number(x) % 12; else if (n === 'A') pm = /p/i.test(x); else v[n] = Number(x); });
      if (pm === true) v.HH = (v.HH % 12) + 12; else if (pm === false) v.HH = v.HH % 12;
      const d = new Date(v.YYYY, v.MM - 1, v.DD, v.HH, v.mm, v.ss);
      if (isNaN(d.getTime()) || d.getMonth() !== v.MM - 1 || d.getDate() !== v.DD || v.HH > 23 || v.mm > 59 || v.ss > 59) throw new FlowError('R105', 'dateParse(): "' + text + '" is not a real date and time.');
      return d.toISOString();
    } },
    urlEncode: { n: [1, 1], f: (a) => encodeURIComponent(reqStr('urlEncode', a[0])) },
    base64: { n: [1, 1], f: (a) => { const bytes = unescape(encodeURIComponent(reqStr('base64', a[0]))); return btoa(bytes); } },
    unbase64: { n: [1, 1], f: (a) => { try { return decodeURIComponent(escape(atob(reqStr('unbase64', a[0])))); } catch (e) { throw new FlowError('R104', 'unbase64() could not decode that text.'); } } },
    find: { n: [2, 2], f: (a) => { const m = mkRegex('find', a[1], 'i').exec(reText('find', a[0])); return m ? (m[1] !== undefined ? m[1] : m[0]) : null; } },
    findAll: { n: [2, 2], f: (a) => { const re = mkRegex('findAll', a[1], 'gi'); const t = reText('findAll', a[0]); const out = []; let m; while ((m = re.exec(t)) && out.length < 200) { out.push(m[1] !== undefined ? m[1] : m[0]); if (m[0] === '') re.lastIndex++; } return out; } },
    matches: { n: [2, 2], f: (a) => mkRegex('matches', a[1], 'i').test(reText('matches', a[0])) },
    sha256: { n: [1, 1], f: (a) => F.sha256(a[0] === null || a[0] === undefined ? '' : a[0]) },
    hmacSha256: { n: [2, 2], f: (a) => hexOf(hmac256(a[0], a[1])) },
    md5: { n: [1, 1], f: (a) => F.hashHex('md5', a[0] === null || a[0] === undefined ? '' : a[0]) },
    sha1: { n: [1, 1], f: (a) => F.hashHex('sha1', a[0] === null || a[0] === undefined ? '' : a[0]) },
    sha512: { n: [1, 1], f: (a) => F.hashHex('sha512', a[0] === null || a[0] === undefined ? '' : a[0]) },
    hmac: { n: [3, 3], f: (a) => hexOf(hmacBytes(String(a[0]).toLowerCase(), reqStr('hmac', a[1]), reqStr('hmac', a[2]))) },
    randomHex: { n: [1, 1], f: (a) => { const n = Math.floor(reqNum('randomHex', a[0])); if (n < 1 || n > 1024) throw new FlowError('R103', 'randomHex() makes 1 to 1024 bytes.'); const b = new Uint8Array(n); if (globalThis.crypto && crypto.getRandomValues) crypto.getRandomValues(b); else for (let i = 0; i < n; i++) b[i] = Math.floor(Math.random() * 256); return hexOf(Array.from(b)); } },
    totp: { n: [1, 4], f: (a) => { const d = a.length > 1 ? reqNum('totp', a[1]) : 6, p = a.length > 2 ? reqNum('totp', a[2]) : 30; if (d < 4 || d > 10 || p < 1) throw new FlowError('R102', 'totp(secret, digits, seconds, algorithm): digits 4 to 10, seconds at least 1.'); return totp(reqStr('totp', a[0]), d, p, a.length > 3 ? String(a[3]).toLowerCase() : 'sha1'); } },
    csvParse: { n: [1, 3], f: (a) => { const rows = csvRows(a[0], typeof a[2] === 'string' && a[2].length === 1 ? a[2] : ','); if (a[1] === false || a[1] === 'no') return rows; if (!rows.length) return []; const head = rows[0]; return rows.slice(1).map((r) => { const o = {}; head.forEach((k, i) => { o[k] = r[i] === undefined ? '' : r[i]; }); return o; }); } },
    csvBuild: { n: [1, 1], f: (a) => { if (!Array.isArray(a[0])) throw new FlowError('R102', 'csvBuild() needs a list of records.'); const cols = []; a[0].forEach((r) => Object.keys(r || {}).forEach((k) => { if (!cols.includes(k)) cols.push(k); })); const q = (v) => { const s = v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v); return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }; return [cols.map(q).join(',')].concat(a[0].map((r) => cols.map((k) => q((r || {})[k])).join(','))).join('\n'); } },
    merge: { n: [2, 2], f: (a) => Object.assign({}, a[0] || {}, a[1] || {}) },
    pick: { n: [2, 2], f: (a) => { const o = {}; (Array.isArray(a[1]) ? a[1] : [a[1]]).forEach((k) => { if (a[0] && k in a[0]) o[k] = a[0][k]; }); return o; } },
    values: { n: [1, 1], f: (a) => Object.values(a[0] || {}) },
    flatten: { n: [1, 1], f: (a) => (Array.isArray(a[0]) ? a[0].reduce((x, y) => x.concat(y), []) : []) },
    chunk: { n: [2, 2], f: (a) => { const n = Math.max(1, Math.floor(Number(a[1]) || 1)); const o = []; for (let i = 0; i < (a[0] || []).length; i += n) o.push(a[0].slice(i, i + n)); return o; } },
    first: { n: [1, 1], f: (a) => (Array.isArray(a[0]) && a[0].length ? a[0][0] : null) },
    last: { n: [1, 1], f: (a) => (Array.isArray(a[0]) && a[0].length ? a[0][a[0].length - 1] : null) },
    dateDiff: { n: [3, 3], f: (a) => { const x = Date.parse(a[0]), y = Date.parse(a[1]); if (isNaN(x) || isNaN(y)) throw new FlowError('R102', 'dateDiff() needs two dates such as "2026-12-20" or "2026-12-20T15:00:00Z".'); const u = { seconds: 1000, minutes: 60000, hours: 3600000, days: 86400000 }[a[2]]; if (!u) throw new FlowError('R102', 'The unit is seconds, minutes, hours or days.'); return (y - x) / u; } },
    uuid: { n: [0, 0], f: () => { const b = new Uint8Array(16); (globalThis.crypto && crypto.getRandomValues) ? crypto.getRandomValues(b) : b.forEach((_, i) => { b[i] = Math.floor(Math.random() * 256); }); b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128; const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join(''); return h.slice(0, 8) + '-' + h.slice(8, 12) + '-' + h.slice(12, 16) + '-' + h.slice(16, 20) + '-' + h.slice(20); } },
    secret: { n: [1, 1], f: (a) => '\u0001SECRET:' + reqStr('secret', a[0]) + '\u0001' },
    oauth: { n: [1, 1], f: (a) => '\u0001OTOKEN:' + reqStr('oauth', a[0]) + '\u0001' },
  };
  function reqStr(fn, v) { if (typeof v !== 'string') throw new FlowError('R102', fn + '() needs text but got ' + typeName(v) + '. Use str() to convert.'); return v; }
  /* date helpers: parts of a moment in the phone's time zone or a named one (Intl); month math keeps the day inside the month */
  function toDate(fn, v) { const d = typeof v === 'number' ? new Date(v) : new Date(reqStr(fn, v)); if (isNaN(d.getTime())) throw new FlowError('R105', fn + '() could not read that date.', null, 'Use text like "2026-12-20" or "2026-12-20T15:00:00Z", or a number of milliseconds.'); return d; }
  function dparts(d, tz, fn) {
    if (!tz) return { year: d.getFullYear(), month: d.getMonth() + 1, day: d.getDate(), hour: d.getHours(), minute: d.getMinutes(), second: d.getSeconds(), ms: d.getMilliseconds(), weekdayNumber: d.getDay(), offsetMinutes: -d.getTimezoneOffset() };
    let f; try { f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric', weekday: 'short' }); } catch (e) { throw new FlowError('R105', fn + '() does not know the time zone "' + tz + '".', null, 'Use a name such as "Asia/Karachi" or "America/New_York".'); }
    const o = {}; f.formatToParts(d).forEach((p) => { o[p.type] = p.value; });
    const wd = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 }[o.weekday]; const hour = Number(o.hour) % 24;
    const asUtc = Date.UTC(Number(o.year), Number(o.month) - 1, Number(o.day), hour, Number(o.minute), Number(o.second));
    return { year: Number(o.year), month: Number(o.month), day: Number(o.day), hour, minute: Number(o.minute), second: Number(o.second), ms: d.getMilliseconds(), weekdayNumber: wd, offsetMinutes: Math.round((asUtc - (d.getTime() - d.getMilliseconds())) / 60000) };
  }
  function dateEdge(fn, a, end) {
    const d = toDate(fn, a[0]); const u = reqStr(fn, a[1]); const x = new Date(d.getTime());
    const units = ['minute', 'hour', 'day', 'week', 'month', 'year']; if (!units.includes(u)) throw new FlowError('R102', fn + '() unit must be minute, hour, day, week, month or year.');
    x.setMilliseconds(0); if (u === 'minute') x.setSeconds(0);
    if (u === 'hour') { x.setSeconds(0); x.setMinutes(0); }
    if (u === 'day' || u === 'week' || u === 'month' || u === 'year') { x.setSeconds(0); x.setMinutes(0); x.setHours(0); }
    if (u === 'week') x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); // weeks start on Monday
    if (u === 'month' || u === 'year') x.setDate(1);
    if (u === 'year') x.setMonth(0);
    if (!end) return x.toISOString();
    const y = new Date(x.getTime());
    if (u === 'minute') y.setMinutes(y.getMinutes() + 1); else if (u === 'hour') y.setHours(y.getHours() + 1); else if (u === 'day') y.setDate(y.getDate() + 1); else if (u === 'week') y.setDate(y.getDate() + 7); else if (u === 'month') y.setMonth(y.getMonth() + 1); else y.setFullYear(y.getFullYear() + 1);
    return new Date(y.getTime() - 1).toISOString(); // the last millisecond of the period
  }
  function reqNum(fn, v) { if (typeof v !== 'number') throw new FlowError('R102', fn + '() needs a number but got ' + typeName(v) + '. Use num() to convert.'); return v; }

  function calleePath(a) {
    if (a.type === 'Id') return a.name;
    if (a.type === 'Member') { const p = calleePath(a.obj); return p ? p + '.' + a.prop : null; }
    return null;
  }

  function evaluate(ast, vars, opts) {
    const budget = { steps: 0 };
    const MAX_STEPS = (opts && opts.maxSteps) || 20000;
    function ev(a, depth) {
      if (++budget.steps > MAX_STEPS || depth > 100) throw new FlowError('R100', 'This expression is too large or deeply nested to evaluate.');
      switch (a.type) {
        case 'Num': case 'Bool': return a.v;
        case 'Null': return null;
        case 'Str': return a.v.includes('${') ? interpolate(a.v, vars, opts) : a.v;
        case 'Id':
          if (hasOwn(vars, a.name)) return vars[a.name];
          throw new FlowError('R110', 'The variable "' + a.name + '" has no value yet.', a.loc, 'Create it earlier with: set ' + a.name + ' = ...');
        case 'List': return a.items.map((x) => ev(x, depth + 1));
        case 'Map': { const o = {}; for (const e of a.entries) { if (BAD_KEYS.has(e.key)) throw new FlowError('R111', 'The key "' + e.key + '" is not allowed.'); o[e.key] = ev(e.value, depth + 1); } return o; }
        case 'Member': {
          const o = ev(a.obj, depth + 1);
          if (BAD_KEYS.has(a.prop)) throw new FlowError('R111', 'The field "' + a.prop + '" is not allowed.');
          if (o === null || o === undefined) throw new FlowError('R112', 'Cannot read "' + a.prop + '" because the value before it is empty (null).', null, 'Check the value is set before using its fields.');
          if (isMap(o)) return hasOwn(o, a.prop) ? o[a.prop] : null;
          if (a.prop === 'length' && (typeof o === 'string' || Array.isArray(o))) return o.length;
          throw new FlowError('R113', 'Cannot read "' + a.prop + '" from ' + typeName(o) + '.');
        }
        case 'Index': {
          const o = ev(a.obj, depth + 1), k = ev(a.idx, depth + 1);
          if (o === null || o === undefined) throw new FlowError('R112', 'Cannot index into an empty (null) value.');
          if (Array.isArray(o)) { if (typeof k !== 'number') throw new FlowError('R114', 'List positions must be numbers, not ' + typeName(k) + '.'); const v = o[k]; return v === undefined ? null : v; }
          if (isMap(o)) { if (typeof k !== 'string') throw new FlowError('R114', 'Map keys must be text, not ' + typeName(k) + '.'); if (BAD_KEYS.has(k)) throw new FlowError('R111', 'The key "' + k + '" is not allowed.'); return hasOwn(o, k) ? o[k] : null; }
          if (typeof o === 'string') { if (typeof k !== 'number') throw new FlowError('R114', 'Text positions must be numbers.'); const v = o[k]; return v === undefined ? null : v; }
          throw new FlowError('R113', 'Cannot index into ' + typeName(o) + '.');
        }
        case 'Unary': {
          const v = ev(a.arg, depth + 1);
          if (a.op === 'not') { if (typeof v !== 'boolean') throw new FlowError('R120', '"not" needs a true/false value but got ' + typeName(v) + '.'); return !v; }
          if (typeof v !== 'number') throw new FlowError('R120', 'Cannot negate ' + typeName(v) + '.');
          return -v;
        }
        case 'Binary': return binary(a, depth);
        case 'Call': {
          const path = calleePath(a.callee);
          const def = path && hasOwn(BUILTINS, path) ? BUILTINS[path] : null;
          if (!def) {
            if (path && opts && opts.captureCalls) throw new FlowError('R130', '"' + path + '" talks to the phone or network, so it must be used as its own step.', null, 'Write: set result = ' + path + '(...)');
            throw new FlowError('R131', 'Unknown function "' + (path || 'expression') + '".', null, 'Available: ' + Object.keys(BUILTINS).filter((k) => k !== 'secret' && k !== 'oauth').join(', '));
          }
          if (a.args.some((x) => x.name)) throw new FlowError('R132', path + '() does not accept named arguments.');
          if (a.args.length < def.n[0] || a.args.length > def.n[1])
            throw new FlowError('R133', path + '() needs ' + (def.n[0] === def.n[1] ? def.n[0] : def.n[0] + ' to ' + def.n[1]) + ' value(s) but got ' + a.args.length + '.');
          return def.f(a.args.map((x) => ev(x.value, depth + 1)));
        }
      }
      throw new FlowError('R199', 'Unsupported expression.');
    }
    function binary(a, depth) {
      if (a.op === 'and' || a.op === 'or') {
        const l = ev(a.l, depth + 1);
        if (typeof l !== 'boolean') throw new FlowError('R121', '"' + a.op + '" needs true/false values but the left side is ' + typeName(l) + '.', null, 'Compare it first, e.g. value != null.');
        if (a.op === 'and' && !l) return false;
        if (a.op === 'or' && l) return true;
        const r = ev(a.r, depth + 1);
        if (typeof r !== 'boolean') throw new FlowError('R121', '"' + a.op + '" needs true/false values but the right side is ' + typeName(r) + '.', null, 'Compare it first, e.g. value != null.');
        return r;
      }
      const l = ev(a.l, depth + 1), r = ev(a.r, depth + 1);
      switch (a.op) {
        case '==': return deepEq(l, r);
        case '!=': return !deepEq(l, r);
        case '<': case '<=': case '>': case '>=': {
          if (!((typeof l === 'number' && typeof r === 'number') || (typeof l === 'string' && typeof r === 'string')))
            throw new FlowError('R122', 'Cannot compare ' + typeName(l) + ' with ' + typeName(r) + ' using "' + a.op + '".', null, typeof l === 'string' || typeof r === 'string' ? 'Convert text with num(), e.g. num(value) ' + a.op + ' 30.' : '');
          return a.op === '<' ? l < r : a.op === '<=' ? l <= r : a.op === '>' ? l > r : l >= r;
        }
        case '+':
          if (typeof l === 'number' && typeof r === 'number') return l + r;
          if (typeof l === 'string' && typeof r === 'string') { if (l.length + r.length > MAX_STR) throw new FlowError('R140', 'Text became too long.'); return l + r; }
          if (Array.isArray(l) && Array.isArray(r)) return l.concat(r);
          throw new FlowError('R123', 'Cannot add ' + typeName(l) + ' and ' + typeName(r) + '.', null, 'Use str() or num() to convert first, e.g. "Level: " + str(level).');
        case '-': case '*': case '/': case '%': {
          if (typeof l !== 'number' || typeof r !== 'number') throw new FlowError('R123', '"' + a.op + '" needs two numbers but got ' + typeName(l) + ' and ' + typeName(r) + '.', null, 'Use num() to convert text to a number.');
          if ((a.op === '/' || a.op === '%') && r === 0) throw new FlowError('R124', 'Cannot divide by zero.');
          return a.op === '-' ? l - r : a.op === '*' ? l * r : a.op === '/' ? l / r : l % r;
        }
      }
      throw new FlowError('R199', 'Unsupported operator.');
    }
    return ev(ast, 0);
  }

  function evalSource(src, vars, opts) { return evaluate(parseExpression(src), vars, opts); }

  function interpolate(str, vars, opts) {
    let out = '', i = 0;
    for (;;) {
      const s = str.indexOf('${', i);
      if (s < 0) { out += str.slice(i); break; }
      out += str.slice(i, s);
      let depth = 0, j = s + 1, inStr = null;
      for (; j < str.length; j++) {
        const d = str[j];
        if (inStr) { if (d === '\\') j++; else if (d === inStr) inStr = null; continue; }
        if (d === '"' || d === "'") { inStr = d; continue; }
        if (d === '{') depth++;
        else if (d === '}') { depth--; if (depth === 0) break; }
      }
      if (j >= str.length) throw new FlowError('R150', 'A ${ ... } in the text is never closed.');
      out += display(evalSource(str.slice(s + 2, j), vars, opts));
      i = j + 1;
      if (out.length > MAX_STR) throw new FlowError('R140', 'Text became too long.');
    }
    return out;
  }

  // Collect identifiers read by an expression (for use-before-set analysis)
  function freeIds(ast, out = []) {
    switch (ast.type) {
      case 'Id': out.push(ast); break;
      case 'Member': freeIds(ast.obj, out); break;
      case 'Index': freeIds(ast.obj, out); freeIds(ast.idx, out); break;
      case 'Call': if (ast.callee.type !== 'Id' && ast.callee.type !== 'Member') freeIds(ast.callee, out); ast.args.forEach((x) => freeIds(x.value, out)); break;
      case 'List': ast.items.forEach((x) => freeIds(x, out)); break;
      case 'Map': ast.entries.forEach((e) => freeIds(e.value, out)); break;
      case 'Unary': freeIds(ast.arg, out); break;
      case 'Binary': freeIds(ast.l, out); freeIds(ast.r, out); break;
      case 'Str': {
        let i = 0; const s = ast.v;
        for (;;) {
          const st = s.indexOf('${', i); if (st < 0) break;
          let depth = 0, j = st + 1, inStr = null;
          for (; j < s.length; j++) { const d = s[j]; if (inStr) { if (d === '\\') j++; else if (d === inStr) inStr = null; continue; } if (d === '"' || d === "'") { inStr = d; continue; } if (d === '{') depth++; else if (d === '}') { depth--; if (depth === 0) break; } }
          try { freeIds(parseExpression(s.slice(st + 2, j)), out); } catch (e) { /* reported elsewhere */ }
          i = j + 1;
        }
        break;
      }
    }
    return out;
  }
  function collectCalls(ast, out = []) {
    switch (ast.type) {
      case 'Call': out.push({ path: calleePath(ast.callee), ast }); ast.args.forEach((x) => collectCalls(x.value, out)); break;
      case 'Member': collectCalls(ast.obj, out); break;
      case 'Index': collectCalls(ast.obj, out); collectCalls(ast.idx, out); break;
      case 'List': ast.items.forEach((x) => collectCalls(x, out)); break;
      case 'Map': ast.entries.forEach((e) => collectCalls(e.value, out)); break;
      case 'Unary': collectCalls(ast.arg, out); break;
      case 'Binary': collectCalls(ast.l, out); collectCalls(ast.r, out); break;
    }
    return out;
  }

  const redact = (s) => (typeof s === 'string' ? s.replace(SECRET_RE, '••••••') : s);
  function redactDeep(v, depth = 0) {
    if (depth > 12) return '[deep]';
    if (typeof v === 'string') return redact(v);
    if (Array.isArray(v)) return v.map((x) => redactDeep(x, depth + 1));
    if (v && typeof v === 'object') { const o = {}; for (const k of Object.keys(v)) o[k] = redactDeep(v[k], depth + 1); return o; }
    return v;
  }

  Object.assign(F, { FlowError, lex, Parser, parseExpression, print, canon, quote, evaluate, evalSource, interpolate, display, typeName, deepEq, freeIds, collectCalls, calleePath, BUILTINS, RESERVED, redact, redactDeep, SECRET_RE, isMap, hasOwn });
  if (typeof module !== 'undefined') module.exports = F;
})();
