const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
globalThis.Flow = {};
const J = (f) => require(path.join(__dirname, '../assets/www/js', f));
['expr.js', 'core.js', 'connectors.js', 'integrations.js', 'computer.js', 'docs.js', 'phone.js', 'catalog.js', 'flowscript.js', 'localai.js', 'engine.js'].forEach(J);
const F = globalThis.Flow;
const fx = (n) => { const b = fs.readFileSync(path.join(__dirname, 'fixtures', n)); return new Blob([b]); };
const kind = async (n) => { const f = fx(n); let g; try { g = await F.localAI.readGguf(f); } catch (e) { g = { ok: false, format: 'unknown' }; } return F.localAI.classify(g, n); };

test('chat model with template is a supported chat model', async () => {
  const c = await kind('tiny-chat.gguf');
  assert.equal(c.kind, 'text'); assert.equal(c.supported, true); assert.equal(c.chat, true); assert.equal(c.arch, 'llama'); assert.equal(c.vocab, 275); assert.equal(c.ctxTrain, 128); assert.equal(c.quant, 'F32');
});
test('base model without template is text completion', async () => {
  const c = await kind('tiny-base.gguf'); assert.equal(c.kind, 'text'); assert.equal(c.chat, false); assert.match(c.label, /completion/);
});
test('adapters are recognised and say what they add', async () => {
  const v = await kind('mmproj-vision.gguf'); assert.equal(v.kind, 'adapter'); assert.equal(v.vision, true); assert.match(v.label, /picture/);
  const a = await kind('mmproj-audio.gguf'); assert.equal(a.kind, 'adapter'); assert.equal(a.audio, true); assert.match(a.label, /audio/);
});
test('image generation, embedding, speech, unknown and non-GGUF are refused with a reason', async () => {
  for (const [n, k] of [['flux.gguf', 'image-generation'], ['sdxl.gguf', 'image-generation'], ['bert.gguf', 'embedding'], ['whisperish.gguf', 'audio'], ['noTokenizer.gguf', 'unknown'], ['notgguf.bin', 'unknown'], ['oldggml.bin', 'audio']]) {
    const c = await kind(n); assert.equal(c.kind, k, n); assert.equal(c.supported, false, n); assert.ok(c.note.length > 20, n);
  }
});
test('truncated header is an error, not a hang', async () => {
  const b = fs.readFileSync(path.join(__dirname, 'fixtures', 'tiny-chat.gguf')).subarray(0, 300);
  await assert.rejects(F.localAI.readGguf(new Blob([b])));
});
test('buildMessages shapes system, text and pictures', () => {
  const buf = (s) => 'B:' + s;
  assert.deepEqual(F.localAI.buildMessages({ system: 'be brief', prompt: 'hi' }, buf), [{ role: 'system', content: 'be brief' }, { role: 'user', content: 'hi' }]);
  const m = F.localAI.buildMessages({ prompt: 'what', image: 'AAA' }, buf);
  assert.deepEqual(m[0].content, [{ type: 'image', data: 'B:AAA' }, { type: 'text', text: 'what' }]);
});
test('ai.local node validates, round-trips through FlowScript and runs through the engine', async () => {
  const src = 'workflow "L" {\n when manual\n set r = ai.local(model: "tiny", system: "Be brief", prompt: "hi", maxTokens: 16)\n log r.text\n}';
  const c = F.compile(src); assert.ok(c.ok, JSON.stringify(c.diagnostics));
  const again = F.compile(F.decompile(c.ir).source); assert.ok(again.ok); assert.strictEqual(F.signature(again.ir), F.signature(c.ir));
  const io = { available: () => true, run: async (o) => ({ text: 'echo:' + o.prompt + ':' + o.maxTokens + ':' + o.system, tokens: 3, seconds: 0.1, model: o.model }) };
  const save = F.localAI.run, av = F.localAI.available; F.localAI.run = io.run; F.localAI.available = io.available;
  try { const r = await F.CONNECTORS['ai.local'].run({ model: 'tiny', prompt: 'hi', maxTokens: 16, system: 's' }, { localAI: F.localAI }); assert.equal(r.text, 'echo:hi:16:s');
    await assert.rejects(F.CONNECTORS['ai.local'].run({ model: 'tiny', prompt: 'hi', maxTokens: 99999 }, { localAI: F.localAI }));
  } finally { F.localAI.run = save; F.localAI.available = av; }
  await assert.rejects(F.CONNECTORS['ai.local'].run({ model: 'x', prompt: 'p' }, {}), /need the Flow app/);
});
