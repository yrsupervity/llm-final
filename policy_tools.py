"""Deterministic internal tools for the Atlas student assistant: ``calculate`` and ``check_eligibility``.

* Policy thresholds are parsed from the policy documents (``docs``: {file_name: text}) with regexes at call
  time. Today's values are only fallbacks, and every threshold is reported with the file it came from.
* Student data is fetched ONLY through ``call_stub(name, args)``, the assistant's logged, de-duplicated
  path to tools_stub, so the call log and the answer's source string show every lookup. This module never
  imports tools_stub, never uses eval or exec, and ``run_internal`` never raises.
"""
from __future__ import annotations

import ast
import math
import operator
import os
import re
from decimal import ROUND_HALF_UP, Decimal

__all__ = ["INTERNAL_DECLS", "INTERNAL_NAMES", "run_internal", "calculate", "check_eligibility",
           "PURPOSES", "NEEDED_TOOLS"]

PURPOSES = ["hall_ticket", "sit_exam", "condonation", "revaluation", "supplementary", "scholarship"]

# Stub tools each purpose needs, in call order. Nothing else is ever called.
NEEDED_TOOLS = {
    "hall_ticket": ("check_attendance", "check_library_dues"),
    "sit_exam": ("check_attendance", "check_library_dues"),
    "condonation": ("check_attendance",),
    "revaluation": ("check_result_status",),
    "supplementary": ("check_result_status",),
    "scholarship": ("check_attendance", "check_result_status"),
}
DEFAULT_SEMESTER = 3

# --------------------------------------------------------------------------- declarations
INTERNAL_DECLS = [
    {"name": "calculate",
     "description": "Exact calculator. Use it for ANY arithmetic instead of working it out yourself: days left "
                    "in an application window (window days minus days since result declaration), total fees for "
                    "several courses, percentages (write 75% as 0.75), averages, how many classes can still be "
                    "missed or must be attended to reach a minimum. Supports numbers, + - * / // % ** and "
                    "parentheses, and the functions floor, ceil, round (half-up, optional digits), min, max, "
                    "abs. Example: floor(40*0.25).",
     "parameters": {"type": "object", "properties": {
         "expression": {"type": "string",
                        "description": "Plain arithmetic expression without units, % signs or thousands "
                                       "separators, e.g. '7 - 3', '2 * 1500' or 'floor(40*0.25)'."}},
         "required": ["expression"]}},
    {"name": "check_eligibility",
     "description": "Deterministic eligibility check for ONE student. It reads the thresholds from the policy "
                    "documents and fetches the needed live records itself through the regular tools "
                    "(hall_ticket/sit_exam: attendance + library dues; condonation: attendance; revaluation/"
                    "supplementary: result status; scholarship: attendance + result status), then applies the "
                    "rules. Use it for any 'am I eligible / can I / is the window still open' question about a "
                    "hall ticket or sitting an exam, attendance condonation, revaluation, the supplementary exam "
                    "or scholarship renewal. Returns decision (eligible, not_eligible, conditional = only with "
                    "an approved condonation or limited by the per-semester cap, unknown = record missing or a "
                    "required condition cannot be verified), per_course results, reasons, unverifiable "
                    "conditions, thresholds with their source files, policy_files to cite, and the raw records. "
                    "Base the answer on its reasons and mention its unverifiable items.",
     "parameters": {"type": "object", "properties": {
         "student_id": {"type": "string", "description": "Student ID exactly as given, e.g. S2001."},
         "purpose": {"type": "string", "enum": list(PURPOSES),
                     "description": "hall_ticket = hall ticket / exam eligibility; sit_exam = can the student "
                                    "sit (write) the end-semester exam; condonation = attendance shortage "
                                    "condonation; revaluation = revaluation application window; supplementary "
                                    "= supplementary exam for F grades; scholarship = merit scholarship "
                                    "renewal."},
         "course": {"type": "string",
                    "description": "Optional course name; partial or case-insensitive names work (e.g. "
                                   "'networks'). Omit to check every course."},
         "semester": {"type": "integer",
                      "description": "Semester for result-based checks (revaluation, supplementary, "
                                     "scholarship). Default 3, the current semester."}},
         "required": ["student_id", "purpose"]}},
]
INTERNAL_NAMES = {d["name"] for d in INTERNAL_DECLS}


def run_internal(name: str, args: dict, call_stub, docs: dict[str, str]) -> dict:
    """Execute an internal tool. Never raises: problems come back as {"error": "..."}."""
    try:
        a = _plain(args)
        if a is None:
            return {"error": f"{name} arguments must be an object."}
        if name == "calculate":
            expr = a.get("expression")
            if expr is None and len(a) == 1:
                expr = next(iter(a.values()))
            return calculate(expr)
        if name == "check_eligibility":
            return check_eligibility(a, call_stub, docs)
        return {"error": f"Unknown internal tool '{name}'. Internal tools: {sorted(INTERNAL_NAMES)}."}
    except Exception as e:  # last line of defence
        return {"error": f"{name} failed: {type(e).__name__}: {e}"}


