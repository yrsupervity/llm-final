"""FastAPI server: JSON endpoints + Server-Sent Events streaming for the Next.js UI."""
from __future__ import annotations

import json
import shutil
import threading
from pathlib import Path

from fastapi import BackgroundTasks, FastAPI, File, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, StreamingResponse
from pydantic import BaseModel

from . import budget, config, data, evaluate, llm, pipeline, problem, rag, tools

app = FastAPI(title="LLM Exam App", version="1.0")
app.add_middleware(CORSMiddleware, allow_origins=config.CORS_ORIGINS + ["*"], allow_methods=["*"],
                   allow_headers=["*"])

EVAL_STATE = {"running": False, "error": None, "label": None}


class ChatIn(BaseModel):
    message: str
    history: list[dict] = []          # earlier turns [{role, text}] for the Atlas chat


class SwitchIn(BaseModel):
    file: str


class RunIn(BaseModel):
    label: str = "baseline"
    limit: int | None = None


@app.get("/api/health")
def health():
    return {"ok": True, "provider": config.LLM_PROVIDER, "model": config.MODEL}


@app.get("/api/usage")
def usage():
    return budget.status()


@app.get("/api/config")
def get_config():
    p = problem.get()
    configured = problem.is_configured()
    return {"problem": p.model_dump(), "configured": configured,
            "file": str(problem.current_file().relative_to(config.ROOT)).replace("\\", "/") if configured else "",
            "available": problem.available(), "provider": config.LLM_PROVIDER,
            "model": (pipeline.atlas().MODELS[0] if p.engine == "atlas"
                      else "mock" if llm.is_mock() else config.MODEL), "fallback_model": config.FALLBACK_MODEL,
            "embedder": llm.Embedder().provider, "tools": (sorted(pipeline.atlas().TOOL_NAMES) if p.engine == "atlas"
                      else tools.enabled() if p.mode == "agent" else []),
            "budget": budget.status()}


@app.post("/api/config/switch")
def switch(body: SwitchIn):
    path = (config.ROOT / body.file).resolve()
    if not path.is_relative_to(config.ROOT / "problems") or not path.exists():
        raise HTTPException(400, "Unknown problem file")
    problem.load(path)
    return get_config()


@app.get("/api/data")
def get_data():
    p = problem.get()
    out: dict = {"mode": p.mode, "tables": {}, "documents": None}
    if p.data.docs_dir:
        try:
            out["documents"] = rag.index_stats()
        except Exception as e:
            out["documents"] = {"error": str(e)}
    for t in p.data.tables:
        try:
            out["tables"][data.table_name(p.path(t))] = data.profile(data.load_table(p.path(t)))
        except Exception as e:
            out.setdefault("errors", []).append(f"{t}: {e}")
    for label, rel in (("input", p.data.input_file), ("testset", p.eval.testset)):
        if rel and p.path(rel).exists():
            try:
                out[label] = {"path": rel, **data.profile(data.load_table(p.path(rel)), limit=20)}
            except Exception as e:
                out.setdefault("errors", []).append(f"{rel}: {e}")
    return out


@app.post("/api/upload")
async def upload(file: UploadFile = File(...)):
    p = problem.get()
    folder = p.path(p.data.docs_dir) if p.mode == "rag" and p.data.docs_dir else config.ROOT / "data" / "uploads"
    folder.mkdir(parents=True, exist_ok=True)
    dest = folder / Path(file.filename).name
    with open(dest, "wb") as fh:
        shutil.copyfileobj(file.file, fh)
    if p.mode == "rag":
        rag.get_index(force=True)
    return {"saved": str(dest.relative_to(config.ROOT)).replace("\\", "/")}


@app.post("/api/reindex")
def reindex():
    rag.get_index(force=True)
    return rag.index_stats()


@app.post("/api/chat")
def chat(body: ChatIn):
    def sse():
        for ev in pipeline.stream(body.message, body.history):
            yield f"data: {json.dumps(ev, default=str)}\n\n"
    return StreamingResponse(sse(), media_type="text/event-stream",
                             headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})


@app.post("/api/ask")
def ask(body: ChatIn):
    return pipeline.ask(body.message)


# ---- batch output --------------------------------------------------------
@app.post("/api/batch")
def batch(body: RunIn, bg: BackgroundTasks):
    if pipeline.BATCH_STATE["running"]:
        raise HTTPException(409, "Batch already running")
    pipeline.BATCH_STATE.update(running=True, done=0, total=0, errors=0, path=None)
    bg.add_task(_safe, lambda: pipeline.run_batch(body.limit), pipeline.BATCH_STATE)
    return {"started": True}


@app.get("/api/batch/status")
def batch_status():
    return pipeline.BATCH_STATE


@app.get("/api/batch/download")
def batch_download():
    path = problem.get().path(problem.get().output.path)
    if not path.exists():
        raise HTTPException(404, "Run the batch first")
    return FileResponse(path, filename=path.name)


# ---- evaluation ----------------------------------------------------------
@app.post("/api/eval")
def run_eval(body: RunIn):
    if EVAL_STATE["running"]:
        raise HTTPException(409, "Evaluation already running")
    EVAL_STATE.update(running=True, error=None, label=body.label)
    threading.Thread(target=_safe, args=(lambda: evaluate.run(body.label, body.limit), EVAL_STATE),
                     daemon=True).start()
    return {"started": True}


@app.get("/api/eval/status")
def eval_status():
    return EVAL_STATE


@app.get("/api/eval/results")
def eval_results():
    if not evaluate.RESULTS.exists():
        return {}
    return json.loads(evaluate.RESULTS.read_text())


@app.get("/api/eval/history")
def eval_history():
    if not evaluate.HISTORY.exists():
        return []
    title = problem.get().title
    return [h for h in json.loads(evaluate.HISTORY.read_text()) if h["problem"] == title]


def _safe(fn, state: dict):
    try:
        fn()
    except Exception as e:
        state["error"] = str(e)
    finally:
        state["running"] = False
