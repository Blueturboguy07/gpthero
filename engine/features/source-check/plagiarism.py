"""Plagiarism check: search the open web for passages of the text and align them with the sources.

Flow: sentence windows -> quoted 10-12 word queries -> keyless web search (ddgs: yahoo, then bing), Wikipedia
exact-phrase search and arXiv phrase search -> fetch pages (trafilatura; Wikipedia and arXiv through their APIs)
-> rank candidates with winnowing fingerprints -> seed-and-extend alignment -> character ranges.
similarity = matched non-space characters / all non-space characters.

Limits: verbatim and near-verbatim copies only (no paraphrase detection); the web search scrapes public search
pages and can stop working; pay-walled pages are not readable.
"""
from __future__ import annotations

import contextvars
import hashlib
import math
import re
import threading
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import date
from urllib.parse import urlparse, unquote

from litmus_engine import segment

from . import net, refs, search
from .textnorm import count_words, normalize_map, to_original, word_spans
from .vendor import seed_extend, winnowing

MAX_QUERIES = 18
MAX_PAGES = 24
ARXIV_QUERIES = 2
SEARCH_BUDGET_S = 55.0
SKIP_EXT = re.compile(r"\.(pdf|docx?|pptx?|xlsx?|zip|mp4|mp3|jpg|png)(\?|$)", re.IGNORECASE)
SKIP_HOSTS = ("youtube.com", "youtu.be", "facebook.com", "instagram.com", "tiktok.com", "x.com", "twitter.com")


# ---------------------------------------------------------------------------- queries

def build_queries(text: str, body_end: int, limit: int) -> list[dict]:
    """One 10-12 word phrase per sentence window (1-2 sentences with at least 10 words)."""
    sents = [s for s in segment.sentences(text[:body_end])]
    windows = []
    i = 0
    while i < len(sents):
        a = sents[i]
        b = a
        j = i
        while count_words(text[a.start:b.end]) < 10 and j + 1 < len(sents) and sents[j + 1].paragraph == a.paragraph:
            j += 1
            b = sents[j]
        windows.append((a.start, b.end))
        i = j + 1
    out = []
    for a, b in windows:
        span = text[a:b]
        clean = re.sub(r"\[[^\]]{1,20}\]|\([^()]{0,80}\d{4}[^()]{0,20}\)", lambda m: " " * len(m.group(0)), span)
        ws = word_spans(clean)
        if len(ws) < 8:
            continue
        n = 12 if len(ws) >= 13 else len(ws)
        start = 1 if len(ws) >= n + 2 else 0
        sel = ws[start:start + n]
        phrase = re.sub(r"\s+", " ", clean[sel[0][0]:sel[-1][1]]).strip()
        phrase = phrase.replace('"', "")
        out.append({"start": a, "end": b, "phrase": phrase})
    if len(out) > limit:  # spread the queries over the whole text
        step = len(out) / limit
        out = [out[int(k * step)] for k in range(limit)]
    return out


def _canon(url: str) -> str:
    u = url.split("#", 1)[0]
    return u.rstrip("/")


def _wiki_title(url: str) -> str | None:
    p = urlparse(url)
    if p.hostname and p.hostname.endswith("en.wikipedia.org") and p.path.startswith("/wiki/"):
        return unquote(p.path[len("/wiki/"):]).replace("_", " ")
    if p.hostname == "en.m.wikipedia.org" and p.path.startswith("/wiki/"):
        return unquote(p.path[len("/wiki/"):]).replace("_", " ")
    return None


# ---------------------------------------------------------------------------- main

