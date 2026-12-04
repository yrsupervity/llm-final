"""Thin Gemini wrapper (google-genai SDK).

Why a wrapper? One place for: model + fallback model, retries, thinking level,
JSON/structured output, streaming, tool calling, embeddings and token accounting.
LLM_PROVIDER=mock gives deterministic fake answers so the UI and tests run offline.
"""
from __future__ import annotations

import json
import re
import time
from dataclasses import dataclass, field
from enum import Enum as Enum_
from typing import Any, Iterator, Optional

import numpy as np
from pydantic import BaseModel

from . import budget, config

USAGE = {"calls": 0, "input_tokens": 0, "output_tokens": 0}

_client = None


def client():
    global _client
    if _client is None:
        from google import genai
        if not config.GEMINI_API_KEY:
            raise RuntimeError("GEMINI_API_KEY missing. Put it in .env, or set LLM_PROVIDER=mock.")
        _client = genai.Client(api_key=config.GEMINI_API_KEY)
    return _client


def is_mock() -> bool:
    return config.LLM_PROVIDER == "mock"


# --------------------------------------------------------------------------- config helpers
def _gen_config(system: Optional[str] = None, schema: Any = None, tools: Any = None,
                model: str = "", temperature: Optional[float] = None):
    from google.genai import types
    kw: dict[str, Any] = {}
    # Google recommends leaving Gemini 3 at its default temperature (1.0); lower values can cause
    # looping / degraded reasoning. Older models get our configured (low) temperature.
    if not model.startswith("gemini-3"):
        kw["temperature"] = config.TEMPERATURE if temperature is None else temperature
    if system:
        kw["system_instruction"] = system
    if schema is not None:
        kw["response_mime_type"] = "application/json"
        kw["response_schema"] = schema
    if tools:
        kw["tools"] = tools
        kw["automatic_function_calling"] = types.AutomaticFunctionCallingConfig(disable=True)
    # Thinking level only on the primary model: not every fallback model accepts it.
    if model == config.MODEL and model.startswith("gemini-3") and config.THINKING_LEVEL:
        kw["thinking_config"] = types.ThinkingConfig(thinking_level=config.THINKING_LEVEL)
    return types.GenerateContentConfig(**kw)


def _track(resp, model: str) -> None:
    USAGE["calls"] += 1
    um = getattr(resp, "usage_metadata", None)
    if um:
        USAGE["input_tokens"] += um.prompt_token_count or 0
        USAGE["output_tokens"] += (um.candidates_token_count or 0) + (getattr(um, "thoughts_token_count", 0) or 0)
    budget.record_response(model, um)


def _call(fn, retries: int = 2):
    """Try primary model with retries, then the fallback model. Refuses if the budget cap is hit."""
    last: Exception | None = None
    for model in [config.MODEL, config.FALLBACK_MODEL]:
        if not model:
            continue
        for attempt in range(retries):
            budget.check()
            try:
                return fn(model)
            except budget.BudgetExceeded:
                raise
            except Exception as e:  # rate limit / overload / model not found
                last = e
                msg = str(e)
                if any(code in msg for code in ("404", "NOT_FOUND", "400", "INVALID_ARGUMENT")):
                    break                       # don't retry a bad model name, go to fallback
                time.sleep(1.5 * (attempt + 1))
    raise RuntimeError(f"Gemini call failed: {last}")


# --------------------------------------------------------------------------- public API
def generate(prompt: str | list, system: Optional[str] = None, temperature: Optional[float] = None) -> str:
    if is_mock():
        return _mock_text(prompt)

    def run(model):
        r = client().models.generate_content(model=model, contents=prompt,
                                             config=_gen_config(system, model=model, temperature=temperature))
        _track(r, model)
        return r.text or ""
    return _call(run)


def generate_json(prompt: str, schema: type[BaseModel], system: Optional[str] = None) -> dict:
    """Structured output: Gemini is forced to return JSON matching the Pydantic schema."""
    if is_mock():
        return _mock_json(prompt, schema)

    def run(model):
        r = client().models.generate_content(model=model, contents=prompt,
                                             config=_gen_config(system, schema=schema, model=model, temperature=0))
        _track(r, model)
        if r.parsed is not None:
            return r.parsed.model_dump(mode="json")
        return schema.model_validate_json(_strip_fences(r.text)).model_dump(mode="json")
    return _call(run)


def stream(prompt: str | list, system: Optional[str] = None) -> Iterator[str]:
    if is_mock():
        for word in _mock_text(prompt).split(" "):
            time.sleep(0.02)
            yield word + " "
        return
    model = config.MODEL
    budget.check()
    last = None                                  # usage_metadata arrives on the final chunk
    try:
        it = client().models.generate_content_stream(model=model, contents=prompt,
                                                     config=_gen_config(system, model=model))
        for chunk in it:
            last = chunk
            if chunk.text:
                yield chunk.text
    except Exception:
        if last is not None:
            _track(last, model)                  # bill what was already streamed
        yield generate(prompt, system)          # non-streaming call with fallback model
        return
    if last is not None:
        _track(last, model)


@dataclass
class ToolStep:
    text: str = ""
    calls: list[dict] = field(default_factory=list)   # [{"name":..., "args":{...}}]
    raw: Any = None                                   # model Content, appended back to history


