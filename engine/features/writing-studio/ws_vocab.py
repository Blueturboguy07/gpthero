"""AI vocabulary: find words and phrases that language models use much more often than people.

The list is assets/vocab.json, built once by scripts/build_vocab.py from the GPTHero benchmark
(5,880 AI texts, 5,442 human texts) plus optional open lists. Matching is greedy longest-first
(3-grams, then 2-grams, then words) on word tokens, so "tapestry of" wins over "tapestry".
Offsets are Python code points.
"""

from __future__ import annotations

import json
import re
from functools import lru_cache
from pathlib import Path

from llm_provider import chat, served_model

HERE = Path(__file__).resolve().parent
VOCAB_PATH = HERE / "assets" / "vocab.json"
ALT_MODEL = "qwen2.5:3b"
REGISTERS = ["Academic", "Business", "Simple", "Casual", "Creative"]

TOKEN = re.compile(r"[A-Za-zÀ-ÖØ-öø-ÿ]+(?:['’][A-Za-zÀ-ÖØ-öø-ÿ]+)?")
# Clause breaks: a phrase never spans these characters.
BREAK = re.compile(r"[.!?;:,\n—()\"“”]")


@lru_cache(maxsize=1)
def _load() -> dict:
    data = json.loads(VOCAB_PATH.read_text(encoding="utf-8"))
    index = {e["phrase"]: e for e in data["entries"]}
    return {"meta": {k: v for k, v in data.items() if k != "entries"}, "index": index, "max_n": max((e["n"] for e in data["entries"]), default=1)}


def info() -> dict:
    d = _load()
    m = d["meta"]
    return {
        "entries": len(d["index"]),
        "built_at": m.get("built_at"),
        "n_ai_docs": m.get("n_ai_docs"),
        "n_human_docs": m.get("n_human_docs"),
        "sources": m.get("sources", []),
        "bands": m.get("bands", {}),
    }


def _tokens(text: str):
    """Word tokens with code-point offsets and a clause id."""
    out = []
    clause = 0
    last = 0
    for m in TOKEN.finditer(text):
        if BREAK.search(text, last, m.start()):
            clause += 1
        last = m.end()
        out.append((m.group(0).lower().replace("’", "'"), m.start(), m.end(), clause))
    return out


def find(text: str) -> dict:
    d = _load()
    index, max_n = d["index"], d["max_n"]
    toks = _tokens(text)
    matches: list[dict] = []
    i = 0
    while i < len(toks):
        hit = None
        for n in range(min(max_n, len(toks) - i), 0, -1):
            span = toks[i : i + n]
            if span[-1][3] != span[0][3]:
                continue
            e = index.get(" ".join(t[0] for t in span))
            if e is not None:
                hit = (n, e)
                break
        if hit is None:
            i += 1
            continue
        n, e = hit
        s, en = toks[i][1], toks[i + n - 1][2]
        matches.append({
            "start": s,
            "end": en,
            "text": text[s:en],
            "phrase": e["phrase"],
            "ratio": e.get("ratio"),
            "band": e["band"],
            "sources": e.get("sources", []),
        })
        i += n

    phrases: dict[str, dict] = {}
    for k, m in enumerate(matches):
        p = phrases.setdefault(m["phrase"], {
            "phrase": m["phrase"], "ratio": m["ratio"], "band": m["band"], "count": 0, "sources": m["sources"], "matches": [],
        })
        p["count"] += 1
        p["matches"].append(k)
    order = {"Very high": 0, "High": 1, "Moderate": 2, "Low": 3}
    summary = sorted(phrases.values(), key=lambda p: (order.get(p["band"], 9), -(p["ratio"] or 0), -p["count"], p["phrase"]))
    words = len(toks)
    return {
        "matches": matches,
        "phrases": summary,
        "words": words,
        "per_1000_words": round(len(matches) * 1000 / words, 1) if words else 0.0,
        "list_size": len(index),
    }


def listing(q: str = "", band: str = "", limit: int = 50, offset: int = 0, source: str = "") -> dict:
    """Search the list (for the /ai-vocabulary page). Sorted by band, then ratio."""
    d = _load()
    order = {"Very high": 0, "High": 1, "Moderate": 2, "Low": 3}
    ql = q.strip().lower()
    rows = [
        e for e in d["index"].values()
        if (not ql or ql in e["phrase"]) and (not band or e["band"] == band) and (not source or source in e.get("sources", []))
    ]
    rows.sort(key=lambda e: (order.get(e["band"], 9), -(e.get("ratio") or 0), e["phrase"]))
    counts: dict[str, int] = {}
    for e in d["index"].values():
        counts[e["band"]] = counts.get(e["band"], 0) + 1
    return {
        "total": len(rows),
        "entries": [
            {k: e.get(k) for k in ("phrase", "n", "ratio", "band", "ai_df", "human_df", "sources")}
            for e in rows[offset : offset + limit]
        ],
        "bands": counts,
        "meta": d["meta"],
    }


ALT_SCHEMA = {
    "type": "object",
    "properties": {r.lower(): {"type": "array", "items": {"type": "string"}} for r in REGISTERS},
    "required": [r.lower() for r in REGISTERS],
}

ALT_SYSTEM = """You help a writer replace a word or phrase that sounds machine-written.
You get the phrase and the sentence it is in. For each register, give 3 or 4 short replacements
that fit the sentence grammatically and keep its meaning:
- academic: formal and precise
- business: clear and professional
- simple: plain, common words
- casual: relaxed, spoken style
- creative: vivid but not flowery
Each replacement replaces only the phrase, not the whole sentence. Do not repeat the phrase itself.
Avoid words that sound machine-written, for example: highlights, emphasizes, showcases, underscores, delve,
pivotal, crucial, leverage, foster, robust, seamless, tapestry, testament, navigate, landscape.
Answer with JSON only."""


def alternatives(phrase: str, sentence: str, model: str = ALT_MODEL) -> dict:
    r = chat(
        [
            {"role": "system", "content": ALT_SYSTEM},
            {"role": "user", "content": f"Phrase: {phrase}\nSentence: {sentence}"},
        ],
        model=model,
        json_schema=ALT_SCHEMA,
        options={"temperature": 0.4, "num_ctx": 2048, "num_predict": 400},
        timeout=150,
    )
    data = r.data or {}
    low = phrase.strip().lower()
    index = _load()["index"]

    def ai_typical(x: str) -> bool:
        # an alternative that is itself a strong AI tell is no improvement
        e = index.get(" ".join(TOKEN.findall(x.lower().replace("’", "'"))))
        return e is not None and e["band"] in ("Very high", "High")

    out: dict[str, list[str]] = {}
    for reg in REGISTERS:
        seen: list[str] = []
        for x in data.get(reg.lower(), []) or []:
            if not isinstance(x, str):
                continue
            x = x.strip().strip('"').strip()
            if not x or x.lower() == low or len(x) > 80 or x.lower() in (s.lower() for s in seen) or ai_typical(x):
                continue
            seen.append(x)
        out[reg] = seen[:3]
    return {"phrase": phrase, "registers": out, "model": served_model(model)}
