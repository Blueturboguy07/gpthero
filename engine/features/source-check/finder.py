"""Source finder: suggest citable sources for one claim, with the stance of each source.

Candidates come from OpenAlex search (works with abstracts; keyless daily budget), Crossref, arXiv and Wikipedia.
The local LLM labels each candidate as supports / debates / contradicts / unrelated (only from its abstract or
passage). Each suggestion carries CSL-JSON, so the browser can format MLA, APA, Chicago, IEEE and BibTeX.
"""
from __future__ import annotations

import re
import time

from . import search
from .claims import _best_passages, _today, csl_from_record
from .textnorm import content_tokens

STANCE_SCHEMA = {
    "type": "object",
    "properties": {
        "items": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "index": {"type": "integer"},
                    "stance": {"type": "string", "enum": ["supports", "debates", "contradicts", "unrelated"]},
                    "relevance": {"type": "integer"},
                    "why": {"type": "string"},
                },
                "required": ["index", "stance", "relevance", "why"],
            },
        }
    },
    "required": ["items"],
}


def _overlap(claim: str, text: str) -> float:
    a = set(content_tokens(claim))
    if not a:
        return 0.0
    b = set(content_tokens(text))
    return len(a & b) / len(a)


_NEEDS_CONTEXT = re.compile(r"^\s*(this|these|that|those|it|its|they|their|such|he|she|his|her|the latter|the former)\b", re.I)


def _topic_terms(claim: str, context: str) -> list[str]:
    """Key words from the context that the claim lacks, for a claim that depends on its context."""
    if not context or (not _NEEDS_CONTEXT.search(claim) and len(content_tokens(claim)) >= 5):
        return []
    have = set(content_tokens(claim))
    seen, out = set(), []
    for t in content_tokens(context):
        if t not in have and t not in seen:
            seen.add(t)
            out.append(t)
    # the first nouns of the context sentence name the topic ("climate change ...")
    return out[:4]


def find_sources(claim: str, limit: int = 5, context: str = "") -> dict:
    t0 = time.monotonic()
    notes = []
    cands: list[dict] = []
    seen = set()
    extra = _topic_terms(claim, context)
    query = (claim + " " + " ".join(extra)).strip() if extra else claim

    def add(rec: dict, snippet: str, kind: str, csl: dict):
        key = (rec.get("doi") or rec.get("url") or rec.get("title") or "").lower()
        if not key or key in seen or not snippet:
            return
        seen.add(key)
        cands.append({"title": rec.get("title"), "url": rec.get("url"), "doi": rec.get("doi"),
                      "authors": rec.get("author_names") or rec.get("authors") or [], "year": rec.get("year"),
                      "venue": rec.get("container") or rec.get("publisher") or "", "snippet": snippet[:900],
                      "source": rec.get("source"), "kind": kind, "csl": csl,
                      "score": _overlap(query, (rec.get("title") or "") + " " + snippet)})

    st, recs = search.openalex_search(query, limit=6)
    if st == "error":
        notes.append("OpenAlex did not answer or its free daily search budget is used up.")
    for r in recs:
        if r.get("abstract"):
            add(r, r["abstract"], "scholarly", csl_from_record(r))
    st, recs = search.crossref_query(query, rows=5)
    if st == "error":
        notes.append("Crossref did not answer.")
    for r in recs:
        add(r, r.get("abstract") or "", "scholarly", csl_from_record(r))
    st, recs = search.arxiv_search(query, limit=3)
    for r in recs:
        add(r, r.get("abstract") or "", "preprint", csl_from_record(r))
    q = " ".join((extra + content_tokens(claim))[:10])
    st, hits = search.wiki_search(q, limit=2)
    for h in hits:
        st2, page = search.wiki_extract(h["title"])
        if st2 == "ok" and page:
            ps = _best_passages(page["text"], query, n=1)
            if ps:
                add({"title": f"{page['title']}", "url": page["url"], "source": "Wikipedia", "container": "Wikipedia"},
                    ps[0], "encyclopedia",
                    {"type": "entry-encyclopedia", "title": page["title"], "URL": page["url"],
                     "container-title": "Wikipedia", "publisher": "Wikimedia Foundation", "accessed": _today()})

    cands.sort(key=lambda c: -c["score"])
    # a candidate must share at least 2 key words and a quarter of the key words with the claim
    need = max(2, round(0.25 * len(set(content_tokens(query)))))
    qset = set(content_tokens(query))
    top = [c for c in cands if len(qset & set(content_tokens((c["title"] or "") + " " + c["snippet"]))) >= need][:6]
    judged = _stances(claim, top, context if extra else "")
    if judged is None:
        notes.append("The local language model did not answer, so the stance of each source is not shown.")
        out = top[:limit]
        for c in out:
            c["stance"] = "related"
            c["relevance"] = round(c["score"] * 100)
            c["why"] = ""
    else:
        out = [c for c in judged if c["stance"] != "unrelated"]
        out.sort(key=lambda c: -c["relevance"])
        out = out[:limit]
    for c in out:
        c.pop("score", None)
    return {"claim": claim, "suggestions": out, "meta": {"candidates": len(cands), "notes": notes,
                                                          "seconds": round(time.monotonic() - t0, 1)}}


def _stances(claim: str, cands: list[dict], context: str = "") -> list[dict] | None:
    if not cands:
        return []
    try:
        from llm_provider import LLMError, chat
    except Exception:
        return None
    blocks = "\n\n".join(f"[{i}] {c['title']}: {c['snippet'][:700]}" for i, c in enumerate(cands))
    prompt = (
        "For each source below, judge how its text relates to the claim. Use only the source text.\n"
        "supports: the source states or shows the claim. contradicts: the source states the opposite. "
        "debates: the source discusses the question with mixed or qualified findings. unrelated: it does not "
        "address the claim. relevance: 0-100. why: one short sentence.\n"
        "A source must be about the same subject as the claim. A source from another field that only shares a "
        "word with the claim is unrelated.\n\n"
        + (f"Context (the text before the claim): {context}\n" if context else "")
        + f"Claim: {claim}\n\nSources:\n{blocks}"
    )
    try:
        r = chat([{"role": "user", "content": prompt}], json_schema=STANCE_SCHEMA, timeout=90,
                 options={"num_predict": 700, "num_ctx": 8192})
    except LLMError:
        return None
    by_i = {}
    for it in (r.data or {}).get("items", []):
        if isinstance(it.get("index"), int) and 0 <= it["index"] < len(cands):
            by_i[it["index"]] = it
    out = []
    for i, c in enumerate(cands):
        it = by_i.get(i, {"stance": "unrelated", "relevance": 0, "why": ""})
        out.append({**c, "stance": it.get("stance", "unrelated"),
                    "relevance": max(0, min(100, int(it.get("relevance") or 0))), "why": (it.get("why") or "").strip()})
    return out
