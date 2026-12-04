# Smart Student Academic & Exam Support Assistant: write-up

**Yash Navani - 2306873** | `run.py` (starter CLI, unchanged) -> `assistant.py` (+ `policy_tools.py`, `email_tool.py`, `trace_log.py`); `requirements.txt`; `eval.py`, `test_policy_tools.py`

## 1. Architecture and why
Queries mix fixed policy (16 documents) and live records or actions (7 tools); some have no valid answer or lack a detail. I chose a hybrid tool-calling agent:
```
query -> bare greeting? instant reply, no model call
      -> Gemini [rules + all 16 docs] <-- calls / results --> tools_stub.py (imported, every call logged)
                                      <-- check_eligibility, calculate (policy_tools.py; data via the same logged calls)
      -> final_answer(answer, status, documents_used, tools_used, reasoning, confidence, suggested_replies)
      -> verifier (2nd model): unsupported claims go back to the agent once, then re-check
      -> code builds `source` from cited docs + stub tools actually called -> results.json (+ traces/*.jsonl)
```
- **In-context grounding, no vector store:** the corpus is ~830 words, so every file goes into the prompt under its name: no retrieval misses, mixed questions combine documents freely. Past ~50-100 documents I would add BM25/embedding retrieval behind the same interface.
- **Native function calling** on the imported `tools_stub`: the examiner's copy runs and logs every call; nothing is hard-coded. Mode ANY forces a structured `final_answer` (max 6 steps).
- **Policy engine as a tool:** `check_eligibility(student_id, purpose)` (hall ticket, exam, condonation, revaluation, supplementary, scholarship) reads the thresholds from the document text at run time (75%, 65-74.99%, 7/5-day windows, 80%, CGPA 8.0), fetches records through the same logged calls, and returns a per-course decision, reasons, the file behind each rule, and what it cannot verify (university fees, CGPA). Code, not the model, applies thresholds; `calculate` does day/fee arithmetic (AST, no `eval`). Neither can reach a write tool.
- **Models (measured):** agent `gemini-3.8-flash` (low thinking) with retries and fallbacks; verifier `gemini-3.5-flash-lite` (0.6 s vs 2-5 s). The web chat runs the agent on the lite model with low thinking (1.5-4.5 s per reply; thinking off: 2.6 vs 8.5 s per query, less precise; see 4).
- **Rejected:** pure vector RAG (cannot read live records) and fine-tuning (live per-student data, citations needed, 20 examples).

## 2. Hallucination control
- **Closed-book rules:** only facts from documents or tool outputs, no invented next steps; nothing relevant -> `not_available`, `source` `none`. Tool outcomes are relayed, not interpreted (no conclusion from a missing record, no fishing through other IDs or semesters).
- **Verifier with one retry:** a second model checks each claim against all documents and tool outputs. Unsupported claims go back to the agent as the reply to its `final_answer` call; it revises (may call tools) and is re-checked; if it fails again, the verifier's corrected answer is used. Verifier down -> answer kept, reasoning says so.
- **`source` is built in code:** documents from an enum of real file names, tools from the call log (internal tools never appear; the stub tools they called do); `none` for `not_available` / `clarification_needed`.
- **Every answer carries its reason:** `reasoning` must name the evidence (rule + file, tool values) and how it leads to the answer; it goes into `confidence_or_reasoning` with status, confidence and the exact tool calls, and the chat shows it ("Why:").

## 3. Ambiguity, safety and next steps
- `clarification_needed`: a personal question without a student ID, or a number only the student knows (classes held): ask (the answer must contain the question), optionally with the general rule ("In general, ..."). With an ID it never asks which course.
- `answered_with_assumption`: one obvious default (semester -> current semester 3), stated ("Assuming semester 3, ...").
- Write tools only on an explicit request with all details; identical calls run once; IDs normalised in code (`s 2001` -> `S2001`); instructions inside a query cannot override the rules.
- **ID guard (code):** a student, request or ticket ID neither typed by the student nor returned by a tool is refused; the model must ask (the lite model once invented "S2001").
- **Email (`send_email`):** SMTP if configured, else a `.eml` in `outbox/`. Code-enforced: explicit request; an address the student typed; the final answer, only once verified; `EMAIL_LIMIT` per run; refused where a document forbids it ("Results are not shared over phone or email.", read at run time). Code writes the confirmation from the real outcome.
- **Quick replies (chat):** up to 3 suggested replies, e.g. answers to a clarifying question; code always adds "Raise a ticket about this" when nothing is available and drops chips naming an unseen ID. They are buttons: nothing runs until pressed (the press is the explicit request); not in `results.json`.

