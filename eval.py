"""Offline evaluation of the assistant on the practice set (the evaluation method tried for the write-up).

Usage:  python eval.py [--qna "qna - qna.csv"] [--limit N] [--label baseline] [--judge]

Scores assistant.answer_query on each CSV row (query, expected_answer, source, type): source exact match and
component P/R/F1, key-fact recall (numbers), trick/ambiguous behaviour, optional LLM-as-judge; also logs every
tools_stub call, model calls and latency. Writes eval_results.json and eval_report.md, appends to eval_history.json.
"""
import argparse, csv, json, os, re, statistics, sys, time
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
for stream in (sys.stdout, sys.stderr):  # a non-ASCII answer must not crash a Windows console
    stream.reconfigure(errors="replace")

# Instrumentation, assistant.py unchanged: tools_stub is wrapped BEFORE the assistant imports it, so every tool call
# is logged (as the examiner's copy logs it), and assistant._generate is wrapped to count model calls per query.
import tools_stub  # noqa: E402
TOOLS = ["check_attendance", "check_result_status", "check_revaluation_status", "check_library_dues",
         "request_certificate", "raise_ticket", "get_ticket_status"]
WRITE_TOOLS = {"request_certificate", "raise_ticket"}
CALLS, STEPS = [], []  # tool calls and model calls of the current query

def logged(name, fn, log):
    def wrapper(*args, **kwargs):
        log.append((name, args, kwargs))
        return fn(*args, **kwargs)
    return wrapper

for name in [t for t in TOOLS if hasattr(tools_stub, t)]:
    setattr(tools_stub, name, logged(name, getattr(tools_stub, name), CALLS))
import assistant  # noqa: E402
COUNTING = hasattr(assistant, "_generate")
if COUNTING:
    assistant._generate = logged("model", assistant._generate, STEPS)

# ---------------------------------------------------------------- metrics
CURRENCY = re.compile(r"(?i)\b(?:rs|inr)\.?\s*(?=\d)")
IDENTIFIER = re.compile(r"\b[A-Za-z]+-?\d+\b")      # S2003, REV-3002, TKT-7001: identifiers, not facts
PHONE = re.compile(r"\d+(?:-\d+){2,}")               # 1800-000-0001 is one fact
NUMBER = re.compile(r"\d+(?:,\d{2,3})*(?:\.\d+)?")   # "1,000" -> 1000, "74.99" -> 74.99
NOT_AVAILABLE = re.compile(r"not available|unavailable|not (?:mentioned|covered|specified|included|listed|found)|no "
                           r"(?:information|details|data|record)|(?:does not|doesn't|do not|don't) (?:have|contain|"
                           r"cover|mention|specify)|(?:could not|couldn't|cannot|can't|unable to) (?:find|answer|provide)",
                           re.I)
ASKS = re.compile(r"\?|assum|please (?:share|provide|tell|specify|confirm)|let me know|could you|can you", re.I)

def source_set(source) -> set:
    """'Document: a.txt + tool: x' -> {'document: a.txt', 'tool: x'}; empty -> {'none'}."""
    parts = {re.sub(r"\s*:\s*", ": ", " ".join(p.lower().split())) for p in str(source or "").split("+")}
    return (parts - {""}) or {"none"}

def numbers(text) -> set:
    """Key facts: 'Rs 1,000' -> '1000', '74.99%' -> '74.99'; numbers inside IDs (S2003, REV-3002) are ignored."""
    text = IDENTIFIER.sub(" ", CURRENCY.sub(" ", str(text or "")))
    found = set(PHONE.findall(text))
    for match in NUMBER.findall(PHONE.sub(" ", text)):
        value = float(match.replace(",", ""))
        found.add(str(int(value)) if value.is_integer() else str(value))
    return found

def behaviour(kind, source, answer) -> tuple:
    """Trick / ambiguous rows -> (passed, problems); other rows -> (None, "")."""
    if kind not in ("trick", "ambiguous"):
        return None, ""
    answer, found = answer.replace(chr(8217), "'"), []  # curly apostrophe -> '
    if source_set(source) != {"none"}:
        found.append(f"source should be none, got '{source}'")
    if kind == "trick" and not NOT_AVAILABLE.search(answer):
        found.append("does not say the information is not available")
    if kind == "ambiguous" and not ASKS.search(answer):
        found.append("neither asks a question nor states an assumption")
    return not found, "; ".join(found)

JUDGE_SCHEMA = {"type": "object", "required": ["verdict", "reason"], "properties": {
    "verdict": {"type": "string", "enum": ["correct", "partial", "incorrect"]}, "reason": {"type": "string"}}}
