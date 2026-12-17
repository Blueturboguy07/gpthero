"""Find the bibliography, split it into references, parse their fields, and find in-text citations.

Regex first. A local LLM (qwen2.5:7b, JSON schema) fills in the fields only when the regex finds no title.
All offsets are Python string indexes into the full text.
"""
from __future__ import annotations

import re
from dataclasses import dataclass, field

from .textnorm import plain

HEADING = re.compile(
    r"^[ \t#*_]*(references|reference list|bibliography|works cited|sources|sources cited|literature cited|"
    r"cited works|citations|notes and references|literature)[ \t*_]*:?[ \t]*$",
    re.IGNORECASE | re.MULTILINE,
)
NUMBERED = re.compile(r"^\s*(?:\[(\d{1,3})\]|(\d{1,3})[.)])\s+")
DOI = re.compile(r"\b(10\.\d{4,9}/[-._;()<>/:A-Za-z0-9]+)")
ARXIV_NEW = re.compile(r"arxiv[:\s/.]*(?:abs/)?(\d{4}\.\d{4,5})(v\d+)?", re.IGNORECASE)
ARXIV_OLD = re.compile(r"arxiv[:\s/]*([a-z-]+(?:\.[A-Z]{2})?/\d{7})(v\d+)?", re.IGNORECASE)
URL = re.compile(r"https?://[^\s<>\"')\]]+")
YEAR = r"(?:1[5-9]\d\d|20[0-4]\d)"
_NAME = r"[A-Z][A-Za-zÀ-ɏ'’\-]+(?:\s(?:van|von|de|der|del|da|di|la|le)\s[A-Z][A-Za-zÀ-ɏ'’\-]+)?"


@dataclass
class Reference:
    index: int
    start: int
    end: int
    raw: str
    number: int | None = None
    fields: dict = field(default_factory=dict)


@dataclass
class InText:
    start: int
    end: int
    text: str
    kind: str  # "numeric" | "author_year"
    keys: list = field(default_factory=list)  # numbers, or (surname, year) pairs


@dataclass
class Bibliography:
    body_end: int  # end of the body text (start of the heading or of the first reference)
    start: int  # start of the first reference (or len(text))
    heading: str
    refs: list[Reference]


# ---------------------------------------------------------------------------- bibliography

def _looks_like_ref(line: str) -> bool:
    s = line.strip()
    if len(s) < 25:
        return False
    has_year = re.search(r"\b" + YEAR + r"[a-z]?\b", s) is not None
    if NUMBERED.match(s) and (has_year or DOI.search(s) or "arxiv" in s.lower() or URL.search(s)):
        return True
    if DOI.search(s) or ARXIV_NEW.search(s):
        return True
    starts_author = re.match(r"^" + _NAME + r",\s+(?:[A-Z]\.|[A-Z][a-z]+)", s) is not None
    return has_year and starts_author


def find_bibliography(text: str) -> Bibliography:
    heads = list(HEADING.finditer(text))
    if heads:
        h = heads[-1]
        # the heading must be followed by something that looks like references
        rest = text[h.end():]
        if any(_looks_like_ref(ln) for ln in rest.splitlines()[:8]):
            refs = split_references(text, h.end())
            if refs:
                return Bibliography(h.start(), refs[0].start, h.group(1), refs)
    # no heading: a trailing run of lines that look like references
    lines = [(m.start(), m.end()) for m in re.finditer(r"[^\n]*", text)]
    lines = [(a, b) for a, b in lines if b >= a]
    run_start = None
    count = 0
    for a, b in reversed(lines):
        s = text[a:b]
        if not s.strip():
            continue
        if _looks_like_ref(s):
            run_start = a
            count += 1
        else:
            break
    if run_start is not None and count >= 2:
        refs = split_references(text, run_start)
        if refs:
            return Bibliography(run_start, refs[0].start, "", refs)
    return Bibliography(len(text), len(text), "", [])


