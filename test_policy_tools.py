"""Offline tests for policy_tools.py: plain asserts, no pytest, no LLM calls.

Run from the project root:  python test_policy_tools.py
The call_stub used here calls the local tools_stub functions directly and records every call.
"""
import json
import re
import sys
import traceback
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

import tools_stub  # noqa: E402  (local mock backend; policy_tools itself never imports it)
import policy_tools as pt  # noqa: E402
from policy_tools import INTERNAL_DECLS, INTERNAL_NAMES, run_internal  # noqa: E402

PURPOSES = ["hall_ticket", "sit_exam", "condonation", "revaluation", "supplementary", "scholarship"]
EXPECTED_TOOLS = {   # the only stub tools each purpose may call, in order
    "hall_ticket": ["check_attendance", "check_library_dues"],
    "sit_exam": ["check_attendance", "check_library_dues"],
    "condonation": ["check_attendance"],
    "revaluation": ["check_result_status"],
    "supplementary": ["check_result_status"],
    "scholarship": ["check_attendance", "check_result_status"],
}


def load_docs() -> dict:
    for d in (HERE / "docs" / "docs", HERE / "docs"):
        if d.is_dir() and any(d.rglob("*.txt")):
            return {f.name: f.read_text(encoding="utf-8", errors="replace").strip() for f in sorted(d.rglob("*.txt"))}
    raise SystemExit("policy documents not found under docs/docs")


DOCS = load_docs()


class Recorder:
    """call_stub(name, args): runs the local tools_stub function and records the call."""

    def __init__(self):
        self.calls = []

    def __call__(self, name, args):
        self.calls.append((name, dict(args)))
        return getattr(tools_stub, name)(**args)

    @property
    def names(self):
        return [n for n, _ in self.calls]


def elig(student_id, purpose, docs=None, **kw):
    rec = Recorder()
    out = run_internal("check_eligibility", {"student_id": student_id, "purpose": purpose, **kw}, rec,
                       DOCS if docs is None else docs)
    assert "error" not in out, out
    json.dumps(out)  # must be serialisable for the function response
    return out, rec


def calc(expr):
    rec = Recorder()
    out = run_internal("calculate", {"expression": expr}, rec, DOCS)
    assert rec.calls == [], "calculate must not call any stub tool"
    return out


def statuses(out):
    return {p["course"]: p["status"] for p in out["per_course"]}


def has(lines, *needles):
    return any(all(n.lower() in line.lower() for n in needles) for line in lines)


TESTS = []


def test(fn):
    TESTS.append(fn)
    return fn


# --------------------------------------------------------------------------- interface
@test
def declarations():
    assert INTERNAL_NAMES == {"calculate", "check_eligibility"}
    assert {d["name"] for d in INTERNAL_DECLS} == INTERNAL_NAMES and len(INTERNAL_DECLS) == 2
    for d in INTERNAL_DECLS:
        assert d["description"] and d["parameters"]["type"] == "object"
        props = d["parameters"]["properties"]
        assert all(r in props for r in d["parameters"]["required"])
        assert all(p["type"] in ("string", "integer", "number") for p in props.values())
    ce = next(d for d in INTERNAL_DECLS if d["name"] == "check_eligibility")
    assert ce["parameters"]["properties"]["purpose"]["enum"] == PURPOSES
    assert ce["parameters"]["required"] == ["student_id", "purpose"]
    assert ce["parameters"]["properties"]["semester"]["type"] == "integer"
    src = Path(pt.__file__).read_text(encoding="utf-8")
    assert not re.search(r"^\s*(?:import|from)\s+tools_stub", src, re.M), "policy_tools must not import tools_stub"
    assert not re.search(r"\b(?:eval|exec)\s*\(", src), "no eval/exec"
    try:
        from google.genai import types
    except ImportError:
        print("    (google-genai not installed: FunctionDeclaration validation skipped)")
    else:
        for d in INTERNAL_DECLS:
            types.FunctionDeclaration(**d)  # local schema validation only, no network


