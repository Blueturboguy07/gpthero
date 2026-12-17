"""Citation verification: does each reference exist, and do its fields match the real record?

A Python port of the checks in DSL4-Digital/RefExists public/verifier.js (MIT) and the field rules of
tingrui-huang/veracite judge.py (MIT), with stricter title rules (see vendor/NOTICE):

- "verified": the full title matches (rapidfuzz token_set_ratio >= 90 AND token_sort_ratio >= 80, so a short
  record title that is only a subset of the cited title does not pass), at least one author surname overlaps,
  and the year is within +-1. A resolved identifier with a matching title counts when the reference names no
  authors and no year.
- "partial": a record with this title exists, but a field disagrees (authors, year, subtitle, venue).
- "mismatch": the DOI or arXiv id exists but belongs to a different work.
- "not_found": the identifier is not registered, or every index answered and none has a work with this title.
- "could_not_check": an index did not answer (network failure, timeout, 429, daily budget). Never "not found".
"""
from __future__ import annotations

import re
import threading
import time

from rapidfuzz import fuzz

from . import search
from .refs import Reference, parse_reference
from .textnorm import STOPWORDS, plain

STATUS_ORDER = ["verified", "partial", "mismatch", "not_found", "could_not_check"]

_memo: dict[str, tuple[float, dict]] = {}
_inflight: dict[str, threading.Lock] = {}
_memo_lock = threading.Lock()
MEMO_TTL = 3600


def _sig(s: str) -> list[str]:
    return [t for t in plain(s).split() if len(t) > 2 and t not in STOPWORDS and not t.isdigit()]


def title_grade(cited: str | None, record: str, raw: str) -> tuple[str, dict]:
    """match | partial | weak | no_match, with the numbers behind it."""
    rec = plain(record)
    if not rec:
        return "no_match", {}
    if cited:
        c = plain(cited)
        set_r = fuzz.token_set_ratio(c, rec)
        sort_r = fuzz.token_sort_ratio(c, rec)
        cs, rs = set(_sig(cited)), set(_sig(record))
    else:  # no parsed title: how much of the record title appears in the reference text
        rs = set(_sig(record))
        cs = set(_sig(raw)) & rs if rs else set()
        frac = len(cs) / len(rs) if rs else 0
        set_r = sort_r = round(frac * 100)
        cs = cs or set()
    inter = cs & rs
    cited_cov = len(inter) / len(cs) if cs else 0.0
    rec_cov = len(inter) / len(rs) if rs else 0.0
    info = {"token_set_ratio": round(set_r, 1), "token_sort_ratio": round(sort_r, 1),
            "cited_coverage": round(cited_cov, 2), "record_coverage": round(rec_cov, 2)}
    short = len(cs) < 4
    if set_r >= 90 and sort_r >= (90 if short else 80):
        return "match", info
    if cited_cov >= 0.8 and rec_cov >= 0.4 and len(inter) >= 2:
        return "partial", info
    if cited_cov >= 0.5 and len(inter) >= 2:
        return "weak", info
    return "no_match", info


def _surnames(xs) -> list[str]:
    out = []
    for x in xs or []:
        toks = [t for t in plain(x).split() if t not in {"de", "del", "la", "le", "van", "von", "der", "den", "da"}]
        if toks:
            out.append(toks[-1])
    return out


def authors_grade(cited, record) -> tuple[str, dict]:
    c, r = _surnames(cited), _surnames(record)
    if not c:
        return "missing", {}
    if not r:
        return "not_checked", {}
    overlap = set(c) & set(r)
    first_ok = c[0] == r[0] or c[0] in r[:3]
    info = {"cited": c[:8], "record": r[:8], "overlap": len(overlap)}
    if first_ok and len(overlap) >= min(2, len(set(c)), len(set(r))):
        return "match", info
    if overlap:
        return "partial", info
    return "no_match", info


def year_grade(cited, record) -> str:
    if not cited:
        return "missing"
    if not record:
        return "not_checked"
    d = abs(int(cited) - int(record))
    return "match" if d == 0 else "partial" if d == 1 else "no_match"


def venue_grade(cited, rec: dict) -> str:
    if not cited:
        return "missing"
    cands = [rec.get("container") or "", rec.get("publisher") or ""]
    cands = [c for c in cands if c]
    if not cands:
        return "not_checked"
    best = max(fuzz.token_set_ratio(plain(cited), plain(c)) for c in cands)
    return "match" if best >= 80 else "partial" if best >= 55 else "weak" if best >= 35 else "no_match"