def split_references(text: str, offset: int) -> list[Reference]:
    """Split text[offset:] into references (numbered list, blank-line blocks, or one per line)."""
    lines = []
    pos = offset
    for raw in text[offset:].split("\n"):
        lines.append((pos, pos + len(raw), raw))
        pos += len(raw) + 1
    nonblank = [ln for ln in lines if ln[2].strip()]
    numbered = [ln for ln in nonblank if NUMBERED.match(ln[2])]
    groups: list[list[tuple[int, int, str]]] = []
    if len(numbered) >= 2:
        cur: list = []
        for ln in nonblank:
            if NUMBERED.match(ln[2]):
                if cur:
                    groups.append(cur)
                cur = [ln]
            elif cur:
                cur.append(ln)
        if cur:
            groups.append(cur)
    else:
        blocks: list[list] = []
        cur = []
        for ln in lines:
            if ln[2].strip():
                cur.append(ln)
            elif cur:
                blocks.append(cur)
                cur = []
        if cur:
            blocks.append(cur)
        if len(blocks) >= 2 and all(len(b) <= 4 for b in blocks):
            groups = blocks
        else:
            for ln in nonblank:
                s = ln[2].strip()
                if groups and (re.match(r"^[a-z]", s) or len(s.split()) < 4) and not _looks_like_ref(s):
                    groups[-1].append(ln)
                else:
                    groups.append([ln])
    out: list[Reference] = []
    for g in groups:
        a = g[0][0] + (len(g[0][2]) - len(g[0][2].lstrip()))
        b = g[-1][1]
        while b > a and text[b - 1].isspace():
            b -= 1
        raw = re.sub(r"\s*\n\s*", " ", text[a:b]).strip()
        m = NUMBERED.match(raw)
        number = int(m.group(1) or m.group(2)) if m else None
        body = raw[m.end():].strip() if m else raw
        if len(body) < 15 or not re.search(r"[A-Za-z]", body):
            continue
        out.append(Reference(len(out), a, b, body, number))
    return out[:100]


# ---------------------------------------------------------------------------- fields

def _clean_doi(d: str) -> str:
    d = re.sub(r"[.,;:!?]+$", "", d)
    for o, c in (("(", ")"), ("<", ">")):
        while d.endswith(c) and d.count(o) < d.count(c):
            d = re.sub(r"[.,;:!?]+$", "", d[:-1])
    return d


def identifiers(raw: str) -> dict:
    ids: dict = {}
    m = DOI.search(raw)
    if m:
        ids["doi"] = _clean_doi(m.group(1))
    m = ARXIV_NEW.search(raw) or ARXIV_OLD.search(raw)
    if not m:
        m2 = re.search(r"arxiv\.org/(?:abs|pdf)/(\d{4}\.\d{4,5})", raw, re.IGNORECASE)
        if m2:
            ids["arxiv"] = m2.group(1)
    else:
        ids["arxiv"] = m.group(1)
    if "doi" in ids and ids["doi"].lower().startswith("10.48550/arxiv."):
        ids.setdefault("arxiv", ids["doi"].split("arxiv.", 1)[-1].split("arXiv.", 1)[-1])
    urls = [u.rstrip(".,;") for u in URL.findall(raw)]
    ids["urls"] = [u for u in urls if not re.search(r"doi\.org|arxiv\.org", u, re.IGNORECASE)]
    return ids


def _year(raw: str) -> int | None:
    m = re.search(r"\((" + YEAR + r")[a-z]?(?:,[^)]*)?\)", raw)
    if m:
        return int(m.group(1))
    masked = re.sub(r"\b\d{1,4}\s*[–-]\s*\d{1,4}\b", " ", raw)
    masked = re.sub(r"\bpp?\.\s*\d+", " ", masked, flags=re.IGNORECASE)
    masked = DOI.sub(" ", masked)
    masked = URL.sub(" ", masked)
    m = re.search(r"\b(" + YEAR + r")[a-z]?\b", masked)
    return int(m.group(1)) if m else None


