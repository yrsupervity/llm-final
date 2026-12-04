"""CLI. Everything the UI does, plus the exam-day accelerators.

  ── understand + set up (first 10 minutes) ─────────────────────────────────────────
  python main.py inspect ../data/<file-or-folder>          # columns, types, nulls, samples, docs
  python main.py new --mode rag     --data ../data/docs     [--questions ../data/q.csv] [--name exam]
  python main.py new --mode agent   --data ../data/tables   [--questions ../data/q.csv]
  python main.py new --mode extract --data ../data/rows.csv
  python main.py testset --n 15                            # Gemini drafts eval/<name>_testset.csv

  ── run ──────────────────────────────────────────────────────────────────────────────
  python main.py serve                                     # API on http://localhost:8000
  python main.py ask "your question"
  python main.py index                                     # (re)build the RAG index
  python main.py batch [--limit 5]                         # writes the submission file to outputs/
  python main.py eval  [--label baseline] [--limit 10]
  python main.py usage                                     # Gemini spend vs. BUDGET_USD cap

  add --problem problems/<file>.yaml to any command to use a different problem file
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))

from app import config, problem  # noqa: E402


def main() -> None:
    ap = argparse.ArgumentParser(description="LLM exam app", formatter_class=argparse.RawDescriptionHelpFormatter,
                                 epilog=__doc__)
    ap.add_argument("command", choices=["inspect", "new", "testset", "serve", "ask", "index", "batch", "eval",
                                        "usage"])
    ap.add_argument("text", nargs="?", default="")
    ap.add_argument("--problem", default=None)
    ap.add_argument("--mode", choices=["rag", "agent", "extract"])
    ap.add_argument("--data", help="dataset file or folder (for new / inspect)")
    ap.add_argument("--questions", help="optional batch-questions file (rag / agent)")
    ap.add_argument("--name", default="exam")
    ap.add_argument("--title", default="")
    ap.add_argument("--force", action="store_true")
    ap.add_argument("--n", type=int, default=15)
    ap.add_argument("--limit", type=int, default=None)
    ap.add_argument("--label", default="baseline")
    ap.add_argument("--port", type=int, default=8000)
    a = ap.parse_args()

    # ---- commands that don't need a configured problem
    if a.command == "usage":
        from app import budget
        s = budget.status()
        print(f"Gemini spend: ${s['spent_usd']:.4f} of ${s['cap_usd']:.2f} cap "
              f"(${s['remaining_usd']:.2f} left) · {s['calls']} calls since {s['since']}")
        for m, v in s["by_model"].items():
            print(f"  {m:32s} {v['calls']:6d} calls  ${v['usd']:.4f}")
        return
    if a.command == "inspect":
        from app import scaffold
        print(scaffold.inspect(a.data or a.text or str(config.ROOT / "data")))
        return
    if a.command == "new":
        from app import scaffold
        if not (a.mode and a.data):
            ap.error("new needs --mode and --data")
        out = scaffold.new(a.mode, a.data, a.name, a.title, a.questions, a.force)
        print(f"✔ created {out.relative_to(config.ROOT)} and set PROBLEM_FILE in .env")
        print("  next: open it, fix the TODO lines (output fields!), then `python main.py testset`")
        return

    if a.problem:
        problem.load(config.ROOT / a.problem)
    p = problem.get()
    if not problem.is_configured() and a.command != "serve":
        sys.exit("No problem file yet. Run: python main.py new --mode <rag|agent|extract> --data <path>")
    print(f"▶ {p.title}  [mode={p.mode}, provider={config.LLM_PROVIDER}]")

    from app import evaluate, pipeline, rag, scaffold  # noqa: E402

    if a.command == "serve":
        import uvicorn
        uvicorn.run("app.server:app", host="0.0.0.0", port=a.port, reload=False)
    elif a.command == "testset":
        path, n = scaffold.draft_testset(a.n)
        print(f"✔ drafted {n} test cases -> {path.relative_to(config.ROOT)}")
        print("  ⚠ open it and CHECK every expected answer before running eval")
    elif a.command == "ask":
        print(json.dumps(pipeline.ask(a.text or (p.sample_questions or ["Hello"])[0]), indent=2, default=str))
    elif a.command == "index":
        rag.get_index(force=True)
        print(json.dumps(rag.index_stats(), indent=2))
    elif a.command == "batch":
        res = pipeline.run_batch(a.limit)
        print(f"✔ wrote {res['rows']} rows -> {res['path']} ({res['errors']} errors, {res['seconds']}s)")
    elif a.command == "eval":
        res = evaluate.run(a.label, a.limit)
        print(json.dumps(res["summary"], indent=2))
        print(f"✔ report -> {evaluate.REPORT}")


if __name__ == "__main__":
    main()
