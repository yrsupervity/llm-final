# Smart Student Academic & Exam Support Assistant: write-up

**Yash Navani - 2306873** | `run.py` (starter CLI, unchanged) -> `assistant.py`; `requirements.txt`; `eval.py`

## 1. Architecture and why
Queries mix fixed policy (16 documents) and live student records or actions (7 tools); some have no valid answer or lack a detail. I chose a hybrid agent:
```
query -> Gemini [rules + all 16 docs] <-- function calls / results --> tools_stub.py (imported, logged)
      -> final_answer(answer, status, documents_used, tools_used, reasoning, confidence)
      -> verifier: 2nd Gemini call checks every claim against the docs + tool outputs
      -> code builds `source` from cited docs + tools actually called -> results.json
```
- **In-context grounding instead of a vector store:** the corpus is ~830 words (~1.3k tokens), so every file goes into the system prompt under its name. No retrieval misses, and mixed questions combine documents freely. Past ~50-100 documents I would add BM25 or embedding retrieval behind the same interface.
- **Native function calling** on the imported `tools_stub`, so the examiner's copy runs and logs every call; nothing is hard-coded.
- **Structured end:** function-calling mode ANY forces a `final_answer` call (at most 6 steps).
- **Model:** `gemini-3.8-flash` (low thinking), with retries and fallbacks (`gemini-3.5-flash-lite`, `gemini-2.5-flash`).
- **Rejected:** pure vector RAG (cannot read live records; only adds misses on a tiny corpus) and fine-tuning (live per-student data, citations needed, 20 examples, 2.5 h).

## 2. Hallucination control
- **Closed-book rules:** only facts from the documents or tool outputs, no invented next steps. If nothing contains the answer (even when a related document exists): `not_available`, `source` `none`.
- **Tool outcomes are relayed, not interpreted:** "not found" or a rejected request is reported as is; no conclusion from a missing record, no fishing through other IDs or semesters.
- **Verifier:** a second Gemini call checks each claim against all documents and the tool outputs (simple arithmetic counts as supported) and removes unsupported claims; if it fails, the answer is kept and the reasoning says so.
- **`source` is built in code, never written by the model:** documents from an enum of the real file names; tools must have been called and be used by the answer; `none` for `not_available` and `clarification_needed`. Calls and arguments are listed in `confidence_or_reasoning`.

## 3. Ambiguity and safety
- `clarification_needed`: a personal question without a student ID, or a detail the tools cannot supply (which certificate? how many classes were held?): ask, optionally adding the general rule ("In general, ..."); `source` `none`. With an ID it never asks which course, because the tools return every course.
- `answered_with_assumption`: one obvious default (semester -> current semester 3): answer and say "Assuming semester 3, ...".
- `request_certificate` / `raise_ticket` only on an explicit request with all details; identical calls run once per query; IDs normalised in code (`s 2001` -> `S2001`); instructions inside a query cannot override the rules.

## 4. Evaluation
Ways to evaluate: source/routing accuracy against the gold `source`; per-component source F1; key-fact recall (gold numbers in the answer); LLM-as-judge correctness; tool-call log audit (right tools and arguments, no unrequested writes); faithfulness; trick/ambiguity behaviour; robustness to paraphrases and ID formats; latency and cost; human review.

What I tried: `eval.py` on the 20 practice queries (`eval_report.md`), one row per iteration:

| Run | Source exact | Source F1 | Key facts | Trick + ambiguous | LLM judge | Unrequested writes | s / query |
|---|---|---|---|---|---|---|---|
| Baseline (first prompt) | 11/20 | 0.83 | 0.96 | 1/2 | - | 0 | 7.6 |
| Tightened answer and citation rules | 17/20 | 0.97 | 0.94 | 2/2 | - | 0 | 6.9 |
| + multi-part rule + verifier | 17/20 | 0.97 | 0.96 | 2/2 | 20/20 correct | 0 | 12.2 |

The baseline appended related rules (extra sources) and once answered an ambiguous question as if it were complete. Fixes: answer only what is asked and cite only the files the facts come from; never answer an underspecified question as if complete; `tools_used`; then cover every part of multi-part questions and verify claims. Edge set: 16 extra queries (`edge_queries.json`: tickets, transcript and invalid certificate requests, unknown or lower-case IDs, near-miss trick questions, an injection attempt): 12/16 were right on the first version, all 16 on the final one (`edge_results.json`). Remaining misses: 3 rows cite both documents that state a rule (the gold itself is inconsistent: row 16 cites only the hall-ticket document, row 17 only the attendance policy), and one answer omits a loan limit the question did not ask about. The verifier costs ~5 s per query. The judge is the same model family, so I also read every answer myself.

## 5. Known limitations
- Document citations are self-reported (limited to real file names); the verifier checks faithfulness, not citation completeness.
- `run.py` is single-turn, so a clarifying question cannot be answered within a run (the web chat keeps the last 6 turns); no authentication on student IDs.
- Needs the Gemini API and a key with access to a listed model; 2-3 model calls per query (agent steps + verifier); in-context documents do not scale.
- Non-deterministic wording; policy thresholds are applied by the model, not by code.

## 6. How to run
```
pip install -r requirements.txt
export GEMINI_API_KEY=...        # Windows: set GEMINI_API_KEY=...
python run.py --queries queries.json --out results.json    # docs in ./docs (any depth); VERIFY=0 skips the verifier
```
Demo UI: the same `assistant.py` powers a FastAPI + Next.js chat that streams each tool call live, remembers the conversation and shows a status badge per answer.
