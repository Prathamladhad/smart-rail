"""Explain an alert: retrieve the top-3 kb chunks, ask Qwen for {"cause","solution","alert"}.

Only called when an alert fires (threat, or confirmed suspicious). Never raises:
 - no FAISS index / no embedder  -> chunks of the kb file for the primary fault
 - Qwen can't load / bad JSON    -> text from the kb file of the top chunk
Results are cached by (track_section, defect_bin, primary_fault, status).
Model: env QWEN_MODEL_PATH (fine-tuned Qwen2.5-1.5B) else Qwen/Qwen2.5-1.5B-Instruct.
With env QWEN_GGUF_PATH set, llama-cpp-python runs the GGUF file instead (falls back to transformers).
"""
import json
import os
import re
import sys
import threading
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import config  # noqa: E402
from rag.build_index import make_chunks, parse_kb  # noqa: E402

_lock = threading.Lock()
_retriever = None          # (index, chunks, embedder) or False when unavailable
_llm = None                # loaded backend dict, or False when unavailable
_cache = {}
CACHE_PATH = config.STATE_DIR / "explain_cache.json"


# ---------------------------------------------------------------- retrieval
class _NumpyIP:
    """Same search as faiss.IndexFlatIP, for machines where the faiss DLL is blocked."""

    def __init__(self, emb):
        self.emb = emb

    def search(self, q, k):
        import numpy as np
        scores = q @ self.emb.T
        ids = np.argsort(-scores, axis=1)[:, :k]
        return np.take_along_axis(scores, ids, axis=1), ids


def _load_index():
    try:
        import faiss
        return faiss.read_index(str(config.INDEX_PATH)), "faiss"
    except Exception as e:
        import numpy as np
        if not config.EMBEDDINGS_PATH.exists():
            raise
        print(f"[explain] faiss unavailable ({e.__class__.__name__}); using numpy inner-product search")
        return _NumpyIP(np.load(config.EMBEDDINGS_PATH)), "numpy"


def _load_retriever():
    global _retriever
    if _retriever is None:
        try:
            from sentence_transformers import SentenceTransformer
            index, _kind = _load_index()
            chunks = json.loads(config.CHUNKS_PATH.read_text(encoding="utf-8"))
            _retriever = (index, chunks, SentenceTransformer(config.EMBED_MODEL))
        except Exception as e:
            print(f"[explain] vector search unavailable ({e.__class__.__name__}: {e}); using kb file lookup")
            _retriever = False
    return _retriever


def retrieve(query, fault, k=None):
    k = k or config.RAG_TOP_K
    r = _load_retriever()
    if r:
        try:
            index, chunks, model = r
            q = model.encode([query], normalize_embeddings=True).astype("float32")
            scores, ids = index.search(q, k)
            return [{**chunks[i], "score": round(float(s), 3)} for s, i in zip(scores[0], ids[0]) if i >= 0]
        except Exception as e:
            print(f"[explain] search failed: {e}")
    chunks = make_chunks()
    mine = [c for c in chunks if c["fault"] == fault] or chunks
    return [{**c, "score": None} for c in mine[:k]]


# ---------------------------------------------------------------- LLM
# Two backends: transformers (default) or llama-cpp-python when QWEN_GGUF_PATH is set (P2.5).
def qwen_chat_prompt(messages):
    """Qwen2.5 ChatML prompt, used for the GGUF backend (transformers uses the tokenizer's template)."""
    text = "".join(f"<|im_start|>{m['role']}\n{m['content']}<|im_end|>\n" for m in messages)
    return text + "<|im_start|>assistant\n"


def _load_transformers(path):
    import torch
    from transformers import AutoModelForCausalLM, AutoTokenizer
    tok = AutoTokenizer.from_pretrained(path)
    dtype = torch.float16 if torch.cuda.is_available() else torch.float32
    model = AutoModelForCausalLM.from_pretrained(path, dtype=dtype)
    model.to("cuda" if torch.cuda.is_available() else "cpu").eval()
    return {"backend": "transformers", "path": path, "tok": tok, "model": model}


