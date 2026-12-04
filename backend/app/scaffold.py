"""Exam-day accelerators.

  inspect  : understand an unknown dataset in seconds (columns, types, nulls, samples, docs)
  new      : generate problems/<name>.yaml from the data (paths, id/text columns, label fields)
  testset  : let Gemini DRAFT test cases from the data — you verify/edit the gold answers
"""
from __future__ import annotations

import json
import random
import re
import shutil
from pathlib import Path
from typing import Optional

import pandas as pd
from pydantic import BaseModel, Field

from . import config, data, llm, problem

TABLE_EXT = {".csv", ".xlsx", ".xls", ".json", ".jsonl", ".tsv"}
TEMPLATES = config.ROOT / "problems" / "templates"


# --------------------------------------------------------------------------- helpers
def _files(path: Path) -> list[Path]:
    return [path] if path.is_file() else sorted(p for p in path.rglob("*") if p.is_file())


def _read(path: Path) -> pd.DataFrame:
    return pd.read_csv(path, sep="\t") if path.suffix.lower() == ".tsv" else data.load_table(path)


def _is_text(s: pd.Series) -> bool:
    return pd.api.types.is_object_dtype(s) or pd.api.types.is_string_dtype(s)


def _rel(p: Path) -> str:
    try:
        return str(p.resolve().relative_to(config.ROOT)).replace("\\", "/")
    except ValueError:
        return str(p)


def guess_id(df: pd.DataFrame) -> str:
    for c in df.columns:
        if re.fullmatch(r"(?i)(id|uid|key|.*_id|.*id)", str(c)) and df[c].is_unique:
            return str(c)
    return str(df.columns[0])


def guess_text(df: pd.DataFrame, exclude: str = "") -> str:
    for pref in ("question", "query", "text", "review", "content", "body", "description", "message", "prompt"):
        for c in df.columns:
            if pref in str(c).lower() and c != exclude:
                return str(c)
    obj = [c for c in df.columns if _is_text(df[c]) and c != exclude]
    if not obj:
        return str(df.columns[-1])
    return str(max(obj, key=lambda c: df[c].astype(str).str.len().mean()))


def label_columns(df: pd.DataFrame, skip: set[str]) -> dict[str, list[str]]:
    """Low-cardinality text columns look like class labels (e.g. sentiment, category)."""
    out = {}
    for c in df.columns:
        if c in skip or not _is_text(df[c]):
            continue
        vals = df[c].dropna().astype(str).str.strip().unique()
        if 2 <= len(vals) <= 15 and len(vals) < 0.5 * max(len(df), 1):
            out[str(c)] = sorted(vals.tolist())
    return out


# --------------------------------------------------------------------------- inspect
def inspect(path: str) -> str:
    root = Path(path)
    if not root.exists():
        raise FileNotFoundError(path)
    lines = [f"📂 {root}  ({'folder' if root.is_dir() else 'file'})", ""]
    tables, docs, other = [], [], []
    for f in _files(root):
        ext = f.suffix.lower()
        (tables if ext in TABLE_EXT else docs if ext in data.DOC_EXT else other).append(f)

    for f in tables:
        try:
            df = _read(f)
        except Exception as e:
            lines.append(f"⚠ {f.name}: cannot read ({e})")
            continue
        idc = guess_id(df)
        lines += [f"📊 TABLE {f.name}: {len(df):,} rows × {len(df.columns)} cols   "
                  f"(guess id={idc!r}, text={guess_text(df, idc)!r})"]
        for c in df.columns:
            s = df[c]
            sample = ", ".join(map(str, s.dropna().astype(str).str.slice(0, 40).unique()[:3]))
            lines.append(f"   - {str(c):<24} {str(s.dtype):<10} nulls={int(s.isna().sum()):<5} "
                         f"unique={s.nunique():<6} e.g. {sample}")
        labels = label_columns(df, {idc})
        if labels:
            lines.append(f"   ↳ label-like columns: " + "; ".join(f"{k}={v}" for k, v in labels.items()))
        lines.append("")

    if docs:
        total = 0
        lines.append(f"📄 DOCUMENTS: {len(docs)} files")
        for f in docs[:40]:
            try:
                parts = data._read_doc(f, f.parent)
                chars = sum(len(p["text"]) for p in parts)
                total += chars
                lines.append(f"   - {f.name:<40} {len(parts):>3} page(s)  {chars:>8,} chars")
            except Exception as e:
                lines.append(f"   - {f.name}: unreadable ({e})")
        lines.append(f"   ≈ {total:,} chars → ~{total // 800 + 1} chunks at 800 chars")
        lines.append("")
    if other:
        lines.append("❔ other files: " + ", ".join(f.name for f in other[:20]))

    lines.append(suggest_mode(tables, docs))
    return "\n".join(lines)