def _authors(segment: str) -> list[str]:
    """Family names from an author segment (APA 'Smith, J. A.', MLA 'Smith, John', IEEE 'J. Smith')."""
    seg = re.sub(r"\bet al\.?", "", segment)
    seg = seg.replace("&", ",").replace(" and ", ", ")
    fams: list[str] = []
    # APA / MLA: Family, Initials or Family, Given
    for m in re.finditer(r"(" + _NAME + r"(?:\s" + _NAME + r")?),\s+((?:[A-Z]\.\s?-?\s?)+|[A-Z][a-z]+(?:\s[A-Z]\.)?)", seg):
        fams.append(m.group(1).strip())
    if fams:
        return fams[:30]
    # IEEE: Initials Family
    for m in re.finditer(r"(?:[A-Z]\.\s?-?)+\s?(" + _NAME + r")", seg):
        fams.append(m.group(1).strip())
    if fams:
        return fams[:30]
    # Given Family, Given Family
    for part in re.split(r",\s*", seg):
        toks = part.strip().split()
        if 1 <= len(toks) <= 4 and all(re.match(r"^[A-Z]", t) for t in toks):
            fams.append(toks[-1].strip("."))
    return fams[:30]


def parse_fields(raw: str) -> dict:
    """Regex parse of one reference: title, authors (family names), year, venue, doi, arxiv, urls."""
    ids = identifiers(raw)
    f: dict = {"title": None, "authors": [], "year": _year(raw), "venue": None, **ids}
    text = raw.strip()
    # quoted title (IEEE, MLA, Chicago)
    q = re.search(r"[“\"]([^”\"]{8,300}?)[,.]?[”\"]", text)
    if q:
        f["title"] = q.group(1).strip().rstrip(",.")
        f["authors"] = _authors(text[: q.start()])
        after = text[q.end():].strip(" ,.")
        v = re.match(r"(?:in\s+)?([^,.(]{3,120})", after, re.IGNORECASE)
        if v:
            f["venue"] = v.group(1).strip()
        return f
    # APA: Authors (Year). Title. Venue...
    m = re.match(r"^(.{2,600}?)\s*\((" + YEAR + r")[a-z]?(?:,[^)]*)?\)\.?\s+(.+)$", text)
    if m:
        f["authors"] = _authors(m.group(1))
        rest = m.group(3)
        t = re.match(r"(.{6,400}?[^A-Z\s.])[.?!](?:\s+(?=[A-Z(\[0-9])|\s*$)", rest)
        if t:
            f["title"] = t.group(1).strip()
            after = rest[t.end():].strip()
            v = re.match(r"(?:In\s+)?([^,.(]{3,160})", after)
            if v and not re.match(r"^(?:https?|doi|arxiv)", v.group(1), re.IGNORECASE):
                f["venue"] = v.group(1).strip()
        return f
    # MLA / Chicago without quotes: Authors. Title. Venue, Year.
    parts = re.split(r"(?<=[a-z\]\)])\.\s+(?=[A-Z])", text)
    if len(parts) >= 3:
        f["authors"] = _authors(parts[0])
        f["title"] = parts[1].strip()
        f["venue"] = re.split(r"[,.]", parts[2])[0].strip() or None
    elif len(parts) == 2:
        f["title"] = parts[0].strip()
    return f


LLM_SCHEMA = {
    "type": "object",
    "properties": {
        "title": {"type": "string"},
        "authors": {"type": "array", "items": {"type": "string"}},
        "year": {"type": "integer"},
        "venue": {"type": "string"},
    },
    "required": ["title", "authors"],
}


def llm_fields(raw: str) -> dict | None:
    """Fallback parse with the local LLM. Returns None when the LLM is not available."""
    try:
        from llm_provider import LLMError, chat
    except Exception:
        return None
    msg = (
        "Extract the bibliographic fields of this reference. Copy the title exactly. "
        "Authors: family names only. Use an empty string or 0 when a field is absent.\n\nReference: " + raw[:800]
    )
    try:
        r = chat([{"role": "user", "content": msg}], json_schema=LLM_SCHEMA, timeout=60,
                 options={"num_predict": 300})
    except LLMError:
        return None
    d = r.data or {}
    title = (d.get("title") or "").strip()
    if not title or plain(title) not in plain(raw):
        return None  # never accept an invented title
    out = {"title": title, "authors": [a.strip() for a in d.get("authors") or [] if a and a.strip()][:30]}
    if d.get("year") and 1500 < int(d["year"]) < 2100:
        out["year"] = int(d["year"])
    if d.get("venue"):
        out["venue"] = d["venue"].strip()
    return out


