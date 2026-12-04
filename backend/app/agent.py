"""ReAct-style agent on Gemini native function calling.

loop:
  1. send history + tool declarations to Gemini
  2. if it returns function_calls -> run each tool, append results, go to 1
  3. if it returns text -> that's the final answer
  max_steps stops runaway loops.
"""
from __future__ import annotations

import json
import time
from typing import Iterator

from . import llm, problem, tools

AGENT_RULES = """You are a data analyst agent. Use the tools to get facts; never invent numbers.
Plan briefly, call tools, check results, and fix your SQL if a tool returns an error.
Final answer: short, direct, include the key numbers, and mention which table(s) you used."""


def run(question: str) -> Iterator[dict]:
    p = problem.get()
    system = f"{p.system_prompt}\n\n{AGENT_RULES}"
    history: list = [llm.user_content(question)]
    decls = tools.declarations()
    for step in range(1, p.agent.max_steps + 1):
        yield {"type": "step", "node": "plan", "label": f"Thinking (step {step})"}
        out = llm.tool_step(history, system, decls)
        if out.raw is not None:
            history.append(out.raw)
        if not out.calls:
            yield {"type": "step", "node": "answer", "label": "Writing final answer"}
            yield {"type": "token", "text": out.text}
            return
        results = []
        for call in out.calls:
            yield {"type": "tool_call", "name": call["name"], "args": call["args"], "step": step}
            t0 = time.time()
            res = tools.run_tool(call["name"], call["args"])
            yield {"type": "tool_result", "name": call["name"], "step": step,
                   "ms": int((time.time() - t0) * 1000), "result": _preview(res)}
            results.append((call["name"], res))
        history.append(llm.tool_results_content(results))
    yield {"type": "token", "text": "I hit the step limit before finishing. Try a more specific question."}


def answer(question: str) -> dict:
    t0 = time.time()
    text, trace = "", []
    for ev in run(question):
        if ev["type"] == "token":
            text += ev["text"]
        elif ev["type"] in ("tool_call", "tool_result"):
            trace.append(ev)
    calls = [e for e in trace if e["type"] == "tool_call"]
    return {"answer": text.strip(), "trace": trace, "tools_used": [c["name"] for c in calls],
            "steps": len(calls), "latency_ms": int((time.time() - t0) * 1000)}


def _preview(res, limit: int = 1500):
    s = json.dumps(res, default=str)
    return res if len(s) <= limit else {"truncated": s[:limit] + "..."}