def _id_grade(cited, rec_val) -> str:
    if not cited:
        return "missing"
    if not rec_val:
        return "not_checked"
    return "match" if str(cited).lower().strip() == str(rec_val).lower().strip() else "no_match"


def field_matches(f: dict, rec: dict, raw: str) -> tuple[dict, dict]:
    t, tinfo = title_grade(f.get("title"), rec.get("title") or "", raw)
    a, ainfo = authors_grade(f.get("authors"), rec.get("authors"))
    fm = {
        "title": t if (f.get("title") or t != "no_match") else "missing",
        "authors": a,
        "year": year_grade(f.get("year"), rec.get("year")),
        "doi": _id_grade(f.get("doi"), rec.get("doi")),
        "arxiv": _id_grade(f.get("arxiv"), rec.get("arxiv")),
        "publisher": venue_grade(f.get("venue"), rec),
    }
    if f.get("urls"):
        u = f["urls"][0].lower()
        ru = (rec.get("url") or "").lower()
        fm["url"] = "match" if ru and (u.rstrip("/") == ru.rstrip("/")) else "not_checked"
    else:
        fm["url"] = "missing"
    return fm, {"title": tinfo, "authors": ainfo}


def _score(fm: dict) -> float:
    w = {"match": 1.0, "partial": 0.6, "weak": 0.3}
    return 100 * w.get(fm["title"], 0) + 10 * w.get(fm["authors"], 0) + 6 * w.get(fm["year"], 0)


def _best(f: dict, raw: str, records: list[dict]):
    best = None
    for rec in records:
        if not rec or not rec.get("title"):
            continue
        if plain(rec["title"]) in {"about the author", "editorial board", "contents", "index", "introduction",
                                   "preface", "references", "bibliography", "front matter", "back matter"}:
            continue
        fm, info = field_matches(f, rec, raw)
        s = _score(fm)
        if best is None or s > best[0]:
            best = (s, rec, fm, info)
    return best


def _public(rec: dict | None) -> dict | None:
    if not rec:
        return None
    keep = ("source", "title", "authors", "author_names", "year", "doi", "url", "container", "publisher", "arxiv",
            "type", "volume", "issue", "page", "cited_by")
    out = {k: rec.get(k) for k in keep if rec.get(k) not in (None, "", [])}
    if rec.get("abstract"):
        out["abstract"] = rec["abstract"][:1200]
    return out


def _grade_record(res: dict, rec: dict, f: dict, by_id: bool) -> dict:
    fm, info = field_matches(f, rec, res["raw"])
    res["field_matches"] = fm
    res["match_info"] = info
    res["best_match"] = _public(rec)
    if rec.get("retracted"):
        res["retracted"] = True
    title_ok = fm["title"] == "match"
    has_authors = fm["authors"] not in ("missing", "not_checked")
    has_year = fm["year"] not in ("missing", "not_checked")
    authors_ok = fm["authors"] in ("match", "partial")
    year_ok = fm["year"] in ("match", "partial")
    if by_id and fm["title"] in ("no_match", "weak") and f.get("title"):
        res["status"] = "mismatch"
        res["note"] = "The identifier exists, but it belongs to a different work."
        return res
    if title_ok and (authors_ok or not has_authors) and (year_ok or not has_year) and (has_authors or has_year or by_id):
        res["status"] = "verified"
        return res
    if fm["title"] in ("match", "partial") and (authors_ok or year_ok or by_id):
        res["status"] = "partial"
        bad = [k for k in ("title", "authors", "year") if fm[k] in ("partial", "weak", "no_match")]
        res["note"] = "A matching work exists, but these fields differ: " + ", ".join(bad) + "." if bad else None
        return res
    if fm["title"] == "match":
        res["status"] = "partial"
        res["note"] = "A work with this title exists, but the authors and the year do not match."
        return res
    return res  # caller decides


def _good(best) -> bool:
    if not best:
        return False
    fm = best[2]
    return fm["title"] == "match" and (fm["authors"] in ("match", "partial") or fm["year"] in ("match", "partial"))


