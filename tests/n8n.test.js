const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
globalThis.Flow = {};
['expr.js', 'core.js', 'computer.js', 'connectors.js', 'integrations.js', 'catalog.js', 'flowscript.js', 'n8n.js'].forEach((f) => { try { require(path.join(__dirname, '../assets/www/js', f)); } catch (e) { if (f === 'n8n.js' || f === 'flowscript.js') throw e; } });
const F = globalThis.Flow;
const wf = (nodes, connections, name) => JSON.stringify({ name: name || 'T', nodes, connections });
const conn = (a, b, i) => ({ [a]: { main: [...Array(i || 0).fill([]), [{ node: b, type: 'main', index: 0 }]] } });

test('schedule + http + if + set imports and compiles', () => {
  const j = wf([
    { name: 'Every 5', type: 'n8n-nodes-base.scheduleTrigger', parameters: { rule: { interval: [{ field: 'minutes', minutesInterval: 5 }] } } },
    { name: 'Get', type: 'n8n-nodes-base.httpRequest', parameters: { method: 'GET', url: 'https://api.x.io/u', sendQuery: true, queryParameters: { parameters: [{ name: 'a', value: '1' }] } } },
    { name: 'Check', type: 'n8n-nodes-base.if', parameters: { conditions: { combinator: 'and', conditions: [{ leftValue: '={{ $json.count }}', rightValue: 3, operator: { type: 'number', operation: 'gt' } }] } } },
    { name: 'Mark', type: 'n8n-nodes-base.set', parameters: { assignments: { assignments: [{ name: 'msg', value: '=Count is {{ $json.count }}', type: 'string' }] } } },
    { name: 'Stop', type: 'n8n-nodes-base.stopAndError', parameters: { errorMessage: 'too few' } },
  ], { 'Every 5': { main: [[{ node: 'Get' }]] }, Get: { main: [[{ node: 'Check' }]] }, Check: { main: [[{ node: 'Mark' }], [{ node: 'Stop' }]] } });
  const r = F.n8nImport(j);
  assert.match(r.source, /every 5 minutes/); assert.match(r.source, /http\.request\(/);
  const c = F.compile(r.source); assert.ok(c.ir, JSON.stringify(c.diagnostics));
  assert.equal(r.skipped.length, 0);
});
test('webhook, switch and a cron compile', () => {
  const j = wf([
    { name: 'Hook', type: 'n8n-nodes-base.webhook', parameters: { path: 'my hook', responseMode: 'responseNode' } },
    { name: 'Sw', type: 'n8n-nodes-base.switch', parameters: { rules: { values: [
      { conditions: { conditions: [{ leftValue: '={{ $json.body.t }}', rightValue: 'a', operator: { type: 'string', operation: 'equals' } }] } },
      { conditions: { conditions: [{ leftValue: '={{ $json.body.t }}', rightValue: 'b', operator: { type: 'string', operation: 'contains' } }] } }] } } },
    { name: 'A', type: 'n8n-nodes-base.noOp', parameters: {} },
    { name: 'B', type: 'n8n-nodes-base.set', parameters: { values: { string: [{ name: 'x', value: 'y' }] } } },
  ], { Hook: { main: [[{ node: 'Sw' }]] }, Sw: { main: [[{ node: 'A' }], [{ node: 'B' }]] } });
  const r = F.n8nImport(j); const c = F.compile(r.source); assert.ok(c.ir, r.source + JSON.stringify(c.diagnostics));
  assert.match(r.source, /webhook\.received\(name: "my-hook", respond: "workflow"\)/);
  const k = F.n8nImport(wf([{ name: 'C', type: 'n8n-nodes-base.scheduleTrigger', parameters: { rule: { interval: [{ field: 'cronExpression', expression: '30 7 * * 1-5' }] } } }], {}));
  assert.ok(F.compile(k.source).ir);
});
test('unsupported nodes and expressions are reported, not guessed', () => {
  const j = wf([
    { name: 'M', type: 'n8n-nodes-base.manualTrigger', parameters: {} },
    { name: 'Slack', type: 'n8n-nodes-base.slack', parameters: {} },
    { name: 'S', type: 'n8n-nodes-base.set', parameters: { assignments: { assignments: [{ name: 'd', value: "={{ $now.toISO() }}", type: 'string' }, { name: 'o', value: "={{ $('Slack').item.json.x }}", type: 'string' }] } } },
  ], { M: { main: [[{ node: 'Slack' }]] }, Slack: { main: [[{ node: 'S' }]] } });
  const r = F.n8nImport(j);
  assert.deepEqual(r.skipped, ['Slack (slack)']); assert.ok(r.warnings.length >= 3); assert.ok(F.compile(r.source).ir, r.source);
  assert.throws(() => F.n8nImport('{"a":1}'), /does not look like an n8n/); assert.throws(() => F.n8nImport('nope'), /not valid JSON/);
});