def _plain(v):
    if v is None:
        return {}
    if isinstance(v, dict):
        return dict(v)
    if hasattr(v, "items"):
        return dict(v.items())
    return None


# --------------------------------------------------------------------------- calculate
_MAX_EXPR_LEN = 300
_MAX_INT_BITS = 4000
_MAX_RESULT = 1e15


class _CalcError(ValueError):
    pass


def _round_half_up(x, ndigits=0):
    if isinstance(ndigits, float) and ndigits.is_integer():
        ndigits = int(ndigits)
    if isinstance(ndigits, bool) or not isinstance(ndigits, int) or abs(ndigits) > 15:
        raise _CalcError("round() digits must be a whole number between -15 and 15")
    if isinstance(x, int) and ndigits >= 0:
        return x
    if abs(x) >= 1e15:
        return x if ndigits > 0 else int(x)
    v = Decimal(repr(x)).quantize(Decimal(1).scaleb(-ndigits), rounding=ROUND_HALF_UP)
    return int(v) if ndigits <= 0 else float(v)


_BINOPS = {ast.Add: operator.add, ast.Sub: operator.sub, ast.Mult: operator.mul, ast.Div: operator.truediv,
           ast.FloorDiv: operator.floordiv, ast.Mod: operator.mod, ast.Pow: operator.pow}
_UNOPS = {ast.USub: operator.neg, ast.UAdd: operator.pos}
_FUNCS = {"floor": (math.floor, 1, 1), "ceil": (math.ceil, 1, 1), "round": (_round_half_up, 1, 2),
          "min": (min, 2, None), "max": (max, 2, None), "abs": (abs, 1, 1)}
_ALLOWED = "numbers, + - * / // % ** ( ) and the functions " + ", ".join(_FUNCS)


def _real(v):
    if isinstance(v, bool) or not isinstance(v, (int, float)):
        raise _CalcError("the result is not a real number")
    if isinstance(v, float) and not math.isfinite(v):
        raise _CalcError("the result is too large or undefined")
    if isinstance(v, int) and v.bit_length() > _MAX_INT_BITS:
        raise _CalcError("the number is too large")
    return v


def _ev(node):
    if isinstance(node, ast.Expression):
        return _ev(node.body)
    if isinstance(node, ast.Constant):
        if type(node.value) in (int, float):
            return node.value
        raise _CalcError(f"only numbers are allowed, not {node.value!r}")
    if isinstance(node, ast.BinOp) and type(node.op) in _BINOPS:
        a, b = _ev(node.left), _ev(node.right)
        if isinstance(node.op, ast.Pow) and (
                abs(b) > 1000 or (isinstance(a, int) and isinstance(b, int) and b > 0
                                  and a.bit_length() * b > _MAX_INT_BITS)):
            raise _CalcError("the power is too large")
        return _real(_BINOPS[type(node.op)](a, b))
    if isinstance(node, ast.UnaryOp) and type(node.op) in _UNOPS:
        return _real(_UNOPS[type(node.op)](_ev(node.operand)))
    if isinstance(node, ast.Call):
        fname = node.func.id if isinstance(node.func, ast.Name) else None
        if fname not in _FUNCS:
            raise _CalcError(f"function {fname or type(node.func).__name__!r} is not allowed; allowed: {_ALLOWED}")
        if node.keywords:
            raise _CalcError(f"{fname}() takes positional arguments only")
        fn, lo, hi = _FUNCS[fname]
        vals = [_ev(x) for x in node.args]
        if len(vals) < lo or (hi is not None and len(vals) > hi):
            raise _CalcError(f"{fname}() got {len(vals)} argument(s)")
        return _real(fn(*vals))
    hint = " (write numbers without thousands separators)" if isinstance(node, ast.Tuple) else ""
    raise _CalcError(f"{type(node).__name__} is not allowed{hint}; use {_ALLOWED}")


def calculate(expression) -> dict:
    """Safe arithmetic via the ast module. Returns {"expression", "result"} or {"error"}."""
    expr = "" if expression is None else str(expression)
    s = (expr.strip().replace("×", "*").replace("÷", "/").replace("−", "-")
         .replace("^", "**"))
    if not s:
        return {"error": "calculate needs an arithmetic expression, e.g. '7 - 3'."}
    if len(s) > _MAX_EXPR_LEN:
        return {"expression": expr, "error": f"expression longer than {_MAX_EXPR_LEN} characters"}
    try:
        val = _ev(ast.parse(s, mode="eval"))
        if isinstance(val, float):
            val = round(val, 10)
            if val.is_integer():
                val = int(val)
        if abs(val) > _MAX_RESULT:
            return {"expression": expr, "error": "the result is too large for this calculator"}
        return {"expression": expr, "result": val}
    except ZeroDivisionError:
        return {"expression": expr, "error": "division by zero"}
    except SyntaxError:
        return {"expression": expr, "error": "invalid syntax: write a plain arithmetic expression such as "
                                             "'floor(40*0.25)' (no units, % signs or thousands separators)"}
    except Exception as e:  # _CalcError, OverflowError, RecursionError, MemoryError, ...
        return {"expression": expr, "error": str(e) or type(e).__name__}


