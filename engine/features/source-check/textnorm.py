"""Text normalization with an index map back to the original string, plus small token helpers."""
from __future__ import annotations

import re
import unicodedata

_CITATION_MARKER = re.compile(
    r"\[\s*(?:\d{1,4}(?:\s*[,–-]\s*\d{1,4})*|citation needed|clarification needed|verification needed|"
    r"page needed|note\s*\d*|nb\s*\d*|dead link|sic|update|edit)\??\s*\]",
    re.IGNORECASE,
)
_TRANSLATE = {
    "\u2018": "'", "\u2019": "'", "\u201a": "'", "\u201b": "'", "\u2032": "'",
    "\u201c": '"', "\u201d": '"', "\u201e": '"', "\u2033": '"',
    "\u2010": "-", "\u2011": "-", "\u2012": "-", "\u2013": "-", "\u2014": "-", "\u2212": "-",
    "\u00a0": " ", "\u2009": " ", "\u202f": " ", "\u200b": "",
}


def normalize_map(text: str, strip_markers: bool = True) -> tuple[str, list[int]]:
    """Lowercase, NFKC, unify quotes and dashes, drop [12]-style markers, collapse whitespace.

    Returns (normalized, idx) where idx[i] is the index in `text` of normalized[i].
    """
    skip = bytearray(len(text))
    if strip_markers:
        for m in _CITATION_MARKER.finditer(text):
            for i in range(m.start(), m.end()):
                skip[i] = 1
    out: list[str] = []
    idx: list[int] = []
    prev_space = True
    for i, ch in enumerate(text):
        if skip[i]:
            continue
        ch = _TRANSLATE.get(ch, ch)
        if not ch:
            continue
        if ch.isspace():
            if not prev_space:
                out.append(" ")
                idx.append(i)
                prev_space = True
            continue
        piece = unicodedata.normalize("NFKC", ch).lower()
        for p in piece:
            p = _TRANSLATE.get(p, p)
            if not p:
                continue
            out.append(p)
            idx.append(i)
        prev_space = False
    while out and out[-1] == " ":
        out.pop()
        idx.pop()
    return "".join(out), idx


def to_original(idx: list[int], text_len: int, start: int, end: int) -> tuple[int, int]:
    """Map a normalized [start, end) range to the original [start, end)."""
    if not idx:
        return 0, 0
    a = idx[min(start, len(idx) - 1)]
    b = idx[min(end, len(idx)) - 1] + 1 if end > 0 else a
    return a, min(b, text_len)


_WORD = re.compile(r"[A-Za-z0-9\u00C0-\u024F]+(?:['\u2019][A-Za-z]+)*")
STOPWORDS = set(
    "the a an of in on for and or to with at by from is are as its it be was were do does not no via into "
    "toward towards using based this that these those which who whom whose what when where why how than then "
    "there their they them he she his her we our you your i me my can could may might will would should has have "
    "had been being also such more most many much some any each other about over under between after before "
    "during while because since both either neither all only very just so if but".split()
)


def words(text: str) -> list[str]:
    return _WORD.findall(text)


def word_spans(text: str) -> list[tuple[int, int]]:
    return [(m.start(), m.end()) for m in _WORD.finditer(text)]


def content_tokens(text: str) -> list[str]:
    return [w.lower() for w in words(text) if len(w) > 2 and w.lower() not in STOPWORDS]


def plain(s: str) -> str:
    """ASCII-folded, lowercase, punctuation removed, single spaces (for title comparison)."""
    s = unicodedata.normalize("NFKD", s or "")
    s = "".join(c for c in s if not unicodedata.combining(c))
    s = re.sub(r"\\[a-zA-Z]+\s*", " ", s)
    s = re.sub(r"[{}]", "", s)
    s = s.lower()
    s = re.sub(r"[^\w\s]", " ", s)
    return re.sub(r"\s+", " ", s).strip()


def count_words(text: str) -> int:
    return len(_WORD.findall(text))
