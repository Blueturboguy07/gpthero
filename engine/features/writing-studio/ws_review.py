"""Expert feedback: rubric reviews from the local model.

- assets/templates.json is the original template library (criteria, scale, guidance; no personas).
- review(text, reviewer) asks qwen2.5:7b for JSON (criterion scores with rationale, quoted
  annotations, recommendations), then anchors each quote in the text with ws_text.anchor
  (exact match first, rapidfuzz partial_ratio_alignment as the fallback).
- generate_reviewer(description, rubric_text, tone, grade_level) turns a description and an optional
  rubric into reviewer JSON in the same shape as a template.
Offsets are Python code points.
"""
from __future__ import annotations

import json
import re
import time
from functools import lru_cache
from pathlib import Path

from llm_provider import chat

import ws_store
import ws_text

HERE = Path(__file__).resolve().parent
TEMPLATES_PATH = HERE / "assets" / "templates.json"
MODEL = "qwen2.5:7b"
MAX_REVIEW_CHARS = 16_000
TONES = ["Encouraging", "Neutral", "Direct", "Strict"]
GRADE_LEVELS = ["Middle school", "High school", "Undergraduate", "Graduate", "Professional"]


@lru_cache(maxsize=1)
def _templates() -> dict:
    return json.loads(TEMPLATES_PATH.read_text(encoding="utf-8"))


def templates() -> dict:
    d = _templates()
    return {"templates": d["templates"], "categories": d["categories"]}


def get_template(tid: str) -> dict | None:
    for t in _templates()["templates"]:
        if t["id"] == tid:
            return t
    return None


def info() -> dict:
    return {"templates": len(_templates()["templates"]), "store": ws_store.info()}


