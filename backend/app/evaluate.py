"""Evaluation harness. Runs the test set through the live pipeline and computes metrics.

RAG     : hit@k, MRR (retrieval) | token-F1, LLM-judge correctness + faithfulness (generation)
Agent   : token-F1, numeric match, LLM-judge correctness, tool-selection accuracy, avg steps
Extract : per-field accuracy, exact-row match, macro precision/recall/F1 + confusion matrix
All     : latency (avg, p95), token usage
Results -> outputs/eval_results.json (dashboard), eval_history.json (before/after), eval_report.md
"""
from __future__ import annotations

import json
import re
import statistics
import time
from collections import Counter
from concurrent.futures import ThreadPoolExecutor

import pandas as pd
from pydantic import BaseModel, Field

from . import config, data, llm, pipeline, problem

RESULTS = config.OUTPUT_DIR / "eval_results.json"
HISTORY = config.OUTPUT_DIR / "eval_history.json"
REPORT = config.OUTPUT_DIR / "eval_report.md"


# --------------------------------------------------------------------------- metric helpers
def _tokens(s: str) -> list[str]:
    return re.findall(r"[a-z0-9]+(?:\.[0-9]+)?", str(s).lower())


def token_f1(pred: str, gold: str) -> float:
    p, g = _tokens(pred), _tokens(gold)
    common = sum((Counter(p) & Counter(g)).values())
    if not p or not g or not common:
        return 0.0
    prec, rec = common / len(p), common / len(g)
    return round(2 * prec * rec / (prec + rec), 3)


def numeric_match(pred: str, gold: str) -> float:
    """Share of numbers in the gold answer that also appear in the prediction (agent answers)."""
    norm = lambda s: {n.replace(",", "").rstrip("0").rstrip(".") for n in re.findall(r"\d[\d,]*\.?\d*", str(s))}
    g = norm(gold)
    return 1.0 if not g else round(len(g & norm(pred)) / len(g), 3)


class Judge(BaseModel):
    score: int = Field(..., description="1 (bad) to 5 (perfect)")
    reason: str = Field(..., description="one short sentence")


def judge(kind: str, question: str, answer: str, reference: str = "", context: str = "") -> dict:
    rubric = {
        "correctness": "Does the ANSWER convey the same facts as the REFERENCE? 5=fully correct, 1=wrong.",
        "faithfulness": "Is every claim in the ANSWER supported by the CONTEXT? 5=fully grounded, 1=hallucinated.",
    }[kind]
    prompt = (f"You are a strict evaluator. {rubric}\nReturn JSON with SCORE as integer 1-5 and a reason.\n\n"
              f"QUESTION: {question}\nREFERENCE: {reference}\nCONTEXT: {context[:4000]}\nANSWER: {answer}")
    try:
        return llm.generate_json(prompt, Judge)
    except Exception as e:
        return {"score": None, "reason": f"judge error: {e}"}


def _lat(items: list[dict]) -> dict:
    lat = sorted(i["latency_ms"] for i in items if i.get("latency_ms") is not None)
    if not lat:
        return {}
    return {"latency_avg_ms": int(statistics.mean(lat)), "latency_p95_ms": int(lat[int(0.95 * (len(lat) - 1))])}


def _avg(items: list[dict], key: str):
    vals = [i[key] for i in items if isinstance(i.get(key), (int, float))]
    return round(statistics.mean(vals), 3) if vals else None


