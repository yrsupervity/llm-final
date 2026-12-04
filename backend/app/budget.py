"""Hard spending cap for the Gemini API key.

Every Gemini call is priced from its token counts and added to a ledger on disk
(.budget/usage.json), so the cap survives restarts and covers the API server, the CLI,
batch runs and evaluation alike. Once spent >= BUDGET_USD, every new call raises
BudgetExceeded *before* anything is sent to Google.

Prices are USD per 1M tokens (paid tier, upper context tier = conservative).
Thinking tokens are billed as output. Verify at https://ai.google.dev/gemini-api/docs/pricing
and override in .env if they change:  PRICE_IN_<prefix>=..  /  PRICE_OUT_<prefix>=..
e.g.  PRICE_IN_GEMINI_3_FLASH=0.5
"""
from __future__ import annotations

import json
import os
import threading
import time
from typing import Any

from . import config

LEDGER = config.ROOT / ".budget" / "usage.json"
_LOCK = threading.Lock()

# prefix -> (input $/1M, output $/1M). Longest matching prefix wins.
PRICES: dict[str, tuple[float, float]] = {
    # gemini-3.8-flash is $0.75 / $3.75 until 2026-12-31, then $1.50 / $7.50 (see price()).
    "gemini-3.8-flash": (0.75, 3.75),
    "gemini-3.5-flash-lite": (0.30, 2.50),
    "gemini-3.1-pro": (4.00, 18.00),
    "gemini-3-pro": (4.00, 18.00),
    "gemini-3-flash": (0.50, 3.00),
    "gemini-2.5-pro": (2.50, 15.00),
    "gemini-2.5-flash-lite": (0.10, 0.40),
    "gemini-2.5-flash": (0.30, 2.50),
    "gemini-2.0-flash-lite": (0.075, 0.30),
    "gemini-2.0-flash": (0.10, 0.40),
    "gemini-embedding-2": (0.20, 0.0),
    "gemini-embedding": (0.15, 0.0),
}
# Announced price rises: (prefix, effective date) -> new price.
PRICE_CHANGES: dict[tuple[str, str], tuple[float, float]] = {
    ("gemini-3.8-flash", "2027-01-01"): (1.50, 7.50),
}
UNKNOWN_PRICE = (4.00, 18.00)        # unknown model -> assume the most expensive


class BudgetExceeded(RuntimeError):
    pass


def _env_price(prefix: str, kind: str) -> float | None:
    v = os.getenv(f"PRICE_{kind}_{prefix.upper().replace('-', '_').replace('.', '_')}")
    return float(v) if v else None


def price(model: str) -> tuple[float, float]:
    for prefix in sorted(PRICES, key=len, reverse=True):
        if model.startswith(prefix):
            pin, pout = PRICES[prefix]
            today = time.strftime("%Y-%m-%d")
            for (p, since), new in sorted(PRICE_CHANGES.items()):
                if p == prefix and today >= since:
                    pin, pout = new
            return (_env_price(prefix, "IN") or pin, _env_price(prefix, "OUT") or pout)
    return UNKNOWN_PRICE


def _empty() -> dict[str, Any]:
    return {"spent_usd": 0.0, "calls": 0, "input_tokens": 0, "output_tokens": 0,
            "by_model": {}, "since": time.strftime("%Y-%m-%d %H:%M:%S")}


def _load() -> dict[str, Any]:
    if LEDGER.exists():
        try:
            return json.loads(LEDGER.read_text())
        except Exception:
            pass
    return _empty()


_ledger = _load()


def _save() -> None:
    LEDGER.parent.mkdir(exist_ok=True)
    tmp = LEDGER.with_suffix(".tmp")
    tmp.write_text(json.dumps(_ledger, indent=2))
    tmp.replace(LEDGER)


def check() -> None:
    """Raise if the cap is reached. Called before every Gemini request."""
    if _ledger["spent_usd"] >= config.BUDGET_USD:
        raise BudgetExceeded(
            f"Gemini budget cap reached: ${_ledger['spent_usd']:.2f} of ${config.BUDGET_USD:.2f} spent. "
            f"Raise BUDGET_USD in .env to continue.")


def record(model: str, input_tokens: int, output_tokens: int) -> float:
    pin, pout = price(model)
    cost = (input_tokens * pin + output_tokens * pout) / 1_000_000
    with _LOCK:
        _ledger["spent_usd"] = round(_ledger["spent_usd"] + cost, 6)
        _ledger["calls"] += 1
        _ledger["input_tokens"] += input_tokens
        _ledger["output_tokens"] += output_tokens
        m = _ledger["by_model"].setdefault(model, {"calls": 0, "usd": 0.0})
        m["calls"] += 1
        m["usd"] = round(m["usd"] + cost, 6)
        _save()
    return cost


def record_response(model: str, um: Any) -> float:
    """Price a google-genai usage_metadata object (thinking tokens count as output)."""
    if um is None:
        return 0.0
    tin = (um.prompt_token_count or 0) + (getattr(um, "tool_use_prompt_token_count", 0) or 0)
    tout = (um.candidates_token_count or 0) + (getattr(um, "thoughts_token_count", 0) or 0)
    return record(model, tin, tout)


def status() -> dict[str, Any]:
    with _LOCK:
        s = json.loads(json.dumps(_ledger))
    s["cap_usd"] = config.BUDGET_USD
    s["remaining_usd"] = round(max(config.BUDGET_USD - s["spent_usd"], 0.0), 4)
    s["exceeded"] = s["spent_usd"] >= config.BUDGET_USD
    return s