def _load_gguf(path):
    from llama_cpp import Llama
    return {"backend": "gguf", "path": path, "llm": Llama(model_path=path, n_ctx=2048, verbose=False)}


def load_backend(kind=None):
    """kind: None (auto: GGUF if QWEN_GGUF_PATH is set, else transformers), 'gguf' or 'transformers'."""
    gguf = os.getenv("QWEN_GGUF_PATH")
    if kind in (None, "gguf") and gguf:
        try:
            return _load_gguf(gguf)
        except Exception as e:
            print(f"[explain] GGUF backend unavailable ({e.__class__.__name__}: {e})"
                  + ("; trying transformers" if kind is None else ""))
            if kind == "gguf":
                return None
    if kind == "gguf":
        return None
    path = os.getenv("QWEN_MODEL_PATH") or config.QWEN_DEFAULT_MODEL
    try:
        return _load_transformers(path)
    except Exception as e:
        print(f"[explain] Qwen unavailable ({e.__class__.__name__}: {e}); using kb text")
        return None


def _load_llm():
    global _llm
    if _llm is None:
        _llm = (load_backend() or False) if config.USE_LLM else False
        if _llm:
            print(f"[explain] loaded Qwen ({_llm['backend']}) from {_llm['path']}")
    return _llm


def generate_timed(llm, messages, max_new_tokens=None, prefill=""):
    """-> (text starting with prefill, new_tokens, seconds). Greedy decoding on both backends."""
    import time
    n_max = max_new_tokens or config.QWEN_MAX_NEW_TOKENS
    t0 = time.perf_counter()
    if llm["backend"] == "gguf":
        out = llm["llm"].create_completion(qwen_chat_prompt(messages) + prefill, max_tokens=n_max,
                                           temperature=0.0, top_k=1, stop=["<|im_end|>"])
        return prefill + out["choices"][0]["text"], out["usage"]["completion_tokens"], time.perf_counter() - t0
    import torch
    tok, model = llm["tok"], llm["model"]
    prompt = tok.apply_chat_template(messages, tokenize=False, add_generation_prompt=True) + prefill
    inputs = tok(prompt, return_tensors="pt").to(model.device)
    with torch.no_grad():
        out = model.generate(**inputs, do_sample=False, max_new_tokens=n_max)
    new = out[0][inputs["input_ids"].shape[1]:]
    return prefill + tok.decode(new, skip_special_tokens=True), int(new.shape[0]), time.perf_counter() - t0


def generate(messages, max_new_tokens=None, prefill=""):
    """Greedy chat completion with whichever Qwen backend loaded. Returns text or None."""
    llm = _load_llm()
    if not llm:
        return None
    try:
        return generate_timed(llm, messages, max_new_tokens, prefill)[0]
    except Exception as e:
        print(f"[explain] generation failed: {e}")
        return None


def _parse_json(text):
    if not text:
        return None
    m = re.search(r"\{.*\}", text, re.S)
    if not m:
        return None
    try:
        obj = json.loads(m.group(0))
    except json.JSONDecodeError:
        return None
    return obj if isinstance(obj, dict) and obj.get("cause") and obj.get("solution") else None


# ---------------------------------------------------------------- explain
def where(result):
    loc = result.get("location") or {}
    return f"section {loc.get('track_section')}, km {loc.get('chainage_km')}, {loc.get('landmark')}"


def eta_text(result):
    pred = result.get("prediction") or {}
    return pred.get("eta_threat_text") if pred.get("eta_threat_s") else None   # None or 0 (already threat)


def build_query(result):
    v = result["parameters"]["vibration"]
    s = result["parameters"]["stress"]
    t = result["parameters"]["temperature"]
    eta = eta_text(result)
    return (f"{result['primary_fault']} {result['status']}: vibration z {v['z_score']} kurtosis {v['kurtosis']} "
            f"crest {v.get('crest')}, temperature {t['value_c']} C, stress {s['total_mpa']} MPa "
            f"buckling risk {s['buckling_risk']}, at {where(result)}" + (f", threat in {eta}" if eta else ""))