# --------------------------------------------------------------------------- per mode
def _eval_qa_item(row: dict, mode: str, use_judge: bool) -> dict:
    q, gold = str(row["question"]), str(row.get("expected_answer", ""))
    try:
        res = pipeline.ask(q)
    except Exception as e:
        return {"question": q, "expected": gold, "answer": f"ERROR: {e}", "error": True, "latency_ms": None}
    item = {"question": q, "expected": gold, "answer": res["answer"], "latency_ms": res["latency_ms"],
            "token_f1": token_f1(res["answer"], gold)}
    if mode == "rag":
        exp_src = str(row.get("expected_source") or "").strip().lower()
        srcs = [s["source"].lower() for s in res["sources"]]
        item["retrieved"] = [s["source"] for s in res["sources"]]
        if exp_src:
            rank = next((i + 1 for i, s in enumerate(srcs) if exp_src in s), None)
            item["hit"] = 1.0 if rank else 0.0
            item["rr"] = round(1 / rank, 3) if rank else 0.0
        if use_judge:
            item["faithfulness"] = judge("faithfulness", q, res["answer"], context="\n".join(res["contexts"]))["score"]
    else:
        item["numeric_match"] = numeric_match(res["answer"], gold)
        item["tools_used"], item["steps"] = res["tools_used"], res["steps"]
        exp_tool = str(row.get("expected_tool") or "").strip()
        if exp_tool:
            item["tool_ok"] = 1.0 if exp_tool in res["tools_used"] else 0.0
    if use_judge and gold:
        j = judge("correctness", q, res["answer"], reference=gold)
        item["correctness"], item["judge_reason"] = j["score"], j["reason"]
    return item


def _summary_qa(items: list[dict], mode: str) -> dict:
    s = {"n": len(items), "token_f1": _avg(items, "token_f1"), "correctness_1to5": _avg(items, "correctness"),
         "errors": sum(1 for i in items if i.get("error"))}
    if mode == "rag":
        s.update({f"hit@{problem.get().rag.top_k}": _avg(items, "hit"), "mrr": _avg(items, "rr"),
                  "faithfulness_1to5": _avg(items, "faithfulness")})
    else:
        s.update({"numeric_match": _avg(items, "numeric_match"), "tool_accuracy": _avg(items, "tool_ok"),
                  "avg_steps": _avg(items, "steps")})
    s.update(_lat(items))
    return {k: v for k, v in s.items() if v is not None}


def _eval_extract(df: pd.DataFrame) -> tuple[dict, list[dict], dict]:
    from sklearn.metrics import confusion_matrix, precision_recall_fscore_support
    p = problem.get()
    fields = [f for f in p.answer_fields if f.name in df.columns]

    def one(row):
        try:
            res = pipeline.ask(str(row[p.data.text_column]))
            return {"id": row.get(p.data.id_column), "text": str(row[p.data.text_column])[:300],
                    "pred": res["fields"], "gold": {f.name: row[f.name] for f in fields},
                    "latency_ms": res["latency_ms"]}
        except Exception as e:
            return {"id": row.get(p.data.id_column), "text": str(row[p.data.text_column])[:300], "pred": {},
                    "gold": {f.name: row[f.name] for f in fields}, "error": str(e), "latency_ms": None}

    with ThreadPoolExecutor(max_workers=4) as pool:
        items = list(pool.map(one, [r for _, r in df.iterrows()]))

    norm = lambda v: str(v).strip().lower()
    summary, charts = {"n": len(items)}, {"fields": {}}
    for it in items:
        it["correct"] = {f.name: norm(it["pred"].get(f.name)) == norm(it["gold"][f.name]) for f in fields}
        it["all_correct"] = all(it["correct"].values())
    summary["exact_row_match"] = round(sum(i["all_correct"] for i in items) / max(len(items), 1), 3)
    for f in fields:
        y_true = [norm(i["gold"][f.name]) for i in items]
        y_pred = [norm(i["pred"].get(f.name)) for i in items]
        acc = round(sum(a == b for a, b in zip(y_true, y_pred)) / max(len(items), 1), 3)
        summary[f"{f.name}_accuracy"] = acc
        if f.enum:
            labels = [e.lower() for e in f.enum]
            pr, rc, f1, sup = precision_recall_fscore_support(y_true, y_pred, labels=labels, zero_division=0)
            summary[f"{f.name}_macro_f1"] = round(float(f1.mean()), 3)
            charts["fields"][f.name] = {
                "labels": labels,
                "per_label": [{"label": l, "precision": round(float(a), 3), "recall": round(float(b), 3),
                               "f1": round(float(c), 3), "support": int(d)}
                              for l, a, b, c, d in zip(labels, pr, rc, f1, sup)],
                "confusion": confusion_matrix(y_true, y_pred, labels=labels).tolist(),
            }
    summary["errors"] = sum(1 for i in items if i.get("error"))
    summary.update(_lat(items))
    return summary, items, charts


