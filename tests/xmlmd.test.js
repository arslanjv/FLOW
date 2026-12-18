const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
globalThis.Flow = {};
['expr.js', 'core.js', 'connectors.js', 'integrations.js', 'xmlmd.js', 'computer.js', 'docs.js', 'phone.js', 'catalog.js', 'flowscript.js'].forEach((f) => { try { require(path.join(__dirname, '../assets/www/js', f)); } catch (e) { throw e; } });
const F = globalThis.Flow;

test('xml parse: attributes, lists, text, cdata, entities', () => {
  const r = F.xml.parse('<?xml version="1.0"?><!DOCTYPE x [<!ENTITY a "boom">]><shop id="7"><item>A &amp; B &lt;x&gt; &a;</item><item><![CDATA[<raw>]]></item><note lang="en">hi</note><empty/></shop>');
  assert.equal(r.shop['@id'], '7'); assert.deepEqual(r.shop.item, ['A & B <x> &a;', '<raw>']); assert.deepEqual(r.shop.note, { '@lang': 'en', '#text': 'hi' }); assert.equal(r.shop.empty, '');
  assert.equal(F.xml.parse('<a x="1">t</a>', { ignoreAttributes: true }).a, 't');
});
test('xml parse errors are plain', () => {
  assert.throws(() => F.xml.parse('<a><b></a>'), /does not match/); assert.throws(() => F.xml.parse('<a>'), /never closed/); assert.throws(() => F.xml.parse('just text'), /No XML element/);
  assert.throws(() => F.xml.parse('<a>' + '<b>'.repeat(150)), /deeply/);
});
test('xml build and round trip', () => {
  const v = { order: { '@id': '5', line: [{ sku: 'a<b' }, { sku: 'c' }], note: { '@k': 'v', '#text': 'x' }, none: null } };
  const x = F.xml.build(v, '', true); assert.match(x, /<order id="5">/); assert.match(x, /a&lt;b/); assert.match(x, /<none\/>/);
  const back = F.xml.parse(x); assert.equal(back.order['@id'], '5'); assert.equal(back.order.line.length, 2); assert.equal(back.order.line[0].sku, 'a<b');
  assert.match(F.xml.build({ a: 1 }, 'root', false), /^<\?xml[^>]*\?><root><a>1<\/a><\/root>$/);
  assert.throws(() => F.xml.build({ 'bad name': 1 }, 'r'), /cannot be used/); assert.throws(() => F.xml.build({ a: 1, b: 2 }), /root name/);
});
test('markdown to html is safe and covers the basics', () => {
  const h = F.md.toHtml('# Title\n\nHello **bold** and _it_ with `a<b` and [site](https://x.io) <script>alert(1)</script>\n\n- one\n- two\n\n1. a\n2. b\n\n> quote\n\n```js\nlet x = 1 < 2;\n```\n\n---\n[bad](javascript:alert(1))');
  assert.match(h, /<h1>Title<\/h1>/); assert.match(h, /<strong>bold<\/strong>/); assert.match(h, /<em>it<\/em>/); assert.match(h, /<code>a&lt;b<\/code>/); assert.match(h, /<a href="https:\/\/x.io">site<\/a>/);
  assert.ok(!/<script/i.test(h)); assert.match(h, /&lt;script&gt;/); assert.match(h, /<ul><li>one<\/li><li>two<\/li><\/ul>/); assert.match(h, /<ol><li>a<\/li><li>b<\/li><\/ol>/);
  assert.match(h, /<blockquote><p>quote<\/p><\/blockquote>/); assert.match(h, /<pre><code class="language-js">let x = 1 &lt; 2;<\/code><\/pre>/); assert.match(h, /<hr>/); assert.match(h, /href="#"/);
});
test('html to markdown', () => {
  const m = F.md.fromHtml('<h2>Hi</h2><p>A <b>bold</b> and <a href="https://x.io">link</a><br>next</p><ul><li>one</li><li>two</li></ul><ol><li>a</li><li>b</li></ol><pre><code>x &lt; y</code></pre><script>bad()</script><div>tail &amp; end</div>');
  assert.match(m, /## Hi/); assert.match(m, /\*\*bold\*\*/); assert.match(m, /\[link\]\(https:\/\/x.io\)/); assert.match(m, /- one\n- two/); assert.match(m, /1\. a\n2\. b/); assert.match(m, /```\nx < y\n```/); assert.ok(!/bad\(\)/.test(m)); assert.match(m, /tail & end/);
});
test('steps are registered and run', async () => {
  for (const t of ['data.xmlParse', 'data.xmlBuild', 'text.markdownToHtml', 'text.htmlToMarkdown']) assert.ok(F.MANIFESTS[t], t);
  const c = F.compile('workflow "A" {\n when manual\n set d = data.fromXml("<a><b>1</b></a>")\n set x = data.toXml(d)\n set h = text.markdownToHtml("# T")\n set m = text.htmlToMarkdown(h)\n}');
  assert.ok(c.ir, JSON.stringify(c.diagnostics));
});
