"""Tools the agent can call. Each tool = a Python function + a JSON-schema declaration.

Gemini never executes anything itself: it returns a function_call {name, args}, WE run the
function, and send the result back. That's the whole idea of tool calling.
"""
from __future__ import annotations

import json
from typing import Any, Callable

import duckdb
import sqlglot
from sqlglot import exp

from . import data, problem

_con: duckdb.DuckDBPyConnection | None = None
_con_key: str = ""


def con() -> duckdb.DuckDBPyConnection:
    """In-memory DuckDB with every table from problem.data.tables registered by file name."""
    global _con, _con_key
    p = problem.get()
    key = "|".join(p.data.tables)
    if _con is None or key != _con_key:
        _con = duckdb.connect()
        for t in p.data.tables:
            path = p.path(t)
            _con.register(data.table_name(path), data.load_table(path))
        _con_key = key
    return _con


# --------------------------------------------------------------------------- safety
class UnsafeSQL(ValueError):
    pass


def validate_sql(sql: str, max_rows: int = 200) -> str:
    """sqlglot parses the AI-written SQL: exactly one read-only SELECT, auto LIMIT."""
    try:
        stmts = sqlglot.parse(sql, read="duckdb")
    except sqlglot.errors.ParseError as e:
        raise UnsafeSQL(f"SQL does not parse: {e}") from e
    if len(stmts) != 1 or stmts[0] is None:
        raise UnsafeSQL("Exactly one statement allowed.")
    tree = stmts[0]
    if not isinstance(tree, (exp.Select, exp.Union, exp.With, exp.Subquery)) and not tree.find(exp.Select):
        raise UnsafeSQL("Only SELECT queries are allowed.")
    banned = (exp.Insert, exp.Update, exp.Delete, exp.Drop, exp.Create, exp.Alter, exp.Command)
    if any(tree.find(b) for b in banned):
        raise UnsafeSQL("Write/DDL operations are not allowed.")
    if isinstance(tree, exp.Select) and not tree.args.get("limit"):
        tree = tree.limit(max_rows)
    return tree.sql(dialect="duckdb")


# --------------------------------------------------------------------------- tools
def describe_tables() -> dict:
    out = {}
    for (name,) in con().execute("SHOW TABLES").fetchall():
        cols = con().execute(f'DESCRIBE "{name}"').fetchall()
        sample = con().execute(f'SELECT * FROM "{name}" LIMIT 3').df()
        out[name] = {"columns": {c[0]: c[1] for c in cols},
                     "rows": con().execute(f'SELECT COUNT(*) FROM "{name}"').fetchone()[0],
                     "sample": json.loads(sample.to_json(orient="records", date_format="iso"))}
    return out


def sql_query(query: str) -> dict:
    safe = validate_sql(query)
    df = con().execute(safe).df()
    return {"sql": safe, "row_count": len(df),
            "rows": json.loads(df.head(50).to_json(orient="records", date_format="iso"))}


def search_docs(query: str) -> dict:
    from . import rag
    hits = rag.get_index().search(query, problem.get().rag.top_k)
    return {"results": [{"source": h["source"], "page": h["page"], "text": h["text"][:800]} for h in hits]}


REGISTRY: dict[str, tuple[Callable[..., Any], dict]] = {
    "describe_tables": (describe_tables, {
        "name": "describe_tables",
        "description": "List all SQL tables with their columns, types, row counts and 3 sample rows. "
                       "Call this first if you don't know the schema.",
        "parameters": {"type": "object", "properties": {}},
    }),
    "sql_query": (sql_query, {
        "name": "sql_query",
        "description": "Run ONE read-only DuckDB SQL SELECT over the tables and get rows back. "
                       "Use it for filtering, aggregation, ranking, joins and any numeric answer.",
        "parameters": {"type": "object", "properties": {
            "query": {"type": "string", "description": "A single DuckDB SELECT statement."}},
            "required": ["query"]},
    }),
    "search_docs": (search_docs, {
        "name": "search_docs",
        "description": "Semantic search over the document collection; returns the most relevant passages.",
        "parameters": {"type": "object", "properties": {
            "query": {"type": "string", "description": "What to search for."}}, "required": ["query"]},
    }),
}


def enabled() -> list[str]:
    return [t for t in problem.get().agent.tools if t in REGISTRY]


def declarations() -> list[dict]:
    return [REGISTRY[t][1] for t in enabled()]


def run_tool(name: str, args: dict) -> Any:
    if name not in REGISTRY:
        return {"error": f"unknown tool {name}"}
    try:
        return REGISTRY[name][0](**args)
    except Exception as e:               # errors go back to the model so it can self-correct
        return {"error": f"{type(e).__name__}: {e}"}