def _slug(s: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-")[:40] or "criterion"


def clean_reviewer(r: dict) -> dict:
    """Validate and normalize a reviewer (template, generated or edited by the user)."""
    if not isinstance(r, dict):
        raise ValueError("`reviewer` must be an object.")
    name = str(r.get("name") or "").strip()[:80]
    if not name:
        raise ValueError("The reviewer needs a name.")
    crit_in = r.get("criteria")
    if not isinstance(crit_in, list) or not crit_in:
        raise ValueError("The reviewer needs at least one criterion.")
    criteria = []
    seen = set()
    for c in crit_in[:8]:
        if not isinstance(c, dict):
            continue
        cname = re.sub(r"\s*\(\s*\d+\s*[-–]\s*\d+\s*(?:points?|pts)?\s*\)\s*$", "", str(c.get("name") or "").strip())[:80]
        if not cname:
            continue
        cid = str(c.get("id") or _slug(cname))[:40]
        while cid in seen:
            cid += "-2"
        seen.add(cid)
        criteria.append({
            "id": cid,
            "name": cname,
            "description": str(c.get("description") or "").strip()[:400],
            "guidance": str(c.get("guidance") or "").strip()[:400],
        })
    if not criteria:
        raise ValueError("The reviewer needs at least one criterion with a name.")
    sc = r.get("scale") if isinstance(r.get("scale"), dict) else {}
    lo = int(sc.get("min", 1)) if str(sc.get("min", 1)).lstrip("-").isdigit() else 1
    hi = int(sc.get("max", 5)) if str(sc.get("max", 5)).isdigit() else 5
    lo = max(0, min(lo, 1))
    hi = max(lo + 2, min(hi, 10))
    out = {
        "id": str(r.get("id") or "custom")[:40],
        "name": name,
        "category": r.get("category") if r.get("category") in ("Professional", "Academic", "Exam types", "Custom") else "Custom",
        "group": str(r.get("group") or "")[:60] or None,
        "summary": str(r.get("summary") or "").strip()[:300],
        "icon": str(r.get("icon") or "sparkles")[:40],
        "doc_type": str(r.get("doc_type") or "document").strip()[:120],
        "scale": {"min": lo, "max": hi},
        "criteria": criteria,
        "focus": str(r.get("focus") or "").strip()[:1500],
        "tone": r.get("tone") if r.get("tone") in TONES else None,
        "grade_level": r.get("grade_level") if r.get("grade_level") in GRADE_LEVELS else None,
    }
    if r.get("custom"):
        out["custom"] = True
    if r.get("created_at"):
        out["created_at"] = r["created_at"]
    return out


def resolve(template_id: str | None, reviewer: dict | None) -> dict:
    if reviewer:
        return clean_reviewer(reviewer)
    if template_id:
        t = get_template(template_id)
        if t is None and template_id.startswith("r-"):
            t = ws_store.get_reviewer(template_id)
        if t is None:
            raise LookupError(f"No reviewer template with id {template_id}.")
        return clean_reviewer(t)
    raise ValueError("Send `template_id` or `reviewer`.")


# ------------------------------------------------------------------ review

TONE_TEXT = {
    "Encouraging": "Be warm and encouraging. Lead with what works, then give the most useful fixes.",
    "Neutral": "Be balanced and matter-of-fact.",
    "Direct": "Be direct and brief. Name problems plainly.",
    "Strict": "Grade strictly, like a demanding examiner. Do not round scores up.",
}


def _review_schema(rev: dict) -> dict:
    lo, hi = rev["scale"]["min"], rev["scale"]["max"]
    return {
        "type": "object",
        "properties": {
            "summary": {"type": "string"},
            "criteria": {
                "type": "array",
                "items": {
                    "type": "object",
                    "properties": {
                        "id": {"type": "string", "enum": [c["id"] for c in rev["criteria"]]},
                        "score": {"type": "integer", "minimum": lo, "maximum": hi},
                        "rationale": {"type": "string"},
                    },
                    "required": ["id", "score", "rationale"],
                },
            },
            "annotations": {
                "type": "array",
                "items": {
                    "type": "object",
                    "properties": {
                        "quote": {"type": "string"},
                        "kind": {"type": "string", "enum": ["strength", "issue", "suggestion"]},
                        "criterion": {"type": "string", "enum": [c["id"] for c in rev["criteria"]]},
                        "comment": {"type": "string"},
                        "suggestion": {"type": "string"},
                    },
                    "required": ["quote", "kind", "criterion", "comment"],
                },
            },
            "recommendations": {"type": "array", "items": {"type": "string"}},
        },
        "required": ["summary", "criteria", "annotations", "recommendations"],
    }


def _system(rev: dict) -> str:
    lo, hi = rev["scale"]["min"], rev["scale"]["max"]
    crit = "\n".join(
        f"- id `{c['id']}`: {c['name']}. {c['description']}" + (f" Guidance: {c['guidance']}" if c.get("guidance") else "")
        for c in rev["criteria"]
    )
    parts = [
        f"You are an experienced reviewer of a {rev['doc_type']}. Review the document with this rubric.",
        f"Score each criterion with a whole number from {lo} (weakest) to {hi} (strongest).",
        "Rubric:\n" + crit,
    ]
    if rev.get("focus"):
        parts.append("Extra instructions from the person who set up this review:\n" + rev["focus"])
    if rev.get("grade_level"):
        parts.append(f"Judge the writing against the expectations for this level: {rev['grade_level']}.")
    parts.append(TONE_TEXT.get(rev.get("tone") or "Neutral", TONE_TEXT["Neutral"]))
    parts.append(
        "Rules:\n"
        "- summary: 2 or 3 sentences on the overall quality.\n"
        "- criteria: one entry per criterion id, with a rationale of 1 or 2 sentences that points to the text.\n"
        "- annotations: 4 to 8 comments. Each `quote` must copy 5 to 25 words EXACTLY from the document (same words, same order). "
        "Mix strengths and issues. For an issue, `suggestion` is the rewritten passage only: it replaces the quote word for word, "
        "so write it as text for the document, without a lead-in such as 'For example:' and without quotation marks. "
        "Do not add numbers, names or results that are not in the document; write a placeholder such as [number] instead.\n"
        "- recommendations: 3 to 5 specific next steps, most important first.\n"
        "- Do not invent facts about the author. Do not judge whether the text was written by AI."
    )
    return "\n\n".join(parts)


def _label(ratio: float) -> str:
    if ratio >= 0.85:
        return "Excellent"
    if ratio >= 0.7:
        return "Strong"
    if ratio >= 0.5:
        return "Developing"
    return "Needs work"


_LEAD = re.compile(r"^\s*(?:for example|for instance|e\.g\.|try|instead|consider|rewrite|suggested rewrite)\s*[:,\-]?\s*", re.I)


def _clean_rewrite(x) -> str | None:
    """The rewrite replaces the quoted passage, so drop lead-ins and wrapping quotes."""
    t = str(x or "").strip()
    for _ in range(2):
        t = _LEAD.sub("", t).strip()
        if len(t) >= 2 and t[0] in "\"'“‘" and t[-1] in "\"'”’":
            t = t[1:-1].strip()
        elif len(t) >= 2 and t[0] in "\"'“‘" and t[-2] in "\"'”’" and t[-1] in ".!":
            t = t[1:-2].strip() + t[-1]
    return t or None


def review(text: str, rev: dict) -> dict:
    t0 = time.monotonic()
    truncated = len(text) > MAX_REVIEW_CHARS
    doc = text[:MAX_REVIEW_CHARS]
    r = chat(
        [
            {"role": "system", "content": _system(rev)},
            {"role": "user", "content": f"Document:\n<<<\n{doc}\n>>>"},
        ],
        model=MODEL,
        json_schema=_review_schema(rev),
        options={"temperature": 0.2, "num_ctx": 8192, "num_predict": 1400},
        timeout=300,
    )
    data = r.data or {}
    lo, hi = rev["scale"]["min"], rev["scale"]["max"]
    by_id = {}
    for c in data.get("criteria") or []:
        if isinstance(c, dict) and c.get("id") in {x["id"] for x in rev["criteria"]} and c["id"] not in by_id:
            by_id[c["id"]] = c
    criteria = []
    for c in rev["criteria"]:
        got = by_id.get(c["id"])
        score = None
        rationale = "The model did not score this criterion."
        if got is not None:
            try:
                score = max(lo, min(hi, int(got.get("score"))))
            except (TypeError, ValueError):
                score = None
            rationale = str(got.get("rationale") or "").strip() or rationale
        criteria.append({"id": c["id"], "name": c["name"], "score": score, "min": lo, "max": hi, "rationale": rationale})
    scored = [c["score"] for c in criteria if c["score"] is not None]
    if scored:
        mean = sum(scored) / len(scored)
        ratio = (mean - lo) / (hi - lo) if hi > lo else 0
        overall = {"score": round(mean, 1), "min": lo, "max": hi, "percent": round(ratio * 100), "label": _label(ratio)}
    else:
        overall = {"score": None, "min": lo, "max": hi, "percent": None, "label": "Not scored"}

    annotations = []
    taken: list[tuple[int, int]] = []
    unanchored = 0
    for i, a in enumerate(data.get("annotations") or []):
        if not isinstance(a, dict) or not isinstance(a.get("quote"), str):
            continue
        hit = ws_text.anchor(a["quote"], doc, 0, taken, min_score=85.0)
        if hit is None:
            unanchored += 1
            continue
        s, e, score = hit
        taken.append((s, e))
        kind = a.get("kind") if a.get("kind") in ("strength", "issue", "suggestion") else "suggestion"
        annotations.append({
            "id": f"a{i}",
            "start": s,
            "end": e,
            "quote": doc[s:e],
            "comment": str(a.get("comment") or "").strip(),
            "kind": kind,
            "criterion": a.get("criterion"),
            "suggestion": _clean_rewrite(a.get("suggestion")) if kind != "strength" else None,
            "match": round(score, 1),
        })
    annotations.sort(key=lambda x: x["start"])
    recs = [str(x).strip() for x in (data.get("recommendations") or []) if str(x).strip()][:6]
    return {
        "reviewer": rev,
        "overall": overall,
        "summary": str(data.get("summary") or "").strip(),
        "criteria": criteria,
        "annotations": annotations,
        "recommendations": recs,
        "unanchored": unanchored,
        "truncated": truncated,
        "reviewed_chars": len(doc),
        "words": ws_text.word_count(doc),
        "model": r.model,
        "seconds": round(time.monotonic() - t0, 1),
    }


# ------------------------------------------------------------------ custom reviewer

GEN_SCHEMA = {
    "type": "object",
    "properties": {
        "name": {"type": "string"},
        "summary": {"type": "string"},
        "doc_type": {"type": "string"},
        "scale_min": {"type": "integer", "minimum": 0, "maximum": 1},
        "scale_max": {"type": "integer", "minimum": 3, "maximum": 10},
        "criteria": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "name": {"type": "string"},
                    "description": {"type": "string"},
                    "guidance": {"type": "string"},
                },
                "required": ["name", "description", "guidance"],
            },
        },
        "focus": {"type": "string"},
    },
    "required": ["name", "summary", "doc_type", "scale_min", "scale_max", "criteria", "focus"],
}