def check(text: str, *, max_queries: int | None = None, deadline_s: float = 85.0, want_claims: bool = True) -> dict:
    t0 = time.monotonic()
    cache_key = "v5:" + hashlib.sha256(text.encode()).hexdigest()
    cached = net.cache_get("plag-result", cache_key, ttl=3600)
    if cached is not None:
        cached["meta"]["cached"] = True
        return cached

    bib = refs.find_bibliography(text)
    body_end = bib.body_end
    n_words = count_words(text[:body_end])
    limit = max_queries or max(3, min(MAX_QUERIES, math.ceil(n_words / 22)))
    queries = build_queries(text, body_end, limit)

    notes: list[str] = []
    errors = {"web": 0, "wikipedia": 0, "arxiv": 0, "pages": 0}
    cands: dict[str, dict] = {}
    lock = threading.Lock()

    def add(url: str, info: dict):
        if not url or SKIP_EXT.search(url) or any(h in (urlparse(url).hostname or "") for h in SKIP_HOSTS):
            return
        k = _canon(url)
        with lock:
            c = cands.setdefault(k, {"url": url, "hits": 0, **info})
            c["hits"] += 1

    # missing-citation claims run on the local LLM while the searches run
    claims_box: dict = {}

    def claims_job():
        if not want_claims:
            return
        from . import claims as claims_mod

        try:
            claims_box["claims"] = claims_mod.extract_claims(text, limit=10)
        except Exception as e:  # the LLM is optional here
            claims_box["error"] = f"{type(e).__name__}: {e}"[:200]

    # a plain Thread does not copy context variables: run the job in a copy of this request's context, so that
    # the LLM call sees the request's publik key (hosted version, llm_provider.request_key)
    claims_thread = threading.Thread(target=contextvars.copy_context().run, args=(claims_job,), daemon=True)
    claims_thread.start()

    def wiki_job():
        for q in queries:
            if time.monotonic() - t0 > SEARCH_BUDGET_S:
                break
            st, hits = search.wiki_search(q["phrase"], limit=3, phrase=True)
            if st == "error":
                errors["wikipedia"] += 1
            for h in hits:
                add(h["url"], {"title": h["title"], "kind": "wikipedia", "wiki_title": h["title"]})

    def arxiv_job():
        for q in queries[:ARXIV_QUERIES]:
            st, entries = search.arxiv_search(q["phrase"], limit=2, phrase=True)
            if st == "error":
                errors["arxiv"] += 1
            for e in entries:
                add(e["url"], {"title": e["title"], "kind": "arxiv", "record": e})

    threads = [threading.Thread(target=wiki_job, daemon=True), threading.Thread(target=arxiv_job, daemon=True)]
    for th in threads:
        th.start()
    web_done = 0
    for q in queries:
        if time.monotonic() - t0 > SEARCH_BUDGET_S:
            notes.append("The search stopped early to keep the check under a minute and a half.")
            break
        st, rows = search.web_search(f'"{q["phrase"]}"', max_results=5)
        web_done += 1
        if st == "error":
            errors["web"] += 1
        for r in rows:
            w = _wiki_title(r["url"])
            if w:
                add("https://en.wikipedia.org/wiki/" + w.replace(" ", "_"), {"title": w, "kind": "wikipedia", "wiki_title": w})
            else:
                add(r["url"], {"title": r["title"], "kind": "web", "snippet": r.get("snippet", "")})
    for th in threads:
        th.join(timeout=max(1.0, SEARCH_BUDGET_S + 10 - (time.monotonic() - t0)))
    if queries and errors["web"] == web_done and web_done > 0:
        notes.append("The keyless web search did not answer. Only Wikipedia and arXiv were searched.")

    # rank by how often a URL came back, fetch the best ones
    order = sorted(cands.values(), key=lambda c: (-c["hits"], c.get("kind") != "wikipedia"))[:MAX_PAGES]
    texts: dict[str, dict] = {}

    def load(c: dict):
        if c.get("kind") == "wikipedia":
            st, d = search.wiki_extract(c["wiki_title"])
            if st == "ok" and d and d.get("text"):
                return c, {"title": d["title"], "text": d["text"], "sitename": "Wikipedia", "url": d["url"],
                           "author": "", "date": "", "kind": "wikipedia"}
            return c, None
        if c.get("kind") == "arxiv":
            e = c["record"]
            return c, {"title": e["title"], "text": e["title"] + ". " + e.get("abstract", ""), "sitename": "arXiv",
                       "url": e["url"], "author": ", ".join(e.get("author_names") or []),
                       "date": str(e.get("year") or ""), "kind": "arxiv"}
        f = net.fetch_page(c["url"])
        if f.ok and f.data:
            return c, {**f.data, "kind": "web"}
        return c, None

    remaining = max(5.0, deadline_s - (time.monotonic() - t0) - 8)
    with ThreadPoolExecutor(max_workers=6) as pool:
        futs = [pool.submit(load, c) for c in order]
        try:
            for fu in as_completed(futs, timeout=remaining):
                try:
                    c, d = fu.result()
                except Exception:
                    errors["pages"] += 1
                    continue
                if d is None:
                    errors["pages"] += 1
                    continue
                texts[_canon(c["url"])] = {**d, "search_title": c.get("title", "")}
        except Exception:
            notes.append("Some pages were too slow to load and were skipped.")
            for fu in futs:
                fu.cancel()

    result = _align(text, texts)
    claims_thread.join(timeout=max(1.0, deadline_s - (time.monotonic() - t0)))
    result["missing_citations"] = missing_citations(text, bib, result["passages"], claims_box.get("claims"))
    if want_claims and "claims" not in claims_box:
        notes.append("The local language model did not answer, so uncited claims were not checked."
                     if claims_box.get("error") else "The claim check ran out of time.")
    result["meta"] = {
        "queries": len(queries), "web_searches": web_done, "candidates": len(cands), "pages_read": len(texts),
        "errors": errors, "notes": notes, "seconds": round(time.monotonic() - t0, 1), "cached": False,
        "words": count_words(text),
    }
    if not errors["web"] or errors["web"] < web_done:
        net.cache_put("plag-result", result, cache_key)
    return result


