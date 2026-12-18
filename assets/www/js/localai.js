/* Flow — local models. Reads GGUF files, works out what kind of model each one is, keeps them on the phone
   (IndexedDB) and runs text models with llama.cpp compiled to WebAssembly (wllama). Nothing leaves the phone. */
(function (root) {
  'use strict';
  const F = root.Flow = root.Flow || {};
  const { FlowError } = F;

  /* ---------- GGUF header reader (metadata only, never loads the weights) ---------- */
  const TYPE_SIZE = { 0: 1, 1: 1, 2: 2, 3: 2, 4: 4, 5: 4, 6: 4, 7: 1, 10: 8, 11: 8, 12: 8 };
  const KEEP_PREFIX = ['general.', 'tokenizer.chat_template', 'tokenizer.ggml.model', 'clip.', 'tokenizer.ggml.add_bos'];

  async function readGguf(blob) {
    const head = new Uint8Array(await blob.slice(0, 4).arrayBuffer());
    const magic = String.fromCharCode.apply(null, head);
    if (magic === 'lmgg' || magic === 'ggml' || magic === 'ggjt' || magic === 'ggmf') return { ok: false, format: 'old-ggml' };
    if (magic !== 'GGUF') return { ok: false, format: 'unknown', head: Array.from(head) };
    let base = 0, dv = new DataView(new ArrayBuffer(0)), pos = 0;
    const WIN = 1 << 20;
    const dec = new TextDecoder('utf-8');
    async function fill(n) { base = pos; const ab = await blob.slice(pos, Math.min(blob.size, pos + Math.max(WIN, n))).arrayBuffer(); dv = new DataView(ab); if (dv.byteLength < n) throw new Error('The file ends in the middle of its header.'); }
    const has = (n) => pos >= base && pos + n <= base + dv.byteLength;
    async function u32() { if (!has(4)) await fill(4); const v = dv.getUint32(pos - base, true); pos += 4; return v; }
    async function u64() { if (!has(8)) await fill(8); const lo = dv.getUint32(pos - base, true), hi = dv.getUint32(pos - base + 4, true); pos += 8; return hi * 4294967296 + lo; }
    async function str(keep) {
      const n = await u64(); if (n > 64 * 1024 * 1024) throw new Error('A text value in the header is too large.');
      if (!keep) { pos += n; return ''; }
      const m = Math.min(n, 6000);
      if (!has(m)) await fill(m); const s = dec.decode(new Uint8Array(dv.buffer, pos - base, m)); pos += n; return s;
    }
    async function scalar(t) {
      const sz = TYPE_SIZE[t]; if (!sz) throw new Error('Unknown value type ' + t + ' in the header.');
      if (!has(sz)) await fill(sz); const o = pos - base; let v;
      switch (t) { case 0: v = dv.getUint8(o); break; case 1: v = dv.getInt8(o); break; case 2: v = dv.getUint16(o, true); break; case 3: v = dv.getInt16(o, true); break;
        case 4: v = dv.getUint32(o, true); break; case 5: v = dv.getInt32(o, true); break; case 6: v = dv.getFloat32(o, true); break; case 7: v = dv.getUint8(o) !== 0; break;
        case 10: v = dv.getUint32(o + 4, true) * 4294967296 + dv.getUint32(o, true); break; case 11: v = Number(dv.getBigInt64(o, true)); break; case 12: v = dv.getFloat64(o, true); break; }
      pos += sz; return v;
    }
    await fill(24);
    pos = 4; const version = await u32(); if (version < 2 || version > 3) throw new Error('GGUF version ' + version + ' is not supported.');
    const tensors = await u64(), nkv = await u64(); if (nkv > 20000) throw new Error('The header looks damaged (too many entries).');
    const meta = {}; let vocab = 0;
    for (let i = 0; i < nkv; i++) {
      const key = await str(true); const t = await u32(); const keep = KEEP_PREFIX.some((p) => key.indexOf(p) === 0) || /\.(context_length|embedding_length|block_count|pooling_type)$/.test(key);
      if (t === 8) { const s = await str(keep); if (keep) meta[key] = s; }
      else if (t === 9) {
        const et = await u32(); const n = await u64();
        if (key === 'tokenizer.ggml.tokens') vocab = n;
        if (et === 8) { for (let j = 0; j < n; j++) await str(false); }
        else { const sz = TYPE_SIZE[et]; if (!sz) throw new Error('Unknown list type in the header.'); pos += n * sz; }
      } else { const v = await scalar(t); if (keep) meta[key] = v; }
      if (pos > blob.size) throw new Error('The file ends in the middle of its header.');
    }
    return { ok: true, version, tensors, meta, vocab, size: blob.size };
  }

  const IMAGE_GEN = /^(flux|sd|sd1|sd2|sd3|sdxl|stable-diffusion|stablediffusion|chroma|lumina2?|wan|wan2|ltxv|hunyuan|hunyuan_video|hidream|qwen_image|z_image|cosmos|pixart|dit|unet|vae)$/i;
  const EMBED = /^(bert|nomic-bert|nomic-bert-moe|jina-bert-v2|jina-bert-v3|modern-bert|neo-bert|eurobert|roberta|xlm-roberta)$/i;
  const AUDIO = /^(whisper|wav2vec2?|wavtokenizer-dec|encodec|musicgen)$/i;
  const VISION_LM = /(vl|vision|llava|minicpmv|gemma3n?|mllama|pixtral|llama4|smolvlm|internvl|omni|ultravox|voxtral)/i;

  /** Decide what a GGUF file is. Pure function: the unit tests call it directly. */
  function classify(g, filename) {
    if (!g.ok) {
      if (g.format === 'old-ggml') return { kind: 'audio', supported: false, label: 'Speech model (old ggml format)', note: 'This is a whisper.cpp style file, not a GGUF text model. Flow cannot run speech-to-text models yet.' };
      return { kind: 'unknown', supported: false, label: 'Not a GGUF file', note: 'Flow runs GGUF files (the llama.cpp format). Safetensors, ONNX, TFLite and .bin files cannot be used. On Hugging Face, look for a file ending in .gguf, such as Q4_K_M.' };
    }
    const m = g.meta, arch = String(m['general.architecture'] || '').trim();
    const name = String(m['general.name'] || '').trim();
    const out = { arch, name, quant: quantName(m['general.file_type']), ctxTrain: num(m[arch + '.context_length']), vocab: g.vocab, size: g.size, vision: false, audio: false };
    if (arch === 'clip' || arch === 'mmproj' || m['clip.has_vision_encoder'] !== undefined || m['clip.has_audio_encoder'] !== undefined) {
      out.vision = !!m['clip.has_vision_encoder']; out.audio = !!m['clip.has_audio_encoder'];
      const what = out.vision && out.audio ? 'picture and audio' : out.audio ? 'audio' : 'picture';
      return Object.assign(out, { kind: 'adapter', supported: true, label: 'Adapter for ' + what + ' input',
        note: 'This file is not a model by itself. It adds ' + what + ' input to the text model it was made for. Import that text model too, then link them.' });
    }
    if (IMAGE_GEN.test(arch) || /diffusion/i.test(String(m['general.type'] || '')) || /diffusion|flux|sdxl/i.test(name + ' ' + (filename || ''))) {
      return Object.assign(out, { kind: 'image-generation', supported: false, label: 'Image generation model',
        note: 'Image generation needs a diffusion engine with a GPU. Nothing like that can run inside an Android WebView, so Flow cannot use this file. A text model can write prompts, and an HTTP step can send them to an image service.' });
    }
    if (AUDIO.test(arch)) return Object.assign(out, { kind: 'audio', supported: false, label: 'Speech or audio model', note: 'Speech-to-text and voice models are not supported in this version. Audio understanding works only through a multimodal text model with its adapter.' });
    if (EMBED.test(arch) || (m[arch + '.pooling_type'] !== undefined && !m['tokenizer.chat_template'] && /bert/i.test(arch))) {
      return Object.assign(out, { kind: 'embedding', supported: false, label: 'Embedding model', note: 'Embedding models turn text into numbers for search. They cannot chat, so the AI node cannot use them.' });
    }
    if (!g.vocab && m['tokenizer.ggml.model'] === undefined) return Object.assign(out, { kind: 'unknown', supported: false, label: 'Unknown model type (' + (arch || 'no architecture') + ')', note: 'This file has no text tokenizer, so it is not a language model Flow can run.' });
    const chat = !!m['tokenizer.chat_template'];
    out.vision = VISION_LM.test(arch + ' ' + name);
    return Object.assign(out, { kind: 'text', supported: true, chat, label: chat ? 'Chat model' : 'Text-completion model',
      note: chat ? 'Understands a system prompt and answers messages.' : 'Has no built-in chat format. Flow joins the system prompt and your prompt as plain text, which works best with a base model.' });
  }
  const FT = { 0: 'F32', 1: 'F16', 2: 'Q4_0', 3: 'Q4_1', 7: 'Q8_0', 8: 'Q5_0', 9: 'Q5_1', 10: 'Q2_K', 11: 'Q3_K_S', 12: 'Q3_K_M', 13: 'Q3_K_L', 14: 'Q4_K_S', 15: 'Q4_K_M', 16: 'Q5_K_S', 17: 'Q5_K_M', 18: 'Q6_K', 19: 'IQ2_XXS', 20: 'IQ2_XS', 21: 'Q2_K_S', 22: 'IQ3_XS', 23: 'IQ3_XXS', 24: 'IQ1_S', 25: 'IQ4_NL', 26: 'IQ3_S', 27: 'IQ3_M', 28: 'IQ2_S', 29: 'IQ2_M', 30: 'IQ4_XS', 31: 'IQ1_M', 32: 'BF16' };
  const quantName = (n) => (typeof n === 'number' ? FT[n] || '' : '');
  const num = (v) => (typeof v === 'number' && isFinite(v) ? v : 0);

  /* ---------- the library: files in IndexedDB, details in localStorage ---------- */
  const META_KEY = 'flow.models', DB_NAME = 'flow-models';
  const readMeta = () => { try { const v = JSON.parse(localStorage.getItem(META_KEY) || '[]'); return Array.isArray(v) ? v : []; } catch (e) { return []; } };
  const writeMeta = (a) => { localStorage.setItem(META_KEY, JSON.stringify(a)); };
  let dbp = null;
  const db = () => dbp || (dbp = new Promise((res, rej) => {
    const q = indexedDB.open(DB_NAME, 1); q.onupgradeneeded = () => q.result.createObjectStore('files'); q.onsuccess = () => res(q.result); q.onerror = () => { dbp = null; rej(q.error); };
  }));
  const tx = async (mode, fn) => { const d = await db(); return new Promise((res, rej) => { const t = d.transaction('files', mode); const r = fn(t.objectStore('files')); t.oncomplete = () => res(r && r.result); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error || new Error('The phone could not store the file. Free up space and try again.')); }); };
  const slug = (s) => String(s || 'model').replace(/\.gguf$/i, '').replace(/[^A-Za-z0-9_.-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'model';

  const L = {
    available() { return typeof Worker !== 'undefined' && typeof indexedDB !== 'undefined' && typeof WebAssembly === 'object'; },
    list() { return readMeta(); },
    names() { return readMeta().filter((m) => m.kind === 'text').map((m) => m.name); },
    get(name) { return readMeta().find((m) => m.name === name) || null; },
    readGguf, classify,

    /** Look at a file without storing it. */
    async inspect(file) { let g; try { g = await readGguf(file); } catch (e) { g = { ok: false, format: 'unknown', error: e.message }; } return Object.assign({ file }, classify(g, file.name), { error: g.error }); },

    async importFile(file, wantName) {
      const info = await L.inspect(file);
      if (!info.supported) throw new FlowError('L001', info.label + ': ' + info.note);
      const name = slug(wantName || info.name || file.name); let final = name, i = 2; const all = readMeta();
      while (all.some((m) => m.name === final)) final = name.slice(0, 36) + '-' + i++;
      const id = 'm' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
      await tx('readwrite', (s) => s.put(file, id));
      const rec = { id, name: final, kind: info.kind, label: info.label, arch: info.arch, quant: info.quant, size: info.size, ctxTrain: info.ctxTrain, chat: !!info.chat, vision: info.vision, audio: info.audio, note: info.note, adapter: null, added: Date.now() };
      all.push(rec); writeMeta(all); return rec;
    },
    async remove(name) {
      const all = readMeta(); const m = all.find((x) => x.name === name); if (!m) return;
      if (loaded && loaded.name === name) await unload();
      await tx('readwrite', (s) => s.delete(m.id));
      writeMeta(all.filter((x) => x.name !== name).map((x) => (x.adapter === name ? Object.assign(x, { adapter: null }) : x)));
    },
    link(name, adapterName) { const all = readMeta(); const m = all.find((x) => x.name === name); if (!m) return; m.adapter = adapterName || null; writeMeta(all); },
    async totalBytes() { return readMeta().reduce((a, m) => a + (m.size || 0), 0); },

    /** Build the chat messages. Exposed so tests can check the exact shape. */
    buildMessages(opts, toBuf) {
      const msgs = []; if (opts.system) msgs.push({ role: 'system', content: String(opts.system) });
      const parts = [];
      if (opts.image) parts.push({ type: 'image', data: toBuf(opts.image) });
      if (opts.audio) parts.push({ type: 'audio', data: toBuf(opts.audio) });
      parts.push({ type: 'text', text: String(opts.prompt) });
      msgs.push({ role: 'user', content: parts.length === 1 ? String(opts.prompt) : parts });
      return msgs;
    },

    async run(opts) {
      const m = L.get(opts.model);
      if (!m) throw new FlowError('L002', 'No local model named "' + opts.model + '" is on this phone.', null, 'Open Settings → Local models and import a .gguf file, then pick it here.');
      if (m.kind !== 'text') throw new FlowError('L003', '"' + m.name + '" is not a text model.');
      const job = queue.then(() => runOne(m, opts));
      queue = job.catch(() => {}); return job;
    },
    async unload() { await unload(); },
    isLoaded() { return loaded ? loaded.name : null; },
  };

  /* ---------- engine ---------- */
  let queue = Promise.resolve(), loaded = null, lib = null, wasmUrl = null, idleTimer = null;
  const loadScript = (src) => new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new FlowError('L004', 'The local model engine files are missing from this build.')); document.head.appendChild(s); });
  async function engine() {
    if (lib) return lib;
    if (!root.WllamaLib) await loadScript('vendor/wllama.js');
    if (!root.__WLWASM) await loadScript('vendor/wllama-wasm.js');
    const bin = atob(root.__WLWASM); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    root.__WLWASM = null; wasmUrl = URL.createObjectURL(new Blob([u], { type: 'application/wasm' }));
    lib = root.WllamaLib; return lib;
  }
  async function unload() { clearTimeout(idleTimer); if (loaded) { const w = loaded.w; loaded = null; try { await w.exit(); } catch (e) { /* ignore */ } } }
  function armIdle() { clearTimeout(idleTimer); idleTimer = setTimeout(() => { unload(); }, 4 * 60 * 1000); }
  const toBuf = (s) => {
    let t = String(s).trim(); const m = /^data:[^,]*;base64,/i.exec(t); if (m) t = t.slice(m[0].length);
    let bin; try { bin = atob(t.replace(/\s+/g, '')); } catch (e) { throw new FlowError('L010', 'The picture or audio must be base64 text (or a data: link).'); }
    const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u.buffer;
  };
  async function ensureLoaded(m) {
    if (loaded && loaded.name === m.name && loaded.adapter === (m.adapter || null)) return loaded.w;
    await unload();
    const lb = await engine();
    const blob = await tx('readonly', (s) => s.get(m.id));
    if (!blob) throw new FlowError('L005', 'The file for "' + m.name + '" is no longer stored on this phone.', null, 'Remove it in Settings → Local models and import it again.');
    const blobs = [blob];
    if (m.adapter) { const a = L.get(m.adapter); if (a) { const ab = await tx('readonly', (s) => s.get(a.id)); if (ab) blobs.push(ab); } }
    const w = new lb.Wllama({ default: wasmUrl, 'single-thread/wllama.wasm': wasmUrl, 'multi-thread/wllama.wasm': wasmUrl }, { suppressNativeLog: true, allowOffline: true });
    try { await w.loadModel(blobs, { n_ctx: Math.min(m.ctxTrain || 2048, 2048) }); }
    catch (e) { try { await w.exit(); } catch (x) { /* ignore */ } throw new FlowError('L006', 'The model could not be loaded: ' + (e && e.message || e), null, 'The file may be too large for this phone\'s memory (a 4-bit model under about 1.5 GB is safest), damaged, or use a layout this engine does not know.'); }
    loaded = { name: m.name, adapter: m.adapter || null, w }; return w;
  }
  async function runOne(m, o) {
    const t0 = Date.now(); const w = await ensureLoaded(m);
    if ((o.image || o.audio) && !m.adapter) throw new FlowError('L007', 'This node was given a picture or audio, but "' + m.name + '" has no adapter linked.', null, 'Import the matching adapter (mmproj) file and link it in Settings → Local models.');
    const ctl = new AbortController(); const limit = Math.min(600, Math.max(5, o.timeout || 120));
    const timer = setTimeout(() => ctl.abort(), limit * 1000);
    const common = { max_tokens: Math.min(2048, Math.max(1, o.maxTokens || 256)), temperature: o.temperature === undefined ? 0.7 : o.temperature, abortSignal: ctl.signal };
    let text = '', tokens = 0;
    try {
      if (m.chat) {
        const r = await w.createChatCompletion(Object.assign({ messages: L.buildMessages(o, toBuf) }, common));
        text = String(r.choices[0].message.content || ''); tokens = (r.usage && r.usage.completion_tokens) || 0;
      } else {
        if (o.image || o.audio) throw new FlowError('L008', '"' + m.name + '" has no chat format, so it cannot take pictures or audio.');
        const r = await w.createCompletion(Object.assign({ prompt: (o.system ? String(o.system) + '\n\n' : '') + String(o.prompt) }, common));
        text = String(r.choices[0].text || ''); tokens = (r.usage && r.usage.completion_tokens) || 0;
      }
    } catch (e) {
      if (e instanceof FlowError) throw e;
      if (ctl.signal.aborted) throw new FlowError('L009', 'The model did not finish within ' + limit + ' seconds.', null, 'Local models are slow on phones. Lower "Max reply tokens", use a smaller model, or raise the timeout.');
      throw new FlowError('L006', 'The model failed: ' + (e && e.message || e));
    } finally { clearTimeout(timer); armIdle(); }
    const ms = Date.now() - t0; return { text: text.trim(), tokens, seconds: Math.round(ms / 100) / 10, model: m.name };
  }

  F.localAI = L;
})(typeof globalThis !== 'undefined' ? globalThis : this);