# --------------------------------------------------------------------------- thresholds from the documents
_NUMWORDS = {w: i for i, w in enumerate(
    "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen "
    "seventeen eighteen nineteen twenty".split())}
_NUMWORDS.update({"thirty": 30, "forty": 40, "fifty": 50, "sixty": 60, "seventy": 70, "eighty": 80,
                  "ninety": 90, "hundred": 100})
_N = r"(\d[\d,]*(?:\.\d+)?|\b(?:" + "|".join(sorted(_NUMWORDS, key=len, reverse=True)) + r")\b)"
_RS = r"(?:rs\.?|inr|₹)\s*"
_FEE = r"\bfees?\s*:?\s*(?:of\s+|is\s+)?" + _RS + _N + r"\s*(?:/-\s*)?(?:per|for each|each|a)\s+course"
_BAND = r"between\s+" + _N + r"\s*%\s*(?:and|to|-)\s*" + _N + r"\s*%[^\n]{0,150}?condon"
_DETAIN = r"below\s+" + _N + r"\s*%[^\n]{0,120}?detain"
_WINDOW = r"within\s+" + _N + r"\s+(?:calendar\s+)?days\s+of\s+(?:the\s+)?result"

# name: (policy file, [(regex, group)], fallback default, kind)
_THRESHOLDS = {
    "min_attendance_percent": ("attendance_policy.txt", [(
        r"minimum attendance (?:is|of|required is)\s+(?:at least\s+)?" + _N + r"\s*%", 1)], 75, "num"),
    "condonation_min_percent": ("attendance_policy.txt", [(_BAND, 1), (_DETAIN, 1)], 65, "num"),
    "condonation_max_percent": ("attendance_policy.txt", [(_BAND, 2)], 74.99, "num"),
    "condonation_fee_inr_per_course": ("attendance_policy.txt", [(_FEE, 1)], 500, "num"),
    "condonation_apply_within_working_days": ("attendance_policy.txt", [(
        r"apply within\s+" + _N + r"\s+working days", 1)], 3, "num"),
    "condonation_max_courses_per_semester": ("attendance_policy.txt", [(
        r"(?:at most|a maximum of|maximum of|up to|not more than|no more than)\s+" + _N
        + r"\s+courses?\s+(?:per|in a|in each|each|a)\s+semester", 1)], 2, "num"),
    "condonation_valid_reasons": ("attendance_policy.txt", [(r"valid reasons?\s*\(([^)\n]{3,200})\)", 1)],
                                  "medical certificate or university-authorised activity", "text"),
    "hall_ticket_min_attendance_percent": ("exam_eligibility_hall_ticket.txt", [(
        r"attendance (?:is\s+)?(?:at least|of at least|a minimum of|minimum of|not less than)\s+" + _N
        + r"\s*%", 1)], 75, "num"),
    "hall_ticket_requires_no_library_dues": ("exam_eligibility_hall_ticket.txt", [(
        r"library dues|\bany dues\b", 0)], True, "flag"),
    "hall_ticket_requires_no_pending_fees": ("exam_eligibility_hall_ticket.txt", [(
        r"(?:pending|unpaid|outstanding)\s+(?:university\s+|tuition\s+)?fees", 0)], True, "flag"),
    "revaluation_window_days": ("revaluation_policy.txt", [(_WINDOW, 1)], 7, "num"),
    "revaluation_fee_inr_per_course": ("revaluation_policy.txt", [(_FEE, 1)], 1000, "num"),
    "revaluation_scope": ("revaluation_policy.txt", [(r"only\s+([^.\n]{3,80}?)\s+can be revalued", 1)],
                          "end-semester exam answer scripts", "text"),
    "result_publication_within_days": ("result_publication.txt", [(
        r"within\s+" + _N + r"\s+days\s+of\s+the\s+last\s+exam", 1)], 30, "num"),
    "supplementary_window_days": ("supplementary_exams.txt", [(_WINDOW, 1)], 5, "num"),
    "supplementary_fee_inr_per_course": ("supplementary_exams.txt", [(_FEE, 1)], 1500, "num"),
    "supplementary_grade": ("supplementary_exams.txt", [(
        r"students with (?:an?\s+)?([a-z][+-]?)\s+grade", 1)], "F", "grade"),
    "active_backlog_grade": ("supplementary_exams.txt", [(
        r"courses with (?:an?\s+)?([a-z][+-]?)(?:\s+grades?)?\s+(?:count|are counted|are treated)\s+as\s+"
        r"(?:an?\s+)?active backlogs?", 1)], "F", "grade"),
    "scholarship_min_cgpa": ("scholarship_renewal.txt", [(
        r"cgpa\s+(?:of\s+)?(?:at least\s+)?" + _N, 1)], 8.0, "num"),
    "scholarship_min_overall_attendance_percent": ("scholarship_renewal.txt", [(
        r"overall attendance\s+(?:of\s+)?(?:at least\s+)?" + _N + r"\s*%", 1)], 80, "num"),
    "scholarship_requires_no_active_backlog": ("scholarship_renewal.txt", [(r"no active backlogs?", 0)],
                                               True, "flag"),
}