JUDGE_PROMPT = """Grade the ANSWER of a university student-support assistant against the REFERENCE answer.
correct: every key fact of the reference that the question asks for is in the answer, and nothing contradicts it.
partial: the main point is right, but a key fact is missing or slightly wrong.
incorrect: the main point is wrong or missing, or the answer contradicts the reference or invents facts.
Query type "{type}": a trick query must be answered "not available"; an ambiguous query needs a clarifying
question or an answer that states its assumption explicitly.
QUESTION: {query}
REFERENCE: {expected_answer}
ANSWER: {answer}
Return the verdict and a one-line reason."""

def judge(rec) -> tuple:
    from google.genai import types
    config = types.GenerateContentConfig(response_mime_type="application/json", response_schema=JUDGE_SCHEMA)
    # JUDGE_MODEL keeps the judge fixed when runs on different assistant models are compared
    model = (__import__("os").getenv("JUDGE_MODEL") or getattr(assistant, "_model_ok", None)
             or assistant.MODELS[0])  # default: the model the assistant ran on
    for _ in range(2):  # one retry, e.g. after a rate limit
        try:
            reply = assistant.client().models.generate_content(
                model=model, contents=JUDGE_PROMPT.format(**rec), config=config)
            verdict = json.loads(reply.text)
            return verdict["verdict"], str(verdict.get("reason", ""))
        except Exception as e:
            error = scrub(f"{type(e).__name__}: {e}")[:200]
            time.sleep(3)
    return "error", error

def scrub(text: str) -> str:
    """Keep API keys out of the outputs, even inside an error message."""
    for key in (os.environ.get("GEMINI_API_KEY"), os.environ.get("GOOGLE_API_KEY")):
        key = (key or "").split("#")[0].strip()
        text = text.replace(key, "***") if len(key) > 8 else text
    return text

def call_text(name, args, kwargs) -> str:
    return f"{name}(" + ", ".join([*map(str, args), *(f"{k}={v}" for k, v in kwargs.items())]) + ")"

# ---------------------------------------------------------------- one row
def evaluate(i: int, row: dict, use_judge: bool) -> dict:
    CALLS.clear()
    STEPS.clear()
    start = time.perf_counter()
    try:
        out, error = assistant.answer_query(row["query"]), ""
    except Exception as e:  # one failing query must not stop the evaluation
        out, error = {}, scrub(f"{type(e).__name__}: {e}")[:300]
    latency = round(time.perf_counter() - start, 2)
    answer, source = str(out.get("answer") or ""), str(out.get("source") or "none")
    pred, gold = source_set(source), source_set(row["source"])
    hit = len(pred & gold)
    p, r = hit / len(pred), hit / len(gold)
    facts = [] if row["type"] in ("trick", "ambiguous") else sorted(numbers(row["expected_answer"]))
    missing = [f for f in facts if f not in numbers(answer)]
    passed, note = behaviour(row["type"], source, answer)
    expected_tools = {c.split(": ", 1)[1] for c in gold if c.startswith("tool: ")}
    rec = {"id": i, "type": row["type"], "query": row["query"], "expected_answer": row["expected_answer"],
           "expected_source": row["source"], "answer": answer, "source": source,
           "confidence_or_reasoning": str(out.get("confidence_or_reasoning") or ""), "error": error,
           "latency_s": latency, "model_calls": len(STEPS) if COUNTING else None,
           "tool_calls": [call_text(*c) for c in CALLS],
           "unrequested_writes": sorted(({c[0] for c in CALLS} & WRITE_TOOLS) - expected_tools),
           "source_exact": pred == gold, "source_precision": round(p, 3), "source_recall": round(r, 3),
           "source_f1": round(2 * p * r / (p + r), 3) if hit else 0.0, "key_facts": facts, "missing_facts": missing,
           "key_fact_recall": round(1 - len(missing) / len(facts), 3) if facts else None,
           "behaviour_ok": passed, "behaviour_note": note, "judge": None, "judge_reason": ""}
    if use_judge:
        rec["judge"], rec["judge_reason"] = judge(rec)
    return rec

def problems(rec: dict) -> list:
    checks = [(rec["error"], f"error: {rec['error']}"),
              (not rec["source_exact"], f"source: expected `{rec['expected_source']}`, got `{rec['source']}`"),
              (rec["missing_facts"], "key facts missing from the answer: " + ", ".join(rec["missing_facts"])),
              (rec["behaviour_ok"] is False, f"behaviour: {rec['behaviour_note']}"),
              (rec["unrequested_writes"], "write action nobody asked for: " + ", ".join(rec["unrequested_writes"])),
              (rec["judge"] in ("partial", "incorrect"), f"judge: {rec['judge']} - {rec['judge_reason']}")]
    return [message for failed, message in checks if failed]

