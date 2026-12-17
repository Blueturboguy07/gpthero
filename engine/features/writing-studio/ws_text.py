"""Text helpers for the writing-studio feature: chunking, quote anchoring, sentence lookup.

Offsets are Python string indexes (Unicode code points), like the rest of the engine.
"""
from __future__ import annotations

import re
from dataclasses import dataclass

from rapidfuzz import fuzz

_SENT_END = re.compile(r"(?<=[.!?])[\"')\]]*\s+(?=[A-Z0-9\"'(\[])")


@dataclass
class Chunk:
    start: int
    text: str


def chunks(text: str, max_chars: int = 1400) -> list[Chunk]:
    """Split text into chunks of at most ~max_chars at paragraph, then sentence borders."""
    out: list[Chunk] = []
    pos = 0
    paras = []
    for m in re.finditer(r"[^\n]+(?:\n(?!\s*\n)[^\n]+)*", text):
        paras.append((m.start(), m.group(0)))
    buf_start, buf = None, ""
    for s, p in paras:
        if len(p) > max_chars:
            if buf:
                out.append(Chunk(buf_start, buf))
                buf_start, buf = None, ""
            # split a long paragraph by sentences
            cur_s, cur = s, ""
            last = 0
            for m in _SENT_END.finditer(p):
                piece = p[last:m.end()]
                if cur and len(cur) + len(piece) > max_chars:
                    out.append(Chunk(cur_s, cur.rstrip()))
                    cur_s, cur = s + last, ""
                cur += piece
                last = m.end()
            piece = p[last:]
            if cur and len(cur) + len(piece) > max_chars:
                out.append(Chunk(cur_s, cur.rstrip()))
                cur_s, cur = s + last, ""
            cur += piece
            if cur.strip():
                out.append(Chunk(cur_s, cur))
            continue
        if buf and (s - buf_start) + len(p) > max_chars:
            out.append(Chunk(buf_start, buf))
            buf_start, buf = None, ""
        if buf_start is None:
            buf_start, buf = s, p
        else:
            buf = text[buf_start:s + len(p)]
    if buf:
        out.append(Chunk(buf_start, buf))
    del pos
    return out


def _norm_ws(s: str) -> str:
    return re.sub(r"\s+", " ", s).strip()


def anchor(quote: str, text: str, start_hint: int = 0, taken: list[tuple[int, int]] | None = None,
           min_score: float = 88.0) -> tuple[int, int, float] | None:
    """Find `quote` in `text`. Returns (start, end, score) or None.

    1. exact match (first match at or after start_hint, then anywhere), skipping ranges in `taken`
    2. case-insensitive match
    3. curly/straight quote and whitespace tolerant regex
    4. rapidfuzz partial_ratio_alignment (score >= min_score)
    """
    q = quote.strip()
    if not q or not text:
        return None
    taken = taken or []

    def free(a: int, b: int) -> bool:
        return all(b <= s or a >= e for s, e in taken)

    for hay, needle in ((text, q), (text.lower(), q.lower())):
        for begin in (start_hint, 0):
            i = hay.find(needle, begin)
            while i != -1:
                if free(i, i + len(needle)):
                    return i, i + len(needle), 100.0
                i = hay.find(needle, i + 1)
    # tolerant regex: any whitespace run, straight or curly quotes and apostrophes
    parts = []
    for ch in q:
        if ch.isspace():
            if not parts or parts[-1] != r"\s+":
                parts.append(r"\s+")
        elif ch in "'’‘":
            parts.append("['’‘]")
        elif ch in '"“”':
            parts.append('["“”]')
        elif ch in "-–—":
            parts.append("[-–—]")
        else:
            parts.append(re.escape(ch))
    try:
        for m in re.finditer("".join(parts), text, flags=re.IGNORECASE):
            if free(m.start(), m.end()):
                return m.start(), m.end(), 99.0
    except re.error:
        pass
    if len(q) < 12:
        return None
    al = fuzz.partial_ratio_alignment(_norm_ws(q), text, score_cutoff=min_score)
    if al is None:
        return None
    s, e = al.dest_start, al.dest_end
    # widen to word borders
    while s > 0 and text[s - 1].isalnum():
        s -= 1
    while e < len(text) and text[e].isalnum():
        e += 1
    if not free(s, e):
        return None
    return s, e, float(al.score)


def sentence_spans(text: str) -> list[tuple[int, int]]:
    """Rough sentence spans (start, end) for anchoring comments."""
    spans = []
    for m in re.finditer(r"[^\n]+", text):
        base, line = m.start(), m.group(0)
        last = 0
        for sm in _SENT_END.finditer(line):
            seg = line[last:sm.start() + 1 if sm.start() < len(line) else sm.start()]
            s = base + last
            spans.append((s + (len(seg) - len(seg.lstrip())), base + sm.start() + 1))
            last = sm.end()
        if line[last:].strip():
            seg = line[last:]
            s = base + last + (len(seg) - len(seg.lstrip()))
            spans.append((s, base + len(line.rstrip())))
    return [(s, e) for s, e in spans if e > s]


def sentence_around(text: str, start: int, end: int) -> tuple[int, int]:
    for s, e in sentence_spans(text):
        if s <= start < e or (s < end <= e):
            return s, max(e, end)
    return start, end


def word_count(text: str) -> int:
    return len(re.findall(r"\S+", text))
