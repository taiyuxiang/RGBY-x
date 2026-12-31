"""One request in an isolated process. No service, network, transcript or result cache."""

import json
import re
import sys
from pathlib import Path


def no_network(event, args):
    if event in ("socket.connect", "socket.getaddrinfo", "socket.sendto", "socket.bind"):
        raise PermissionError("offline translator")


sys.addaudithook(no_network)
base = Path(sys.argv[1]).resolve()
import numpy as np
import onnxruntime as ort
import sentencepiece as sp

ort.disable_telemetry_events()
opt = ort.SessionOptions()
opt.intra_op_num_threads = 2
opt.inter_op_num_threads = 1
opt.log_severity_level = 3
opt.add_session_config_entry("session.intra_op.allow_spinning", "0")
enc, dec = (
    ort.InferenceSession(str(base / f), opt, providers=["CPUExecutionProvider"])
    for f in ("encoder_model_quantized.onnx", "decoder_model_merged_quantized.onnx")
)
src, tgt = (
    sp.SentencePieceProcessor(model_proto=(base / (f + ".spm")).read_bytes())
    for f in ("source", "target")
)
vocab = json.loads((base / "vocab.json").read_bytes())
reverse = {v: k for k, v in vocab.items()}
bos, eos, lang = (vocab[k] for k in ("<pad>", "</s>", ">>cmn_Hans<<"))
cache_in = [i.name for i in dec.get_inputs() if i.name.startswith("past_key_values.")]
cache_out = [i.name.replace("present.", "past_key_values.") for i in dec.get_outputs()[1:]]


def generate(text):
    a = [lang] + [vocab.get(x, 1) for x in src.encode(text, out_type=str)] + [eos]
    if len(a) > 220:
        return ""
    ids = np.array([a], np.int64)
    mask = np.ones_like(ids)
    (h,) = enc.run(None, {"input_ids": ids, "attention_mask": mask})
    d = {
        "encoder_attention_mask": mask,
        "encoder_hidden_states": h,
        "use_cache_branch": np.array([False]),
    }
    d.update(dict.fromkeys(cache_in, np.empty((1, 8, 0, 64), np.float32)))
    token, pieces = bos, []
    for i in range(min(505, len(a) * 3 + 18)):
        d["input_ids"] = np.array([[token]], np.int64)
        scores, *cache = dec.run(None, d)
        for name, val in zip(cache_out, cache):
            if not i or ".decoder." in name:
                d[name] = val
        d["use_cache_branch"][0] = True
        token = int(np.argmax(scores[0, -1, :bos]))
        if token == eos:
            return tgt.decode(pieces).strip()
        pieces.append(reverse[token])
        if len(pieces) >= 16 and pieces[-4:] * 4 == pieces[-16:]:
            break
    return ""


# Do not echo secrets to the UI. The whole paragraph stays on this device even
# when the remote filter matched an ordinary word or an ambiguous number.
redact = re.compile(
    r"-----BEGIN [^-]*KEY-----.*?(?:-----END [^-]*KEY-----|\Z)|"
    r"(?<![A-Za-z])sk-[A-Za-z0-9_-]+|sk-(?=[A-Za-z0-9_-]{20,})[A-Za-z0-9_-]+|"
    r"(?:password|api[ _-]?key|token|secret|cookie|credential|密码|令牌|验证码|密钥)\s*[:=]\s*\S+|"
    r'\bbearer\s+[A-Za-z0-9._~+/=-]+|https?://[^\s<>"，。]+|'
    r'\b[\w.%+-]+@[\w.-]+\.\w+|(?:[a-z]:\\|/home/|/users/)[^\s<>"，。]+|'
    r"(?=[a-z0-9_+./=-]{28,})(?=[a-z0-9_+./=-]*[0-9_+/=])[a-z0-9_+./=-]{28,}",
    re.I | re.S,
)
keep = re.compile(r"〔已隐藏〕|[\u3400-\u9fff]+|\[[0-9]+\]|\b\d+\.\d{4,}\b")
tag = re.compile(r"[\[［]\s*([0-9]+)\s*[\]］]")


def plain(text):
    if not re.search("[a-zA-Z]", text):
        return text
    result = generate(text)
    if result and "⁇" not in result:
        return result
    if len(text) < 50:
        return text
    middle = len(text) // 2
    cuts = [m.end() for m in re.finditer(r"\s+", text)]
    cut = min(cuts, key=lambda i: abs(i - middle)) if cuts else middle
    if not 0 < cut < len(text):
        return text
    return plain(text[:cut].strip()) + " " + plain(text[cut:].strip())


def render(text):
    saved = []

    def mark(m):
        saved.append(m[0])
        return "[" + str(len(saved)) + "]"

    masked = keep.sub(mark, text)
    rendered = plain(masked)
    if saved:
        tags = [int(i) for i in tag.findall(rendered)]
        if sorted(tags) == list(range(1, len(saved) + 1)):
            rendered = tag.sub(lambda m: saved[int(m[1]) - 1], rendered)
        else:
            parts = re.split("(" + keep.pattern + ")", text)
            rendered = "".join(x if i % 2 else plain(x) for i, x in enumerate(parts))
    return rendered


def translate(text):
    clean = redact.sub("〔已隐藏〕", text.strip()).replace("’", "'")
    sentences = re.split(r'(?<=[.?!。！？])\s+(?=[A-Z“"‘\u3400-\u9fff])|\n+', clean)
    return " ".join(render(s) for s in sentences if s.strip()).strip()


if __name__ == "__main__":
    text = sys.stdin.read(2301)
    if 6 <= len(text) <= 2300:
        sys.stdout.write(translate(text))