# ---------------------------------------------------------------- summary and report
def ratio(recs, key) -> str:
    flags = [r[key] for r in recs if r[key] is not None]
    return f"{sum(flags)}/{len(flags)}" if flags else "-"

def mean(recs, key):
    values = [r[key] for r in recs if r[key] is not None]
    return round(float(statistics.mean(values)), 3) if values else "-"

def summarise(recs: list) -> dict:
    verdicts = [r["judge"] for r in recs if r["judge"] in ("correct", "partial", "incorrect")]
    score = sum({"correct": 1, "partial": 0.5}.get(v, 0) for v in verdicts) / max(len(verdicts), 1)
    counts = "/".join(str(verdicts.count(v)) for v in ("correct", "partial", "incorrect"))
    return {"n": len(recs), "source_exact": ratio(recs, "source_exact"),
            "source_precision": mean(recs, "source_precision"), "source_recall": mean(recs, "source_recall"),
            "source_f1": mean(recs, "source_f1"), "key_fact_recall": mean(recs, "key_fact_recall"),
            "behaviour": ratio(recs, "behaviour_ok"), "judge": f"{score:.2f} ({counts})" if verdicts else "-",
            "errors": sum(bool(r["error"]) for r in recs),
            "unrequested_writes": sum(len(r["unrequested_writes"]) for r in recs),
            "latency_s": mean(recs, "latency_s"), "model_calls": mean(recs, "model_calls"),
            "rows_failing": sum(bool(problems(r)) for r in recs)}

COLUMNS = {"n": "n", "source_exact": "source exact", "source_precision": "src P", "source_recall": "src R",
           "source_f1": "src F1", "key_fact_recall": "key-fact recall", "behaviour": "trick/ambig. ok",
           "judge": "judge (C/P/I)", "errors": "errors", "unrequested_writes": "unrequested writes",
           "latency_s": "latency s", "model_calls": "model calls", "rows_failing": "rows failing"}
LEGEND = ("*source exact*: same set of source components as the gold. *src P/R/F1*: partial credit per component. "
          "*key-fact recall*: share of the gold answer's numbers found in the answer (doc/tool/mixed rows). "
          "*trick/ambig. ok*: source none, and 'not available' (trick) or a question / stated assumption (ambiguous). "
          "*judge*: LLM-as-judge score (correct 1, partial 0.5) and counts. *unrequested writes*: request_certificate"
          " / raise_ticket calls the gold source does not list. Latency and model calls are per-query means.")

def fmt(value) -> str:
    return f"{value:.2f}" if isinstance(value, float) else str(value)

def table(first: str, rows: list) -> list:
    """[(label, summary)] -> markdown table lines."""
    lines = [f"| {first} | " + " | ".join(COLUMNS.values()) + " |", "|---" * (len(COLUMNS) + 1) + "|"]
    return lines + [f"| {label} | " + " | ".join(fmt(s.get(k, "-")) for k in COLUMNS) + " |" for label, s in rows]

def cell(text, limit: int = 0) -> str:
    text = " ".join(str(text).split()).replace("|", "\\|")
    return text[:limit] + "..." if limit and len(text) > limit else text

def history_rows(history: list) -> list:
    return [(f"{h['label']} ({h['timestamp']}, {h.get('model', '?')})", h["summary"]) for h in history]

def write_report(meta: str, history: list, overall: dict, by_type: dict, recs: list) -> None:
    lines = ["# Evaluation report", "", meta, "", "## History (one line per run: baseline vs improved)", "",
             *table("run", history_rows(history)), "", "## This run: overall and per query type", "",
             *table("scope", [("overall", overall), *by_type.items()]), "", LEGEND, "", "## Per query", "",
             "| # | type | query | expected source | source | exact | F1 | key facts | behaviour | judge | tool calls "
             "| s | answer |", "|---" * 13 + "|"]
    for r in recs:
        facts = f"{len(r['key_facts']) - len(r['missing_facts'])}/{len(r['key_facts'])}" if r["key_facts"] else "-"
        lines.append(f"| {r['id']} | {r['type']} | {cell(r['query'], 70)} | {cell(r['expected_source'])} | "
                     f"{cell(r['source'])} | {'Y' if r['source_exact'] else 'N'} | {r['source_f1']:.2f} | {facts} | "
                     f"{({True: 'ok', False: 'FAIL'}).get(r['behaviour_ok'], '-')} | {r['judge'] or '-'} | "
                     f"{cell('; '.join(r['tool_calls'])) or '-'} | {r['latency_s']} | {cell(r['answer'], 160)} |")
    failing = [(r, problems(r)) for r in recs if problems(r)]
    lines += ["", f"## Failures ({len(failing)} of {len(recs)} rows)", ""] + ([] if failing else ["None."])
    for r, found in failing:
        lines += [f"- **#{r['id']} [{r['type']}]** {cell(r['query'])}", *[f"  - {cell(p)}" for p in found],
                  f"  - answer: {cell(r['answer'])}"]
    (HERE / "eval_report.md").write_text("\n".join(lines) + "\n", encoding="utf-8")

