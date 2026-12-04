"""Routes a request to the active mode, and produces the final submission file in batch."""
from __future__ import annotations

import json
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from typing import Iterator

import pandas as pd

from . import agent, config, data, extract, llm, problem, rag

BATCH_STATE = {"running": False, "done": 0, "total": 0, "errors": 0, "path": None, "started": None}


# --------------------------------------------------------------------------- Atlas exam assistant
def atlas():
    """The exam solution lives in the project root (run.py / assistant.py); the UI reuses it unchanged."""
    import os
    import sys
    if str(config.ROOT) not in sys.path:
        sys.path.insert(0, str(config.ROOT))
    # Chat profile: the lite model answers in ~2-3 s instead of ~8 s (measured with eval.py); run.py keeps the
    # more accurate default model. Set ATLAS_CHAT_MODEL / ATLAS_CHAT_THINKING to change it (.env's GEMINI_MODEL
    # is the workbench's own setting, so it is overridden here, before assistant.py reads it at import).
    if "assistant" not in sys.modules:
        os.environ["GEMINI_MODEL"] = os.getenv("ATLAS_CHAT_MODEL", "gemini-3.5-flash-lite")
        os.environ["GEMINI_THINKING_LEVEL"] = os.getenv("ATLAS_CHAT_THINKING", "low")
    import assistant
    return assistant


def _atlas_stream(text: str, history: list | None = None) -> Iterator[dict]:
    a = atlas()
    for ev in a.run_events(text, history):
        if ev["type"] != "final":
            yield ev
            continue
        r = ev["result"]
        docs = [s[len("document: "):] for s in r["source"].split(" + ") if s.startswith("document: ")]
        yield {"type": "sources", "sources": [{"n": i + 1, "source": d, "page": 1, "score": 1.0,
                                               "text": a.DOCS.get(d, "")[:600]} for i, d in enumerate(docs)]}
        meta = ev.get("meta") or {}
        yield {"type": "fields", "fields": {"status": meta.get("status"), "confidence": meta.get("confidence"),
                                            "source": r["source"],
                                            "confidence_or_reasoning": r["confidence_or_reasoning"]}}
        yield {"type": "token", "text": r["answer"]}
        reason = str(meta.get("reason") or "").strip()   # evidence behind the answer, shown with it
        if reason:
            yield {"type": "token", "text": f"\n\n**Why:** {reason}"}
        replies = meta.get("suggested_replies")  # missing on older agent code -> no event
        replies = [s for s in replies if isinstance(s, str) and s.strip()] if isinstance(replies, list) else []
        if replies:
            yield {"type": "suggestions", "items": replies}


def ask(text: str) -> dict:
    if problem.get().engine == "atlas":
        return atlas().answer_query(text)
    mode = problem.get().mode
    if mode == "rag":
        return rag.answer(text)
    if mode == "agent":
        return agent.answer(text)
    return extract.extract_one(text)


def stream(text: str, history: list | None = None) -> Iterator[dict]:
    mode = problem.get().mode
    t0 = time.time()
    try:
        if problem.get().engine == "atlas":
            gen = _atlas_stream(text, history)
        else:
            gen = rag.stream_answer(text) if mode == "rag" else agent.run(text) if mode == "agent" else extract.stream(text)
        yield from gen
        yield {"type": "done", "latency_ms": int((time.time() - t0) * 1000), "usage": dict(llm.USAGE)}
    except Exception as e:
        yield {"type": "error", "message": str(e)}


# --------------------------------------------------------------------------- batch output
def _to_row(item_id, text: str) -> dict:
    p = problem.get()
    names = [f.name for f in p.output.fields]
    res = ask(text)
    if p.mode == "extract":
        row = res["fields"]
    else:
        row = {"answer": res["answer"]}
        if "sources" in names and "sources" in res:
            row["sources"] = "; ".join(f"{s['source']} p.{s['page']}" for s in res["sources"])
        extra = [f for f in p.answer_fields if f.name not in row]
        if extra:   # map free-text answer into the required structured columns
            schema = problem.build_output_model(extra)
            row.update(llm.generate_json(
                f"QUESTION: {text}\nANSWER: {row['answer']}\nFill the fields from this answer.", schema))
    return {p.data.id_column: item_id, **{k: row.get(k) for k in names if k != p.data.id_column}}


def run_batch(limit: int | None = None, workers: int = 4) -> dict:
    p = problem.get()
    df = data.load_table(p.path(p.data.input_file))
    if limit:
        df = df.head(limit)
    BATCH_STATE.update(running=True, done=0, total=len(df), errors=0, path=None, started=time.time())
    rows: dict[int, dict] = {}
    with ThreadPoolExecutor(max_workers=workers) as pool:
        futs = {pool.submit(_to_row, r[p.data.id_column], str(r[p.data.text_column])): i
                for i, r in df.iterrows()}
        for f in as_completed(futs):
            i = futs[f]
            try:
                rows[i] = f.result()
            except Exception as e:
                BATCH_STATE["errors"] += 1
                rows[i] = {p.data.id_column: df.loc[i, p.data.id_column], "error": str(e)}
            BATCH_STATE["done"] += 1
    out = pd.DataFrame([rows[i] for i in sorted(rows)])
    path = p.path(p.output.path)
    path.parent.mkdir(parents=True, exist_ok=True)
    if p.output.format == "csv":
        out.to_csv(path, index=False)
    elif p.output.format == "jsonl":
        out.to_json(path, orient="records", lines=True, force_ascii=False)
    else:
        path.write_text(json.dumps(out.to_dict(orient="records"), indent=2, ensure_ascii=False, default=str))
    BATCH_STATE.update(running=False, path=str(path))
    return {"path": str(path), "rows": len(out), "errors": BATCH_STATE["errors"],
            "seconds": round(time.time() - BATCH_STATE["started"], 1),
            "preview": json.loads(out.head(20).to_json(orient="records"))}