def suggest_mode(tables: list[Path], docs: list[Path]) -> str:
    if docs and not tables:
        return "💡 Suggested mode: rag  (documents only)"
    if tables and docs:
        return "💡 Suggested mode: agent with tools [describe_tables, sql_query, search_docs] (tables + documents)"
    if tables:
        return ("💡 Suggested mode: agent if the task asks aggregate questions about the table(s); "
                "extract if each row must be labelled / turned into fields.")
    return "💡 No readable data found."


# --------------------------------------------------------------------------- new
def new(mode: str, data_path: str, name: str = "exam", title: str = "", questions: Optional[str] = None,
        force: bool = False) -> Path:
    src = Path(data_path)
    if not src.exists():
        raise FileNotFoundError(data_path)
    # keep everything inside the project so the submission zip is self-contained
    if not src.resolve().is_relative_to(config.ROOT):
        dest = config.ROOT / "data" / name / ("" if src.is_dir() else src.name)
        dest.parent.mkdir(parents=True, exist_ok=True)
        (shutil.copytree if src.is_dir() else shutil.copy2)(src, dest, **({"dirs_exist_ok": True} if src.is_dir() else {}))
        print(f"↪ copied data into {_rel(dest)}")
        src = dest

    out = config.ROOT / "problems" / f"{name}.yaml"
    if out.exists() and not force:
        raise FileExistsError(f"{_rel(out)} exists — use --force to overwrite")

    subs = {"name": name, "title": title or name.replace("_", " ").title(), "input_file": "null",
            "id_column": "id", "text_column": "question", "docs_dir": "null", "tables": "", "fields": "",
            "column_notes": ""}
    q_df = None
    if questions:
        q_path = Path(questions)
        if not q_path.resolve().is_relative_to(config.ROOT):
            dest = config.ROOT / "data" / name / q_path.name
            dest.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(q_path, dest)
            q_path = dest
        q_df = _read(q_path)
        subs["input_file"] = _rel(q_path)
        subs["id_column"] = guess_id(q_df)
        subs["text_column"] = guess_text(q_df, subs["id_column"])

    testset_cols = ["question", "expected_answer", "expected_source"]
    if mode == "rag":
        subs["docs_dir"] = _rel(src if src.is_dir() else src.parent)
    elif mode == "agent":
        tables = [f for f in _files(src) if f.suffix.lower() in TABLE_EXT]
        if not tables:
            raise ValueError("No CSV/XLSX/JSON tables found for agent mode")
        subs["tables"] = "\n".join(f"    - {_rel(t)}" for t in tables)
        notes = []
        for t in tables[:5]:
            df = _read(t)
            notes.append(f"{data.table_name(t)}({', '.join(map(str, df.columns[:15]))})")
        subs["column_notes"] = "; ".join(notes)
        testset_cols = ["question", "expected_answer", "expected_tool"]
    elif mode == "extract":
        f = src if src.is_file() else next(p for p in _files(src) if p.suffix.lower() in TABLE_EXT)
        df = _read(f)
        idc = guess_id(df)
        txt = guess_text(df, idc)
        subs.update(input_file=_rel(f), id_column=idc, text_column=txt)
        labels = label_columns(df, {idc, txt})
        fields = [f"    - {{name: {k}, enum: {json.dumps(v)}, description: \"TODO\"}}" for k, v in labels.items()]
        if not fields:
            fields = ['    - {name: label, enum: ["TODO_a", "TODO_b"], description: "TODO"}']
        fields.append('    - {name: summary, description: "One short sentence summary"}')
        subs["fields"] = "\n".join(fields)
        testset_cols = [idc, txt] + (list(labels) or ["label"])
        if labels:
            print(f"✔ found label columns {list(labels)} — the input already has gold labels; "
                  f"`python main.py testset` will reuse them.")
    else:
        raise ValueError("mode must be rag | agent | extract")

    text = (TEMPLATES / f"{mode}.yaml").read_text(encoding="utf-8")
    for k, v in subs.items():
        text = text.replace("{{" + k + "}}", str(v))
    out.write_text(text, encoding="utf-8")

    ts = config.ROOT / "eval" / f"{name}_testset.csv"
    ts.parent.mkdir(exist_ok=True)
    if not ts.exists():
        pd.DataFrame(columns=testset_cols).to_csv(ts, index=False)
    _set_env("PROBLEM_FILE", _rel(out))
    return out