def _basename(key) -> str:
    return re.split(r"[\\/]", str(key))[-1]


def _doc_key(docs: dict, file: str):
    if file in docs:
        return file
    want = file.lower()
    stem = os.path.splitext(want)[0]
    for k in docs:
        b = _basename(k).lower()
        if b == want or os.path.splitext(b)[0] == stem:
            return k
    return None


def _to_num(s: str):
    s = str(s).strip().lower().replace(",", "")
    if s in _NUMWORDS:
        return _NUMWORDS[s]
    return float(s) if "." in s else int(s)


def _threshold(docs: dict, name: str) -> dict:
    file, patterns, default, kind = _THRESHOLDS[name]
    key = _doc_key(docs, file)
    if key is None:
        return {"value": default, "source_file": file, "note": "document not available; built-in default used"}
    text = str(docs.get(key) or "")
    entry = {"value": default, "source_file": _basename(key)}
    for pat, grp in patterns:
        m = re.search(pat, text, re.I)
        if not m:
            continue
        if kind == "flag":
            entry["value"] = True
            return entry
        raw = m.group(grp)
        try:
            entry["value"] = (_to_num(raw) if kind == "num" else raw.strip().upper() if kind == "grade"
                              else " ".join(raw.split()))
            return entry
        except ValueError:
            continue
    if kind == "flag":          # the document exists but no longer states this condition
        entry["value"] = False
        return entry
    entry["note"] = "not found in the document text; built-in default used"
    return entry


# --------------------------------------------------------------------------- record helpers (generic)
def _num(v):
    if isinstance(v, bool):
        return None
    if isinstance(v, (int, float)):
        return v if math.isfinite(v) else None
    if isinstance(v, str):
        m = re.fullmatch(r"\s*(?:rs\.?|inr)?\s*(-?\d[\d,]*(?:\.\d+)?)\s*%?\s*", v, re.I)
        if m:
            try:
                return _to_num(m.group(1))
            except ValueError:
                return None
    return None


def _f(x) -> str:
    if isinstance(x, float):
        return repr(round(x, 4))
    return str(x)


def _course_map(rec: dict, key: str, numeric: bool) -> dict:
    v = rec.get(key)
    if isinstance(v, dict) and v:
        return dict(v)
    for val in rec.values():
        if isinstance(val, dict) and val and all((_num(x) is not None) == numeric for x in val.values()):
            return dict(val)
    return {}


def _grade(g) -> str:
    return str(g).strip().upper()


def _dues(lib: dict):
    for k in ("dues_inr", "dues", "amount_due", "amount_inr", "outstanding_inr", "outstanding", "amount"):
        if _num(lib.get(k)) is not None:
            return _num(lib[k]), lib.get("details")
    for k, v in lib.items():
        if "due" in str(k).lower() and _num(v) is not None:
            return _num(v), lib.get("details")
    return None, lib.get("details")


def _days_since_declaration(r: dict):
    for k in ("declared_days_ago", "days_since_declaration"):
        if _num(r.get(k)) is not None:
            return _num(r[k])
    for k, v in r.items():
        kl = str(k).lower()
        if "declar" in kl and "day" in kl and _num(v) is not None:
            return _num(v)
    return None


def _is_declared(r: dict) -> bool:
    s = str(r.get("status") or "").strip().lower()
    if re.search(r"\b(?:not|pending|awaited|withheld|undeclared|yet)\b", s):
        return False
    return "declar" in s or "publish" in s or _days_since_declaration(r) is not None


def _find_key(recs, name: str):
    for rec in recs:
        if isinstance(rec, dict):
            for k, v in rec.items():
                if str(k).lower() == name and _num(v) is not None:
                    return _num(v)
    return None


_STOP = {"the", "and", "of", "for", "lab", "course", "subject", "paper", "exam", "in", "my"}


def _norm(s) -> str:
    return " ".join(re.sub(r"[^a-z0-9+]+", " ", str(s).lower()).split())