# --------------------------------------------------------------------------- entry point
def run(label: str = "baseline", limit: int | None = None) -> dict:
    p = problem.get()
    df = data.load_table(p.path(p.eval.testset))
    if limit:
        df = df.head(limit)
    llm.USAGE.update(calls=0, input_tokens=0, output_tokens=0)
    t0 = time.time()
    if p.mode == "extract":
        summary, items, charts = _eval_extract(df)
        failures = [i for i in items if not i["all_correct"]][:10]
    else:
        with ThreadPoolExecutor(max_workers=4) as pool:
            items = list(pool.map(lambda r: _eval_qa_item(r, p.mode, p.eval.use_llm_judge),
                                  [r.to_dict() for _, r in df.iterrows()]))
        summary, charts = _summary_qa(items, p.mode), {}
        failures = sorted(items, key=lambda i: (i.get("correctness") or 0, i.get("token_f1") or 0))[:5]
    summary["tokens_in"], summary["tokens_out"] = llm.USAGE["input_tokens"], llm.USAGE["output_tokens"]
    result = {"label": label, "mode": p.mode, "problem": p.title, "timestamp": time.strftime("%Y-%m-%d %H:%M:%S"),
              "seconds": round(time.time() - t0, 1), "config": _config_snapshot(), "summary": summary,
              "items": items, "charts": charts, "failures": failures}
    RESULTS.write_text(json.dumps(result, indent=2, default=str))
    hist = json.loads(HISTORY.read_text()) if HISTORY.exists() else []
    hist.append({k: result[k] for k in ("label", "mode", "problem", "timestamp", "summary", "config")})
    HISTORY.write_text(json.dumps(hist, indent=2, default=str))
    REPORT.write_text(_markdown(result, hist))
    return result


def _config_snapshot() -> dict:
    p = problem.get()
    snap = {"model": "mock" if llm.is_mock() else config.MODEL, "temperature": config.TEMPERATURE}
    if p.mode == "rag":
        snap.update(chunk_size=p.rag.chunk_size, overlap=p.rag.chunk_overlap, top_k=p.rag.top_k,
                    embedder=llm.Embedder().provider)
    elif p.mode == "agent":
        snap.update(tools=p.agent.tools, max_steps=p.agent.max_steps)
    else:
        snap.update(few_shot=len(p.few_shot))
    return snap


def _markdown(r: dict, hist: list[dict]) -> str:
    lines = [f"# Evaluation report: {r['problem']}", "",
             f"Run **{r['label']}** · mode `{r['mode']}` · {r['timestamp']} · {r['seconds']} s", "",
             "## Configuration", "", *[f"- {k}: `{v}`" for k, v in r["config"].items()], "",
             "## Metrics", "", "| Metric | Value |", "|---|---|",
             *[f"| {k} | {v} |" for k, v in r["summary"].items()], ""]
    same = [h for h in hist if h["problem"] == r["problem"]]
    if len(same) > 1:
        keys = [k for k in same[-1]["summary"] if isinstance(same[-1]["summary"][k], (int, float))]
        lines += ["## Run history (before → after)", "", "| Run | " + " | ".join(keys) + " |",
                  "|---|" + "---|" * len(keys)]
        lines += [f"| {h['label']} | " + " | ".join(str(h["summary"].get(k, "")) for k in keys) + " |" for h in same]
        lines.append("")
    lines += ["## Failure analysis", ""]
    for f in r["failures"]:
        q = f.get("question") or f.get("text", "")
        lines.append(f"- **{q[:120]}**")
        if "expected" in f:
            lines.append(f"  - expected: {f['expected'][:200]}\n  - got: {str(f['answer'])[:200]}")
        else:
            lines.append(f"  - gold: {f['gold']}\n  - pred: {f['pred']}")
    return "\n".join(lines) + "\n"