def _fallback(result, top):
    kb_path = config.KB_DIR / (top["source"] if top else f"{result['primary_fault']}.md")
    sections = parse_kb(kb_path)["sections"] if kb_path.exists() else {}
    cause = sections.get("Cause") or (top or {}).get("text", "No knowledge-base entry for this fault.")
    fix = sections.get("Fix") or "Inspect the location and follow the maintenance manual."
    return {"cause": cause, "solution": fix}


def _alert_text(result, solution):
    first = (solution or "").split(". ")[0].rstrip(".")
    return (f"CRITICAL: {result['primary_fault'].replace('_', ' ')} at {where(result)}."
            + (f" {first}." if first else ""))


def _load_cache():
    global _cache
    if not _cache and CACHE_PATH.exists():
        try:
            _cache = json.loads(CACHE_PATH.read_text(encoding="utf-8"))
        except Exception:
            _cache = {}


def _save_cache():
    try:
        CACHE_PATH.parent.mkdir(parents=True, exist_ok=True)
        config.write_atomic(CACHE_PATH, json.dumps(_cache, indent=1))
    except Exception as e:
        print(f"[explain] could not save cache: {e}")


def explain(result):
    try:
        loc = result.get("location") or {}
        key = f"{loc.get('track_section')}|{loc.get('defect_bin')}|{result['primary_fault']}|{result['status']}"
        with _lock:
            _load_cache()
            if key in _cache:
                return {**_cache[key], "cached": True}
            out = _explain(result)
            _cache[key] = out
            _save_cache()
            return out
    except Exception as e:
        return {"cause": None, "solution": None, "alert": None, "sources": [], "error": str(e)}


def _explain(result):
    threat = result["status"] == "threat"
    chunks = retrieve(build_query(result), result["primary_fault"])
    top = chunks[0] if chunks else None
    context = "\n".join(f"[{i + 1}] {c['text']}" for i, c in enumerate(chunks))
    eta = eta_text(result)
    alert_rule = (f'"alert": a crew alert of one sentence that starts with "CRITICAL:" and contains exactly '
                  f'"{where(result)}"' + (f' and "threat expected {eta}"' if eta else "") + "."
                  if threat else '"alert": null.')
    messages = [
        {"role": "system", "content": "You are a railway permanent-way maintenance assistant. "
                                      "Answer ONLY with one JSON object, no other text."},
        {"role": "user", "content":
            f"Reading: {build_query(result)}.\nFaults: {', '.join(result['faults'])}.\n"
            f"Knowledge base:\n{context}\n\n"
            'Reply with JSON with the keys "cause", "solution" and "alert".\n'
            '"cause": why this happens, one or two sentences from the knowledge base.\n'
            '"solution": what the crew should do, one or two sentences.\n' + alert_rule},
    ]
    parsed = _parse_json(generate(messages, prefill='{"cause": "'))   # prefill keeps small models in JSON
    source = "qwen" if parsed else "kb_fallback"
    out = parsed or _fallback(result, top)
    alert = None
    if threat:
        alert = parsed.get("alert") if parsed and isinstance(parsed.get("alert"), str) else None
        if not alert or loc_missing(alert, result):        # the alert MUST carry the location
            alert = _alert_text(result, out["solution"])
        if eta and eta.split(" /")[0] not in alert:
            alert = f"{alert.rstrip('.')}. Threat expected {eta}."
    alert_hi = None
    if alert:
        try:
            import notify
            alert_hi = notify.hindi(result, alert)[0]
        except Exception as e:
            print(f"[explain] Hindi alert skipped: {e}")
    return {"cause": str(out["cause"]), "solution": str(out["solution"]), "alert": alert, "alert_hi": alert_hi,
            "sources": [{"source": c["source"], "section": c["section"], "score": c["score"]} for c in chunks],
            "generator": source}


def loc_missing(alert, result):
    loc = result.get("location") or {}
    return not (str(loc.get("track_section")) in alert and str(loc.get("chainage_km")) in alert)