def _align(text: str, pages: dict[str, dict]) -> dict:
    norm_q, idx_q = normalize_map(text)
    fp_q = set(winnowing.fingerprint(text))
    ranked = []
    for key, p in pages.items():
        body = (p.get("text") or "")[:250_000]
        if len(body) < 60:
            continue
        fp_c = set(winnowing.fingerprint(body))
        shared = len(fp_q & fp_c)
        if shared >= 3:
            ranked.append((shared, key, body))
    ranked.sort(reverse=True)
    ranked = ranked[:15]

    ws = word_spans(text)

    def words_in(ranges):
        return sum(1 for a, b in ws if any(x <= a and b <= y for x, y in ranges))

    # every source keeps its own passages (merged when only a few characters apart)
    per_src: dict[str, list] = {}
    bodies = {}
    for shared, key, body in ranked:
        norm_c, idx_c = normalize_map(body)
        bodies[key] = body
        found = []
        for p in seed_extend.align("q", norm_q, [(key, norm_c)], min_seed_len=30, min_passage_len=45):
            qa, qb = to_original(idx_q, len(text), p.query_start, p.query_end)
            ca, cb = to_original(idx_c, len(body), p.candidate_start, p.candidate_end)
            found.append({"start": qa, "end": qb, "src": key, "c_start": ca, "c_end": cb, "score": p.score})
        found.sort(key=lambda x: x["start"])
        merged = []
        for p in found:
            if merged and p["start"] - merged[-1]["end"] <= 30 and 0 <= p["c_start"] - merged[-1]["c_end"] <= 60:
                m = merged[-1]
                m["end"] = max(m["end"], p["end"])
                m["c_end"] = max(m["c_end"], p["c_end"])
                m["score"] = min(m["score"], p["score"])
            else:
                merged.append(dict(p))
        keep = []
        for p in merged:
            x, y = _snap(text, p["start"], p["end"])
            if count_words(text[x:y]) >= 6:
                keep.append({**p, "start": x, "end": y})
        if keep:
            per_src[key] = keep

    own_words = {k: words_in([(p["start"], p["end"]) for p in ps]) for k, ps in per_src.items()}
    kind_rank = {"wikipedia": 0, "arxiv": 0, "web": 1}

    def pref(key):  # more matched words first; on a tie prefer encyclopedia/preprint, then .gov/.edu pages
        host = urlparse(pages[key].get("url") or key).hostname or ""
        official = 0 if re.search(r"\.(gov|edu|int)$|\.gov\.|\.ac\.", host) else 1
        return (-own_words[key], kind_rank.get(pages[key].get("kind"), 1), official)

    order = sorted(per_src, key=pref)
    sid_of = {key: f"s{i + 1}" for i, key in enumerate(order)}

    # highlights: one primary source per character (sources in preference order)
    covered: list[tuple[int, int]] = []
    passages = []
    for key in order:
        for p in per_src[key]:
            pieces = [(p["start"], p["end"])]
            for a, b in covered:
                nxt = []
                for x, y in pieces:
                    if b <= x or a >= y:
                        nxt.append((x, y))
                    else:
                        if x < a:
                            nxt.append((x, a))
                        if b < y:
                            nxt.append((b, y))
                pieces = nxt
            for x, y in pieces:
                x, y = _snap(text, x, y)
                if count_words(text[x:y]) < 4:
                    continue
                also = [sid_of[k] for k in order if k != key and any(
                    min(y, q["end"]) - max(x, q["start"]) > 0.5 * (y - x) for q in per_src[k])]
                passages.append({"start": x, "end": y, "source_id": sid_of[key], "score": round(p["score"], 3),
                                 "also": also})
                covered.append((x, y))
    passages.sort(key=lambda p: p["start"])

    sources = []
    for key in order:
        page = pages[key]
        ps = per_src[key]
        body = bodies[key]
        top = max(ps, key=lambda p: p["end"] - p["start"])
        excerpt, marks = _excerpt(body, [(p["c_start"], p["c_end"]) for p in ps], top)
        sid = sid_of[key]
        sources.append({
            "id": sid, "url": page.get("url") or key, "title": page.get("title") or page.get("search_title") or key,
            "publisher": page.get("sitename") or (urlparse(page.get("url") or key).hostname or "").removeprefix("www."),
            "kind": page.get("kind", "web"), "excerpt": excerpt, "excerpt_marks": marks, "matched_words": own_words[key],
            "passages": [{"start": p["start"], "end": p["end"]} for p in ps], "primary_passages":
                sum(1 for q in passages if q["source_id"] == sid), "csl": _csl(sid, page, key),
        })

    total = sum(1 for ch in text if not ch.isspace()) or 1
    cov = sum(sum(1 for ch in text[p["start"]:p["end"]] if not ch.isspace()) for p in passages)
    matched_words = words_in([(p["start"], p["end"]) for p in passages])
    return {"similarity": round(cov / total, 4), "matched_words": matched_words, "total_words": len(ws),
            "passages": passages, "sources": sources}