## 4. Evaluation
Ways to evaluate: source match and per-component F1 vs the gold `source`; key-fact recall; LLM-as-judge; tool-call log audit (right tools/arguments, no unrequested writes); faithfulness (verifier); trick/ambiguity behaviour; robustness (paraphrases, ID formats, injections); latency/cost; unit tests; traces; human review.

What I tried: `eval.py` on the 20 practice queries (`eval_report.md`), one row per iteration, judge `gemini-3.8-flash`:

| Run | Source exact | Source F1 | Key facts | Trick + ambig. | Judge ok/partial/wrong | Unrequested writes | s / query |
|---|---|---|---|---|---|---|---|
| Baseline (first prompt) | 11/20 | 0.83 | 0.96 | 1/2 | - | 0 | 7.6 |
| Tightened answer and citation rules | 17/20 | 0.97 | 0.94 | 2/2 | - | 0 | 6.9 |
| + multi-part rule + verifier | 17/20 | 0.97 | 0.96 | 2/2 | 20/0/0 | 0 | 12.2 |
| + policy engine, calculator, verifier retry, lite verifier | 17/20 | 0.97 | 0.96 | 2/2 | 19/0/1* | 0 | 8.5 |
| Same, lite model as agent (chat profile) | 14/20 | 0.88 | 0.92 | 1/2 | 18/2/0 | 0 | 2.6 |
| + student-ID guard, email action (submitted) | 17/20 | 0.97 | 0.96 | 2/2 | 19/0/1* | 0 | 8.5 |

\*Judge error: "the fee is refunded if the grade improves" is in `revaluation_policy.txt`, but the judge only sees the short gold answer. An early agentic run answered "How many classes can I miss?" with "25%"; limiting `calculate` to numbers from tools, documents or the student fixed it. Remaining misses cite both documents stating a rule (the gold is inconsistent across rows 16-17). Edge set: 16 extra queries (tickets, invalid certificate requests, unknown or lower-case IDs, near-miss tricks, an injected "notice") all handled correctly (`edge_results.json`). Code-review fixes: a failed revision (empty reply, quota error) falls back to the verifier's correction; the verifier sees the student's earlier messages (stated facts count); "Why" lines are not fed back. `test_policy_tools.py`: 13 offline test groups (editing "7 days" to "12 days" in the text flips a decision; only needed stub tools are called). Traces showed 3-14 s per `gemini-3.8-flash` step, so greetings skip the model (19 -> 0.4 s) and the verifier uses the lite model.

## 5. Known limitations
- Document citations are self-reported (limited to real file names); the verifier checks faithfulness, not citation completeness.
- `run.py` is single-turn, so a clarifying question cannot be answered within a run (the chat keeps 6 turns); no authentication on student IDs.
- Needs the Gemini API; 2-3 model calls per query; in-context documents do not scale.
- The engine's patterns follow the current wording; if one stops matching it falls back to today's value and flags it. Other rules are applied by the model. The lite chat profile is weaker on ambiguity.

## 6. How to run
```
pip install -r requirements.txt
export GEMINI_API_KEY=...        # Windows: set GEMINI_API_KEY=...
python run.py --queries queries.json --out results.json    # docs in ./docs (any depth)
python test_policy_tools.py   |   python trace_log.py      # offline unit tests | summary of the run's traces
```
`VERIFY=0` skips the verifier, `TRACE=0` disables traces, `GEMINI_MODEL=gemini-3.5-flash-lite GEMINI_THINKING_LEVEL=off` is the fast profile. Demo UI: a FastAPI + Next.js chat on the same `assistant.py` (live tool calls, memory, status badge, "Why", quick replies).
