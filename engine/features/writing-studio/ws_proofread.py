"""Proofread with the local LLM: grammar that Harper misses, plus clarity and wordiness rewrites.

The browser runs Harper (harper.js, WASM) for fast rule-based grammar and spelling. This module adds
what the rules do not catch. Two passes per chunk of text, both with qwen2.5:7b and a JSON schema:

  1. grammar pass: grammar, spelling, punctuation, fluency. Sentence-long edits are split into the
     separate changed word runs ("hunks"), so each fix can be accepted on its own.
  2. clarity pass: wordy or unclear phrases and sentences. A rewrite is kept only when it shortens or
     restructures the text (not when it only repeats a grammar fix).

Each suggestion is anchored to an exact character range of the input text (exact match first, then
rapidfuzz partial_ratio_alignment).
"""
from __future__ import annotations

import difflib
import re
import time

from llm_provider import chat, served_model

import ws_text

MODEL = "qwen2.5:7b"

G_TYPES = ["grammar", "spelling", "punctuation", "fluency"]
C_TYPES = ["clarity", "wordiness"]


def _schema(types: list[str]) -> dict:
    return {
        "type": "object",
        "properties": {
            "edits": {
                "type": "array",
                "items": {
                    "type": "object",
                    "properties": {
                        "original": {"type": "string"},
                        "replacement": {"type": "string"},
                        "type": {"type": "string", "enum": types},
                        "note": {"type": "string"},
                    },
                    "required": ["original", "replacement", "type", "note"],
                },
            }
        },
        "required": ["edits"],
    }


GRAMMAR_SYSTEM = """You are a careful copy editor. You get one passage of a longer document.
Find real errors only:
- grammar: subject-verb agreement, verb form, tense, articles, wrong word ("their" for "there", "effect" for "affect")
- spelling
- punctuation: missing or wrong commas, apostrophes, capital letters
- fluency: broken or awkward phrasing that a native reader would stumble on
Rules:
- "original" must be copied EXACTLY from the passage and be as short as possible (a few words, at most one sentence).
- "replacement" is the corrected text for exactly that span. Change nothing else.
- "note" explains the fix in at most 10 words.
- Do not touch correct text, names, numbers or quotations. Do not rewrite for style.
- At most {limit} edits. If there are no errors, return an empty list."""

CLARITY_SYSTEM = """You are an editor who improves clarity and concision. Another tool fixes grammar and spelling: ignore those.
Look for:
- wordiness: filler words and long phrases with a short equivalent ("in order to be able to" -> "to",
  "absolutely necessary and important" -> "essential", "due to the fact that" -> "because")
- clarity: sentences that are vague, overloaded or hard to follow
Rules:
- "original": the shortest exact span copied from the passage that contains the problem (a phrase, or one sentence).
- "replacement": the clearer or shorter text for exactly that span. Keep the meaning and the author's voice.
- "note": why, in at most 10 words.
- At most {limit} edits. If the passage is already clear and concise, return an empty list."""

_TOK = re.compile(r"\s+|[A-Za-z0-9'’]+|[^\sA-Za-z0-9'’]")


def _tokens(s: str) -> list[str]:
    return _TOK.findall(s)


def _words(toks: list[str]) -> list[str]:
    return [t for t in toks if not t.isspace()]


def split_hunks(original: str, replacement: str, gap: int = 3) -> list[tuple[int, int, str]]:
    """Split a long edit into changed runs. Returns [(start, end, new_text)] with offsets into `original`.

    Runs that are separated by fewer than `gap` unchanged word tokens stay together."""
    a, b = _tokens(original), _tokens(replacement)
    sm = difflib.SequenceMatcher(a=a, b=b, autojunk=False)
    ops = [op for op in sm.get_opcodes() if op[0] != "equal"]
    if not ops:
        return []
    # char offsets of tokens in `original`
    pos = [0]
    for t in a:
        pos.append(pos[-1] + len(t))
    groups: list[list[tuple]] = [[ops[0]]]
    for op in ops[1:]:
        prev = groups[-1][-1]
        between = _words(a[prev[2]:op[1]])
        if len(between) < gap:
            groups[-1].append(op)
        else:
            groups.append([op])
    out = []
    for g in groups:
        i1, i2 = g[0][1], g[-1][2]
        j1, j2 = g[0][3], g[-1][4]
        # do not start or end a hunk on whitespace
        while i1 < i2 and j1 < j2 and a[i1].isspace() and b[j1] == a[i1]:
            i1 += 1
            j1 += 1
        # a pure insertion ("" -> ",") or a hunk that starts with a space gets the previous word as an anchor,
        # so the suggestion has a visible range in the editor ("caps" -> "caps,")
        if (i1 == i2 or a[i1].isspace()) and i1 > 0:
            while i1 > 0 and j1 > 0 and a[i1 - 1] == b[j1 - 1]:
                i1 -= 1
                j1 -= 1
                if not a[i1].isspace():
                    break
        if i1 == i2 and i2 < len(a):
            # insertion at the very start: take the next word instead
            while i2 < len(a) and j2 < len(b) and a[i2] == b[j2]:
                i2 += 1
                j2 += 1
                if not a[i2 - 1].isspace():
                    break
        if i1 == i2:
            continue
        out.append((pos[i1], pos[i2], "".join(b[j1:j2])))
    return out


