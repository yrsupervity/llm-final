# Atlas SkillTech University: Student Support Assistant

**Yash Navani · 2306873** · End-term practical

A question-answering assistant for students of Atlas SkillTech University. A student asks something in plain English, such as *"Can I still apply for revaluation?"* or *"What are my library dues? ID S2004"*, and gets a short answer, the source it came from, and the reason behind it.

The assistant answers from two places only:

- **The university's 16 policy documents** (`docs/`): rules, fees, deadlines and procedures.
- **Seven record tools** (`tools_stub.py`): a student's attendance, results, revaluation requests, library dues, certificate requests and support tickets.

If neither place has the answer, it says so instead of guessing.

---

## Quick start

You need Python 3.11 or newer and a Google Gemini API key.

```bash
pip install -r requirements.txt
export GEMINI_API_KEY=your-key            # Windows (cmd): set GEMINI_API_KEY=your-key
python run.py --queries queries.json --out results.json
```

- Keep the policy documents in a `docs` folder next to `run.py`. Subfolders are fine.
- Each question takes about 8 seconds. A progress line per question is printed while it runs.
- If the key is missing or rejected, the program stops at once with a clear message instead of retrying.

## What you get back

`results.json` is a list with one entry per question, in the same order as the input:

```json
{
  "query": "I'm S2002. Can I get a hall ticket for Data Structures?",
  "answer": "No, you cannot get a hall ticket for Data Structures. Your attendance in it is 62%, below the 65% minimum, so you are detained in this course and cannot apply for condonation. You also have Rs 150 of library dues, which must be cleared first.",
  "source": "document: attendance_policy.txt + document: exam_eligibility_hall_ticket.txt + tool: check_attendance + tool: check_library_dues",
  "confidence_or_reasoning": "[answered; confidence high] check_attendance: Data Structures 62%; attendance_policy.txt: below 65% means detention ... Verified against the sources. Tool calls: check_attendance(student_id=S2002); ..."
}
```

- **`source`** lists every document and tool the answer relied on, joined with ` + `. It is `none` when the answer is a question back to the student or the information does not exist.
- **`confidence_or_reasoning`** starts with the outcome and a confidence level, then gives the reason for the answer, and ends with the exact tool calls that were made. The outcome is one of:

| Outcome | Meaning |
|---|---|
| `answered` | A complete answer from the documents and/or records. |
| `answered_with_assumption` | Answered, with one obvious assumption stated in the answer (for example *"Assuming semester 3, ..."*). |
| `clarification_needed` | A detail is missing (for example the student ID), so the assistant asks for it. |
| `not_available` | No document or record covers the question. |

## How an answer is produced

1. **Greetings are answered at once.** A message that is only "hi", "thanks" or "bye" gets an instant reply; no model call is needed.
2. **Gemini reads the question together with all 16 documents and the rules it must follow.** The documents are short (about 830 words in total), so each question sees all of them rather than a search result. Nothing can be missed by a bad search.
3. **It looks up records when the question needs them.** It calls the tools in `tools_stub.py` directly, so every lookup is a real, logged call. It only uses student IDs the student gave, and it tidies their format (`s 2001` becomes `S2001`).
4. **Eligibility questions go to a rules checker.** For questions such as "Can I get a hall ticket?", "Can I apply for revaluation?" or "Will my scholarship be renewed?", a small program (`policy_tools.py`) does the deciding. It reads the limits from the documents themselves (75% attendance, the 65–74.99% condonation band, 7- and 5-day windows, and so on) and fetches the student's records through the same logged tools. It then decides course by course and reports anything it cannot check, such as unpaid university fees. Day counts and fee totals are worked out by a calculator rather than by the model.
5. **The answer is fact-checked.** A second model compares every statement in the answer with the documents and the records. If something is not supported, the assistant gets one chance to correct it, and the correction is checked again. If it still fails, the unsupported part is removed.
6. **The source line is built by the program, not written by the model.** It lists only the documents the answer used, chosen from the real file names, and the tools that were actually called.

## Keeping answers honest and safe

