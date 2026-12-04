"""Loads the active problem YAML and turns its output spec into a Pydantic model.

On exam day you mostly edit the YAML, not this file.
"""
from __future__ import annotations

from enum import Enum
from pathlib import Path
from typing import Any, Literal, Optional

import yaml
from pydantic import BaseModel, Field, create_model

from . import config


class FieldSpec(BaseModel):
    name: str
    type: Literal["string", "integer", "number", "boolean", "list"] = "string"
    description: str = ""
    enum: Optional[list[str]] = None


class DataSpec(BaseModel):
    docs_dir: Optional[str] = None            # RAG: folder of .pdf/.txt/.md/.docx/.html
    tables: list[str] = []                    # Agent: CSV/XLSX files exposed as SQL tables
    input_file: Optional[str] = None          # Batch input (CSV/XLSX) for the final output
    id_column: str = "id"
    text_column: str = "text"


class RagSpec(BaseModel):
    chunk_size: int = 800                     # characters
    chunk_overlap: int = 150
    top_k: int = 4


class AgentSpec(BaseModel):
    max_steps: int = 6
    tools: list[str] = ["sql_query", "describe_tables"]


class OutputSpec(BaseModel):
    path: str = "outputs/submission.csv"
    format: Literal["csv", "json", "jsonl"] = "csv"
    fields: list[FieldSpec] = [FieldSpec(name="answer")]


class EvalSpec(BaseModel):
    testset: Optional[str] = None
    use_llm_judge: bool = True


class Problem(BaseModel):
    title: str = "LLM Exam App"
    subtitle: str = ""
    problem_statement: str = ""
    mode: Literal["rag", "agent", "extract"] = "rag"
    data: DataSpec = DataSpec()
    rag: RagSpec = RagSpec()
    agent: AgentSpec = AgentSpec()
    output: OutputSpec = OutputSpec()
    eval: EvalSpec = EvalSpec()
    system_prompt: str = "You are a precise, helpful assistant."
    few_shot: list[dict[str, Any]] = []
    engine: str = "default"                   # "atlas" -> the exam assistant in ../assistant.py
    sample_questions: list[str] = []

    @property
    def answer_fields(self) -> list[FieldSpec]:
        """Output fields the model must produce (everything except the id column)."""
        return [f for f in self.output.fields if f.name != self.data.id_column]

    def path(self, rel: Optional[str]) -> Optional[Path]:
        return (config.ROOT / rel) if rel else None


_PY_TYPES = {"string": str, "integer": int, "number": float, "boolean": bool, "list": list[str]}


def build_output_model(fields: list[FieldSpec]) -> type[BaseModel]:
    """Dynamic Pydantic model -> used as Gemini response_schema AND to validate output rows."""
    defs: dict[str, Any] = {}
    for f in fields:
        if f.enum:
            py_t: Any = Enum(f.name.title().replace("_", ""), {v: v for v in f.enum}, type=str)
        else:
            py_t = _PY_TYPES[f.type]
        defs[f.name] = (py_t, Field(..., description=f.description or f.name))
    return create_model("OutputRow", **defs)


_problem: Optional[Problem] = None
_problem_file: Path = config.PROBLEM_FILE


UNCONFIGURED = Problem(
    title="No problem configured yet",
    subtitle="Run: python main.py new --mode rag|agent|extract --data <path>",
    problem_statement="Put the dataset in data/, then generate a problem file with `python main.py new`. "
                      "It fills in paths, columns and output fields for you.",
)


def load(path: Optional[Path] = None) -> Problem:
    """Load the problem YAML. Falls back to the first file in problems/, then to a placeholder."""
    global _problem, _problem_file
    _problem_file = Path(path) if path else _problem_file
    if not _problem_file.exists():
        others = available()
        if not others:
            _problem = UNCONFIGURED
            return _problem
        _problem_file = config.ROOT / others[0]
    with open(_problem_file, encoding="utf-8") as fh:
        _problem = Problem(**yaml.safe_load(fh))
    return _problem


def is_configured() -> bool:
    return get() is not UNCONFIGURED


def get() -> Problem:
    return _problem or load()


def current_file() -> Path:
    return _problem_file


def available() -> list[str]:
    return sorted(str(p.relative_to(config.ROOT)).replace("\\", "/")
                  for p in (config.ROOT / "problems").glob("*.yaml"))