def _is_rewrite(original: str, replacement: str) -> bool:
    """A clarity edit must shorten or restructure, not only fix a word or two."""
    wa, wb = _words(_tokens(original)), _words(_tokens(replacement))
    if not wa:
        return False
    if len(wa) - len(wb) >= 2:
        return True
    sm = difflib.SequenceMatcher(a=[w.lower() for w in wa], b=[w.lower() for w in wb], autojunk=False)
    changed = sum(max(i2 - i1, j2 - j1) for tag, i1, i2, j1, j2 in sm.get_opcodes() if tag != "equal")
    return changed >= max(3, 0.35 * len(wa))


def _call(system: str, passage: str, types: list[str], limit: int, model: str) -> list[dict]:
    r = chat([{"role": "system", "content": system.replace("{limit}", str(limit))},
              {"role": "user", "content": f"Passage:\n<<<\n{passage}\n>>>"}],
             model=model, json_schema=_schema(types),
             options={"temperature": 0, "num_ctx": 4096, "num_predict": 900}, timeout=180)
    return [e for e in (r.data or {}).get("edits", []) if isinstance(e, dict)][: limit + 2]


def _anchor_edit(text: str, chunk: ws_text.Chunk, e: dict, taken: list[tuple[int, int]]):
    orig = (e.get("original") or "").strip()
    rep = e.get("replacement")
    if not orig or not isinstance(rep, str) or rep.strip() == orig or len(orig) > 700:
        return None
    hit = ws_text.anchor(orig, chunk.text, 0, [(s - chunk.start, x - chunk.start) for s, x in taken])
    if not hit:
        return None
    s, x, score = hit
    return chunk.start + s, chunk.start + x, rep.strip(), score


def grammar_pass(text: str, chunk: ws_text.Chunk, taken: list, model: str = MODEL) -> list[dict]:
    limit = max(4, min(12, len(chunk.text) // 120))
    out = []
    for e in _call(GRAMMAR_SYSTEM, chunk.text, G_TYPES, limit, model):
        a = _anchor_edit(text, chunk, e, [])
        if not a:
            continue
        s, x, rep, score = a
        original = text[s:x]
        kind = e.get("type") if e.get("type") in G_TYPES else "grammar"
        for hs, he, new in split_hunks(original, rep):
            gs, ge = s + hs, s + he
            old = text[gs:ge]
            if old == new or any(not (ge <= ts or gs >= te) for ts, te in taken):
                continue
            taken.append((gs, ge))
            out.append({"start": gs, "end": ge, "original": old, "replacement": new,
                        "context_start": s, "context_end": x,
                        "note": (e.get("note") or "").strip()[:160], "group": "grammar", "kind": kind,
                        "source": "llm", "anchor_score": round(score, 1)})
    return out


def clarity_pass(text: str, chunk: ws_text.Chunk, taken_clarity: list, model: str = MODEL) -> list[dict]:
    limit = max(2, min(6, len(chunk.text) // 250))
    out = []
    for e in _call(CLARITY_SYSTEM, chunk.text, C_TYPES, limit, model):
        a = _anchor_edit(text, chunk, e, taken_clarity)
        if not a:
            continue
        s, x, rep, score = a
        original = text[s:x]
        if not _is_rewrite(original, rep):
            continue
        lead = original[: len(original) - len(original.lstrip())]
        trail = original[len(original.rstrip()):]
        taken_clarity.append((s, x))
        out.append({"start": s, "end": x, "original": original, "replacement": lead + rep + trail,
                    "context_start": s, "context_end": x,
                    "note": (e.get("note") or "").strip()[:160], "group": "clarity",
                    "kind": e.get("type") if e.get("type") in C_TYPES else "clarity",
                    "source": "llm", "anchor_score": round(score, 1)})
    return out


def proofread_iter(text: str, focus: str = "all", model: str = MODEL):
    """Yield one dict per (pass, chunk): {pass, chunk, of, suggestions, seconds, model}."""
    parts = ws_text.chunks(text)
    passes = ["grammar", "clarity"] if focus == "all" else [focus]
    taken_g: list[tuple[int, int]] = []
    taken_c: list[tuple[int, int]] = []
    total = len(parts) * len(passes)
    step = 0
    for p in passes:
        for c in parts:
            step += 1
            t0 = time.monotonic()
            sugg = grammar_pass(text, c, taken_g, model) if p == "grammar" else clarity_pass(text, c, taken_c, model)
            yield {"pass": p, "chunk": step, "of": total, "suggestions": sugg,
                   "seconds": round(time.monotonic() - t0, 2), "model": served_model(model)}