def _search_records(f: dict, raw: str, checks: list) -> tuple[list[dict], bool]:
    """Crossref bibliographic search, then OpenAlex (budget), then Open Library for books."""
    records: list[dict] = []
    any_error = False
    st, recs = search.crossref_search(raw)
    checks.append({"source": "Crossref", "kind": "search", "outcome": st})
    any_error |= st == "error"
    records += recs
    best = _best(f, raw, records)
    if not _good(best):
        q = (f.get("title") or raw)[:300]
        if f.get("authors"):
            q += " " + f["authors"][0]
        st, recs = search.openalex_search(q)
        checks.append({"source": "OpenAlex", "kind": "search", "outcome": st})
        any_error |= st == "error"
        records += recs
        best = _best(f, raw, records)
    if not _good(best) and f.get("title"):
        st, recs = openlibrary_search(f["title"], (f.get("authors") or [""])[0])
        checks.append({"source": "Open Library", "kind": "search", "outcome": st})
        any_error |= st == "error"
        records += recs
    return records, any_error


def openlibrary_search(title: str, author: str = "") -> tuple[str, list[dict]]:
    from . import net

    params = {"title": title[:200], "limit": 5, "fields": "title,subtitle,author_name,first_publish_year,key,publisher"}
    if author:
        params["author"] = author
    fr = net.get_json("https://openlibrary.org/search.json", params)
    if not fr.ok:
        return fr.status, []
    out = []
    for d in (fr.data or {}).get("docs", []):
        t = d.get("title", "")
        if d.get("subtitle"):
            t = f"{t}: {d['subtitle']}"
        out.append({"source": "Open Library", "title": t,
                    "authors": [n.split(" ")[-1] for n in d.get("author_name") or []],
                    "author_names": d.get("author_name") or [], "year": d.get("first_publish_year"),
                    "url": f"https://openlibrary.org{d['key']}" if d.get("key") else None,
                    "publisher": (d.get("publisher") or [""])[0], "type": "book"})
    return "ok", out


def verify_reference(ref: Reference, allow_llm: bool = True) -> dict:
    key = plain(ref.raw)
    with _memo_lock:
        hit = _memo.get(key)
        if hit and time.time() - hit[0] < MEMO_TTL:
            return {**hit[1], "start": ref.start, "end": ref.end, "index": ref.index, "number": ref.number}
        lk = _inflight.setdefault(key, threading.Lock())
    with lk:  # a parallel call for the same reference waits, then reads the memo
        with _memo_lock:
            hit = _memo.get(key)
        if hit and time.time() - hit[0] < MEMO_TTL:
            return {**hit[1], "start": ref.start, "end": ref.end, "index": ref.index, "number": ref.number}
        res = _verify(ref, allow_llm)
        if res["status"] != "could_not_check":
            with _memo_lock:
                _memo[key] = (time.time(), res)
        return {**res, "start": ref.start, "end": ref.end, "index": ref.index, "number": ref.number}