GEN_SYSTEM = """You design rubrics for a writing reviewer. From the request (and the rubric or guidelines, when given),
write a reviewer definition:
- name: a short title for the reviewer, 2 to 5 words, about the document type (no person's name).
- summary: one sentence that says what the reviewer checks.
- doc_type: the kind of document, for example "lab report for a high-school chemistry class".
- scale_min and scale_max: the lowest and the top score. Use the scale of the given rubric when it has one
  (for example 0 and 4 for "0-4"), else 1 and 5.
- criteria: 3 to 6 criteria. When a rubric is given, include EVERY criterion of the rubric, in its order and with its
  names, and use its wording as closely as possible. Add criteria from the request only when the rubric has fewer than 3.
  Each has a short name, a one-sentence description and guidance that says what a top score looks like.
- focus: the special instructions from the request, rewritten as clear instructions for the reviewer.
Answer with JSON only."""


def generate_reviewer(description: str, rubric_text: str = "", tone: str | None = None, grade_level: str | None = None,
                      name: str | None = None) -> dict:
    t0 = time.monotonic()
    user = [f"Request:\n{description.strip()[:3000]}"]
    if rubric_text.strip():
        user.append(f"Rubric or guidelines:\n<<<\n{rubric_text.strip()[:9000]}\n>>>")
    if grade_level:
        user.append(f"Level of the writers: {grade_level}")
    r = chat(
        [{"role": "system", "content": GEN_SYSTEM}, {"role": "user", "content": "\n\n".join(user)}],
        model=MODEL,
        json_schema=GEN_SCHEMA,
        options={"temperature": 0.2, "num_ctx": 8192, "num_predict": 900},
        timeout=240,
    )
    d = r.data or {}
    rev = clean_reviewer({
        "id": "custom",
        "name": (name or d.get("name") or "Custom reviewer"),
        "summary": d.get("summary") or "",
        "doc_type": d.get("doc_type") or "document",
        "scale": {"min": 0 if d.get("scale_min") == 0 else 1, "max": int(d.get("scale_max") or 5)},
        "criteria": d.get("criteria") or [],
        "focus": (d.get("focus") or description).strip(),
        "tone": tone,
        "grade_level": grade_level,
        "category": "Custom",
        "icon": "sparkles",
        "custom": True,
    })
    return {"reviewer": rev, "model": r.model, "seconds": round(time.monotonic() - t0, 1)}
