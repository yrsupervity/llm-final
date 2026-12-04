"""Structured extraction / classification: text in -> JSON matching the output schema out.

Gemini's response_schema forces valid JSON; Pydantic validates it again.
Few-shot examples from the YAML are added to the prompt to steer labels.
"""
from __future__ import annotations

import json
import time
from typing import Iterator

from . import llm, problem

EXTRACT_RULES = """Extract the requested fields from the INPUT. Use only what the text supports.
For label fields pick exactly one allowed value. If something is missing use an empty string,
0 or an empty list rather than guessing."""


def _prompt(text: str) -> str:
    p = problem.get()
    shots = "\n\n".join(f"INPUT: {s['input']}\nOUTPUT: {json.dumps(s['output'])}" for s in p.few_shot)
    fields = "\n".join(f"- {f.name} ({f.type}{', one of ' + str(f.enum) if f.enum else ''}): {f.description}"
                       for f in p.answer_fields)
    return (f"{EXTRACT_RULES}\n\nFIELDS:\n{fields}\n\n"
            + (f"EXAMPLES:\n{shots}\n\n" if shots else "")
            + f"INPUT: {text}\nOUTPUT:")


def extract_one(text: str) -> dict:
    p = problem.get()
    schema = problem.build_output_model(p.answer_fields)
    t0 = time.time()
    out = llm.generate_json(_prompt(text), schema, system=p.system_prompt)
    out = schema.model_validate(out).model_dump(mode="json")      # second validation layer
    return {"fields": out, "latency_ms": int((time.time() - t0) * 1000)}


def stream(text: str) -> Iterator[dict]:
    yield {"type": "step", "node": "prompt", "label": "Building schema + few-shot prompt"}
    yield {"type": "step", "node": "generate", "label": "Gemini structured output"}
    res = extract_one(text)
    yield {"type": "step", "node": "validate", "label": "Validated with Pydantic"}
    yield {"type": "fields", "fields": res["fields"]}
    yield {"type": "token", "text": "```json\n" + json.dumps(res["fields"], indent=2) + "\n```"}