def _verify(ref: Reference, allow_llm: bool) -> dict:
    f = ref.fields or parse_reference(ref, allow_llm)
    ref.fields = f
    checks: list = []
    res: dict = {"raw": ref.raw, "fields": {k: v for k, v in f.items() if v not in (None, [], "")},
                 "status": "could_not_check", "field_matches": {}, "best_match": None, "retracted": False,
                 "checks": checks, "note": None}

    # Path 1: DOI
    if f.get("doi") and not str(f["doi"]).lower().startswith("10.48550/arxiv."):
        doi = f["doi"]
        st, rec = search.crossref_by_doi(doi)
        checks.append({"source": "Crossref", "kind": "doi", "outcome": st})
        if st == "error":
            st2, rec = search.openalex_by_doi(doi)
            checks.append({"source": "OpenAlex", "kind": "doi", "outcome": st2})
            if st2 != "ok":
                res["note"] = "Crossref did not answer. Try again later."
                return res
        elif st == "not_found":
            st2, rec = search.datacite_by_doi(doi)
            checks.append({"source": "DataCite", "kind": "doi", "outcome": st2})
            if st2 == "error":
                res["note"] = "DataCite did not answer. Try again later."
                return res
            if st2 == "not_found":
                h = search.doi_handle_exists(doi)
                checks.append({"source": "doi.org", "kind": "handle", "outcome": h})
                if h == "error":
                    res["note"] = "doi.org did not answer. Try again later."
                    return res
                if h == "ok":
                    res["note"] = "The DOI is registered, but its agency has no public record to compare."
                    res["field_matches"] = {"doi": "match"}
                    return res
                # the DOI is not registered anywhere: is it a typo on a real work?
                res["field_matches"] = {"doi": "no_match"}
                if f.get("title"):
                    records, err = _search_records(f, ref.raw, checks)
                    best = _best(f, ref.raw, records)
                    if best and best[2]["title"] == "match" and best[2]["authors"] in ("match", "partial"):
                        _grade_record(res, best[1], f, False)
                        res["status"] = "partial"
                        res["field_matches"]["doi"] = "no_match"
                        res["note"] = "The DOI is not registered, but a work with this title and author exists."
                        return res
                res["status"] = "not_found"
                res["note"] = "This DOI is not registered at any DOI agency."
                return res
        if rec is not None:
            if rec.get("source") == "Crossref":
                st3, oa = search.openalex_by_doi(doi)
                checks.append({"source": "OpenAlex", "kind": "retraction", "outcome": st3})
                if st3 == "ok" and oa:
                    rec["retracted"] = rec.get("retracted") or oa.get("retracted")
                    if not rec.get("abstract") and oa.get("abstract"):
                        rec["abstract"] = oa["abstract"]
                    rec.setdefault("cited_by", oa.get("cited_by"))
            rec.setdefault("doi", doi)
            _grade_record(res, rec, f, True)
            if res["status"] == "could_not_check":
                res["status"] = "mismatch" if res["field_matches"].get("title") in ("no_match", "weak") else "partial"
            return res

    # Path 2: arXiv id
    if f.get("arxiv"):
        st, rec = search.arxiv_by_id(f["arxiv"])
        checks.append({"source": "arXiv", "kind": "id", "outcome": st})
        if st == "error":
            res["note"] = "arXiv did not answer. Try again later."
            return res
        if st == "not_found":
            res["status"] = "not_found"
            res["field_matches"] = {"arxiv": "no_match"}
            res["note"] = "This arXiv identifier does not exist."
            return res
        _grade_record(res, rec, f, True)
        if res["status"] == "could_not_check":
            res["status"] = "mismatch" if res["field_matches"].get("title") in ("no_match", "weak") else "partial"
        return res

    # Path 3: a web page reference (URL, little else)
    if f.get("urls") and len(_sig(f.get("title") or "")) < 3:
        from . import net

        page = net.fetch_page(f["urls"][0])
        checks.append({"source": "web", "kind": "url", "outcome": page.status})
        if page.status == "not_found":
            res["status"] = "not_found"
            res["field_matches"] = {"url": "no_match"}
            res["note"] = "The link answers with 'page not found'."
        elif page.status == "ok":
            d = page.data or {}
            rec = {"source": "web", "title": d.get("title", ""), "url": f["urls"][0], "publisher": d.get("sitename", ""),
                   "container": d.get("sitename", ""), "authors": [], "year": None}
            res["best_match"] = _public(rec)
            res["field_matches"] = {"url": "match"}
            res["status"] = "verified" if not f.get("title") else (
                "verified" if title_grade(f.get("title"), rec["title"], ref.raw)[0] == "match" else "partial")
            res["note"] = "The web page exists." if res["status"] == "verified" else "The page exists, but its title differs."
        else:
            res["note"] = "The web page did not answer."
        return res

    # Path 4: no identifier -> registry search
    records, any_error = _search_records(f, ref.raw, checks)
    best = _best(f, ref.raw, records)
    if best:
        _grade_record(res, best[1], f, False)
        if res["status"] != "could_not_check":
            return res
        res["best_match"] = None  # do not show an unrelated record as "the closest work"
        res["field_matches"] = {**best[2], "title": best[2]["title"]}
    if any_error:
        res["status"] = "could_not_check"
        res["note"] = "Some indexes did not answer, so GPTHero cannot say whether this work exists."
        return res
    if f.get("urls"):
        from . import net

        page = net.fetch_page(f["urls"][0])
        checks.append({"source": "web", "kind": "url", "outcome": page.status})
        if page.status == "ok":
            res["status"] = "partial"
            res["field_matches"]["url"] = "match"
            res["note"] = "No indexed work has this title, but the cited web page exists."
            return res
        if page.status == "error":
            res["status"] = "could_not_check"
            res["note"] = "No indexed work has this title, and the cited link did not answer."
            return res
    res["status"] = "not_found"
    res["note"] = "No work with this title was found in Crossref, OpenAlex or Open Library."
    return res


def summarize(results: list[dict]) -> dict:
    counts = {s: 0 for s in STATUS_ORDER}
    for r in results:
        counts[r["status"]] = counts.get(r["status"], 0) + 1
    return {"total": len(results), **counts, "retracted": sum(1 for r in results if r.get("retracted"))}


def year_now() -> int:
    return int(re.sub(r"\D", "", time.strftime("%Y")))