def _match_courses(query: str, names: list) -> list:
    """Case-insensitive course lookup: exact, acronym ('os'), substring ('networks'), then word prefixes."""
    q = _norm(query)
    if not q:
        return list(names)
    qc = q.replace(" ", "")
    norm = {n: _norm(n) for n in names}
    compact = {n: norm[n].replace(" ", "") for n in names}
    hits = [n for n in names if compact[n] == qc]
    if not hits and " " not in q and len(qc) <= 5:
        hits = [n for n in names if len(norm[n].split()) > 1 and "".join(w[0] for w in norm[n].split()) == qc]
    if not hits:
        hits = [n for n in names if qc in compact[n]]
    if not hits:
        hits = [n for n in names if len(compact[n]) >= 3 and compact[n] in qc]
    if not hits:
        toks = [t for t in q.split() if len(t) >= 3 and t not in _STOP]
        hits = [n for n in names if any(len(os.path.commonprefix([t, w])) >= min(5, len(t), len(w))
                                        for t in toks for w in norm[n].split() if len(w) >= 3)]
    return hits


_RANK = {"eligible": 0, "conditional": 1, "unknown": 2, "not_eligible": 3}


def _worst(statuses) -> str:
    statuses = [s for s in statuses if s in _RANK]
    return max(statuses, key=_RANK.get) if statuses else "unknown"


# --------------------------------------------------------------------------- check_eligibility
class _Check:
    def __init__(self, purpose, sid, course, semester, call_stub, docs):
        self.purpose, self.sid, self.course, self.sem = purpose, sid, course, semester
        self.call_stub, self.docs = call_stub, docs
        self.applied = False   # a policy rule was applied to fetched data -> cite policy_files
        self.out = {"purpose": purpose, "student_id": sid, "decision": "unknown", "per_course": [], "reasons": [],
                    "unverifiable": [], "thresholds": {}, "policy_files": [], "data": {}}
        if course:
            self.out["course"] = course
        if purpose in ("revaluation", "supplementary", "scholarship"):
            self.out["semester"] = semester

    def t(self, name):
        e = _threshold(self.docs, name)
        self.out["thresholds"][name] = e
        return e["value"]

    def fetch(self, tool: str, args: dict):
        """Call a stub tool through the caller's logged path. Returns the record, or None if it failed."""
        try:
            res = self.call_stub(tool, dict(args))
        except Exception as e:
            res = {"error": f"{type(e).__name__}: {e}"}
        self.out["data"][tool] = res
        if not isinstance(res, dict):
            msg = f"{tool} returned an unexpected response."
        elif res.get("found") is False or res.get("success") is False:
            msg = str(res.get("message") or f"{tool}: no record found for {self.sid}.")
        elif res.get("error"):
            msg = f"{tool} failed: {res['error']}"
        else:
            if res.get("student_id"):
                self.out["student_id"] = res["student_id"]
            return res
        self.out["reasons"].append(msg)
        return None

    def reason(self, s: str):
        self.out["reasons"].append(s)

    def unverifiable(self, s: str):
        self.out["unverifiable"].append(s)

    def row(self, course, value, status, why, to_reasons=True):
        self.out["per_course"].append({"course": course, "value": value, "status": status, "reason": why})
        if to_reasons:
            self.reason(f"{course}: {why}")

    def select(self, names):
        """Courses to decide for (all, or those matching the requested course). None = not found."""
        names = list(names)
        if not self.course:
            return names
        hits = _match_courses(self.course, names)
        if hits:
            return hits
        self.reason(f"Course '{self.course}' is not in {self.sid}'s record; courses on record: "
                    f"{', '.join(names) or 'none'}.")
        return None

    def decide(self, decision: str):
        self.out["decision"] = decision

    def finish(self) -> dict:
        if self.applied:
            files = []
            for e in self.out["thresholds"].values():
                f = e.get("source_file")
                if f and f not in files and _doc_key(self.docs, f) is not None:
                    files.append(f)
            self.out["policy_files"] = files
        return self.out


def _attendance_rows(c: _Check, att: dict):
    rows = _course_map(att, "course_attendance_percent", numeric=True)
    if not rows:
        c.reason("The attendance record has no course-wise percentages.")
    return rows