# --------------------------------------------------------------------------- calculate
@test
def calculate_tool():
    assert calc("7-3") == {"expression": "7-3", "result": 4}
    assert calc("floor(40*0.25)")["result"] == 10
    bad = calc('__import__("os")')
    assert "error" in bad and "result" not in bad, bad
    assert calc("ceil(40*0.25 + 0.5)")["result"] == 11
    assert calc("round(2.5)")["result"] == 3            # half-up, not banker's rounding
    assert calc("round(80.456, 2)")["result"] == 80.46
    assert calc("max(0, 7 - 10)")["result"] == 0 and calc("min(3, 2, 5)")["result"] == 2
    assert calc("-(3 - 5) ** 2")["result"] == -4
    assert calc("17 // 5")["result"] == 3 and calc("17 % 5")["result"] == 2
    assert calc("0.1 + 0.2")["result"] == 0.3 and calc("10 / 4")["result"] == 2.5
    assert calc("10 / 2")["result"] == 5 and isinstance(calc("10 / 2")["result"], int)
    assert calc("abs(-4.5)")["result"] == 4.5 and calc("2 * 1500")["result"] == 3000
    for expr in ["1/0", "9**9**9", "().__class__", "abs.__class__", "lambda: 1", "x + 1", "[1, 2]", "'a' * 3",
                 "", "2 if 1 else 3", "open('f')", "1,450 - 500", "True + 1", "(-8) ** 0.5", "10 ** 400",
                 "round(2.5, ndigits=1)", "max(1)", "75%"]:
        r = calc(expr)
        assert "error" in r and "result" not in r, (expr, r)


# --------------------------------------------------------------------------- hall ticket / sit exam
@test
def hall_ticket_s2002_data_structures():
    out, rec = elig("S2002", "hall_ticket", course="Data Structures")
    assert out["decision"] == "not_eligible", out
    assert [(p["course"], p["value"], p["status"]) for p in out["per_course"]] == \
        [("Data Structures", 62, "not_eligible")]
    assert "62" in out["per_course"][0]["reason"] and "65" in out["per_course"][0]["reason"]
    assert has(out["reasons"], "150")                    # library dues mentioned
    assert rec.names == EXPECTED_TOOLS["hall_ticket"]
    assert out["thresholds"]["hall_ticket_min_attendance_percent"] == \
        {"value": 75, "source_file": "exam_eligibility_hall_ticket.txt"}
    assert out["thresholds"]["condonation_min_percent"] == {"value": 65, "source_file": "attendance_policy.txt"}
    assert out["thresholds"]["condonation_max_percent"]["value"] == 74.99
    assert set(out["policy_files"]) == {"exam_eligibility_hall_ticket.txt", "attendance_policy.txt"}
    assert has(out["unverifiable"], "fees")
    assert out["data"]["check_library_dues"]["dues_inr"] == 150 and out["student_id"] == "S2002"


@test
def hall_ticket_s2004_computer_networks():
    out, rec = elig("S2004", "hall_ticket", course="Computer Networks")
    assert [(p["course"], p["value"], p["status"]) for p in out["per_course"]] == \
        [("Computer Networks", 68, "conditional")]
    assert out["decision"] == "not_eligible", out       # blocked by the library dues
    assert has(out["reasons"], "1450")
    assert rec.names == EXPECTED_TOOLS["hall_ticket"]
    out2, rec2 = elig("S2004", "sit_exam", course="networks")   # partial, case-insensitive
    assert [(p["course"], p["status"]) for p in out2["per_course"]] == [("Computer Networks", "conditional")]
    assert out2["decision"] == "not_eligible" and rec2.names == EXPECTED_TOOLS["sit_exam"]
    out3, _ = elig("S2004", "hall_ticket", course="os")         # acronym
    assert [p["course"] for p in out3["per_course"]] == ["Operating Systems"]


@test
def hall_ticket_all_courses():
    out, _ = elig("S2001", "hall_ticket")
    assert statuses(out) == {"Data Structures": "eligible", "DBMS": "conditional", "Operating Systems": "eligible",
                             "Computer Networks": "eligible"}
    assert out["decision"] == "conditional" and has(out["reasons"], "no library dues")
    out, _ = elig("S2003", "hall_ticket")
    assert out["decision"] == "eligible" and set(statuses(out).values()) == {"eligible"}
    assert has(out["unverifiable"], "university fees")


