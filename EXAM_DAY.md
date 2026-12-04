# Exam-day playbook (2 hours)

## Before the exam (the night before)
- [ ] `backend/.venv` created and `pip install -r requirements.txt` done
- [ ] `frontend/node_modules` installed (`npm install`) and `npm run build` passes
- [ ] `.env` has a working `GEMINI_API_KEY`
- [ ] Did at least one full mock run on a practice dataset (inspect → new → testset → eval → batch)
- [ ] A second API key ready in case of rate limits
- [ ] Laptop charged; this folder copied to a pen drive as a backup
- [ ] If the lab may be offline: `LLM_PROVIDER=mock` + `EMBED_PROVIDER=tfidf` still run the UI (but real answers need Gemini)

## Timeline

| Time | Do this (commands run from `backend/`) |
|---|---|
| **0–5** | Read the problem, the dataset and the required output format. Copy the data into `data/`. |
| **5–10** | `python main.py inspect ../data/<path>`: columns, types, nulls, label-like columns, document sizes and a suggested mode. |
| **10–15** | `python main.py new --mode <mode> --data ../data/<path> [--questions ../data/q.csv] --title "<title>"`: writes `problems/exam.yaml` with the paths, id/text columns and label fields filled in, and sets it as active in `.env`. |
| **15–25** | Open `problems/exam.yaml` and fix every `TODO`: problem statement, system prompt, **output fields exactly as required**, sample questions. |
| **25–55** | `python main.py serve` + `npm run dev`. Try questions in the Workspace. Improve the prompt, chunking, tools and few-shot examples until answers look right. |
| **55–70** | `python main.py testset --n 15` drafts the test set. **Open it and correct the gold answers.** Evaluation page → run `baseline`. |
| **70–90** | Change ONE thing, re-run with a new label (e.g. `chunk-400`, `few-shot`). Repeat once or twice. The before/after chart is your evaluation story. |
| **90–105** | Data page → Run batch (try `limit 3` first) → check `outputs/submission.*` against the required format (column names, order, ids). |
| **105–120** | Fill in README.md from `outputs/eval_report.md`, add 2–3 screenshots, zip WITHOUT `node_modules`, `.venv`, `.next`, `.cache`. Submit on GC. |

## Choosing the mode

| The problem says… | Mode | Edit |
|---|---|---|
| "answer questions from these documents / policies / papers / FAQs" | `rag` | `docs_dir`, `chunk_size`, `top_k` |
| "analyse / report on this CSV/Excel", "how many", "top 5", "trend" | `agent` | `tables`, `tools` |
| "classify / tag / extract fields / summarise each row into JSON" | `extract` | `output.fields` (+ `enum`), `few_shot` |
| documents **and** tables | `new --mode agent --data ../data/tables`, then add `docs_dir:` and `search_docs` to `tools:` | both |

## Output format cheat-sheet (`problem.yaml → output`)
```yaml
output:
  path: outputs/submission.csv      # name the examiner asked for
  format: csv                       # csv | json | jsonl
  fields:
    - {name: id}                    # must equal data.id_column
    - {name: label, enum: [a, b, c], description: "…"}
    - {name: score, type: integer, description: "1-5"}
    - {name: keywords, type: list}
```

## Test-set formats
- **rag:** `question, expected_answer, expected_source` (source = part of the file name)
- **agent:** `question, expected_answer, expected_tool` (compute gold numbers with pandas!)
- **extract:** `id, text, <field1>, <field2>…` (gold labels under the same field names)

## Quick improvements to try (one at a time)
- RAG: `chunk_size` 400 / 800 / 1200 · `top_k` 3 → 6 · tighten the "only from context" rule
- Agent: better tool descriptions · add the schema to the system prompt · `max_steps` up
- Extract: add 2–3 few-shot examples of the confusing classes · sharper enum descriptions
- Any: `GEMINI_THINKING_LEVEL=high` (slower, smarter) · switch model in `.env`

## If something breaks
| Problem | Fix |
|---|---|
| 429 / quota | wait 30 s, use the 2nd key, run eval with `limit`, set `GEMINI_MODEL=gemini-2.5-flash` |
| model not found | the fallback model kicks in automatically; or change `GEMINI_MODEL` |
| frontend broken | the CLI does everything: `python main.py batch` and `python main.py eval` |
| embeddings fail | `EMBED_PROVIDER=tfidf` |
| index looks stale | delete `.cache/` or `python main.py index` |
| Excel input | already supported (`.xlsx`) via openpyxl |