def parse_reference(ref: Reference, allow_llm: bool = True) -> dict:
    f = parse_fields(ref.raw)
    weak = not f.get("title") or len(plain(f["title"]).split()) < 2
    f["parsed_by"] = "regex"
    if weak and allow_llm and not f.get("doi") and not f.get("arxiv"):
        g = llm_fields(ref.raw)
        if g:
            f.update({k: v for k, v in g.items() if v})
            f["parsed_by"] = "llm"
    return f


# ---------------------------------------------------------------------------- in-text citations

_NUM_CIT = re.compile(r"\[(\d{1,3}(?:\s*[-–,]\s*\d{1,3})*)\]")
_PAREN = re.compile(r"\(([^()]{3,300})\)")
_NARR = re.compile(
    r"\b(" + _NAME + r")(?:\s+et\s+al\.?|\s+(?:and|&)\s+" + _NAME + r")?(?:['’]s)?\s+\((" + YEAR + r")[a-z]?(?:,[^)]*)?\)"
)
_AY = re.compile(
    r"(" + _NAME + r")(?:\s+et\s+al\.?|\s*(?:,\s*" + _NAME + r")*,?\s+(?:and|&)\s+" + _NAME + r")?,?\s+(" + YEAR + r")[a-z]?\b"
)


def _expand(spec: str) -> list[int]:
    out: list[int] = []
    for part in re.split(r"\s*,\s*", spec):
        m = re.match(r"(\d+)\s*[-–]\s*(\d+)$", part)
        if m:
            a, b = int(m.group(1)), int(m.group(2))
            if 0 < a <= b and b - a < 50:
                out.extend(range(a, b + 1))
        elif part.strip().isdigit():
            out.append(int(part))
    return out


def in_text_citations(text: str, end: int | None = None) -> list[InText]:
    end = len(text) if end is None else end
    body = text[:end]
    out: list[InText] = []
    for m in _NUM_CIT.finditer(body):
        nums = _expand(m.group(1))
        if nums:
            out.append(InText(m.start(), m.end(), m.group(0), "numeric", nums))
    taken = [(c.start, c.end) for c in out]
    for m in _PAREN.finditer(body):
        inner = m.group(1)
        keys = []
        for part in inner.split(";"):
            a = _AY.search(part)
            if a:
                keys.append((a.group(1), int(a.group(2))))
        if keys:
            out.append(InText(m.start(), m.end(), m.group(0), "author_year", keys))
            taken.append((m.start(), m.end()))
    for m in _NARR.finditer(body):
        if any(a <= m.start() < b or a < m.end() <= b for a, b in taken):
            continue
        out.append(InText(m.start(), m.end(), m.group(0), "author_year", [(m.group(1), int(m.group(2)))]))
    out.sort(key=lambda c: c.start)
    return out


def link_citations(cits: list[InText], refs: list[Reference]) -> list[tuple[InText, list[int], list]]:
    """For each in-text citation: indexes of matched references and the keys that have no reference."""
    numbered = {r.number: r.index for r in refs if r.number is not None}
    out = []
    for c in cits:
        hit, miss = [], []
        for k in c.keys:
            if c.kind == "numeric":
                if numbered:
                    idx = numbered.get(k)
                else:
                    idx = k - 1 if 0 < k <= len(refs) else None
                (hit if idx is not None else miss).append(idx if idx is not None else k)
            else:
                surname, year = k
                sp = plain(surname)
                idx = None
                for r in refs:
                    fam = [plain(a) for a in (r.fields.get("authors") or [])]
                    ry = r.fields.get("year")
                    first = fam[0] if fam else plain(r.raw[:60]).split(" ")[0] if r.raw else ""
                    if (sp == first or sp in plain(r.raw[:80]).split()) and (ry is None or abs(ry - year) <= 0):
                        idx = r.index
                        break
                (hit if idx is not None else miss).append(idx if idx is not None else f"{surname}, {year}")
        out.append((c, hit, miss))
    return out