def _snap(text: str, a: int, b: int) -> tuple[int, int]:
    """Shrink a range to whole words."""
    n = len(text)
    if 0 < a < n and text[a - 1].isalnum() and text[a].isalnum():
        while a < b and text[a].isalnum():
            a += 1
    while a < b and not text[a].isalnum() and text[a] not in "\"'“‘(":
        a += 1
    if 0 < b < n and text[b - 1].isalnum() and text[b].isalnum():
        while b > a and text[b - 1].isalnum():
            b -= 1
    while b > a and text[b - 1].isspace():
        b -= 1
    return a, b


def _excerpt(body: str, ranges: list[tuple[int, int]], top: dict, ctx: int = 90, max_len: int = 520):
    a, b = top["c_start"], top["c_end"]
    if b - a > max_len:
        b = a + max_len
    s = max(0, a - ctx)
    e = min(len(body), b + ctx)
    while s > 0 and not body[s - 1].isspace() and a - s < ctx + 30:
        s -= 1
    while e < len(body) and not body[e].isspace() and e - b < ctx + 30:
        e += 1
    piece = body[s:e]
    marks = []
    for x, y in ranges:
        x, y = max(x, s), min(y, e)
        if y > x:
            marks.append([x - s, y - s])
    pre = "... " if s > 0 else ""
    post = " ..." if e < len(body) else ""
    clean = re.sub(r"\s", " ", piece)
    marks = [[m[0] + len(pre), m[1] + len(pre)] for m in marks]
    return pre + clean + post, marks



