"""RAG pipeline: load -> chunk -> embed -> (cosine) retrieve top-k -> grounded prompt -> Gemini.

The vector store is a NumPy matrix of L2-normalised embeddings, so cosine similarity is a
single matrix-vector product. For a few thousand chunks this is as fast as Chroma/FAISS and
has nothing to install or explain away. Swap in Chroma/FAISS only for big corpora.
"""
from __future__ import annotations

import hashlib
import pickle
import time
from typing import Iterator

import numpy as np

from . import config, data, llm, problem

RAG_RULES = """Answer ONLY from the CONTEXT. Cite sources inline like [1], [2] using the chunk numbers.
If the context does not contain the answer, say "I don't know based on the provided documents."
Be concise and specific."""


class Index:
    def __init__(self, chunks: list[dict], embedder: llm.Embedder, matrix: np.ndarray):
        self.chunks, self.embedder, self.matrix = chunks, embedder, matrix

    def search(self, query: str, k: int) -> list[dict]:
        q = self.embedder.encode([query], is_query=True)[0]
        scores = self.matrix @ q
        top = np.argsort(-scores)[:k]
        return [{**self.chunks[i], "score": round(float(scores[i]), 4)} for i in top]


_index: Index | None = None
_index_key: str = ""


def _key(p: problem.Problem) -> str:
    folder = p.path(p.data.docs_dir)
    stamp = "".join(f"{f}{f.stat().st_mtime}" for f in sorted(folder.rglob("*")) if f.is_file())
    raw = f"{stamp}{p.rag.chunk_size}{p.rag.chunk_overlap}{llm.Embedder().provider}{config.EMBED_MODEL}"
    return hashlib.md5(raw.encode()).hexdigest()[:12]


def get_index(force: bool = False) -> Index:
    """Build once, cache to .cache/ so restarts are instant."""
    global _index, _index_key
    p = problem.get()
    key = _key(p)
    if _index is not None and key == _index_key and not force:
        return _index
    cache = config.CACHE_DIR / f"index_{key}.pkl"
    if cache.exists() and not force:
        with open(cache, "rb") as fh:
            _index = pickle.load(fh)
    else:
        docs = data.load_documents(p.path(p.data.docs_dir))
        chunks = data.chunk_documents(docs, p.rag.chunk_size, p.rag.chunk_overlap)
        if not chunks:
            raise RuntimeError(f"No documents found in {p.data.docs_dir}")
        emb = llm.Embedder().fit([c["text"] for c in chunks])
        _index = Index(chunks, emb, emb.encode([c["text"] for c in chunks]))
        with open(cache, "wb") as fh:
            pickle.dump(_index, fh)
    _index_key = key
    return _index


def index_stats() -> dict:
    idx = get_index()
    sources = sorted({c["source"] for c in idx.chunks})
    lens = [len(c["text"]) for c in idx.chunks]
    return {"chunks": len(idx.chunks), "documents": len(sources), "sources": sources,
            "avg_chunk_chars": int(np.mean(lens)), "embedder": idx.embedder.provider,
            "dim": int(idx.matrix.shape[1])}


def build_prompt(question: str, hits: list[dict]) -> str:
    ctx = "\n\n".join(f"[{i + 1}] (source: {h['source']}, p.{h['page']})\n{h['text']}" for i, h in enumerate(hits))
    return f"{RAG_RULES}\n\nCONTEXT:\n{ctx}\n\nQUESTION: {question}\nANSWER:"


def _sources(hits: list[dict]) -> list[dict]:
    return [{"n": i + 1, "source": h["source"], "page": h["page"], "score": h["score"],
             "text": h["text"][:600]} for i, h in enumerate(hits)]


def answer(question: str) -> dict:
    p = problem.get()
    t0 = time.time()
    hits = get_index().search(question, p.rag.top_k)
    text = llm.generate(build_prompt(question, hits), system=p.system_prompt)
    return {"answer": text.strip(), "sources": _sources(hits), "contexts": [h["text"] for h in hits],
            "latency_ms": int((time.time() - t0) * 1000)}


def stream_answer(question: str) -> Iterator[dict]:
    p = problem.get()
    yield {"type": "step", "node": "retrieve", "label": f"Retrieving top {p.rag.top_k} chunks"}
    hits = get_index().search(question, p.rag.top_k)
    yield {"type": "sources", "sources": _sources(hits)}
    yield {"type": "step", "node": "generate", "label": "Generating grounded answer"}
    for tok in llm.stream(build_prompt(question, hits), system=p.system_prompt):
        yield {"type": "token", "text": tok}
