"""Central settings. Everything tunable lives here or in the active problem YAML."""
from __future__ import annotations

import os
from pathlib import Path

from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parents[2]          # exam-app/
load_dotenv(ROOT / ".env")
load_dotenv(ROOT / "backend" / ".env")


def _env(key: str, default: str = "") -> str:
    return os.getenv(key, default).strip()


# ---- LLM -----------------------------------------------------------------
LLM_PROVIDER = _env("LLM_PROVIDER", "gemini")        # "gemini" | "mock" (offline demo / tests)
GEMINI_API_KEY = _env("GEMINI_API_KEY") or _env("GOOGLE_API_KEY")
MODEL = _env("GEMINI_MODEL", "gemini-3.8-flash")
FALLBACK_MODEL = _env("GEMINI_FALLBACK_MODEL", "gemini-3.5-flash-lite")
THINKING_LEVEL = _env("GEMINI_THINKING_LEVEL", "low")   # low | medium | high (primary model only)
EMBED_MODEL = _env("GEMINI_EMBED_MODEL", "gemini-embedding-001")
EMBED_PROVIDER = _env("EMBED_PROVIDER", "gemini")     # "gemini" | "tfidf" (offline fallback)
TEMPERATURE = float(_env("TEMPERATURE", "0.2"))
BUDGET_USD = float(_env("BUDGET_USD", "30"))          # hard cap on Gemini spend (see budget.py)

# ---- Paths ---------------------------------------------------------------
PROBLEM_FILE = ROOT / _env("PROBLEM_FILE", "problems/exam.yaml")
OUTPUT_DIR = ROOT / "outputs"
CACHE_DIR = ROOT / ".cache"
OUTPUT_DIR.mkdir(exist_ok=True)
CACHE_DIR.mkdir(exist_ok=True)

CORS_ORIGINS = [o for o in _env("CORS_ORIGINS", "http://localhost:3000").split(",") if o]