# --------------------------------------------------------------------------- condonation
@test
def condonation():
    out, rec = elig("S2001", "condonation")
    assert rec.names == EXPECTED_TOOLS["condonation"]
    assert statuses(out) == {"Data Structures": "not_needed", "DBMS": "condonable",
                             "Operating Systems": "not_needed", "Computer Networks": "not_needed"}
    assert out["decision"] == "eligible"
    th = out["thresholds"]
    assert th["min_attendance_percent"] == {"value": 75, "source_file": "attendance_policy.txt"}
    assert th["condonation_fee_inr_per_course"]["value"] == 500
    assert th["condonation_apply_within_working_days"]["value"] == 3
    assert th["condonation_max_courses_per_semester"]["value"] == 2
    assert out["policy_files"] == ["attendance_policy.txt"]
    out, _ = elig("S2002", "condonation", course="dbms")
    assert statuses(out) == {"DBMS": "detained"} and out["decision"] == "not_eligible"
    out, _ = elig("S2003", "condonation")
    assert out["decision"] == "not_eligible" and has(out["reasons"], "not needed")
    out, _ = elig("S2004", "condonation")                     # 2 courses in band = cap of 2
    assert out["decision"] == "eligible" and not has(out["reasons"], "at most")


# --------------------------------------------------------------------------- revaluation
@test
def revaluation():
    out, rec = elig("S2003", "revaluation")
    assert out["decision"] == "not_eligible", out
    assert has(out["reasons"], "10 days", "7 days", "closed")
    assert rec.calls == [("check_result_status", {"student_id": "S2003", "semester": 3})]
    out, _ = elig("S2001", "revaluation")
    assert out["decision"] == "eligible" and out["days_left"] == 4
    assert has(out["reasons"], "4 day(s) are left", "1000")
    assert out["thresholds"]["revaluation_window_days"] == {"value": 7, "source_file": "revaluation_policy.txt"}
    assert out["policy_files"] == ["revaluation_policy.txt"]
    out, _ = elig("S2002", "revaluation")                     # not declared yet
    assert out["decision"] == "not_eligible" and has(out["reasons"], "not declared")
    assert "result_publication.txt" in out["policy_files"]
    out, rec = elig("S2004", "revaluation")                   # no result record
    assert out["decision"] == "unknown" and len(rec.calls) == 1 and out["policy_files"] == []


# --------------------------------------------------------------------------- supplementary
@test
def supplementary():
    out, rec = elig("S2001", "supplementary")
    st = statuses(out)
    assert st["Computer Networks"] == "eligible", out
    assert all(s != "eligible" for c, s in st.items() if c != "Computer Networks")
    assert out["decision"] == "eligible" and out["days_left"] == 2
    assert rec.names == EXPECTED_TOOLS["supplementary"]
    assert out["thresholds"]["supplementary_window_days"] == {"value": 5, "source_file": "supplementary_exams.txt"}
    assert out["thresholds"]["supplementary_fee_inr_per_course"]["value"] == 1500
    out, _ = elig("S2003", "supplementary")                   # no F grade
    assert out["decision"] == "not_eligible" and has(out["reasons"], "nothing to take")
    out, _ = elig("S2001", "supplementary", course="DBMS")    # passed course
    assert out["decision"] == "not_eligible" and statuses(out) == {"DBMS": "not_needed"}


# --------------------------------------------------------------------------- scholarship
@test
def scholarship():
    out, rec = elig("S2003", "scholarship")
    assert out["decision"] == "unknown", out
    assert rec.names == EXPECTED_TOOLS["scholarship"]
    assert has(out["reasons"], "overall attendance", "meets")  # attendance ok
    assert has(out["unverifiable"], "cgpa")
    assert set(out["policy_files"]) == {"scholarship_renewal.txt", "supplementary_exams.txt"}
    assert out["thresholds"]["scholarship_min_cgpa"] == {"value": 8.0, "source_file": "scholarship_renewal.txt"}
    out, _ = elig("S2001", "scholarship")                     # F counts as an active backlog
    assert out["decision"] == "not_eligible" and has(out["reasons"], "active backlog", "Computer Networks")
    out, rec = elig("S2004", "scholarship")                   # 79.2% < 80%: decisive although no result record
    assert out["decision"] == "not_eligible" and rec.names == EXPECTED_TOOLS["scholarship"]


