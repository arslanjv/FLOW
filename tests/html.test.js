const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
globalThis.Flow = {};
['expr.js', 'core.js', 'connectors.js', 'integrations.js', 'computer.js', 'docs.js', 'phone.js', 'catalog.js', 'flowscript.js', 'safety.js', 'engine.js'].forEach((f) => require(path.join(__dirname, '../assets/www/js', f)));
const F = globalThis.Flow;
const PAGE = '<html><head><title>T &amp; U</title><style>.x{}</style><script>var a="<b>";</script></head><body><div id="main" class="box big"><h1>Hello <b>World</b></h1><ul><li class="it"><a href="/a?x=1&amp;y=2">One</a><li class="it last"><a href="/b">Two</a></ul><p>Para<br>line <img src=i.png alt="pic"></p><table><tr><td>1<td>2</tr></table></div></body></html>';
const sel = (s) => F.html.select(F.html.parse(PAGE), s).map((n) => F.html.text(n, true).replace(/\s+/g, ' ').trim());
test('selectors', () => {
  assert.deepEqual(sel('h1'), ['Hello World']);
  assert.deepEqual(sel('#main .it a'), ['One', 'Two']);
  assert.deepEqual(sel('li.last'), ['Two']);
  assert.deepEqual(sel('ul > li'), ['One', 'Two']);
  assert.deepEqual(sel('div > a'), []);
  assert.deepEqual(sel('a[href^="/b"]'), ['Two']);
  assert.deepEqual(sel('h1, title').sort(), ['Hello World', 'T & U']);
  assert.deepEqual(sel('li:first-child a'), ['One']);
  assert.deepEqual(sel('td'), ['1', '2']);
  assert.deepEqual(sel('script'), ['']);
});
const run = async (body) => {
  const r = F.compile('workflow "H" {\n when manual\n set page = ' + JSON.stringify(PAGE) + '\n' + body + '\n}');
  const errs = r.diagnostics.filter((d) => d.severity === 'error'); if (errs.length) return { errs: errs.map((e) => e.message) };
  F.store.saveWorkflow(r.ir); const x = await F.engine.run(r.ir, { trigger: { type: 'manual' } });
  return { x, logs: x.logs.map((l) => l.msg) };
};
test('step: text, attribute (entity decoded), first, html', async () => {
  const a = await run('set t = data.html_extract(html: page, selector: "li a", get: "attr", attr: "href")\nlog json.stringify(t)\nset f = data.html_extract(html: page, selector: "h1", first: "first")\nlog f\nset m = data.html_extract(html: page, selector: "h1", get: "html")\nlog json.stringify(m)\nset n = data.html_extract(html: page, selector: "h9", first: "first")\nlog str(n == null)');
  assert.ok(a.x, JSON.stringify(a.errs)); assert.equal(a.x.status, 'SUCCEEDED', JSON.stringify(a.x.error));
  assert.ok(a.logs.includes('["/a?x=1&y=2","/b"]'), a.logs.join('|')); assert.ok(a.logs.includes('Hello World'));
  assert.ok(a.logs.includes('["Hello <b>World</b>"]'), a.logs.join('|')); assert.ok(a.logs.includes('true'));
});
test('bad selector and non-text input give clear errors', async () => {
  const a = await run('set t = data.html_extract(html: page, selector: "a[")');
  assert.equal(a.x.status, 'FAILED'); assert.equal(a.x.error.code, 'R110');
  const b = await run('set t = data.html_extract(html: 5, selector: "a")');
  assert.equal(b.x.error.code, 'R101');
});