def tool_step(history: list, system: str, declarations: list[dict]) -> ToolStep:
    """One turn of native Gemini function calling. The agent loop lives in agent.py."""
    if is_mock():
        return _mock_tool_step(history, declarations)
    from google.genai import types
    tools = [types.Tool(function_declarations=[types.FunctionDeclaration(**d) for d in declarations])]

    def run(model):
        r = client().models.generate_content(model=model, contents=history,
                                             config=_gen_config(system, tools=tools, model=model, temperature=0))
        _track(r, model)
        calls = [{"name": fc.name, "args": dict(fc.args or {})} for fc in (r.function_calls or [])]
        raw = r.candidates[0].content if r.candidates else None
        text = "" if calls else (r.text or "")
        return ToolStep(text=text, calls=calls, raw=raw)
    return _call(run)


def user_content(text: str):
    if is_mock():
        return {"role": "user", "text": text}
    from google.genai import types
    return types.Content(role="user", parts=[types.Part.from_text(text=text)])


def tool_results_content(results: list[tuple[str, Any]]):
    if is_mock():
        return {"role": "tool", "results": results}
    from google.genai import types
    parts = [types.Part.from_function_response(name=n, response={"result": r}) for n, r in results]
    return types.Content(role="user", parts=parts)


# --------------------------------------------------------------------------- embeddings
class Embedder:
    """Gemini embeddings, or a TF-IDF fallback that works fully offline."""

    def __init__(self, provider: str | None = None):
        self.provider = provider or ("tfidf" if is_mock() else config.EMBED_PROVIDER)
        self._tfidf = None

    def fit(self, corpus: list[str]) -> "Embedder":
        if self.provider == "tfidf":
            from sklearn.feature_extraction.text import TfidfVectorizer
            self._tfidf = TfidfVectorizer(ngram_range=(1, 2), sublinear_tf=True, stop_words="english")
            self._tfidf.fit(corpus)
        return self

    def encode(self, texts: list[str], is_query: bool = False) -> np.ndarray:
        if self.provider == "tfidf":
            m = self._tfidf.transform(texts).toarray().astype("float32")
        else:
            m = self._gemini_embed(texts, is_query)
        norms = np.linalg.norm(m, axis=1, keepdims=True)
        return m / np.clip(norms, 1e-9, None)

    @staticmethod
    def _gemini_embed(texts: list[str], is_query: bool) -> np.ndarray:
        from google.genai import types
        out: list[list[float]] = []
        task = "RETRIEVAL_QUERY" if is_query else "RETRIEVAL_DOCUMENT"
        for i in range(0, len(texts), 100):
            budget.check()
            # The embed API doesn't return token counts; estimate ~4 chars per token.
            budget.record(config.EMBED_MODEL, sum(len(t) for t in texts[i:i + 100]) // 4 + 1, 0)
            r = client().models.embed_content(model=config.EMBED_MODEL, contents=texts[i:i + 100],
                                              config=types.EmbedContentConfig(task_type=task))
            out.extend(e.values for e in r.embeddings)
        return np.array(out, dtype="float32")


# --------------------------------------------------------------------------- utils + mock
def _strip_fences(s: str) -> str:
    return re.sub(r"^```(?:json)?|```$", "", (s or "").strip(), flags=re.M).strip()


def _prompt_text(prompt) -> str:
    return prompt if isinstance(prompt, str) else json.dumps(prompt, default=str)


def _mock_text(prompt) -> str:
    p = _prompt_text(prompt)
    if "SCORE" in p and "JSON" in p:
        return '{"score": 4, "reason": "mock judge"}'
    ctx = re.search(r"CONTEXT:\s*(.+?)(?:QUESTION:|$)", p, flags=re.S)
    if ctx:
        first = re.sub(r"\[\d+\]|\s+", " ", ctx.group(1)).strip()[:280]
        return f"(mock answer) Based on the documents: {first} [1]"
    return "(mock answer) Set LLM_PROVIDER=gemini and add GEMINI_API_KEY for real answers."


def _mock_json(prompt: str, schema: type[BaseModel]) -> dict:
    p = prompt.lower().rsplit("input:", 1)[-1]
    out: dict[str, Any] = {}
    for name, f in schema.model_fields.items():
        ann = f.annotation
        if isinstance(ann, type) and issubclass(ann, Enum_):
            vals = [e.value for e in ann]
            hit = next((v for v in vals if v.lower() in p), None)
            if name == "sentiment":
                neg = any(w in p for w in ("broke", "terrible", "worst", "refund", "late", "disappoint", "poor"))
                pos = any(w in p for w in ("love", "great", "excellent", "perfect", "amazing", "good"))
                hit = "negative" if neg else "positive" if pos else "neutral"
                hit = hit if hit in vals else vals[0]
            out[name] = hit or vals[0]
        elif ann is int:
            out[name] = 3
        elif ann is float:
            out[name] = 0.5
        elif ann is bool:
            out[name] = False
        elif ann == list[str]:
            out[name] = []
        else:
            out[name] = f"mock {name}"
    return out



def _mock_tool_step(history: list, declarations: list[dict]) -> ToolStep:
    tool_turns = [h for h in history if isinstance(h, dict) and h.get("role") == "tool"]
    if not tool_turns and declarations:
        return ToolStep(calls=[{"name": declarations[0]["name"], "args": {}}], raw={"role": "model"})
    last = json.dumps(tool_turns[-1]["results"], default=str)[:300] if tool_turns else ""
    return ToolStep(text=f"(mock agent) I looked at the data. Tool output: {last}", raw={"role": "model"})
