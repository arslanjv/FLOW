const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
globalThis.Flow = {};
['expr.js', 'core.js', 'connectors.js', 'integrations.js', 'computer.js', 'docs.js', 'phone.js', 'catalog.js', 'flowscript.js', 'safety.js', 'templates.js', 'engine.js'].forEach((f) => require(path.join(__dirname, '../assets/www/js', f)));
const F = globalThis.Flow;
const q = (s) => JSON.stringify(s);
const run = async (body) => {
  const r = F.compile('workflow "F" {\n when manual\n' + body + '\n}'); const errs = r.diagnostics.filter((d) => d.severity === 'error'); if (errs.length) return { errs: errs.map((e) => e.message) };
  F.store.saveWorkflow(r.ir); const x = await F.engine.run(r.ir, { trigger: { type: 'manual' } }); return { x, logs: x.logs.map((l) => l.msg).filter((m) => m.startsWith('OUT')).map((m) => m.slice(3)) };
};
const parse = async (text, extra) => { const a = await run('set d = data.parse(text: ' + q(text) + (extra || '') + ')\nlog "OUT" + json.stringify(d.data)'); assert.ok(a.x, JSON.stringify(a.errs)); return a; };
test('XML: attributes, repeats, text, entities, CDATA', async () => {
  const a = await parse('<?xml version="1.0"?><shop id="7"><item sku="a">Tea &amp; Cake</item><item sku="b"><![CDATA[<raw>]]></item><note>hi</note><empty/></shop>', ', as: "xml"');
  assert.equal(a.x.status, 'SUCCEEDED', JSON.stringify(a.x.error));
  assert.deepEqual(JSON.parse(a.logs[0]), { shop: { '@id': '7', item: [{ '@sku': 'a', '#text': 'Tea & Cake' }, { '@sku': 'b', '#text': '<raw>' }], note: 'hi', empty: '' } });
});
test('XML errors are clear', async () => {
  assert.equal((await run('set d = data.parse(text: "<a><b></a>", as: "xml")')).x.error.code, 'R131');
  assert.equal((await run('set d = data.parse(text: "<a>", as: "xml")')).x.error.code, 'R131');
});
test('automatic detection picks XML but not an HTML page', async () => {
  assert.deepEqual(JSON.parse((await parse('<a><b>1</b></a>')).logs[0]), { a: { b: '1' } });
  const h = await run('set d = data.parse(text: "<html><body><table><tr><th>n</th><th>v</th></tr><tr><td>a</td><td>1</td></tr></table></body></html>")\nlog "OUT" + str(d.count)');
  assert.equal(h.x.status, 'SUCCEEDED');
});
test('tab, semicolon and lines', async () => {
  assert.deepEqual(JSON.parse((await parse('a\tb\n1\t2', ', as: "tsv"')).logs[0]), [{ a: '1', b: '2' }]);
  assert.deepEqual(JSON.parse((await parse('a;b\n1;"x;y"', ', as: "delim", delimiter: ";"')).logs[0]), [{ a: '1', b: 'x;y' }]);
  assert.deepEqual(JSON.parse((await parse('one\r\ntwo\n\n', ', as: "lines"')).logs[0]), ['one', 'two']);
  assert.equal((await run('set d = data.parse(text: "a;b", as: "delim", delimiter: ";;")')).x.error.code, 'R133');
});
test('HTML table becomes records', async () => {
  const a = await parse('<p>x</p><table><thead><tr><th>Name</th><th>Qty</th></tr></thead><tbody><tr><td>Tea</td><td>2</td></tr><tr><td>Cake &amp; Co</td><td>5</td></tr></tbody></table><table><tr><td>z</td></tr></table>', ', as: "htmltable"');
  assert.deepEqual(JSON.parse(a.logs[0]), [{ Name: 'Tea', Qty: '2' }, { Name: 'Cake & Co', Qty: '5' }]);
  assert.equal((await run('set d = data.parse(text: "<table></table>", as: "htmltable", table: 3)')).x.error.code, 'R132');
});
test('convert to XML and back again', async () => {
  const a = await run('set x = data.convert(data: [{name: "Tea & Co", qty: 2}, {name: "Cake", qty: 5}], to: "xml", title: "shop")\nlog "OUT" + x.text\nset back = data.parse(text: x.text, as: "xml")\nlog "OUT" + json.stringify(back.data)');
  assert.equal(a.x.status, 'SUCCEEDED', JSON.stringify(a.x.error));
  assert.match(a.logs[0], /<shop>[\s\S]*<item>[\s\S]*<name>Tea &amp; Co<\/name>/);
  assert.deepEqual(JSON.parse(a.logs[1]), { shop: { item: [{ name: 'Tea & Co', qty: '2' }, { name: 'Cake', qty: '5' }] } });
});
test('base64 text both ways, including non-ASCII', async () => {
  const a = await run('set e = data.base64(data: "héllo €", mode: "encode")\nset d = data.base64(data: e.text, mode: "decode")\nlog "OUT" + e.text\nlog "OUT" + d.text');
  assert.equal(a.logs[0], Buffer.from('héllo €').toString('base64')); assert.equal(a.logs[1], 'héllo €');
  assert.equal((await run('set d = data.base64(data: "***", mode: "decode")')).x.error.code, 'R120');
});