def _set_env(key: str, value: str) -> None:
    env = config.ROOT / ".env"
    if not env.exists():
        example = config.ROOT / ".env.example"
        env.write_text(example.read_text() if example.exists() else "", encoding="utf-8")
    lines = env.read_text(encoding="utf-8").splitlines()
    hit = False
    for i, line in enumerate(lines):
        if line.split("=", 1)[0].strip() == key:
            lines[i] = f"{key}={value}"
            hit = True
    if not hit:
        lines.append(f"{key}={value}")
    env.write_text("\n".join(lines) + "\n", encoding="utf-8")


# --------------------------------------------------------------------------- testset drafting
class QA(BaseModel):
    question: str = Field(..., description="A realistic user question answerable from the passage")
    answer: str = Field(..., description="The correct, concise answer, taken from the passage")


class SQLCase(BaseModel):
    question: str = Field(..., description="A realistic business question about the data")
    sql: str = Field(..., description="One DuckDB SELECT that answers it exactly")


class SQLCases(BaseModel):
    cases: list[SQLCase]


def draft_testset(n: int = 15, seed: int = 7) -> tuple[Path, int]:
    """Writes a DRAFT test set. Always review the gold answers before trusting the metrics."""
    p = problem.get()
    random.seed(seed)
    target = p.path(p.eval.testset) or config.ROOT / "eval" / "testset.csv"
    if target.exists() and len(pd.read_csv(target)) > 0:
        target = target.with_name(target.stem + "_draft.csv")
    rows: list[dict] = []

    if p.mode == "rag":
        from . import rag
        chunks = [c for c in rag.get_index().chunks if len(c["text"]) > 200]
        for c in random.sample(chunks, min(n, len(chunks))):
            qa = llm.generate_json(
                "Write ONE question a real user would ask that is answered by this passage, and its answer. "
                f"Do not mention 'the passage'.\n\nPASSAGE:\n{c['text']}", QA)
            rows.append({"question": qa["question"], "expected_answer": qa["answer"],
                         "expected_source": Path(c["source"]).stem})

    elif p.mode == "agent":
        from . import tools
        schema = json.dumps(tools.describe_tables(), default=str)[:12000]
        res = llm.generate_json(
            f"Write {n + 5} diverse business questions about these tables (filters, group-by, top-N, "
            f"percentages, time trends, joins) and one DuckDB SELECT answering each exactly.\n\n{schema}",
            SQLCases)
        for case in (res.get("cases") if isinstance(res.get("cases"), list) else []):
            try:
                out = tools.sql_query(case["sql"])
            except Exception:
                continue
            if not out["rows"]:
                continue
            ans = _render_rows(out["rows"])
            rows.append({"question": case["question"], "expected_answer": ans, "expected_tool": "sql_query",
                         "gold_sql": out["sql"]})
            if len(rows) >= n:
                break

    else:  # extract
        df = data.load_table(p.path(p.data.input_file))
        sample = df.sample(min(n, len(df)), random_state=seed)
        fields = p.answer_fields
        has_gold = all(f.name in df.columns for f in fields if f.enum)
        from . import extract
        for _, r in sample.iterrows():
            row = {p.data.id_column: r[p.data.id_column], p.data.text_column: r[p.data.text_column]}
            if has_gold:
                row.update({f.name: r[f.name] for f in fields if f.name in df.columns})
            else:   # silver labels from the model — you MUST correct them by hand
                row.update({k: v for k, v in extract.extract_one(str(r[p.data.text_column]))["fields"].items()
                            if any(f.name == k and f.enum for f in fields)})
            rows.append(row)
        if not has_gold:
            print("⚠ No gold labels in the data: labels were drafted by the model. Correct them by hand, "
                  "otherwise the evaluation only measures agreement with itself.")

    target.parent.mkdir(exist_ok=True)
    pd.DataFrame(rows).to_csv(target, index=False)
    return target, len(rows)


def _render_rows(rows: list[dict]) -> str:
    if len(rows) == 1:
        return "; ".join(f"{k}: {_num(v)}" for k, v in rows[0].items())
    return " | ".join(", ".join(str(_num(v)) for v in r.values()) for r in rows[:10])


def _num(v):
    return f"{v:,.2f}" if isinstance(v, float) else v