# --------------------------------------------------------------------------- unknown student / tool usage
@test
def unknown_student_any_purpose():
    for purpose in PURPOSES:
        out, rec = elig("S2042", purpose)
        assert out["decision"] == "unknown", (purpose, out)
        assert len(rec.calls) == 1 and rec.names[0] == EXPECTED_TOOLS[purpose][0], (purpose, rec.calls)
        assert has(out["reasons"], "S2042") and out["policy_files"] == []


@test
def only_needed_stub_tools():
    for sid in ("S2001", "S2002", "S2003"):
        for purpose in PURPOSES:
            out, rec = elig(sid, purpose)
            assert rec.names == EXPECTED_TOOLS[purpose], (sid, purpose, rec.names)
            assert list(out["data"]) == rec.names


# --------------------------------------------------------------------------- thresholds come from the text
@test
def thresholds_read_from_documents():
    docs = dict(DOCS)
    docs["revaluation_policy.txt"] = DOCS["revaluation_policy.txt"].replace("within 7 days", "within 12 days")
    out, _ = elig("S2003", "revaluation", docs=docs)
    assert out["thresholds"]["revaluation_window_days"]["value"] == 12
    assert out["decision"] == "eligible" and out["days_left"] == 2
    docs = dict(DOCS)
    docs["exam_eligibility_hall_ticket.txt"] = DOCS["exam_eligibility_hall_ticket.txt"].replace("75%", "80%")
    out, _ = elig("S2001", "hall_ticket", docs=docs, course="Operating Systems")   # 79%
    assert statuses(out) == {"Operating Systems": "conditional"}
    docs = dict(DOCS)
    docs["attendance_policy.txt"] = DOCS["attendance_policy.txt"].replace("at most 2 courses", "at most 1 course")
    out, _ = elig("S2004", "condonation", docs=docs)          # 2 courses in band > cap of 1
    assert out["decision"] == "conditional" and has(out["reasons"], "at most 1")
    out, _ = elig("S2001", "revaluation", docs={})            # no documents: defaults, flagged, nothing cited
    assert out["decision"] == "eligible" and out["days_left"] == 4
    assert out["policy_files"] == [] and all("note" in t for t in out["thresholds"].values())


# --------------------------------------------------------------------------- robustness
@test
def never_raises():
    def down(name, args):
        raise RuntimeError("backend down")
    out = run_internal("check_eligibility", {"student_id": "S2001", "purpose": "hall_ticket"}, down, DOCS)
    assert out["decision"] == "unknown" and has(out["reasons"], "backend down")
    assert "error" in run_internal("nope", {}, down, DOCS)
    assert "error" in run_internal("check_eligibility", {"student_id": "S2001", "purpose": "parking"}, down, DOCS)
    assert "error" in run_internal("check_eligibility", {"purpose": "hall_ticket"}, down, DOCS)
    assert "error" in run_internal("check_eligibility", "S2001", down, DOCS)
    assert "error" in run_internal("calculate", {}, down, DOCS)
    assert "error" in run_internal("check_eligibility", {"student_id": "S2001", "purpose": "scholarship",
                                                         "semester": "x"}, down, DOCS)
    out, rec = elig("S2001", "hall_ticket", course="Quantum Basket Weaving")
    assert out["decision"] == "unknown" and has(out["reasons"], "not in") and rec.names == ["check_attendance"]
    out, rec = elig("s2001", "revaluation", semester=2)       # no semester-2 record
    assert out["decision"] == "unknown" and rec.calls[0][1]["semester"] == 2
    out, rec = elig("S2001", "Hall Ticket", semester=3.0)     # lenient purpose spelling, float semester
    assert out["purpose"] == "hall_ticket" and out["decision"] == "conditional"


if __name__ == "__main__":
    failed = 0
    for fn in TESTS:
        try:
            fn()
            print(f"PASS  {fn.__name__}")
        except Exception:
            failed += 1
            print(f"FAIL  {fn.__name__}")
            traceback.print_exc()
    print(f"\n{len(TESTS) - failed}/{len(TESTS)} test groups passed")
    sys.exit(1 if failed else 0)