# ---------------------------------------------------------------- main
def main() -> None:
    ap = argparse.ArgumentParser(description="Offline evaluation of the assistant on the practice CSV.")
    ap.add_argument("--qna", help='gold CSV (default: qna.csv if present, else "qna - qna.csv")')
    ap.add_argument("--limit", type=int, help="evaluate only the first N rows")
    ap.add_argument("--label", default="run", help="name of this run in the history, e.g. baseline")
    ap.add_argument("--judge", action="store_true", help="add LLM-as-judge grading (one more Gemini call per row)")
    args = ap.parse_args()

    names = [args.qna] if args.qna else ["qna.csv", "qna - qna.csv"]
    path = next((p for n in names for p in (Path(n), HERE / n) if p.exists()), None)
    if path is None:
        sys.exit(f"CSV not found: {names}")
    with open(path, encoding="utf-8-sig", newline="") as f:
        raw = [{(k or "").strip().lower(): (v or "").strip() for k, v in row.items()} for row in csv.DictReader(f)]
    rows = [{"query": r["query"], "expected_answer": r.get("expected_answer", ""), "source": r.get("source") or "none",
             "type": (r.get("type") or "unknown").lower()} for r in raw if r.get("query")][:args.limit]
    print(f"Evaluating {len(rows)} queries from {path.name} (label '{args.label}', judge {'on' if args.judge else 'off'})")

    start, recs = time.perf_counter(), []
    for i, row in enumerate(rows, 1):
        recs.append(evaluate(i, row, args.judge))
        print(f"[{i}/{len(rows)}] {row['type']}, {recs[-1]['latency_s']}s, {cell(row['query'], 60)} -> "
              + ("; ".join(problems(recs[-1])) or "all checks passed"), flush=True)

    kinds = ["doc", "tool", "mixed", "trick", "ambiguous"]
    kinds += sorted({r["type"] for r in recs} - set(kinds))
    by_type = {k: summarise([r for r in recs if r["type"] == k]) for k in kinds if any(r["type"] == k for r in recs)}
    overall = summarise(recs)
    stamp = time.strftime("%Y-%m-%d %H:%M:%S")
    model = getattr(assistant, "_model_ok", None) or assistant.MODELS[0]
    meta = (f"Run **{args.label}** at {stamp}: {len(recs)} queries from `{path.name}`, model `{model}`, "
            f"judge {'on' if args.judge else 'off'}, {time.perf_counter() - start:.0f} s in total.")

    (HERE / "eval_results.json").write_text(json.dumps(
        {"label": args.label, "timestamp": stamp, "model": model, "qna": path.name, "summary": overall,
         "by_type": by_type, "rows": recs}, indent=2, ensure_ascii=False), encoding="utf-8")
    history_path = HERE / "eval_history.json"
    try:
        history = json.loads(history_path.read_text(encoding="utf-8")) if history_path.exists() else []
    except ValueError:
        history = []
    history.append({"label": args.label, "timestamp": stamp, "model": model, "summary": overall, "by_type": by_type})
    history_path.write_text(json.dumps(history, indent=2, ensure_ascii=False), encoding="utf-8")
    write_report(meta, history, overall, by_type, recs)

    print("\n" + meta.replace("**", "").replace("`", ""))
    print("\n".join(table("scope", [("overall", overall), *by_type.items()])))
    if len(history) > 1:
        print("\nHistory:\n" + "\n".join(table("run", history_rows(history))))
    print(f"\nRows failing at least one check: {overall['rows_failing']} (details in eval_report.md)")
    print("Wrote eval_results.json and eval_report.md; appended this run to eval_history.json")

if __name__ == "__main__":
    main()
