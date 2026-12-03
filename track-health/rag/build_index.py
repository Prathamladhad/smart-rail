"""Chunk rag/kb/*.md (~400 chars), embed with all-MiniLM-L6-v2 (normalised), save a FAISS inner-product index.

    python rag/build_index.py      -> rag/index.faiss + rag/chunks.json
"""
import json
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import config  # noqa: E402


def parse_kb(path):
    """{"fault", "sections": {"Cause": text, ...}} from one kb markdown file."""
    fault, sections, current = path.stem, {}, None
    for line in path.read_text(encoding="utf-8").splitlines():
        if line.startswith("## "):
            current = line[3:].strip()
            sections[current] = ""
        elif current and line.strip():
            sections[current] = (sections[current] + " " + line.strip()).strip()
    return {"fault": fault, "sections": sections}


def _split(text, size):
    sentences = re.split(r"(?<=[.!?])\s+", text)
    out, cur = [], ""
    for s in sentences:
        if cur and len(cur) + 1 + len(s) > size:
            out.append(cur)
            cur = s
        else:
            cur = f"{cur} {s}".strip()
    return out + ([cur] if cur else [])


def make_chunks(kb_dir=None, size=None):
    kb_dir, size = kb_dir or config.KB_DIR, size or config.CHUNK_CHARS
    chunks = []
    for path in sorted(Path(kb_dir).glob("*.md")):
        kb = parse_kb(path)
        for heading, text in kb["sections"].items():
            for piece in _split(text, size):
                chunks.append({"id": len(chunks), "source": path.name, "fault": kb["fault"],
                               "section": heading, "text": f"{kb['fault']} - {heading}: {piece}"})
    return chunks


def build():
    import numpy as np
    from sentence_transformers import SentenceTransformer

    chunks = make_chunks()
    model = SentenceTransformer(config.EMBED_MODEL)
    emb = np.asarray(model.encode([c["text"] for c in chunks], normalize_embeddings=True), dtype="float32")
    np.save(config.EMBEDDINGS_PATH, emb)          # numpy fallback when faiss can't load
    config.CHUNKS_PATH.write_text(json.dumps(chunks, indent=1), encoding="utf-8")
    saved = [config.EMBEDDINGS_PATH.name, config.CHUNKS_PATH.name]
    try:
        import faiss
        index = faiss.IndexFlatIP(emb.shape[1])
        index.add(emb)
        faiss.write_index(index, str(config.INDEX_PATH))
        saved.insert(0, config.INDEX_PATH.name)
    except Exception as e:  # e.g. Windows Application Control blocking the faiss DLL
        print(f"faiss unavailable ({e.__class__.__name__}: {e}); "
              f"saved embeddings only, search will use numpy (same inner-product result)")
    print(f"{len(chunks)} chunks from {len({c['source'] for c in chunks})} kb files -> {', '.join(saved)}")


if __name__ == "__main__":
    build()