def _hall_ticket(c: _Check):
    att = c.fetch("check_attendance", {"student_id": c.sid})
    if att is None:
        return
    rows = _attendance_rows(c, att)
    sel = c.select(rows) if rows else None
    if sel is None:
        return
    ht_min = c.t("hall_ticket_min_attendance_percent")
    lo, hi = c.t("condonation_min_percent"), c.t("condonation_max_percent")
    fee, days = c.t("condonation_fee_inr_per_course"), c.t("condonation_apply_within_working_days")
    cap = c.t("condonation_max_courses_per_semester")
    need_no_dues = c.t("hall_ticket_requires_no_library_dues")
    need_no_fees = c.t("hall_ticket_requires_no_pending_fees")
    c.applied = True
    groups = {"eligible": [], "conditional": [], "not_eligible": [], "unknown": []}
    for name in sel:
        v = _num(rows[name])
        if v is None:
            st, why = "unknown", "attendance value missing from the record"
        elif v >= ht_min:
            st, why = "eligible", f"attendance {_f(v)}% >= {_f(ht_min)}% minimum"
        elif v >= lo:
            st, why = "conditional", (
                f"attendance {_f(v)}% is below {_f(ht_min)}% but within the condonation band ({_f(lo)}-{_f(hi)}%): "
                f"hall ticket only if condonation is approved (apply within {_f(days)} working days of the "
                f"shortage list, Rs {_f(fee)} per course, at most {_f(cap)} courses per semester)")
        else:
            st, why = "not_eligible", (f"attendance {_f(v)}% is below {_f(lo)}%: detained in this course "
                                       f"(no condonation), so no hall ticket for it")
        c.row(name, rows[name], st, why)
        groups[st].append(name)
    band = [n for n, v in rows.items() if _num(v) is not None and lo <= _num(v) < ht_min]
    if len(band) > cap:
        c.reason(f"{len(band)} courses ({', '.join(band)}) are in the condonation band, but condonation is "
                 f"allowed for at most {_f(cap)} courses per semester.")
    decision = _worst(st for st, names in groups.items() if names)

    lib = c.fetch("check_library_dues", {"student_id": c.sid})
    if lib is None:   # lookup failed: only a detention is still decisive
        c.unverifiable("Library dues could not be checked (the lookup failed).")
        decision = "not_eligible" if decision == "not_eligible" else "unknown"
    elif need_no_dues:
        dues, details = _dues(lib)
        if dues is None:
            c.unverifiable("Library dues: the library record has no amount.")
            decision = "not_eligible" if decision == "not_eligible" else "unknown"
        elif dues > 0:
            decision = "not_eligible"
            details = str(details or "").strip().rstrip(".")
            c.reason(f"Library dues of Rs {_f(dues)} are outstanding" + (f" ({details})" if details else "")
                     + ": dues block the hall ticket until they are cleared, so no hall ticket is issued while "
                       "they are unpaid.")
        else:
            c.reason("No library dues.")
    if need_no_fees:
        c.unverifiable("No pending university fees (also required for a hall ticket): no available tool shows "
                       "university fee status, so this cannot be checked here.")
    if len(sel) > 1:
        parts = []
        if groups["eligible"]:
            parts.append("attendance OK for " + ", ".join(groups["eligible"]))
        if groups["conditional"]:
            parts.append("needs approved condonation for " + ", ".join(groups["conditional"]))
        if groups["not_eligible"]:
            parts.append("detained in " + ", ".join(groups["not_eligible"]))
        if groups["unknown"]:
            parts.append("no attendance value for " + ", ".join(groups["unknown"]))
        c.reason("Summary: " + "; ".join(parts) + ".")
    c.decide(decision)


def _condonation(c: _Check):
    att = c.fetch("check_attendance", {"student_id": c.sid})
    if att is None:
        return
    rows = _attendance_rows(c, att)
    sel = c.select(rows) if rows else None
    if sel is None:
        return
    mn = c.t("min_attendance_percent")
    lo, hi = c.t("condonation_min_percent"), c.t("condonation_max_percent")
    fee, days = c.t("condonation_fee_inr_per_course"), c.t("condonation_apply_within_working_days")
    cap, valid = c.t("condonation_max_courses_per_semester"), c.t("condonation_valid_reasons")
    c.applied = True
    statuses = []
    for name in sel:
        v = _num(rows[name])
        if v is None:
            st, why = "unknown", "attendance value missing from the record"
        elif v >= mn:
            st, why = "not_needed", f"attendance {_f(v)}% meets the {_f(mn)}% minimum: condonation not needed"
        elif v >= lo:
            st, why = "condonable", (
                f"attendance {_f(v)}% is in the {_f(lo)}-{_f(hi)}% band: may apply for condonation with a valid "
                f"reason ({valid}); fee Rs {_f(fee)} per course; apply within {_f(days)} working days of the "
                f"attendance shortage list being published")
        else:
            st, why = "detained", (f"attendance {_f(v)}% is below {_f(lo)}%: detained in this course, "
                                   f"condonation is not possible")
        c.row(name, rows[name], st, why)
        statuses.append(st)
    if "condonable" in statuses:
        decision = "eligible"
    elif "unknown" in statuses:
        decision = "unknown"
    else:
        decision = "not_eligible"
        if "detained" not in statuses:
            c.reason(f"Condonation is not needed: attendance meets the {_f(mn)}% minimum"
                     + (" in every course." if len(sel) > 1 else "."))
    band = [n for n, v in rows.items() if _num(v) is not None and lo <= _num(v) < mn]
    if len(band) > cap:
        c.reason(f"{len(band)} courses ({', '.join(band)}) are in the condonation band, but condonation is "
                 f"allowed for at most {_f(cap)} courses per semester, so not all of them can be condoned.")
        if decision == "eligible":
            decision = "conditional"
    c.decide(decision)