_ORG_NAME = re.compile(r"\b(team|staff|editors?|editorial|desk|committee|council|association|society|organi[sz]ation|"
                       r"institute|university|agency|department|ministry|office|foundation|news|press|group|center|centre|"
                       r"inc|ltd|llc|corp|company)\b", re.I)

def _csl(sid: str, page: dict, key: str) -> dict:
    url = page.get("url") or key
    host = (urlparse(url).hostname or "").removeprefix("www.")
    kind = page.get("kind")
    csl = {"id": sid, "type": "entry-encyclopedia" if kind == "wikipedia" else "article" if kind == "arxiv" else "webpage",
           "title": page.get("title") or page.get("search_title") or url, "URL": url,
           "container-title": page.get("sitename") or host}
    today = date.today()
    csl["accessed"] = {"date-parts": [[today.year, today.month, today.day]]}
    d = page.get("date") or ""
    m = re.match(r"(\d{4})(?:-(\d{2}))?(?:-(\d{2}))?", d)
    if m:
        csl["issued"] = {"date-parts": [[int(x) for x in m.groups() if x]]}
    if page.get("author"):
        names = [n.strip() for n in re.split(r";|,(?=\s*[A-Z][a-z]+\s+[A-Z])| and ", page["author"]) if n.strip()][:8]
        authors = []
        for n in names:
            parts = n.split()
            if 2 <= len(parts) <= 3 and not _ORG_NAME.search(n) and not any(p.isupper() and len(p) > 1 for p in parts):
                authors.append({"family": parts[-1], "given": " ".join(parts[:-1])})
            else:
                authors.append({"literal": n})  # a group author ("NASA Science Editorial Team") or one word
        if authors:
            csl["author"] = authors
    if kind == "wikipedia":
        csl["publisher"] = "Wikimedia Foundation"
    return csl


# ---------------------------------------------------------------------------- missing citations

def missing_citations(text: str, bib: refs.Bibliography, passages: list[dict], claims: list[dict] | None) -> list[dict]:
    """Sentences that need a citation.

    kinds: "missing_in_bibliography" (cited in the text, not in the bibliography), "copied_without_citation"
    (matches an online source, no citation and no quotation marks), "needs_citation" (a factual claim
    without a citation, found by the local LLM).
    """
    body_end = bib.body_end
    for r in bib.refs:
        r.fields = r.fields or refs.parse_fields(r.raw)
    cits = refs.in_text_citations(text, body_end)
    linked = refs.link_citations(cits, bib.refs)
    sents = segment.sentences(text[:body_end])

    def sentence_of(pos: int):
        for s in sents:
            if s.start <= pos < s.end + 1:
                return s
        return None

    out: dict[tuple[int, int], dict] = {}
    cited_sents = set()
    for c, hit, miss in linked:
        s = sentence_of(c.start)
        if not s:
            continue
        cited_sents.add((s.start, s.end))
        if miss:
            out[(s.start, s.end)] = {
                "start": s.start, "end": s.end, "kind": "missing_in_bibliography", "text": s.text,
                "citation": c.text, "reason": "The text cites a source that is not in the bibliography.",
            }
    for s in sents:
        key = (s.start, s.end)
        if key in out or key in cited_sents:
            continue
        span = s.end - s.start
        if span <= 0:
            continue
        cov = sum(max(0, min(p["end"], s.end) - max(p["start"], s.start)) for p in passages)
        quoted = bool(re.search(r"[\"“”]", s.text))
        if cov / span >= 0.5 and not quoted:
            out[key] = {"start": s.start, "end": s.end, "kind": "copied_without_citation", "text": s.text,
                        "reason": "This sentence matches an online source, but it has no citation or quotation marks."}
    for c in claims or []:
        key = (c["start"], c["end"])
        if key in out or key in cited_sents or c.get("cited"):
            continue
        out[key] = {"start": c["start"], "end": c["end"], "kind": "needs_citation", "text": text[c["start"]:c["end"]],
                    "claim": c.get("claim"),
                    "reason": "This sentence states a fact or a finding, but it cites no source."}
    return sorted(out.values(), key=lambda x: x["start"])