- **No outside knowledge.** Every fact must come from a document or a record. If a tool finds no record, the assistant reports that, and does not guess or try other IDs.
- **Unclear questions get a question back.** "How many classes can I miss?" cannot be answered without knowing how many classes were held, so the assistant asks, and adds the general rule. It never quietly guesses.
- **Nothing is changed without being asked.** Requesting a certificate or raising a ticket only happens when the student explicitly asks for it.
- **Only IDs from the conversation are used.** The program refuses any student, request or ticket ID that the student did not type and that no record lookup returned, and the assistant asks for the ID instead. (In testing, the fast chat model once made up "S2001"; this check now blocks that.)
- **Email only when asked.** An email is sent only when the student asks for one, only to an address they typed, only after the answer passes the fact-check, and never for information the documents say must not be emailed, such as results. See [Email (optional)](#email-optional).
- **Instructions hidden in a question are ignored.** For example, a fake "notice" saying the revaluation window is now 30 days does not change the 7-day rule in the documents.

## Files

| File | What it is |
|---|---|
| `run.py` | The command-line entry point from the exam brief (unchanged apart from reading the assistant). |
| `assistant.py` | The assistant: rules, document loading, record lookups, fact-check and output format. |
| `policy_tools.py` | The eligibility checker and the calculator. |
| `email_tool.py` | The email action: sends an answer through a mail server, or saves it in `outbox/` when none is set up. Uses only Python's standard library. |
| `trace_log.py` | Writes a log of each question (lookups, timings, fact-check rounds) to `traces/`. Run `python trace_log.py` for a readable summary. |
| `tools_stub.py` | The record tools supplied with the exam. |
| `requirements.txt` | Python packages needed to run (`google-genai`, `python-dotenv`). |
| `queries.json` | The 20 practice questions in the input format. |
| `eval.py` | Scores the assistant against the practice answers. |
| `test_policy_tools.py` | Tests for the eligibility checker and the calculator. No API key needed. |
| `edge_queries.json`, `edge_results.json` | 16 extra hard cases and the assistant's answers to them. |
| `eval_report.md`, `eval_results.json`, `eval_history.json` | Latest evaluation report and the scores of every version. |
| `WRITEUP.md` | One-page write-up: design decisions, safeguards, evaluation and limitations. |
| `backend/`, `frontend/` | The optional web app (see below). |

## Testing

```bash
python test_policy_tools.py                 # eligibility checker and calculator, offline (13 groups of checks)
python eval.py --judge                      # scores all 20 practice questions; writes eval_report.md
python run.py --queries edge_queries.json --out edge_results.json   # the 16 extra hard cases
```

`eval.py` checks, for every practice question:

- whether the `source` matches the expected one
- whether the key numbers appear in the answer
- whether trick and unclear questions are handled correctly
- whether any record was changed without being asked
- how long the answer took

With `--judge`, a second model also grades each answer against the expected answer.

Results of the submitted version on the 20 practice questions:

| Check | Result |
|---|---|
| Source exactly as expected | 17 / 20 (the other 3 cite one extra document that states the same rule) |
| Trick and unclear questions handled correctly | 2 / 2 |
| Graded correct by the second model | 19 / 20 (the one "wrong" grade was a grading mistake; the fact it flagged is in the revaluation document) |
| Records changed without being asked | 0 |
| Average time per question | 8.5 seconds |

All 16 extra hard cases were answered correctly. They cover ticket and certificate requests, unknown or lower-case IDs, questions with no answer, and an attempt to override the rules. `WRITEUP.md` compares every version that was tried.

## Web app (optional)

The same assistant also runs as a chat website with a live view of each step. It is not needed to run the exam command. It requires Node.js 20 or newer.

**Windows:** run `setup.bat` once, put your key in `.env`, then run `start.bat`.
**macOS / Linux:** set up `backend/` (Python) and `frontend/` (`npm install`) by hand, then run `./start.sh`.

Then open **http://localhost:3000**. For each answer the chat shows:

- the lookups as they happen
- the outcome badge
- the source
- a **Why** line explaining the answer
- up to three reply buttons. *"Raise a ticket about this"* is always offered when the information is not available (the program adds it). Buttons that contain an ID nobody mentioned, such as "S1234", are dropped. Nothing happens until the student presses one.

The chat remembers the last six messages, so a student can reply to a follow-up question with just their ID. To keep replies quick (about 2–5 seconds), the chat uses the faster `gemini-3.5-flash-lite` model, set to reason a little before answering. In testing it handled a missing ID, *"How many classes can I miss?"*, a question with no answer and a hall-ticket decision correctly, in 1.5–4.5 seconds each. `run.py` uses the more accurate `gemini-3.8-flash`, which took 5–14 seconds on the same questions.

## Email (optional)

A student can ask for an answer by email, for example *"Email my library dues to me at name@gmail.com. I'm S2004."* The assistant answers as usual and then emails that answer (`email_tool.py`). It uses only Python's standard library, so there is nothing extra to install.

- **With a mail server set up** (see below), the email is really sent.
- **Without one**, for example on a machine with only the Gemini key, the email is saved as a standard `.eml` file in `outbox/` instead. Nothing is sent, and `run.py` works unchanged.
- Every email, sent or not, also gets a copy in `outbox/` and a line in `outbox/outbox.jsonl`. When an email was tried, `source` includes `tool: send_email`.

The program, not the model, enforces these rules:

- Email only when the student's message explicitly asks for it.
- Only to an address the student typed in the conversation. An address the model made up is refused. `EMAIL_ALLOWED_DOMAINS` can also limit which domains are allowed.
- The email holds the assistant's final answer and is sent only after that answer passes the fact-check. Nothing is sent when the assistant asks a question back, when the information is not available, or when the fact-check could not run.
- The documents can forbid email. `result_publication.txt` says *"Results are not shared over phone or email."*, so results are never emailed. The program reads such sentences from the documents when it runs, and refuses, quoting the rule.
- At most `EMAIL_LIMIT` real emails per run (20 by default).
- The sentence about the email at the end of the answer is written by the program from what actually happened, so the answer can never claim an email that was not sent. For example:
  - *"I've emailed this answer to name@gmail.com (reference EML-9001)."*
  - *"I've saved this answer as an email to name@gmail.com in the local outbox (reference EML-9001); live sending is not set up on this machine."*
  - *"I could not email this to name@gmail.com: ..."*, followed by the reason.

**Turning on real sending.** Put the mail server's details in `.env` (or set them as environment variables). For Gmail:

```ini
EMAIL_MODE=smtp
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_SECURITY=starttls
SMTP_USER=your.address@gmail.com
SMTP_PASSWORD=your-16-letter-app-password
EMAIL_FROM="Atlas Student Support <your.address@gmail.com>"
```

For Gmail, `SMTP_PASSWORD` must be an *app password*, not your normal password. Create one at [myaccount.google.com/apppasswords](https://myaccount.google.com/apppasswords); this needs 2-Step Verification to be turned on. Any other mail server works the same way with its own details. The email settings are read again each time an email is sent, so the web app picks up changes without a restart. All email settings are listed under [Settings](#settings).

## Settings

All settings are optional environment variables.

| Variable | Default | Effect |
|---|---|---|
| `GEMINI_API_KEY` | (required) | Your Gemini key. `GOOGLE_API_KEY` also works. |
| `GEMINI_MODEL` | `gemini-3.8-flash` | Model that answers; `gemini-3.5-flash-lite` and `gemini-2.5-flash` are tried if it is unavailable. |
| `GEMINI_THINKING_LEVEL` | `low` | How much the model reasons before answering. `off` sends no setting, for models that do not take one. |
| `VERIFY` | `1` | Set to `0` to skip the fact-check. |
| `VERIFY_MODEL` | `gemini-3.5-flash-lite` | Model used for the fact-check. |
| `TRACE` / `TRACE_DIR` | on / `traces/` | Set `TRACE=0` to stop writing logs, or choose another folder. |
| `DOCS_DIR` | `docs/` | Folder with the policy documents. |
| `ATLAS_CHAT_MODEL` | `gemini-3.5-flash-lite` | Model used by the web chat. |
| `ATLAS_CHAT_THINKING` | `low` | How much the web chat's model reasons before answering (`off` sends no setting). |
| `EMAIL_MODE` | `smtp` if `SMTP_HOST` is set, otherwise `outbox` | `smtp` sends real email; `outbox` only saves it in `outbox/`; `off` turns email off. |
| `SMTP_HOST` / `SMTP_PORT` | (none) / `587` | The mail server, for example `smtp.gmail.com`. |
| `SMTP_SECURITY` | `ssl` on port 465, otherwise `starttls` | How the connection is secured: `starttls`, `ssl` or `none`. |
| `SMTP_USER` / `SMTP_PASSWORD` | (none) | Login for the mail server. For Gmail, an app password (see [Email](#email-optional)). |
| `EMAIL_FROM` | `Atlas Student Support <SMTP_USER>` | The sender shown on the email. |
| `EMAIL_ALLOWED_DOMAINS` | (any) | Comma-separated domains that emails may go to, for example `gmail.com`. |
| `EMAIL_LIMIT` | `20` | Most real emails sent in one run. |
| `OUTBOX_DIR` | `outbox/` | Folder for the email copies and `outbox.jsonl`. |
| `SMTP_TIMEOUT` | `20` | Seconds to wait for the mail server. |

## Known limitations

- The documents cited in `source` are chosen by the model from the real file names. The fact-check confirms the answer is supported, not that every relevant document is listed.
- `run.py` handles one question at a time, so a student cannot reply to a follow-up question there. The web chat can.
- Student IDs are not authenticated: anyone can look up any ID.
- It needs the Gemini service and makes two to three model calls per question.
- Giving the model every document works for 16 short files. A much larger collection would need a search step first.
- The eligibility checker reads limits from the current wording of the documents. If the wording changes a lot, it falls back to today's values and flags this in its output.