def _declared_days(c: _Check, r: dict, window_label: str):
    """Days since declaration, or None after recording why the window cannot be open/checked."""
    if not _is_declared(r):
        pub = c.t("result_publication_within_days")
        status = str(r.get("status") or "unknown")
        msg = (f"The semester {c.sem} result is not declared yet (status: {status}); {window_label} starts only "
               f"at result declaration, so it cannot be applied for yet.")
        last = _num(r.get("last_exam_days_ago"))
        if last is not None:
            msg += f" Results are published within {_f(pub)} days of the last exam; the last exam was {_f(last)} days ago"
            msg += f", so the result is due within the next {_f(pub - last)} days." if pub - last >= 0 else "."
        c.reason(msg)
        c.applied = True
        c.decide("not_eligible")
        return None
    d = _days_since_declaration(r)
    if d is None:
        c.unverifiable("The number of days since result declaration is not in the record, so the application "
                       "window cannot be checked.")
        c.decide("unknown")
    return d


def _revaluation(c: _Check):
    r = c.fetch("check_result_status", {"student_id": c.sid, "semester": c.sem})
    if r is None:
        return
    w = c.t("revaluation_window_days")
    fee, scope = c.t("revaluation_fee_inr_per_course"), c.t("revaluation_scope")
    d = _declared_days(c, r, f"the {_f(w)}-day revaluation window")
    if d is None:
        return
    grades = _course_map(r, "grades", numeric=False)
    sel = c.select(grades) if (grades and c.course) else list(grades)
    if sel is None:
        return
    c.applied = True
    is_open, left = d <= w, w - d
    for n in sel:
        c.row(n, grades[n], "eligible" if is_open else "not_eligible",
              f"grade {grades[n]}; revaluation window " + (f"open ({_f(left)} day(s) left)" if is_open else "closed"),
              to_reasons=False)
    if is_open:
        c.out["days_left"] = left
        c.reason(f"Result for semester {c.sem} declared {_f(d)} day(s) ago; revaluation must be applied for within "
                 f"{_f(w)} days of declaration, so {_f(left)} day(s) are left"
                 + (" (today is the last day)" if left == 0 else "")
                 + f". Fee Rs {_f(fee)} per course; only {scope} can be revalued.")
        c.decide("eligible")
    else:
        c.out["window_closed_days_ago"] = d - w
        c.reason(f"Result for semester {c.sem} declared {_f(d)} days ago; revaluation must be applied for within "
                 f"{_f(w)} days of declaration, so the window closed {_f(d - w)} day(s) ago.")
        c.decide("not_eligible")


def _supplementary(c: _Check):
    r = c.fetch("check_result_status", {"student_id": c.sid, "semester": c.sem})
    if r is None:
        return
    w, fee, fg = c.t("supplementary_window_days"), c.t("supplementary_fee_inr_per_course"), c.t("supplementary_grade")
    d = _declared_days(c, r, f"the {_f(w)}-day supplementary application window")
    if d is None:
        return
    grades = _course_map(r, "grades", numeric=False)
    sel = c.select(grades) if c.course else list(grades)
    if sel is None:
        return
    c.applied = True
    is_open, left = d <= w, w - d
    fails = [n for n in sel if _grade(grades[n]) == fg]
    for n in sel:
        g = grades[n]
        if n in fails:
            st = "eligible" if is_open else "not_eligible"
            why = (f"grade {g}: can take the supplementary exam; "
                   + (f"apply within {_f(w)} days of result declaration ({_f(left)} day(s) left), fee Rs {_f(fee)}"
                      if is_open else f"but the {_f(w)}-day application window closed {_f(d - w)} day(s) ago"))
            c.row(n, g, st, why)
        else:
            c.row(n, g, "not_needed", f"grade {g} (not {fg}): no supplementary exam needed",
                  to_reasons=bool(c.course))
    if not fails:
        if not c.course:
            c.reason(f"No course has grade {fg} in the semester {c.sem} result: there is nothing to take in the "
                     f"supplementary exam.")
        c.decide("not_eligible")
    elif is_open:
        c.out["days_left"] = left
        c.reason(f"Result declared {_f(d)} day(s) ago; supplementary applications close {_f(w)} days after "
                 f"declaration, so {_f(left)} day(s) are left" + (" (today is the last day)" if left == 0 else "")
                 + f". Fee Rs {_f(fee)} per course"
                 + (f" (Rs {_f(fee * len(fails))} for {len(fails)} courses)" if len(fails) > 1 else "") + ".")
        c.decide("eligible")
    else:
        c.out["window_closed_days_ago"] = d - w
        c.reason(f"Result declared {_f(d)} days ago; the {_f(w)}-day supplementary application window closed "
                 f"{_f(d - w)} day(s) ago.")
        c.decide("not_eligible")


