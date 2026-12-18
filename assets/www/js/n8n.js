/* E-11: turn an n8n workflow export (JSON) into FlowScript text. Simple nodes only; everything else is listed as "not imported".
   Written from n8n's public export format, no n8n code is used. Returns { source, warnings, name, imported, skipped }. */
(function () {
  'use strict';
  const F = globalThis.Flow;
  const q = (s) => JSON.stringify(String(s));
  const short = (t) => String(t || '').replace(/^n8n-nodes-base\./, '').replace(/^@n8n\/n8n-nodes-langchain\./, 'ai.');

  /* ---- expressions: "={{ $json.a }}" and "text {{ $json.a }} more" ---- */
  function jsToFs(js, warn, where) {
    let e = String(js).trim();
    e = e.replace(/\$json\b/g, 'item').replace(/\$input\.item\.json\b/g, 'item').replace(/\$input\.first\(\)\.json\b/g, 'item')
      .replace(/===/g, '==').replace(/!==/g, '!=').replace(/&&/g, ' and ').replace(/\|\|/g, ' or ')
      .replace(/!(?!=)/g, 'not ').replace(/\bundefined\b/g, 'null');
    if (/\$\w+|\$\(|\bfunction\b|=>|`/.test(e)) { warn('"' + js.trim() + '" in ' + where + ' uses something Flow cannot read (other nodes, dates, variables). It was left empty.'); return 'null'; }
    try { F.parseExpression(e); return e; } catch (err) { warn('"' + js.trim() + '" in ' + where + ' could not be converted. It was left empty.'); return 'null'; }
  }
  /* value -> FlowScript expression text */
  function val(v, warn, where, asType) {
    if (v === null || v === undefined) return 'null';
    if (typeof v === 'number' || typeof v === 'boolean') return String(v);
    if (typeof v === 'object') return JSON.stringify(v);
    const s = String(v);
    if (s.startsWith('=')) {
      const body = s.slice(1);
      const whole = body.match(/^\s*\{\{([\s\S]*)\}\}\s*$/);
      if (whole && !/\}\}/.test(whole[1])) return jsToFs(whole[1], warn, where);
      if (/\{\{/.test(body)) {
        const parts = body.split(/(\{\{[\s\S]*?\}\})/).filter((p) => p !== '');
        return parts.map((p) => { const m = p.match(/^\{\{([\s\S]*)\}\}$/); return m ? 'str(' + jsToFs(m[1], warn, where) + ')' : q(p); }).join(' + ');
      }
      return q(body);
    }
    if (asType === 'number' && s.trim() !== '' && isFinite(Number(s))) return String(Number(s));
    if (asType === 'boolean' && /^(true|false)$/i.test(s)) return s.toLowerCase();
    return q(s);
  }
  const obj = (pairs) => '{ ' + pairs.map(([k, v]) => (/^[A-Za-z_]\w*$/.test(k) ? k : q(k)) + ': ' + v).join(', ') + ' }';

  /* ---- conditions (If, Switch) ---- */
  function cond1(c, warn, where) {
    const L = val(c.leftValue !== undefined ? c.leftValue : c.value1, warn, where), R = val(c.rightValue !== undefined ? c.rightValue : c.value2, warn, where, (c.operator && c.operator.type) === 'number' ? 'number' : undefined);
    const op = c.operator ? String(c.operator.operation || c.operation || '') : String(c.operation || 'equal');
    const type = c.operator && c.operator.type;
    const num = (o) => '(num(' + L + ') ' + o + ' num(' + R + '))';
    switch (op) {
      case 'equals': case 'equal': return type === 'number' ? num('==') : '(' + L + ' == ' + R + ')';
      case 'notEquals': case 'notEqual': return type === 'number' ? num('!=') : '(' + L + ' != ' + R + ')';
      case 'gt': case 'larger': return num('>'); case 'gte': case 'largerEqual': return num('>=');
      case 'lt': case 'smaller': return num('<'); case 'lte': case 'smallerEqual': return num('<=');
      case 'contains': return 'contains(' + L + ', ' + R + ')';
      case 'notContains': return '(not contains(' + L + ', ' + R + '))';
      case 'startsWith': return 'startsWith(' + L + ', ' + R + ')'; case 'endsWith': return 'endsWith(' + L + ', ' + R + ')';
      case 'regex': return 'matches(' + L + ', ' + R + ')';
      case 'empty': case 'isEmpty': return '(len(' + L + ') == 0)'; case 'notEmpty': case 'isNotEmpty': return '(len(' + L + ') > 0)';
      case 'exists': return '(' + L + ' != null)'; case 'notExists': return '(' + L + ' == null)';
      case 'true': case 'isTrue': return '(' + L + ' == true)'; case 'false': case 'isFalse': return '(' + L + ' == false)';
      default: warn('Condition "' + op + '" in ' + where + ' is not supported. It was treated as false.'); return 'false';
    }
  }
  function conds(block, warn, where) {
    if (!block) return 'true';
    let list = [];
    if (Array.isArray(block.conditions)) list = block.conditions;
    else ['string', 'number', 'boolean', 'dateTime'].forEach((t) => (block[t] || []).forEach((c) => list.push({ leftValue: c.value1, rightValue: c.value2, operator: { type: t === 'dateTime' ? 'string' : t, operation: c.operation || 'equal' } })));
    if (!list.length) return 'true';
    const joiner = String(block.combinator || (arguments[3]) || 'and').toLowerCase() === 'or' ? ' or ' : ' and ';
    return list.map((c) => cond1(c, warn, where)).join(joiner);
  }

  /* ---- per node ---- */
  function schedule(p, warn) {
    const r = ((p.rule || {}).interval || [])[0];
    if (!r) return 'when manual';
    const n = (k) => Math.max(1, Number(r[k]) || 1);
    switch (r.field) {
      case 'seconds': return 'every ' + n('secondsInterval') + ' seconds';
      case 'minutes': return 'every ' + n('minutesInterval') + ' minutes';
      case 'hours': return n('hoursInterval') === 1 && r.triggerAtMinute ? 'when cron "' + (Number(r.triggerAtMinute) || 0) + ' * * * *"' : 'every ' + n('hoursInterval') + ' hours';
      case 'days': return 'at "' + String(Number(r.triggerAtHour) || 0).padStart(2, '0') + ':' + String(Number(r.triggerAtMinute) || 0).padStart(2, '0') + '"' + (n('daysInterval') > 1 ? '' : '');
      case 'cronExpression': return 'when cron ' + q(r.expression || '0 * * * *');
      default: warn('Schedule "' + r.field + '" is not supported. It was changed to a manual start.'); return 'when manual';
    }
  }
  const kv = (list) => (list || []).filter((x) => x && x.name);

  F.n8nImport = function (text) {
    let wf; const warnings = []; const warn = (m) => { if (warnings.indexOf(m) < 0) warnings.push(m); };
    try { wf = typeof text === 'string' ? JSON.parse(text) : text; } catch (e) { throw new Error('This is not valid JSON.'); }
    if (wf && Array.isArray(wf.workflows)) wf = wf.workflows[0];
    if (!wf || !Array.isArray(wf.nodes) || !wf.connections) throw new Error('This does not look like an n8n workflow export (no "nodes" and "connections").');
    const nodes = {}; wf.nodes.forEach((n) => { nodes[n.name] = n; });
    const type = (n) => short(n.type);
    const isTrig = (n) => /Trigger$|^webhook$|^start$/.test(type(n)) || /^ai\./.test(type(n)) && /Trigger$/.test(type(n));
    const trigs = wf.nodes.filter((n) => isTrig(n) && !n.disabled);
    if (!trigs.length) warn('No start node was found. The workflow starts manually.');
    if (trigs.length > 1) warn('This workflow has ' + trigs.length + ' start nodes. Only the first ("' + trigs[0].name + '") was used.');
    const start = trigs[0] || null;
    const out = (name, i) => (((wf.connections[name] || {}).main || [])[i] || []).map((c) => c.node);
    const used = new Set(); const imported = []; const skipped = [];
    let hdr = 'when manual'; const lines = []; let httpN = 0;
    const ind = (d) => '    '.repeat(d - 1);

    function branch(names, d, ctx) { names.forEach((nm) => emit(nm, d, ctx)); }
    function emit(name, d, ctx) {
      const n = nodes[name]; if (!n) return;
      if (n.disabled) { warn('"' + name + '" is switched off in n8n. It was skipped.'); branch(out(name, 0), d, ctx); return; }
      if (used.has(name)) { warn('"' + name + '" is reached from more than one path. It is copied into each path.'); }
      used.add(name);
      const t = type(n), p = n.parameters || {}, w = '"' + name + '"';
      const add = (s) => lines.push(ind(d) + s);
      const next = () => branch(out(name, 0), d, ctx);
      const ok = () => { if (imported.indexOf(name) < 0) imported.push(name); };
      switch (t) {
        case 'manualTrigger': case 'start': ok(); return next();
        case 'stickyNote': return;
        case 'noOp': ok(); return next();
        case 'stopAndError': ok(); add('fail ' + (p.errorMessage ? val(p.errorMessage, warn, w) : '"Stopped by the workflow"')); return;
        case 'wait': {
          ok(); const a = Number(p.amount) || 1, u = String(p.unit || 'hours');
          if (p.resume && p.resume !== 'timeInterval') { warn(w + ': waiting for a webhook or form is not imported. It was replaced by a short wait.'); add('wait 5 seconds'); }
          else if (u === 'seconds') add('wait ' + a + ' seconds'); else if (u === 'minutes') add('wait ' + a + ' minutes'); else add('wait ' + (u === 'days' ? a * 1440 : a * 60) + ' minutes');
          return next();
        }
        case 'set': {
          ok(); const pairs = [];
          const asg = (p.assignments && p.assignments.assignments) || [];
          asg.forEach((a) => a.name && pairs.push([a.name, val(a.value, warn, w, a.type)]));
          const v1 = p.values || {};
          ['string', 'number', 'boolean'].forEach((tp) => kv(v1[tp]).forEach((a) => pairs.push([a.name, val(a.value, warn, w, tp)])));
          const keepOther = p.assignments ? p.includeOtherFields === true : p.keepOnlySet !== true;
          add('set item = ' + (keepOther ? 'merge(item, ' + obj(pairs) + ')' : obj(pairs)));
          return next();
        }
        case 'if': {
          ok(); add('if ' + conds(p.conditions, warn, w, p.conditions && p.conditions.combinator) + ' {');
          branch(out(name, 0), d + 1, ctx); const f = out(name, 1);
          if (f.length) { add('} else {'); branch(f, d + 1, ctx); }
          add('}'); return;
        }
        case 'switch': {
          ok(); const rules = (p.rules && p.rules.values) || [];
          if (!rules.length) { warn(w + ': only the "rules" mode of Switch is imported.'); return next(); }
          rules.forEach((r, i) => {
            add((i ? '} else if ' : 'if ') + conds(r.conditions, warn, w) + ' {'); branch(out(name, i), d + 1, ctx);
          });
          const fb = out(name, rules.length);
          if (fb.length) { add('} else {'); branch(fb, d + 1, ctx); }
          add('}'); return;
        }
        case 'httpRequest': {
          ok(); httpN++; const rv = httpN === 1 ? 'r' : 'r' + httpN;
          const args = ['method: ' + q(String(p.method || 'GET').toUpperCase()), 'url: ' + val(p.url, warn, w)];
          const hdr2 = p.sendHeaders ? kv((p.headerParameters || {}).parameters) : [];
          if (hdr2.length) args.push('headers: ' + obj(hdr2.map((h) => [h.name, val(h.value, warn, w)])));
          const qs = p.sendQuery ? kv((p.queryParameters || {}).parameters) : [];
          if (qs.length) args.push('query: ' + obj(qs.map((h) => [h.name, val(h.value, warn, w)])));
          if (p.sendBody) {
            if (p.jsonBody !== undefined && (p.specifyBody === 'json' || p.contentType === 'json' || !p.bodyParameters)) {
              let jb = p.jsonBody;
              if (typeof jb === 'string' && !jb.startsWith('=')) { try { jb = JSON.parse(jb); } catch (e) { /* keep text */ } }
              args.push('body: ' + val(jb, warn, w));
            } else if (p.bodyParameters) args.push('body: ' + obj(kv(p.bodyParameters.parameters).map((h) => [h.name, val(h.value, warn, w)])));
          }
          if (p.authentication && p.authentication !== 'none') warn(w + ': sign-in settings were not imported (n8n keeps credentials separately). Add a Bearer token or a stored secret in the request.');
          add('set ' + rv + ' = http.request(' + args.join(', ') + ')');
          add('if not ' + rv + '.ok {'); add('    fail "HTTP " + str(' + rv + '.status)'); add('}');
          add('set item = ' + rv + '.json'); return next();
        }
        default:
          skipped.push(name + ' (' + t + ')'); warn('"' + name + '" (' + t + ') is not imported. A log line marks where it was.');
          add('log ' + q('n8n step "' + name + '" (' + t + ') was not imported')); return next();
      }
    }

    if (start) {
      const t = type(start), p = start.parameters || {};
      if (t === 'scheduleTrigger') { hdr = schedule(p, warn); imported.push(start.name); }
      else if (t === 'webhook') {
        const path = String(p.path || 'hook').replace(/[^A-Za-z0-9_-]/g, '-');
        hdr = 'when webhook.received(name: ' + q(path) + (p.responseMode === 'responseNode' ? ', respond: "workflow"' : '') + ')';
        lines.push('set item = { body: trigger.json }'); imported.push(start.name);
        if (p.httpMethod && String(p.httpMethod).toUpperCase() !== 'POST') warn('Webhook "' + start.name + '": the method (' + p.httpMethod + ') is not checked. Flow accepts any method.');
      } else if (t === 'manualTrigger' || t === 'start') imported.push(start.name);
      else { warn('Start node "' + start.name + '" (' + t + ') is not supported. The workflow starts manually.'); skipped.push(start.name + ' (' + t + ')'); }
      emitFrom(start);
    } else {
      wf.nodes.filter((n) => !isTrig(n)).slice(0, 1).forEach((n) => emit(n.name, 1, {}));
    }
    function emitFrom(st) { branch(out(st.name, 0), 1, {}); }

    // when the first line is the "item" init, keep indentation consistent
    const name = String(wf.name || 'Imported from n8n').replace(/"/g, "'");
    const needsItem = !lines.some((l) => /^set item = \{ body/.test(l));
    const first = needsItem ? ['set item = {}'] : [];
    const source = 'workflow ' + q(name) + ' {\n    ' + hdr + '\n' + first.concat(lines).map((l) => '    ' + l).join('\n') + '\n}\n';
    return { source, warnings, name, imported, skipped };
  };
})();
