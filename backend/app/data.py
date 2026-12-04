"""Data loading: documents (RAG), tables (agent / batch input) and quick profiling for the UI."""
from __future__ import annotations

import re
import zipfile
from pathlib import Path
from xml.etree import ElementTree as ET

import pandas as pd

DOC_EXT = {".pdf", ".txt", ".md", ".docx", ".html", ".htm", ".json", ".csv"}


# --------------------------------------------------------------------------- documents
def load_documents(folder: Path) -> list[dict]:
    """Return [{source, page, text}] for every supported file in folder (recursive)."""
    docs: list[dict] = []
    for f in sorted(Path(folder).rglob("*")):
        if f.suffix.lower() not in DOC_EXT or not f.is_file():
            continue
        try:
            docs.extend(_read_doc(f, folder))
        except Exception as e:  # never let one bad file kill indexing
            print(f"[data] skipped {f.name}: {e}")
    return docs


def _read_doc(f: Path, root: Path) -> list[dict]:
    src = str(f.relative_to(root)).replace("\\", "/")
    ext = f.suffix.lower()
    if ext == ".pdf":
        import pymupdf
        with pymupdf.open(f) as pdf:
            return [{"source": src, "page": i + 1, "text": p.get_text()} for i, p in enumerate(pdf)
                    if p.get_text().strip()]
    if ext == ".docx":
        with zipfile.ZipFile(f) as z:
            root_xml = ET.fromstring(z.read("word/document.xml"))
        ns = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
        paras = ["".join(t.text or "" for t in p.iter(f"{ns}t")) for p in root_xml.iter(f"{ns}p")]
        return [{"source": src, "page": 1, "text": "\n".join(x for x in paras if x.strip())}]
    if ext in {".html", ".htm"}:
        raw = f.read_text(encoding="utf-8", errors="ignore")
        try:
            from bs4 import BeautifulSoup
            text = BeautifulSoup(raw, "html.parser").get_text("\n")
        except ImportError:
            text = re.sub(r"<[^>]+>", " ", raw)
        return [{"source": src, "page": 1, "text": text}]
    if ext == ".csv":   # each row becomes a small "document"
        df = pd.read_csv(f)
        return [{"source": src, "page": i + 1, "text": "; ".join(f"{c}: {v}" for c, v in r.items())}
                for i, r in df.iterrows()]
    return [{"source": src, "page": 1, "text": f.read_text(encoding="utf-8", errors="ignore")}]


def chunk_documents(docs: list[dict], size: int, overlap: int) -> list[dict]:
    """Split on paragraph boundaries, packing up to `size` chars with `overlap` chars carried over."""
    chunks: list[dict] = []
    for d in docs:
        paras = [p.strip() for p in re.split(r"\n\s*\n", d["text"]) if p.strip()]
        buf = ""
        for p in paras:
            while len(p) > size:                       # very long paragraph: hard split
                head, p = p[:size], p[size - overlap:]
                chunks.append({**d, "text": head})
            if len(buf) + len(p) + 1 > size and buf:
                chunks.append({**d, "text": buf})
                buf = buf[-overlap:] + "\n" + p if overlap else p
            else:
                buf = f"{buf}\n{p}" if buf else p
        if buf.strip():
            chunks.append({**d, "text": buf})
    for i, c in enumerate(chunks):
        c["id"] = i
    return chunks


# --------------------------------------------------------------------------- tables
def load_table(path: Path) -> pd.DataFrame:
    ext = Path(path).suffix.lower()
    if ext in {".xlsx", ".xls"}:
        return pd.read_excel(path)
    if ext == ".json":
        return pd.read_json(path)
    if ext == ".jsonl":
        return pd.read_json(path, lines=True)
    return pd.read_csv(path)


def table_name(path: Path) -> str:
    return re.sub(r"\W+", "_", Path(path).stem.lower()).strip("_")


def profile(df: pd.DataFrame, limit: int = 50) -> dict:
    cols = []
    for c in df.columns:
        s = df[c]
        info = {"name": str(c), "dtype": str(s.dtype), "nulls": int(s.isna().sum()),
                "unique": int(s.nunique(dropna=True))}
        if pd.api.types.is_numeric_dtype(s):
            info.update(min=_num(s.min()), max=_num(s.max()), mean=_num(s.mean()))
        else:
            info["top"] = [{"value": str(k), "count": int(v)} for k, v in s.value_counts().head(5).items()]
        cols.append(info)
    preview = df.head(limit).astype(object).where(df.head(limit).notna(), None)
    return {"rows": int(len(df)), "columns": cols, "preview": preview.to_dict(orient="records")}


def _num(x):
    try:
        return round(float(x), 3)
    except Exception:
        return None
