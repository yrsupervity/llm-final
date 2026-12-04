"""Per-query JSONL traces of the agent: every step, tool call (args, ms, result preview),
verifier round and the final answer, with timings.

Use (assistant.py / web server), one Trace per query:

    from trace_log import Trace
    tr = Trace(query, history_len=len(history or []))
    try:
        for ev in run_events(query, history):
            tr.event(ev)                        # every event the agent yields
            ...
    except Exception as e:
        tr.close(error=f"{type(e).__name__}: {e}")
        raise
    else:
        tr.close()

close() appends ONE JSON line to TRACE_DIR/trace_<YYYYmmdd_HHMMSS>_<pid>.jsonl (one file per
process run, UTF-8). TRACE_DIR defaults to ./traces next to this file; TRACE=0 turns tracing off.
Tracing never raises and never changes an answer: any trace problem is swallowed.

CLI:  python trace_log.py [file]    readable summary of the given trace file (default: the latest).
"""
from __future__ import annotations

import json
import math
import os
import sys
import threading
import time
from datetime import datetime

_LOCK = threading.Lock()                  # serialises every trace write in this process
_RUN = time.strftime("%Y%m%d_%H%M%S")     # process start: one trace file per process run
_PREVIEW = 400                            # characters of JSON kept from each tool result
_warned = False


def _enabled() -> bool:
    return os.environ.get("TRACE", "").strip().lower() not in ("0", "false", "off", "no")


def trace_dir() -> str:
    d = os.environ.get("TRACE_DIR", "").strip()
    if d:
        return os.path.abspath(os.path.expanduser(d))
    return os.path.join(os.path.dirname(os.path.abspath(__file__)), "traces")


def trace_path() -> str:
    """The file this process appends to."""
    return os.path.join(trace_dir(), f"trace_{_RUN}_{os.getpid()}.jsonl")


def _str(v) -> str:
    try:
        return str(v)
    except Exception:
        return f"<unprintable {type(v).__name__}>"


def _plain(v, path: tuple = ()):
    """JSON-able copy: str keys, lists for tuples/sets, str() for other objects, cycles cut."""
    if v is None or isinstance(v, (str, bool, int)):
        return v
    if isinstance(v, float):
        return v if math.isfinite(v) else str(v)
    if isinstance(v, (dict, list, tuple, set, frozenset)):
        if id(v) in path:
            return "<cycle>"
        if len(path) > 50:
            return _str(v)[:200]
        p = path + (id(v),)
        if isinstance(v, dict):
            return {(k if isinstance(k, str) else _str(k)): _plain(x, p) for k, x in v.items()}
        return [_plain(x, p) for x in v]
    return _str(v)


def _dumps(v) -> str:
    """Compact one-line JSON for anything: default=str for odd values; odd keys, cycles, NaN fall back."""
    try:
        return json.dumps(v, ensure_ascii=False, default=str, allow_nan=False)
    except Exception:
        try:
            return json.dumps(_plain(v), ensure_ascii=False, default=str, allow_nan=False)
        except Exception:
            return json.dumps(_str(v), ensure_ascii=False)


def _snap(v):
    """JSON-able copy taken now, so later changes to the agent's objects cannot alter the trace."""
    try:
        return json.loads(_dumps(v))
    except Exception:
        return _str(v)


def _warn(e: Exception) -> None:
    global _warned
    if _warned:
        return
    _warned = True
    try:
        print(f"[trace_log] trace not written: {type(e).__name__}: {e}", file=sys.stderr)
    except Exception:
        pass


def _open_append(path: str):
    for attempt in range(3):  # OneDrive / antivirus can hold the file for a moment
        try:
            return open(path, "a", encoding="utf-8", errors="replace", newline="\n")
        except OSError:
            if attempt == 2:
                raise
            time.sleep(0.05)


class Trace:
    """One query's trace. Feed it every agent event, then close() once. No method ever raises."""

    def __init__(self, query: str, history_len: int = 0):
        self._t0 = time.perf_counter()
        self._closed = False
        self.enabled = False
        self.path: str | None = None          # the file close() wrote to
        self.rec: dict = {}
        try:
            self.enabled = _enabled()
            if self.enabled:
                self.rec = {"ts": datetime.now().astimezone().isoformat(timespec="seconds"),
                            "query": query if isinstance(query, str) else _snap(query),
                            "history_len": history_len if isinstance(history_len, int) else _snap(history_len),
                            "model": None, "steps": [], "verifier": [], "final": None,
                            "total_ms": None, "error": None}
        except Exception:
            self.enabled = False

    def _ms(self) -> int:
        return int((time.perf_counter() - self._t0) * 1000)

    def event(self, ev: dict) -> None:
        if not self.enabled or self._closed:
            return
        try:
            self._add(ev)
        except Exception:
            pass

    def _add(self, ev) -> None:
        rec, at = self.rec, self._ms()
        steps = rec["steps"]
        if not isinstance(ev, dict):
            steps.append({"type": "unknown", "at_ms": at, "result_preview": _dumps(ev)[:_PREVIEW]})
            return
        typ = ev.get("type")
        if typ == "step":
            steps.append({"type": "step", "node": _snap(ev.get("node")), "label": _snap(ev.get("label")),
                          "at_ms": at})
        elif typ == "tool_call":
            steps.append({"type": "tool_call", "name": _snap(ev.get("name")), "args": _snap(ev.get("args")),
                          "step": _snap(ev.get("step")), "at_ms": at})
        elif typ == "tool_result":
            name, step, ms = _snap(ev.get("name")), _snap(ev.get("step")), _snap(ev.get("ms"))
            preview = _dumps(ev.get("result"))[:_PREVIEW]
            for s in steps:  # oldest unanswered call of this tool in this step: right for serial and batched calls
                if (s.get("type") == "tool_call" and "result_preview" not in s
                        and s.get("name") == name and s.get("step") == step):
                    s["ms"], s["result_preview"] = ms, preview
                    break
            else:
                steps.append({"type": "tool_result", "name": name, "step": step, "at_ms": at,
                              "ms": ms, "result_preview": preview})
        elif typ == "verify":
            v = _snap(ev)
            if isinstance(v, dict):
                v["at_ms"] = at
            rec["verifier"].append(v)
        elif typ == "final":
            meta = _snap(ev.get("meta"))
            rec["final"] = {"result": _snap(ev.get("result")), "meta": meta}
            if isinstance(meta, dict) and meta.get("model"):
                rec["model"] = meta["model"]
        else:
            steps.append({"type": _str(typ), "at_ms": at, "result_preview": _dumps(ev)[:_PREVIEW]})
        if not rec["model"] and isinstance(ev.get("model"), str):
            rec["model"] = ev["model"]

    def close(self, error: str | None = None) -> None:
        if not self.enabled or self._closed:
            return
        self._closed = True
        try:
            self.rec["total_ms"] = self._ms()
            self.rec["error"] = None if error is None else _str(error)
            line = _dumps(self.rec) + "\n"
            path = trace_path()
            with _LOCK:
                os.makedirs(os.path.dirname(path), exist_ok=True)
                with _open_append(path) as f:
                    f.write(line)
            self.path = path
        except Exception as e:
            _warn(e)

    def __enter__(self) -> "Trace":
        return self

    def __exit__(self, exc_type, exc, tb) -> bool:
        err = None
        if exc_type is not None:
            try:
                err = f"{exc_type.__name__}: {_str(exc)}"
            except Exception:
                err = "error"
        self.close(err)
        return False


