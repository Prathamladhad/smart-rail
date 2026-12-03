"""P2.5 Tokens/s of the two Qwen backends on the same explain prompt (greedy, 200 new tokens).

    set QWEN_MODEL_PATH=...      (optional; default Qwen/Qwen2.5-1.5B-Instruct)
    set QWEN_GGUF_PATH=C:/models/qwen2.5-1.5b-instruct-q4_k_m.gguf
    python bench_llm.py
"""
import json
import sys

from rag import explain


def messages():
    from checker import Checker
    import tempfile
    from pathlib import Path
    d = Path(tempfile.mkdtemp())
    p = json.loads(Path("sample_packet.json").read_text())
    p.update(vib_rms_g=0.32, vib_peak_g=2.6)
    r = Checker(state_dir=d / "s", out_dir=d / "o").check(p, explain=False)
    chunks = explain.retrieve(explain.build_query(r), r["primary_fault"])
    ctx = "\n".join(c["text"] for c in chunks)
    return [{"role": "system", "content": "You are a railway maintenance assistant. Answer only with JSON."},
            {"role": "user", "content": f"Reading: {explain.build_query(r)}\nKnowledge base:\n{ctx}\n"
                                        'Reply as JSON with keys "cause", "solution", "alert".'}]


def main():
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    msgs = messages()
    rows = []
    for kind in ("transformers", "gguf"):
        llm = explain.load_backend(kind)
        if not llm:
            rows.append((kind, "not available", "", ""))
            continue
        explain.generate_timed(llm, msgs, max_new_tokens=8)            # warm-up
        text, n, sec = explain.generate_timed(llm, msgs, prefill='{"cause": "')
        rows.append((kind, llm["path"], f"{n} tokens in {sec:.1f} s", f"{n / sec:.1f} tok/s"))
        print(f"--- {kind} output ---\n{text}\n")
    for r in rows:
        print(f"{r[0]:<13} {r[3]:>12}  {r[2]:<22} {r[1]}")


if __name__ == "__main__":
    main()