def _scholarship(c: _Check):
    att = c.fetch("check_attendance", {"student_id": c.sid})
    if att is None:
        return
    r = c.fetch("check_result_status", {"student_id": c.sid, "semester": c.sem})   # None if the lookup failed
    min_cgpa = c.t("scholarship_min_cgpa")
    min_att = c.t("scholarship_min_overall_attendance_percent")
    no_backlog = c.t("scholarship_requires_no_active_backlog")
    c.applied = True
    failed, unknown = False, False

    overall = _num(att.get("overall_percent"))
    if overall is None:
        vals = [_num(v) for v in _course_map(att, "course_attendance_percent", numeric=True).values()]
        vals = [v for v in vals if v is not None]
        overall = round(sum(vals) / len(vals), 1) if vals else None
    if overall is None:
        c.unverifiable("Overall attendance is not in the record.")
        unknown = True
    elif overall >= min_att:
        c.reason(f"Overall attendance {_f(overall)}% meets the {_f(min_att)}% minimum.")
    else:
        c.reason(f"Overall attendance {_f(overall)}% is below the {_f(min_att)}% minimum.")
        failed = True

    if no_backlog:
        bg = c.t("active_backlog_grade")
        if r is None:
            c.unverifiable("Active backlog: the result lookup failed, so backlogs cannot be checked.")
            unknown = True
        elif not _is_declared(r):
            c.unverifiable(f"Active backlog: the semester {c.sem} result is not declared, so backlogs cannot be "
                           f"checked.")
            unknown = True
        else:
            grades = _course_map(r, "grades", numeric=False)
            backlogs = [n for n, g in grades.items() if _grade(g) == bg]
            for n, g in grades.items():
                c.row(n, g, "active_backlog" if n in backlogs else "passed",
                      f"grade {g}" + (": counts as an active backlog" if n in backlogs else ""), to_reasons=False)
            if backlogs:
                c.reason(f"Active backlog: grade {bg} in {', '.join(backlogs)} (courses with {bg} count as active "
                         f"backlogs), so the no-active-backlog condition is not met.")
                failed = True
            else:
                c.reason(f"No grade {bg} in the semester {c.sem} result, so no active backlog from this semester "
                         f"(earlier semesters are not in the records).")

    cgpa = _find_key([r, att], "cgpa")
    if cgpa is not None:
        if cgpa >= min_cgpa:
            c.reason(f"CGPA {_f(cgpa)} meets the {_f(min_cgpa)} minimum.")
        else:
            c.reason(f"CGPA {_f(cgpa)} is below the {_f(min_cgpa)} minimum.")
            failed = True
    else:
        sgpa = _find_key([r], "sgpa")
        c.unverifiable(f"CGPA (must be {_f(min_cgpa)} or above) is not in the records"
                       + (f": only the semester {c.sem} SGPA ({_f(sgpa)}) is available, and SGPA covers one "
                          f"semester while CGPA is across semesters" if sgpa is not None else "") + ".")
        unknown = True
    c.decide("not_eligible" if failed else "unknown" if unknown else "eligible")


_HANDLERS = {"hall_ticket": _hall_ticket, "sit_exam": _hall_ticket, "condonation": _condonation,
             "revaluation": _revaluation, "supplementary": _supplementary, "scholarship": _scholarship}
_PURPOSE_ALIASES = {"hallticket": "hall_ticket", "hall_tickets": "hall_ticket", "exam_eligibility": "hall_ticket",
                    "exam": "sit_exam", "sit_for_exam": "sit_exam", "write_exam": "sit_exam",
                    "attendance_condonation": "condonation", "reval": "revaluation",
                    "supplementary_exam": "supplementary", "supply": "supplementary",
                    "scholarship_renewal": "scholarship"}


def _semester(v):
    if v is None or (isinstance(v, str) and not v.strip()):
        return DEFAULT_SEMESTER
    if isinstance(v, bool):
        return None
    if isinstance(v, float) and v.is_integer():
        v = int(v)
    if isinstance(v, str):
        m = re.search(r"\d+", v)
        v = int(m.group()) if m else None
    return v if isinstance(v, int) and v > 0 else None


def check_eligibility(args: dict, call_stub, docs: dict[str, str]) -> dict:
    """Apply the policy-document rules for `purpose` to one student's live records (see INTERNAL_DECLS)."""
    a = _plain(args)
    if a is None:
        return {"error": "check_eligibility arguments must be an object."}
    raw_purpose = a.get("purpose")
    purpose = re.sub(r"[\s\-]+", "_", str(raw_purpose or "").strip().lower())
    purpose = _PURPOSE_ALIASES.get(purpose, purpose)
    if purpose not in PURPOSES:
        return {"error": f"Unknown purpose {raw_purpose!r}; use one of: {', '.join(PURPOSES)}."}
    sid = str(a.get("student_id") or "").strip()
    if not sid:
        return {"error": "check_eligibility needs the student's ID (e.g. S2001); ask the student for it."}
    course = str(a.get("course") or "").strip()
    if course.lower() in ("all", "any", "all courses", "every course", "none", "null"):
        course = ""
    sem = _semester(a.get("semester"))
    if sem is None:
        return {"error": f"semester must be a whole number such as 3, got {a.get('semester')!r}."}
    if not callable(call_stub):
        return {"error": "check_eligibility needs a call_stub function to fetch records."}
    c = _Check(purpose, sid, course or None, sem, call_stub, _plain(docs) or {})
    _HANDLERS[purpose](c)
    return c.finish()