# --------------------------------------------------------------------------- CLI
def _latest(folder: str) -> str | None:
    try:
        files = [os.path.join(folder, n) for n in os.listdir(folder)
                 if n.startswith("trace_") and n.endswith(".jsonl")]
        return max(files, key=lambda p: (os.path.getmtime(p), p)) if files else None
    except OSError:
        return None


def _one_line(v, n: int) -> str:
    s = " ".join((v if isinstance(v, str) else _dumps(v)).split())
    return s if len(s) <= n else s[: n - 3] + "..."


def summarise(path: str) -> None:
    recs: list = []
    with open(path, encoding="utf-8", errors="replace") as f:
        for line in f:
            if line.strip():
                try:
                    recs.append(json.loads(line))
                except ValueError:
                    recs.append(None)
    print(f"{path}\n{len(recs)} quer{'y' if len(recs) == 1 else 'ies'}")
    totals, errors = [], 0
    for i, r in enumerate(recs, 1):
        print()
        if not isinstance(r, dict):
            print(f"[{i}] (unreadable line)")
            continue
        fin = r.get("final") if isinstance(r.get("final"), dict) else {}
        res = fin.get("result") if isinstance(fin.get("result"), dict) else {}
        meta = fin.get("meta") if isinstance(fin.get("meta"), dict) else {}
        print(f"[{i}] {r.get('ts', '?')}  model: {r.get('model') or '-'}  history: {r.get('history_len', 0)}")
        print(f"  Q: {_one_line(r.get('query', ''), 220)}")
        tools = [s for s in r.get("steps") or [] if isinstance(s, dict) and s.get("type") in ("tool_call", "tool_result")]
        for s in tools:
            ms = s.get("ms")
            args = f" {_one_line(s['args'], 160)}" if "args" in s else ""
            print(f"  tool {s.get('name')}{args}  [{'?' if ms is None else ms} ms]")
            prev = s.get("result_preview")
            print(f"       -> {'(no result)' if prev is None else _one_line(prev, 120)}")
        if not tools:
            print("  tools: none")
        rounds = [v for v in r.get("verifier") or [] if isinstance(v, dict)]
        for v in rounds:
            bad = v.get("unsupported_claims") or []
            print(f"  verify round {v.get('round', '?')}: supported={v.get('supported')}  action={v.get('action')}"
                  + (f"  unsupported={_one_line(bad, 160)}" if bad else ""))
        if not rounds:
            print("  verify: none")
        print(f"  source: {_one_line(res.get('source', '-'), 160)}")
        print(f"  status: {meta.get('status', '-')}  confidence: {meta.get('confidence', '-')}"
              f"  total: {r.get('total_ms')} ms")
        if res.get("answer"):
            print(f"  A: {_one_line(res['answer'], 220)}")
        if r.get("error"):
            errors += 1
            print(f"  ERROR: {_one_line(r['error'], 300)}")
        if isinstance(r.get("total_ms"), (int, float)):
            totals.append(r["total_ms"])
    if totals:
        print(f"\n{len(recs)} queries, {errors} with error, mean {round(sum(totals) / len(totals))} ms, "
              f"max {max(totals)} ms")


def main(argv: list) -> int:
    for stream in (sys.stdout, sys.stderr):
        try:
            stream.reconfigure(errors="replace")  # a cp1252 pipe must not crash on non-ASCII text
        except Exception:
            pass
    if len(argv) > 1 and argv[1] in ("-h", "--help"):
        print(__doc__)
        return 0
    target = argv[1] if len(argv) > 1 else trace_dir()
    if not os.path.exists(target) and os.path.exists(os.path.join(trace_dir(), target)):
        target = os.path.join(trace_dir(), target)
    path = _latest(target) if os.path.isdir(target) else target
    if not path or not os.path.isfile(path):
        print(f"No trace file found at {target}", file=sys.stderr)
        return 1
    try:
        summarise(path)
    except Exception as e:
        print(f"Could not read {path}: {type(e).__name__}: {e}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
