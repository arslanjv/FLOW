/* FlowScript toolchain: parser -> AST -> Workflow IR (with source map), and IR -> FlowScript.
 * Decisions on the open points of FLOWSCRIPT.md:
 *  - A trigger is a statement that must open the workflow body (a "header"); exactly one is required.
 *  - One workflow per program.
 *  - Functions are not supported in this version and are reported as such (never silently dropped).
 */
(function () {
  'use strict';
  const F = (globalThis.Flow = globalThis.Flow || {});
  const { FlowError, lex, Parser, print, quote, canon, MANIFESTS } = F;

  const READS = {
    'phone.battery.level': ['android.battery.read', { field: 'level' }],
    'phone.battery.charging': ['android.battery.read', { field: 'charging' }],
    'phone.network.online': ['android.network.read', { field: 'online' }],
    'phone.network.type': ['android.network.read', { field: 'type' }],
    'phone.clipboard': ['android.clipboard.read', {}],
  };
  const READ_TYPES = new Set(Object.keys(READS).map((k) => READS[k][0]));
  const HTTP_FNS = { 'http.get': 'GET', 'http.delete': 'DELETE', 'http.head': 'HEAD', 'http.post': 'POST', 'http.put': 'PUT', 'http.patch': 'PATCH', 'http.request': null };
  const BODYLESS = new Set(['GET', 'DELETE', 'HEAD']);
  const ONLY_KEYS = { from: 'onlyFrom', to: 'onlyTo', days: 'onlyDays', charging: 'onlyCharging', battery: 'onlyBattery', wifi: 'onlyWifi', screen: 'onlyScreen', dnd: 'onlyDnd', app: 'onlyApp', saved: 'onlyKey', is: 'onlyValue', headphones: 'onlyHeadphones', match: 'onlyMatch' };
  const UNITS = { second: 'seconds', seconds: 'seconds', minute: 'minutes', minutes: 'minutes', hour: 'hours', hours: 'hours', day: 'days', days: 'days' };
  const DAYNAMES = { mon: 'mon', tue: 'tue', wed: 'wed', thu: 'thu', fri: 'fri', sat: 'sat', sun: 'sun', weekdays: 'weekdays', weekends: 'weekends', daily: 'daily' };

  class FsParser extends Parser {
    parseProgram() {
      if (!this.isId('workflow')) throw this.err('E100', 'A FlowScript program starts with: workflow "Name" { ... }', this.tok);
      const wtok = this.next();
      if (this.tok.t !== 'str') throw this.err('E101', 'The workflow needs a name in quotes, e.g. workflow "Battery Alert" {', this.tok);
      const name = this.next().v;
      const body = this.parseBlock();
      if (this.tok.t !== 'eof') {
        if (this.isId('workflow')) throw this.err('E102', 'Only one workflow per program is supported in this version.', this.tok, 'Create another workflow in the app for the second one.');
        throw this.err('E103', 'Unexpected ' + this.describe(this.tok) + ' after the workflow.', this.tok);
      }
      return { name, body, loc: this.locOf(wtok) };
    }
    locOf(t) { return { line: t.line, col: t.col, end: t.col + Math.max(1, t.end - t.pos) }; }
    parseBlock() {
      const open = this.expectOp('{', 'to start the block');
      const stmts = [];
      const savedDepth = this.depth; this.depth = 0;
      while (!this.isOp('}')) {
        if (this.tok.t === 'eof') throw this.err('E104', 'This "{" is never closed.', open, 'Add a "}" at the end.');
        if (this.isOp(';')) { this.next(); continue; }
        stmts.push(this.parseStatement());
      }
      this.depth = savedDepth;
      this.next();
      return stmts;
    }
    expectId(v, why) {
      if (!this.isId(v)) throw this.err('E105', 'Expected "' + v + '"' + (why ? ' ' + why : '') + ' but found ' + this.describe(this.tok) + '.', this.tok);
      return this.next();
    }
    parseStatement() {
      const t = this.tok;
      const loc = this.locOf(t);
      if (t.t !== 'id') throw this.err('E110', 'Expected a step (like set, if, notify) but found ' + this.describe(t) + '.', t);
      const kw = t.v;
      switch (kw) {
        case 'when': return this.parseWhen(loc);
        case 'only': {
          if (!(this.peek().t === 'op' && this.peek().v === '(')) break;
          const call = this.parseExpr(); const cfg = {};
          for (const a of call.args) {
            const key = ONLY_KEYS[a.name]; if (!key) throw this.err('E149', 'Unknown option "' + (a.name || '?') + '" for only(). Options: ' + Object.keys(ONLY_KEYS).join(', ') + '.', t);
            if (!isLiteral(a.value)) throw this.err('E148', '"' + a.name + '" must be written as plain text or a number in only().', t);
            cfg[key] = litValue(a.value);
          }
          return { s: 'only', cfg, loc };
        }
        case 'every': {
          this.next();
          if (this.tok.t !== 'num') throw this.err('E111', 'Expected a number after "every", e.g. every 15 minutes.', this.tok);
          const n = this.next().v;
          if (this.tok.t !== 'id' || !UNITS[this.tok.v]) throw this.err('E112', 'Expected seconds, minutes, hours or days after the number.', this.tok);
          const unit = UNITS[this.next().v];
          return { s: 'trigger', type: 'trigger.interval', config: { every: n, unit }, loc };
        }
        case 'at': {
          this.next();
          if (this.tok.t !== 'str') throw this.err('E113', 'Expected a time in quotes after "at", e.g. at "08:30".', this.tok);
          const time = this.next().v;
          let days = F.DAY_IDS.slice();
          if (this.isId('on') && !this.tok.nl) {
            this.next(); days = [];
            for (;;) {
              if (this.tok.t !== 'id' || !DAYNAMES[this.tok.v]) throw this.err('E114', 'Expected a day: mon, tue, wed, thu, fri, sat, sun, weekdays, weekends or daily.', this.tok);
              days.push(DAYNAMES[this.next().v]);
              if (this.isOp(',')) this.next(); else break;
            }
            days = F.normDays(days);
          }
          return { s: 'trigger', type: 'trigger.daily', config: { time, days }, loc };
        }
        case 'set': {
          this.next();
          if (this.tok.t !== 'id') throw this.err('E120', 'Expected a variable name after "set".', this.tok);
          const nt = this.next();
          if (F.RESERVED.has(nt.v) || F.BUILTINS[nt.v]) throw this.err('E121', '"' + nt.v + '" is reserved and cannot be used as a variable name.', nt);
          this.expectOp('=', 'after the variable name');
          return { s: 'set', name: nt.v, value: this.parseExpr(), loc };
        }
        case 'switch': {
          this.next();
          let all = false;
          if (this.isId('all') && !(this.peek().t === 'op' && this.peek().v === '{')) { this.next(); all = true; }
          const value = this.parseExpr(); const open = this.expectOp('{', 'to start the cases');
          const cases = []; let dflt = null;
          const CMP = { '==': 'eq', '!=': 'ne', '<': 'lt', '<=': 'le', '>': 'gt', '>=': 'ge' }, WORD = { contains: 'contains', startsWith: 'starts', endsWith: 'ends', matches: 'regex' };
          while (!this.isOp('}')) {
            if (this.tok.t === 'eof') throw this.err('E104', 'This "{" is never closed.', open, 'Add a "}" at the end.');
            if (this.isOp(';')) { this.next(); continue; }
            if (this.isId('case')) {
              const ct = this.next(); let op = 'eq';
              if (this.tok.t === 'op' && CMP[this.tok.v]) op = CMP[this.next().v];
              else if (this.tok.t === 'id' && WORD[this.tok.v] && !(this.peek().t === 'op' && (this.peek().v === '(' || this.peek().v === '.'))) op = WORD[this.next().v];
              const val = this.parseExpr();
              if (cases.length >= 6) throw this.err('E126', 'A switch has at most 6 cases.', ct, 'Put another switch inside "default" for more.');
              cases.push({ op, val, body: this.parseBlock() });
            } else if (this.isId('default')) {
              if (dflt) throw this.err('E127', 'A switch can have only one "default".', this.tok);
              this.next(); dflt = this.parseBlock();
            } else throw this.err('E128', 'Inside a switch write case VALUE { … } or default { … }, but found ' + this.describe(this.tok) + '.', this.tok);
          }
          this.next();
          if (!cases.length) throw this.err('E129', 'A switch needs at least one case.', t, 'Example: switch status { case 200 { log "ok" } default { log "other" } }');
          return { s: 'switch', value, all, cases, dflt, loc };
        }
        case 'if': return this.parseIf();
        case 'for': {
          this.next(); this.expectId('each', 'after "for"');
          if (this.tok.t !== 'id') throw this.err('E122', 'Expected a name for each item, e.g. for each item in list {', this.tok);
          const item = this.next().v; this.expectId('in');
          const list = this.parseExpr();
          return { s: 'foreach', item, list, body: this.parseBlock(), loc };
        }
        case 'repeat': {
          this.next();
          const count = this.parseExpr(); this.expectId('times', 'after the number');
          return { s: 'repeat', count, body: this.parseBlock(), loc };
        }
        case 'together': {
          this.next();
          const blocks = [this.parseBlock()];
          while (this.isId('and')) { this.next(); blocks.push(this.parseBlock()); }
          if (blocks.length > 6) throw this.err('E125', 'At most 6 blocks can run together.', this.tok);
          return { s: 'together', blocks, loc };
        }
        case 'try': {
          this.next();
          const body = this.parseBlock();
          this.expectId('catch', 'after the try block');
          if (this.tok.t !== 'id') throw this.err('E123', 'Expected a name for the error, e.g. catch error {', this.tok);
          const ev = this.next().v;
          return { s: 'try', errorVar: ev, body, handler: this.parseBlock(), loc };
        }
        case 'run': {
          this.next(); this.expectId('on', 'after "run"');
          if (!this.isId('device') && !this.isId('cloud')) throw this.err('E124', 'Expected "device" or "cloud" after "run on".', this.tok);
          const target = this.next().v;
          return { s: 'run', target, body: this.parseBlock(), loc };
        }
        case 'wait': {
          this.next();
          const v = this.parseExpr();
          let mult = 1;
          if (this.tok.t === 'id' && !this.tok.nl && UNITS[this.tok.v] && ['seconds', 'minutes'].includes(UNITS[this.tok.v])) mult = UNITS[this.next().v] === 'minutes' ? 60 : 1;
          return { s: 'wait', value: v, mult, loc };
        }
        case 'stop': this.next(); return { s: 'stop', loc };
        case 'fail': { this.next(); return { s: 'fail', value: this.parseExpr(), loc }; }
        case 'notify': {
          this.next();
          if (this.isOp('{') ) { const m = this.parseMapLiteral(); return { s: 'notify', map: m, loc }; }
          return { s: 'notify', value: this.parseExpr(), loc };
        }
        case 'log': this.next(); return { s: 'log', value: this.parseExpr(), loc };
        case 'toast': this.next(); return { s: 'toast', value: this.parseExpr(), loc };
        case 'vibrate': this.next(); return { s: 'vibrate', value: this.parseExpr(), loc };
        case 'open': this.next(); return { s: 'open', value: this.parseExpr(), loc };
        case 'function': case 'return':
          throw this.err('E130', (kw === 'function' ? 'Functions' : '"return"') + ' are not supported in this version of FlowScript.', t, 'Use "set" with built-in functions like upper(), round() or join() instead.');
        case 'else': throw this.err('E131', '"else" must come directly after the closing } of an if block.', t);
        case 'catch': throw this.err('E131', '"catch" must come directly after a try block.', t);
        case 'workflow': throw this.err('E102', 'Workflows cannot be nested.', t);
      }
      if (kw === 'clipboard' && this.peek().t === 'op' && this.peek().v === '.' && this.peek(2).v === 'set') {
        this.next(); this.next(); this.next();
        return { s: 'clipboardSet', value: this.parseExpr(), loc };
      }
      // call statement, e.g. http.get(...)
      const e = this.parseExpr();
      if (e.type === 'Call') return { s: 'call', call: e, loc };
      throw new FlowError('E132', 'I do not know what "' + (F.calleePath(e) || kw) + '" means as a step.', loc,
        'Steps start with: set, if, for each, repeat, try, wait, notify, log, toast, vibrate, open, clipboard.set, stop, fail, or an http call.');
    }
    parseWhen(loc) {
      this.next();
      const t = this.tok;
      if (t.t !== 'id') throw this.err('E140', 'Expected a trigger after "when", e.g. when manual.', t);
      if (t.v === 'manual') { this.next(); return { s: 'trigger', type: 'trigger.manual', config: {}, loc }; }
      if (t.v === 'battery') {
        this.next(); this.expectOp('.'); this.expectId('level', 'after "battery."');
        if (!(this.isOp('<') || this.isOp('>'))) throw this.err('E141', 'Use < or > after battery.level, e.g. when battery.level < 20.', this.tok);
        const op = this.next().v;
        if (this.tok.t !== 'num') throw this.err('E142', 'Expected a number (percent), e.g. when battery.level < 20.', this.tok);
        return { s: 'trigger', type: 'android.battery.threshold', config: { operator: op === '<' ? 'less_than' : 'greater_than', value: this.next().v }, loc };
      }
      if (t.v === 'network') {
        this.next(); this.expectOp('.');
        if (this.tok.t !== 'id' || !['connects', 'disconnects', 'changes'].includes(this.tok.v)) throw this.err('E143', 'Use network.connects, network.disconnects or network.changes.', this.tok);
        return { s: 'trigger', type: 'android.network.change', config: { event: this.next().v }, loc };
      }
      if (t.v === 'cron') {
        this.next();
        if (this.tok.t !== 'str') throw this.err('E145', 'Expected the schedule in quotes after "cron", e.g. when cron "0 9 * * 1-5".', this.tok);
        const expr = this.next().v; let catchUp = 'skip';
        if (this.isId('catchup') && !this.tok.nl) { this.next(); catchUp = 'once'; }
        return { s: 'trigger', type: 'trigger.cron', config: { expr, catchUp }, loc };
      }
      if (t.v === 'telegram') {
        const call = this.parseExpr();
        if (call.type !== 'Call' || F.calleePath(call.callee) !== 'telegram.message') throw this.err('E146', 'Write the trigger as: when telegram.message(token: "secret_name").', t);
        const cfg = {};
        for (const a of call.args) {
          const key = { token: 'token', chat: 'chat', poll: 'pollSeconds' }[a.name];
          if (!key) throw this.err('E147', 'Unknown option "' + (a.name || '?') + '" for telegram.message. Options: token, chat, poll.', t);
          if (!isLiteral(a.value)) throw this.err('E148', '"' + a.name + '" must be written as plain text or a number in a trigger.', t);
          cfg[key] = litValue(a.value);
        }
        return { s: 'trigger', type: 'trigger.telegram', config: cfg, loc };
      }
      if (t.t === 'id' && Object.keys(F.TRIGGER_FNS).some((k) => k.split('.')[0] === t.v)) {
        const call = this.parseExpr(); const path = call.type === 'Call' ? F.calleePath(call.callee) : '';
        const type = F.TRIGGER_FNS[path];
        if (!type) throw this.err('E146', 'Write the trigger with its full name, for example: when ' + (Object.keys(F.TRIGGER_FNS).find((k) => k.split('.')[0] === t.v) || 'email.received') + '(...). Available: ' + Object.keys(F.TRIGGER_FNS).join(', ') + '.', t);
        const keys = F.MANIFESTS[type].fields.map((f) => f.k); const cfg = {};
        for (const a of call.args) {
          const key = a.name === 'poll' ? 'pollSeconds' : a.name;
          if (!keys.includes(key)) throw this.err('E147', 'Unknown option "' + (a.name || '?') + '" for ' + path + '. Options: ' + keys.map((k) => (k === 'pollSeconds' ? 'poll' : k)).join(', ') + '.', t);
          if (!isLiteral(a.value)) throw this.err('E148', '"' + a.name + '" must be written as plain text or a number in a trigger.', t);
          cfg[key] = litValue(a.value);
        }
        return { s: 'trigger', type, config: Object.assign(F.defaultConfig(type), cfg), loc };
      }
      throw this.err('E144', 'The trigger "' + t.v + '" is not supported in this version.', t,
        t.v === 'webhook' ? 'Webhook triggers need the cloud runtime, which is not part of this build.' : t.v === 'wifi' ? 'Wi-Fi network names need location permission and are not supported yet. Use: when network.connects' : 'Supported: manual, battery.level < N, network.connects / disconnects / changes. Also: every N minutes, at "HH:MM".');
    }
    parseIf() {
      const loc = this.locOf(this.next());
      const cond = this.parseExpr();
      const then = this.parseBlock();
      let els = null;
      if (this.isId('else')) {
        this.next();
        if (this.isId('if')) els = [this.parseIf()];
        else els = this.parseBlock();
      }
      return { s: 'if', cond, then, else: els, loc };
    }
  }

  /* ---------------- Compiler ---------------- */
  function isLiteral(a) {
    switch (a.type) {
      case 'Num': case 'Str': case 'Bool': case 'Null': return true;
      case 'List': return a.items.every(isLiteral);
      case 'Map': return a.entries.every((e) => isLiteral(e.value));
      default: return false;
    }
  }
  function litValue(a) {
    switch (a.type) {
      case 'Num': case 'Str': case 'Bool': return a.v;
      case 'Null': return null;
      case 'List': return a.items.map(litValue);
      case 'Map': { const o = {}; a.entries.forEach((e) => { o[e.key] = litValue(e.value); }); return o; }
    }
  }
  function toConfig(a) {
    if (isLiteral(a)) return litValue(a);
    if (a.type === 'Map') { const o = {}; a.entries.forEach((e) => { o[e.key] = toConfig(e.value); }); return o; }
    return { $expr: print(a) };
  }
  function toExprConfig(a) { return { $expr: print(a) }; }

  function compile(source, opts) {
    opts = opts || {};
    const diags = [];
    const sourceMap = {};
    const addD = (severity, code, message, loc, hint, nodeId) => diags.push({ severity, code, message, hint: hint || '', line: loc ? loc.line : 1, col: loc ? loc.col : 1, end: loc ? loc.end : 2, nodeId: nodeId || null });
    let program;
    try {
      program = new FsParser(lex(source)).parseProgram();
    } catch (e) {
      if (e instanceof FlowError) { addD('error', e.code, e.message, e.loc, e.hint); return { ok: false, ir: null, diagnostics: diags, sourceMap }; }
      throw e;
    }
    const ir = F.newIR(program.name, opts.prevIR && opts.prevIR.workflow.id);
    let targetStack = ['device'];

    const mk = (type, config, loc) => {
      const n = F.makeNode(ir, type, config);
      n.execution.target = targetStack[targetStack.length - 1];
      ir.nodes.push(n);
      sourceMap[n.id] = loc;
      return n;
    };
    const semErr = (code, msg, loc, hint) => addD('error', code, msg, loc, hint);

    const checkField = (type, key, ast, loc) => {
      const f = MANIFESTS[type].fields.find((x) => x.k === key);
      if (!f) return;
      if (f.t === 'number' && ast.type !== 'Num' && isLiteral(ast)) semErr('E150', '"' + f.label + '" expects a number.', ast.loc || loc);
      if (f.t === 'select' && ast.type === 'Str' && !f.opts.some((o) => o[0] === ast.v)) semErr('E151', '"' + f.label + '" must be one of: ' + f.opts.map((o) => o[0]).join(', ') + '.', loc);
    };

    // Split a trigger header off
    const stmts = program.body;
    let idx = 0;
    const triggers = [];
    while (idx < stmts.length && stmts[idx].s === 'trigger') triggers.push(stmts[idx++]);
    while (idx < stmts.length && stmts[idx].s === 'only') { const o = stmts[idx++]; if (!triggers.length) semErr('E160', 'only(...) goes right after the trigger line.', o.loc); else Object.assign(triggers[0].config, o.cfg); }
    const rest = stmts.slice(idx);
    if (triggers.length === 0) semErr('E160', 'A workflow needs a trigger as its first line.', program.loc, 'Add: when manual');
    if (triggers.length > 1) semErr('E161', 'Only one trigger per workflow is supported in this version.', triggers[1].loc, 'Remove the extra trigger or split it into another workflow.');
    (function scanLateTriggers(list) {
      for (const s of list) {
        if (s.s === 'trigger') semErr('E162', 'A trigger must be at the very start of the workflow.', s.loc);
        for (const k of ['body', 'then', 'else', 'handler']) if (Array.isArray(s[k])) scanLateTriggers(s[k]);
        if (Array.isArray(s.blocks)) s.blocks.forEach(scanLateTriggers);
      }
    })(rest);

    let trigNode = null;
    if (triggers.length) {
      const t = triggers[0];
      for (const k of Object.keys(t.config)) { /* values are literal already */ }
      trigNode = mk(t.type, t.config, t.loc);
    }

    function captureRhs(ast) {
      // returns {type, config} if ast is a phone/network capability expression
      if (ast.type === 'Member' || ast.type === 'Id') { const p = F.calleePath(ast); if (p && READS[p]) return { type: READS[p][0], config: Object.assign({}, READS[p][1]) }; return null; }
      if (ast.type === 'Call') { const p = F.calleePath(ast.callee); if (p && p in HTTP_FNS) return { type: 'http.request', config: httpConfig(ast, p) }; if (p && F.CONNECTOR_FNS[p]) return { type: F.CONNECTOR_FNS[p], config: connectorConfig(ast, p) }; }
      return null;
    }
    function connectorConfig(call, path) {
      const type = F.CONNECTOR_FNS[path]; const m = MANIFESTS[type]; const cfg = {};
      const fields = m.fields.filter((f) => f.k !== 'saveAs');
      const put = (f, a, loc) => {
        if (f.t === 'secret') { if (a.type !== 'Str') { semErr('E176', '"' + f.k + '" is the name of a stored secret and must be plain text, e.g. ' + f.k + ': "my_token".', loc); return; } cfg[f.k] = a.v; }
        else { checkField(type, f.k, a, loc); cfg[f.k] = f.t === 'expr' ? toExprConfig(a) : toConfig(a); }
      };
      call.args.forEach((a, i) => {
        if (a.name) { const f = fields.find((x) => x.k === a.name); if (!f) { semErr('E173', 'Unknown option "' + a.name + '" for ' + path + '(). Options: ' + fields.map((x) => x.k).join(', ') + '.', call.loc); return; } put(f, a.value, call.loc); }
        else { const f = fields[i]; if (!f) { semErr('E171', path + '() takes at most ' + fields.length + ' values.', call.loc); return; } put(f, a.value, call.loc); }
      });
      return cfg;
    }
    function httpConfig(call, path) {
      const cfg = {};
      const pos = call.args.filter((a) => !a.name);
      const named = call.args.filter((a) => a.name);
      let method = HTTP_FNS[path];
      const maxPos = BODYLESS.has(method) ? 1 : 2;
      if (pos.length < 1) semErr('E170', path + '() needs a URL as its first value.', call.loc);
      if (pos.length > maxPos) semErr('E171', path + '() takes ' + (maxPos === 1 ? 'only a URL' : 'a URL and an optional body') + ' as plain values; give other things a name, e.g. headers: { ... }.', call.loc);
      if (pos[0]) { cfg.url = toConfig(pos[0].value); }
      if (pos[1]) cfg.body = toConfig(pos[1].value);
      for (const a of named) {
        const k = a.name;
        if (k === 'method' && method === null) { if (a.value.type !== 'Str') semErr('E172', 'method must be written as text, e.g. method: "PUT".', call.loc); else method = a.value.v; }
        else if (['headers', 'timeout', 'retries', 'retryTimes', 'retryWait', 'ifFails', 'query', 'auth', 'user', 'password', 'token', 'failOnError', 'response', 'paginate', 'nextPath', 'pageParam', 'itemsPath', 'maxPages'].includes(k)) { cfg[k] = toConfig(a.value); }
        else if (k === 'body' && !BODYLESS.has(method)) cfg.body = toConfig(a.value);
        else semErr('E173', 'Unknown option "' + k + '" for ' + path + '(). Options: headers, query, auth, user, password, token, timeout, retries, failOnError, response, paginate, nextPath, pageParam, itemsPath, maxPages, retryTimes, retryWait, ifFails' + (method === null ? ', method' : '') + (BODYLESS.has(method) ? '' : ', body') + '.', call.loc);
      }
      cfg.method = method || 'GET';
      if (!MANIFESTS['http.request'].fields.find((f) => f.k === 'method').opts.some((o) => o[0] === cfg.method)) semErr('E174', 'Unsupported HTTP method "' + cfg.method + '".', call.loc);
      return cfg;
    }

    function emitBlock(list) {
      let first = null, prev = null, prevTerminal = false;
      const link = (n) => {
        if (prevTerminal) { semErr('E180', 'Nothing can run after "stop" or "fail" in the same block.', sourceMap[n.id]); }
        if (prev) F.connect(ir, prev.id, 'next', n.id); else first = n.id;
        prev = n;
      };
      for (const s of list) {
        let n = null;
        switch (s.s) {
          case 'set': {
            const cap = captureRhs(s.value);
            if (cap) {
              if (cap.type !== 'http.request' && !READ_TYPES.has(cap.type) && !MANIFESTS[cap.type].fields.some((f) => f.k === 'saveAs')) semErr('E192', 'This step does not produce a value, so it cannot be used after "set ' + s.name + ' =".', s.loc);
              cap.config.saveAs = s.name; checkName(s); n = mk(cap.type, cap.config, s.loc);
            }
            else {
              const calls = F.collectCalls(s.value).filter((c) => c.path && !F.BUILTINS[c.path]);
              if (calls.length || hasReadPath(s.value)) semErr('E190', '"' + (calls[0] ? calls[0].path : readPath(s.value)) + '" reads from the phone or network, so it must be the whole right-hand side of its own "set".', s.loc, 'Write: set value = ' + (calls[0] ? calls[0].path + '(...)' : readPath(s.value)) + ' on its own line, then use "value" in your expression.');
              n = mk('transform.set', { name: s.name, value: toExprConfig(s.value) }, s.loc);
            }
            break;
          }
          case 'call': {
            const cap = captureRhs(s.call);
            if (!cap) { semErr('E191', 'Unknown function "' + (F.calleePath(s.call.callee) || '?') + '" used as a step.', s.loc, 'Steps that call out: http.get / post / put / patch / delete / head / request, and connectors such as ' + Object.keys(F.CONNECTOR_FNS).slice(0, 4).join(', ') + '.'); break; }
            n = mk(cap.type, cap.config, s.loc); break;
          }
          case 'switch': {
            const cfg = { value: toExprConfig(s.value) }; if (s.all) cfg.all = 'all';
            s.cases.forEach((cs, i) => { cfg['case' + (i + 1)] = toExprConfig(cs.val); if (cs.op !== 'eq') cfg['op' + (i + 1)] = cs.op; });
            n = mk('logic.switch', cfg, s.loc); link(n); prevTerminal = false;
            s.cases.forEach((cs, i) => { const b = emitBlock(cs.body); if (b) F.connect(ir, n.id, 'c' + (i + 1), b); });
            if (s.dflt) { const d = emitBlock(s.dflt); if (d) F.connect(ir, n.id, 'default', d); }
            continue;
          }
          case 'if': {
            n = mk('logic.if', { condition: toExprConfig(s.cond) }, s.loc);
            link(n); prevTerminal = false;
            const t = emitBlock(s.then); if (t) F.connect(ir, n.id, 'true', t);
            if (s.else) { const e = emitBlock(s.else); if (e) F.connect(ir, n.id, 'false', e); }
            continue;
          }
          case 'repeat': { n = mk('loop.repeat', { count: s.count.type === 'Num' ? s.count.v : toExprConfig(s.count) }, s.loc); link(n); const b = emitBlock(s.body); if (b) F.connect(ir, n.id, 'body', b); continue; }
          case 'foreach': { n = mk('loop.foreach', { item: s.item, list: toExprConfig(s.list) }, s.loc); link(n); const b = emitBlock(s.body); if (b) F.connect(ir, n.id, 'body', b); continue; }
          case 'together': {
            n = mk('flow.parallel', {}, s.loc); link(n);
            s.blocks.forEach((blk, i) => { const b = emitBlock(blk); if (b) F.connect(ir, n.id, 'p' + (i + 1), b); });
            continue;
          }
          case 'try': {
            n = mk('error.try', { errorVar: s.errorVar }, s.loc); link(n);
            const b = emitBlock(s.body); if (b) F.connect(ir, n.id, 'try', b);
            const h = emitBlock(s.handler); if (h) F.connect(ir, n.id, 'catch', h);
            continue;
          }
          case 'run': {
            targetStack.push(s.target);
            const b = emitBlock(s.body);
            targetStack.pop();
            if (b) {
              // splice the inner chain into this chain
              if (prev) F.connect(ir, prev.id, 'next', b); else first = b;
              // find last node of inner chain (follow next)
              let cur = F.nodeById(ir, b);
              while (cur) { const e = F.edgeFrom(ir, cur.id, 'next'); if (!e) break; cur = F.nodeById(ir, e.to.node); }
              prev = cur;
              prevTerminal = prev && MANIFESTS[prev.type].kind === 'terminal';
            }
            continue;
          }
          case 'wait': {
            const v = s.value;
            let sec;
            if (v.type === 'Num') sec = v.v * s.mult;
            else sec = { $expr: s.mult === 1 ? print(v) : '(' + print(v) + ') * ' + s.mult };
            n = mk('flow.wait', { seconds: sec }, s.loc); break;
          }
          case 'stop': n = mk('flow.stop', {}, s.loc); break;
          case 'fail': n = mk('flow.fail', { message: toConfig(s.value) }, s.loc); break;
          case 'notify': {
            if (s.map) {
              const cfg = {};
              for (const e of s.map.entries) {
                if (!['title', 'message'].includes(e.key)) { semErr('E200', 'Unknown notify option "' + e.key + '". Use title and message.', e.loc); continue; }
                cfg[e.key] = toConfig(e.value);
              }
              if (cfg.message === undefined) semErr('E201', 'notify needs a message.', s.loc, 'Example: notify { title: "Hi" message: "Hello" }');
              n = mk('android.notification.send', cfg, s.loc);
            } else n = mk('android.notification.send', { message: toConfig(s.value) }, s.loc);
            break;
          }
          case 'log': n = mk('flow.log', { message: toConfig(s.value) }, s.loc); break;
          case 'toast': n = mk('android.toast', { message: toConfig(s.value) }, s.loc); break;
          case 'vibrate': n = mk('android.vibrate', { ms: s.value.type === 'Num' ? s.value.v : toExprConfig(s.value) }, s.loc); checkField('android.vibrate', 'ms', s.value, s.loc); break;
          case 'open': n = mk('android.open_url', { url: toConfig(s.value) }, s.loc); break;
          case 'clipboardSet': n = mk('android.clipboard.write', { text: toConfig(s.value) }, s.loc); break;
          default: break;
        }
        if (!n) continue;
        link(n);
        prevTerminal = MANIFESTS[n.type].kind === 'terminal';
      }
      return first;
    }
    function checkName(s) { /* names already validated by the parser */ }
    function hasReadPath(a) { return !!readPath(a); }
    function readPath(a) {
      let found = null;
      (function w(x) {
        if (found || !x) return;
        if (x.type === 'Member' || x.type === 'Id') { const p = F.calleePath(x); if (p && READS[p]) { found = p; return; } }
        if (x.type === 'Member') w(x.obj);
        else if (x.type === 'Index') { w(x.obj); w(x.idx); }
        else if (x.type === 'Call') x.args.forEach((y) => w(y.value));
        else if (x.type === 'Unary') w(x.arg);
        else if (x.type === 'Binary') { w(x.l); w(x.r); }
        else if (x.type === 'List') x.items.forEach(w);
        else if (x.type === 'Map') x.entries.forEach((e) => w(e.value));
      })(a);
      return found;
    }

    const first = emitBlock(rest);
    if (trigNode && first) F.connect(ir, trigNode.id, 'next', first);

    // keep previous settings, reuse ids, layout and preserve visual-only nodes
    if (opts.prevIR) mergePrev(ir, opts.prevIR, sourceMap);
    if (!ir.ui.layout || Object.keys(ir.ui.layout).length < ir.nodes.length) ir.ui.layout = Object.assign({}, F.autoLayout(ir), pickLayout(ir));
    function pickLayout() { return {}; }

    const v = F.validate(ir, opts.env);
    for (const d of v.diagnostics) {
      const loc = d.nodeId && sourceMap[d.nodeId] ? sourceMap[d.nodeId] : { line: 1, col: 1, end: 2 };
      addD(d.severity, d.code, d.message, loc, d.hint, d.nodeId);
    }
    const ok = !diags.some((d) => d.severity === 'error');
    diags.sort((a, b) => a.line - b.line || a.col - b.col);
    return { ok, ir, diagnostics: diags, sourceMap };
  }

  function reachableSet(ir) {
    const s = new Set(); F.walk(ir, (n) => s.add(n.id)); return s;
  }
  function mergePrev(ir, prev, sourceMap) {
    ir.settings = JSON.parse(JSON.stringify(prev.settings || ir.settings));
    ir.workflow.revision = prev.workflow.revision;
    for (const k of Object.keys(prev)) if (!(k in ir)) ir[k] = JSON.parse(JSON.stringify(prev[k]));
    // match ids by traversal order + type
    const a = [], b = [];
    F.walk(prev, (n) => a.push(n)); F.walk(ir, (n) => b.push(n));
    const map = {}; const usedOld = new Set();
    for (let i = 0; i < Math.min(a.length, b.length); i++) if (a[i].type === b[i].type) { map[b[i].id] = a[i].id; usedOld.add(a[i].id); }
    const allMatched = a.length === b.length && b.every((n) => map[n.id]);
    // preserve visual-only nodes (unreachable or unknown) with their ids
    const reach = reachableSet(prev);
    const keep = prev.nodes.filter((n) => !reach.has(n.id));
    const keepIds = new Set(keep.map((n) => n.id));
    // rename new nodes to matched old ids (two-phase to avoid collisions)
    const tmp = {};
    ir.nodes.forEach((n, i) => { if (map[n.id]) { tmp[n.id] = '__t' + i; } });
    const rename = (from, to) => { ir.nodes.forEach((n) => { if (n.id === from) n.id = to; }); ir.edges.forEach((e) => { if (e.from.node === from) e.from.node = to; if (e.to.node === from) e.to.node = to; }); if (sourceMap[from]) { sourceMap[to] = sourceMap[from]; delete sourceMap[from]; } };
    for (const [from, t] of Object.entries(tmp)) rename(from, t);
    for (const [from, t] of Object.entries(tmp)) rename(t, map[from]);
    // any new node whose id collides with a kept old id gets a fresh id
    ir.nodes.forEach((n) => { if (keepIds.has(n.id)) { const old = n.id; const nid = F.genNodeId({ nodes: ir.nodes.concat(keep) }, n.type); rename(old, nid); } });
    // layout
    const layout = {};
    if (allMatched && prev.ui && prev.ui.layout) for (const n of ir.nodes) if (prev.ui.layout[n.id]) layout[n.id] = prev.ui.layout[n.id];
    ir.ui = Object.assign({}, prev.ui || {}, { layout });
    // append kept nodes and their edges
    for (const n of keep) ir.nodes.push(JSON.parse(JSON.stringify(n)));
    const ids = new Set(ir.nodes.map((n) => n.id));
    for (const e of prev.edges) if (keepIds.has(e.from.node) && ids.has(e.to.node) && keepIds.has(e.to.node)) {
      const c = JSON.parse(JSON.stringify(e)); let i = 1; const used = new Set(ir.edges.map((x) => x.id)); while (used.has('k' + i)) i++; c.id = 'k' + i; ir.edges.push(c);
    }
    if (Object.keys(layout).length === ir.nodes.length - keep.length && keep.length) {
      const extra = F.autoLayout({ nodes: keep, edges: ir.edges.filter((e) => keepIds.has(e.from.node)) });
      const maxY = Math.max(0, ...Object.values(layout).map((p) => p.y)) + 140;
      for (const [id, p] of Object.entries(extra)) layout[id] = { x: p.x, y: p.y + maxY };
    } else if (keep.length) ir.ui.layout = {};
  }

  /* ---------------- Decompiler (IR -> FlowScript) ---------------- */
  function valSrc(v) {
    if (v && typeof v === 'object' && !Array.isArray(v) && '$expr' in v) return canonSafe(v.$expr);
    if (typeof v === 'string') return quote(v);
    if (v === null || v === undefined) return 'null';
    if (typeof v === 'number' || typeof v === 'boolean') return String(v);
    if (Array.isArray(v)) return '[' + v.map(valSrc).join(', ') + ']';
    return '{ ' + Object.keys(v).map((k) => (/^[A-Za-z_][A-Za-z0-9_]*$/.test(k) && !F.RESERVED.has(k) ? k : quote(k)) + ': ' + valSrc(v[k])).join(', ') + ' }';
  }
  function canonSafe(s) { try { return canon(s); } catch (e) { return s; } }

  function decompile(ir) {
    const lines = [];
    const reach = reachableSet(ir);
    const T = (m, c) => m;
    lines.push('workflow ' + quote(ir.workflow.name) + ' {');
    const ind = (d) => '    '.repeat(d);
    const trig = ir.nodes.find((n) => n.kind === 'trigger' || (MANIFESTS[n.type] && MANIFESTS[n.type].kind === 'trigger'));
    if (trig) {
      const c = trig.config || {};
      switch (trig.type) {
        case 'trigger.manual': lines.push(ind(1) + 'when manual'); break;
        case 'trigger.interval': lines.push(ind(1) + 'every ' + c.every + ' ' + c.unit); break;
        case 'trigger.daily': {
          const d = F.normDays(c.days);
          lines.push(ind(1) + 'at ' + quote(c.time) + (d.length === 7 ? '' : d.join() === 'mon,tue,wed,thu,fri' ? ' on weekdays' : d.join() === 'sat,sun' ? ' on weekends' : ' on ' + d.join(', ')));
          break;
        }
        case 'android.battery.threshold': lines.push(ind(1) + 'when battery.level ' + (c.operator === 'greater_than' ? '>' : '<') + ' ' + c.value); break;
        case 'android.network.change': lines.push(ind(1) + 'when network.' + c.event); break;
        case 'trigger.cron': lines.push(ind(1) + 'when cron ' + quote(c.expr) + (c.catchUp === 'once' ? ' catchup' : '')); break;
        case 'trigger.telegram': {
          const a = ['token: ' + quote(c.token || '')]; if (c.chat) a.push('chat: ' + quote(String(c.chat))); if (c.pollSeconds !== undefined && c.pollSeconds !== 10) a.push('poll: ' + c.pollSeconds);
          lines.push(ind(1) + 'when telegram.message(' + a.join(', ') + ')'); break;
        }
        default: {
          const fn = Object.keys(F.TRIGGER_FNS).find((k) => F.TRIGGER_FNS[k] === trig.type);
          if (fn) {
            const m = F.MANIFESTS[trig.type]; const a = [];
            for (const f of m.fields) { if (/^only[A-Z]/.test(f.k)) continue; const v = c[f.k]; if (v === undefined || v === '' || v === null || (!f.req && v === f.def)) continue; a.push((f.k === 'pollSeconds' ? 'poll' : f.k) + ': ' + (typeof v === 'number' ? v : quote(String(v)))); }
            lines.push(ind(1) + 'when ' + fn + '(' + a.join(', ') + ')'); break;
          }
          lines.push(ind(1) + '// unsupported trigger kept in the visual editor: ' + trig.type);
        }
      }
      const onlyArgs = Object.keys(ONLY_KEYS).filter((k) => c[ONLY_KEYS[k]] !== undefined && c[ONLY_KEYS[k]] !== '' && c[ONLY_KEYS[k]] !== 'any' && !(k === 'match' && c[ONLY_KEYS[k]] === 'all')).map((k) => k + ': ' + (typeof c[ONLY_KEYS[k]] === 'number' ? c[ONLY_KEYS[k]] : quote(String(c[ONLY_KEYS[k]]))));
      if (onlyArgs.length) lines.push(ind(1) + 'only(' + onlyArgs.join(', ') + ')');
      lines.push('');
    }
    function emitChain(id, d) {
      let cur = id; const seen = new Set();
      while (cur && !seen.has(cur)) {
        seen.add(cur);
        const n = F.nodeById(ir, cur); if (!n) break;
        const cloud = n.execution && n.execution.target && n.execution.target !== 'device' ? n.execution.target : null;
        let dd = d;
        if (cloud) { lines.push(ind(dd) + 'run on ' + cloud + ' {'); dd++; }
        emitNode(n, dd);
        if (cloud) lines.push(ind(d) + '}');
        const nx = F.edgeFrom(ir, cur, 'next');
        cur = nx ? nx.to.node : null;
      }
    }
    function branch(n, port, d) { const e = F.edgeFrom(ir, n.id, port); if (e) emitChain(e.to.node, d); }
    function emitNode(n, d) {
      const c = n.config || {};
      const I = ind(d);
      const saveSet = (rhs) => lines.push(I + (c.saveAs ? 'set ' + c.saveAs + ' = ' : '') + rhs);
      const mm = MANIFESTS[n.type];
      if (mm && mm.fn && n.type !== 'http.request' && !READ_TYPES.has(n.type)) {
        const parts = mm.fields.filter((f) => f.k !== 'saveAs' && c[f.k] !== undefined).map((f) => f.k + ': ' + valSrc(c[f.k]));
        saveSet(mm.fn + '(' + parts.join(', ') + ')');
        return;
      }
      switch (n.type) {
        case 'transform.set': lines.push(I + 'set ' + c.name + ' = ' + valSrc(c.value)); break;
        case 'android.battery.read': lines.push(I + 'set ' + c.saveAs + ' = phone.battery.' + c.field); break;
        case 'android.network.read': lines.push(I + 'set ' + c.saveAs + ' = phone.network.' + c.field); break;
        case 'android.clipboard.read': lines.push(I + 'set ' + c.saveAs + ' = phone.clipboard'); break;
        case 'http.request': {
          const m = c.method || 'GET';
          const parts = [valSrc(c.url)];
          let fn;
          if (BODYLESS.has(m) && c.body === undefined) fn = 'http.' + m.toLowerCase();
          else if (['POST', 'PUT', 'PATCH'].includes(m)) fn = 'http.' + m.toLowerCase();
          else { fn = 'http.request'; }
          if (c.body !== undefined) parts.push(valSrc(c.body));
          if (fn === 'http.request') parts.push('method: ' + quote(m));
          if (c.headers !== undefined) parts.push('headers: ' + valSrc(c.headers));
          if (c.timeout !== undefined && c.timeout !== 15) parts.push('timeout: ' + valSrc(c.timeout));
          if (c.retries !== undefined && c.retries !== 0) parts.push('retries: ' + valSrc(c.retries));
          for (const k of ['query', 'auth', 'user', 'password', 'token', 'failOnError', 'response', 'paginate', 'nextPath', 'pageParam', 'itemsPath', 'maxPages']) if (c[k] !== undefined && c[k] !== '' && !(c[k] === 'none' || (k === 'failOnError' && c[k] === 'no') || (k === 'response' && c[k] === 'auto'))) parts.push(k + ': ' + valSrc(c[k]));
          for (const k of ['retryTimes', 'retryWait', 'ifFails']) if (c[k] !== undefined && c[k] !== '') parts.push(k + ': ' + valSrc(c[k]));
          saveSet(fn + '(' + parts.join(', ') + ')');
          break;
        }
        case 'android.notification.send': {
          const onlyMsg = c.title === 'Flow' || c.title === undefined;
          if (onlyMsg) lines.push(I + 'notify ' + valSrc(c.message));
          else { lines.push(I + 'notify {'); lines.push(ind(d + 1) + 'title: ' + valSrc(c.title)); lines.push(ind(d + 1) + 'message: ' + valSrc(c.message)); lines.push(I + '}'); }
          break;
        }
        case 'flow.log': lines.push(I + 'log ' + valSrc(c.message)); break;
        case 'android.toast': lines.push(I + 'toast ' + valSrc(c.message)); break;
        case 'android.vibrate': lines.push(I + 'vibrate ' + valSrc(c.ms)); break;
        case 'android.open_url': lines.push(I + 'open ' + valSrc(c.url)); break;
        case 'android.clipboard.write': lines.push(I + 'clipboard.set ' + valSrc(c.text)); break;
        case 'flow.wait': lines.push(I + 'wait ' + valSrc(c.seconds) + ' seconds'); break;
        case 'flow.stop': lines.push(I + 'stop'); break;
        case 'flow.fail': lines.push(I + 'fail ' + valSrc(c.message)); break;
        case 'logic.switch': {
          const PFX = { eq: '', ne: '!= ', contains: 'contains ', starts: 'startsWith ', ends: 'endsWith ', regex: 'matches ', gt: '> ', ge: '>= ', lt: '< ', le: '<= ' };
          lines.push(I + 'switch ' + (c.all === 'all' ? 'all ' : '') + valSrc(c.value) + ' {');
          for (let i = 1; i <= 6; i++) { if (c['case' + i] === undefined || c['case' + i] === '') continue; lines.push(I + '    case ' + (PFX[c['op' + i] || 'eq'] || '') + valSrc(c['case' + i]) + ' {'); branch(n, 'c' + i, d + 2); lines.push(I + '    }'); }
          if (F.edgeFrom(ir, n.id, 'default')) { lines.push(I + '    default {'); branch(n, 'default', d + 2); lines.push(I + '    }'); }
          lines.push(I + '}'); break;
        }
        case 'logic.if': {
          lines.push(I + 'if ' + valSrc(c.condition) + ' {'); branch(n, 'true', d + 1);
          if (F.edgeFrom(ir, n.id, 'false')) { lines.push(I + '} else {'); branch(n, 'false', d + 1); }
          lines.push(I + '}'); break;
        }
        case 'loop.repeat': lines.push(I + 'repeat ' + valSrc(c.count) + ' times {'); branch(n, 'body', d + 1); lines.push(I + '}'); break;
        case 'loop.foreach': lines.push(I + 'for each ' + c.item + ' in ' + valSrc(c.list) + ' {'); branch(n, 'body', d + 1); lines.push(I + '}'); break;
        case 'flow.parallel': {
          const used = [1, 2, 3, 4, 5, 6].filter((i) => F.edgeFrom(ir, n.id, 'p' + i));
          if (!used.length) { lines.push(I + 'together {'); lines.push(I + '}'); break; }
          used.forEach((i, k) => { lines.push(I + (k ? '} and {' : 'together {')); branch(n, 'p' + i, d + 1); });
          lines.push(I + '}'); break;
        }
        case 'error.try': lines.push(I + 'try {'); branch(n, 'try', d + 1); lines.push(I + '} catch ' + c.errorVar + ' {'); branch(n, 'catch', d + 1); lines.push(I + '}'); break;
        default: lines.push(I + '// unsupported step kept in the visual editor: ' + n.type);
      }
    }
    if (trig) { const e = F.edgeFrom(ir, trig.id, 'next'); if (e) emitChain(e.to.node, 1); }
    const orphans = ir.nodes.filter((n) => !reach.has(n.id));
    if (orphans.length) {
      lines.push('');
      lines.push(ind(1) + '// ' + orphans.length + ' step(s) are not connected and exist only in the visual editor:');
      orphans.forEach((n) => lines.push(ind(1) + '//   ' + (MANIFESTS[n.type] ? MANIFESTS[n.type].label : n.type) + ' (' + n.id + ')'));
    }
    lines.push('}');
    return { source: lines.join('\n') + '\n', codeOnly: orphans.map((n) => n.id) };
  }

  function format(source) {
    const r = compile(source);
    if (!r.ir) return null;
    return decompile(r.ir).source;
  }

  const KEYWORDS = ['workflow', 'when', 'every', 'at', 'on', 'set', 'if', 'else', 'for each', 'repeat', 'times', 'try', 'catch', 'together', 'switch', 'case', 'default', 'run on device', 'wait', 'stop', 'fail', 'notify', 'log', 'toast', 'vibrate', 'open', 'clipboard.set', 'and', 'or', 'not', 'true', 'false', 'null'];
  const COMPLETIONS = [].concat(
    KEYWORDS.map((k) => ({ label: k, kind: 'keyword' })),
    Object.keys(READS).map((k) => ({ label: k, kind: 'phone' })),
    Object.keys(HTTP_FNS).map((k) => ({ label: k + '(', kind: 'http' })),
    Object.keys(F.CONNECTOR_FNS || {}).map((k) => ({ label: k + '(', kind: 'connector' })),
    Object.keys(F.BUILTINS).filter((k) => k !== 'secret').map((k) => ({ label: k + '(', kind: 'function' })),
    [{ label: 'secret("', kind: 'function' }, { label: 'when manual', kind: 'trigger' }, { label: 'when cron "0 9 * * 1-5"', kind: 'trigger' }, { label: 'when telegram.message(token: "', kind: 'trigger' }, { label: 'when battery.level < ', kind: 'trigger' }, ...Object.keys(F.TRIGGER_FNS || {}).map((k) => ({ label: 'when ' + k + '(', kind: 'trigger' })), { label: 'when network.connects', kind: 'trigger' }, { label: 'every 15 minutes', kind: 'trigger' }, { label: 'at "08:30" on weekdays', kind: 'trigger' }]
  );

  Object.assign(F, { compile, decompile, format, COMPLETIONS, FsParser });
  if (typeof module !== 'undefined') module.exports = F;
})();
