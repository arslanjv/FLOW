"""Builds the small GGUF files used by the tests (needs: pip install gguf numpy)."""
import numpy as np, gguf, os, sys
out = sys.argv[1] if len(sys.argv) > 1 else 'tests/fixtures'
os.makedirs(out, exist_ok=True)

def tok(w, n_words=16):
    toks = ["<unk>", "<s>", "</s>"] + ["<0x%02X>" % i for i in range(256)]
    words = ["▁hello", "▁world", "▁the", "▁a", "▁is", "▁hi", "▁yes", "▁no", "h", "e", "l", "o", "w", "r", "d", "▁"]
    toks += words
    w.add_tokenizer_model("llama"); w.add_token_list(toks)
    w.add_token_scores([0.0] * 259 + [-float(i) for i in range(len(words))])
    w.add_token_types([2, 3, 3] + [5] * 256 + [1] * len(words))
    w.add_bos_token_id(1); w.add_eos_token_id(2); w.add_unk_token_id(0)
    return len(toks)

def llama(path, template):
    w = gguf.GGUFWriter(path, "llama"); d, L, H, ff = 64, 2, 4, 128
    V = tok(w)
    w.add_name("tiny-test"); w.add_file_type(gguf.LlamaFileType.ALL_F32)
    w.add_context_length(128); w.add_embedding_length(d); w.add_block_count(L); w.add_feed_forward_length(ff)
    w.add_head_count(H); w.add_head_count_kv(H); w.add_layer_norm_rms_eps(1e-5); w.add_rope_dimension_count(d // H)
    w.add_add_bos_token(True)
    if template: w.add_chat_template("{% for m in messages %}{{ m['role'] }}: {{ m['content'] }}\n{% endfor %}assistant:")
    np.random.seed(1); r = lambda *s: (np.random.randn(*s) * 0.05).astype(np.float32)
    w.add_tensor("token_embd.weight", r(V, d)); w.add_tensor("output_norm.weight", np.ones(d, np.float32)); w.add_tensor("output.weight", r(V, d))
    for i in range(L):
        p = "blk.%d." % i
        w.add_tensor(p + "attn_norm.weight", np.ones(d, np.float32))
        for n in ("q", "k", "v", "output"): w.add_tensor(p + "attn_%s.weight" % n, r(d, d))
        w.add_tensor(p + "ffn_norm.weight", np.ones(d, np.float32))
        w.add_tensor(p + "ffn_gate.weight", r(ff, d)); w.add_tensor(p + "ffn_up.weight", r(ff, d)); w.add_tensor(p + "ffn_down.weight", r(d, ff))
    w.write_header_to_file(); w.write_kv_data_to_file(); w.write_tensors_to_file(); w.close()

def kv_only(path, arch, fn):
    w = gguf.GGUFWriter(path, arch); fn(w)
    w.write_header_to_file(); w.write_kv_data_to_file(); w.write_tensors_to_file(); w.close()

llama(out + '/tiny-chat.gguf', True)
llama(out + '/tiny-base.gguf', False)
kv_only(out + '/mmproj-vision.gguf', 'clip', lambda w: (w.add_bool('clip.has_vision_encoder', True), w.add_bool('clip.has_audio_encoder', False), w.add_name('mm')))
kv_only(out + '/mmproj-audio.gguf', 'clip', lambda w: (w.add_bool('clip.has_vision_encoder', False), w.add_bool('clip.has_audio_encoder', True)))
kv_only(out + '/flux.gguf', 'flux', lambda w: w.add_name('FLUX.1-schnell'))
kv_only(out + '/sdxl.gguf', 'sdxl', lambda w: w.add_name('SDXL'))
kv_only(out + '/bert.gguf', 'bert', lambda w: (tok(w), w.add_name('minilm'), w.add_uint32('bert.pooling_type', 1)))
kv_only(out + '/whisperish.gguf', 'whisper', lambda w: w.add_name('whisper-tiny'))
kv_only(out + '/noTokenizer.gguf', 'mystery', lambda w: w.add_name('x'))
open(out + '/notgguf.bin', 'wb').write(b'PK\x03\x04 this is a zip, not a model' * 4)
open(out + '/oldggml.bin', 'wb').write(b'lmgg' + b'\0' * 64)
