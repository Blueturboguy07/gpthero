"""Keyless search and lookup clients: web search (ddgs), Wikipedia, arXiv, Crossref, OpenAlex, DataCite, doi.org.

Each function returns (status, payload) with status "ok", "not_found" or "error". A network failure is "error".
Records use one shape: {source, title, authors: [family names], year, doi, url, container, publisher,
abstract, retracted, type, arxiv}.
"""
from __future__ import annotations

import os
import re
import threading
import time
import xml.etree.ElementTree as ET
from urllib.parse import quote

from . import net
from .textnorm import content_tokens

WIKI_API = "https://en.wikipedia.org/w/api.php"
ARXIV_API = "https://export.arxiv.org/api/query"
CROSSREF = "https://api.crossref.org"
OPENALEX = "https://api.openalex.org"

# ddgs 9.16.1: the "bing" backend returned relative /go/v1/ tracking links that do not resolve, and later the
# library reported it as disabled. "yahoo" gives direct links, so it goes first; "duckduckgo" is the fallback,
# used only when yahoo fails (an empty answer to an exact-phrase query is a valid answer).
WEB_BACKENDS = [b.strip() for b in os.environ.get("LITMUS_WEB_BACKENDS", "yahoo,duckduckgo").split(",") if b.strip()]
_search_lock = threading.Lock()


# ---------------------------------------------------------------------------- web search

def web_search(query: str, max_results: int = 5) -> tuple[str, list[dict]]:
    """Keyless web search through ddgs. Returns [{url, title, snippet, engine}]."""
    cached = net.cache_get("web", query, max_results, ttl=net.SEARCH_TTL)
    if cached is not None:
        return "ok", cached
    from ddgs import DDGS

    errors = []
    for backend in WEB_BACKENDS:
        with _search_lock:  # one search at a time, polite pace
            net.wait_turn("search")
            try:
                rows = DDGS(timeout=10).text(query, backend=backend, max_results=max_results) or []
            except Exception as e:  # ddgs raises its own exceptions on "no results" and on blocks
                msg = str(e).lower()
                if "no results" in msg:
                    rows = []
                else:
                    errors.append(f"{backend}: {type(e).__name__}")
                    continue
        out = []
        for r in rows:
            href = r.get("href") or r.get("url") or ""
            if not href.startswith("http"):
                continue
            out.append({"url": href, "title": r.get("title", ""), "snippet": r.get("body", ""), "engine": backend})
        net.cache_put("web", out, query, max_results)
        return "ok", out
    if errors and len(errors) == len(WEB_BACKENDS):
        return "error", []
    net.cache_put("web", [], query, max_results)
    return "ok", []


# ---------------------------------------------------------------------------- Wikipedia

def wiki_search(query: str, limit: int = 3, phrase: bool = False) -> tuple[str, list[dict]]:
    q = f'"{query}"' if phrase else query
    f = net.get_json(WIKI_API, {"action": "query", "list": "search", "srsearch": q, "srlimit": limit,
                                "format": "json", "srprop": "snippet"})
    if not f.ok:
        return f.status, []
    hits = (f.data or {}).get("query", {}).get("search", [])
    out = []
    for h in hits:
        title = h.get("title", "")
        snippet = re.sub(r"<[^>]+>", "", h.get("snippet", ""))
        out.append({"title": title, "snippet": snippet, "pageid": h.get("pageid"),
                    "url": "https://en.wikipedia.org/wiki/" + quote(title.replace(" ", "_"))})
    return "ok", out


def wiki_extract(title: str) -> tuple[str, dict | None]:
    """Plain text of a Wikipedia article (whole article, sections as plain text)."""
    f = net.get_json(WIKI_API, {"action": "query", "prop": "extracts|info", "explaintext": 1, "titles": title,
                                "format": "json", "redirects": 1, "inprop": "url", "exsectionformat": "plain"})
    if not f.ok:
        return f.status, None
    pages = (f.data or {}).get("query", {}).get("pages", {})
    for _, p in pages.items():
        if "missing" in p:
            return "not_found", None
        return "ok", {"title": p.get("title", title), "text": p.get("extract", ""),
                      "url": p.get("fullurl") or "https://en.wikipedia.org/wiki/" + quote(title.replace(" ", "_")),
                      "touched": p.get("touched", "")}
    return "not_found", None


# ---------------------------------------------------------------------------- arXiv

_ATOM = {"a": "http://www.w3.org/2005/Atom", "arxiv": "http://arxiv.org/schemas/atom"}


def _arxiv_entries(xml_text: str) -> list[dict]:
    try:
        root = ET.fromstring(xml_text)
    except ET.ParseError:
        return []
    out = []
    for e in root.findall("a:entry", _ATOM):
        eid = (e.findtext("a:id", "", _ATOM) or "").strip()
        title = re.sub(r"\s+", " ", e.findtext("a:title", "", _ATOM) or "").strip()
        if not eid or "api/errors" in eid or title.lower() == "error":
            continue
        authors = []
        for a in e.findall("a:author", _ATOM):
            name = (a.findtext("a:name", "", _ATOM) or "").strip()
            if name:
                authors.append(name)
        published = e.findtext("a:published", "", _ATOM) or ""
        doi = e.findtext("arxiv:doi", "", _ATOM) or ""
        aid = re.sub(r"^https?://arxiv\.org/abs/", "", eid)
        out.append({
            "source": "arXiv", "title": title, "authors": [n.split()[-1] for n in authors], "author_names": authors,
            "year": int(published[:4]) if published[:4].isdigit() else None,
            "doi": doi or None, "url": eid.replace("http://", "https://"), "container": "arXiv",
            "publisher": "arXiv", "abstract": re.sub(r"\s+", " ", e.findtext("a:summary", "", _ATOM) or "").strip(),
            "arxiv": re.sub(r"v\d+$", "", aid), "type": "article", "retracted": False,
        })
    return out


def arxiv_by_id(aid: str) -> tuple[str, dict | None]:
    f = net.get_text(ARXIV_API, {"id_list": aid, "max_results": 1}, accept="application/atom+xml")
    if not f.ok:
        return f.status, None
    entries = _arxiv_entries(f.text)
    if not entries:
        return "not_found", None
    return "ok", entries[0]


def arxiv_search(query: str, limit: int = 3, phrase: bool = False) -> tuple[str, list[dict]]:
    if phrase:
        q = f'all:"{query}"'
    else:
        toks = content_tokens(query)[:8]
        if not toks:
            return "ok", []
        q = " AND ".join(f"all:{t}" for t in toks[:6])
    f = net.get_text(ARXIV_API, {"search_query": q, "max_results": limit}, accept="application/atom+xml")
    if not f.ok:
        return f.status, []
    return "ok", _arxiv_entries(f.text)


# ---------------------------------------------------------------------------- Crossref

def _crossref_record(m: dict) -> dict:
    title = m.get("title") or [""]
    title = title[0] if isinstance(title, list) and title else (title or "")
    sub = m.get("subtitle") or []
    if isinstance(sub, list) and sub and sub[0] and sub[0].lower() not in title.lower():
        title = f"{title}: {sub[0]}"
    issued = (m.get("issued") or m.get("published") or m.get("created") or {}).get("date-parts") or [[None]]
    year = issued[0][0] if issued and issued[0] else None
    cont = m.get("container-title") or [""]
    cont = cont[0] if isinstance(cont, list) and cont else (cont or "")
    authors = [a.get("family") or a.get("name") or "" for a in (m.get("author") or [])]
    retracted = False
    for upd in m.get("update-to") or []:
        if "retract" in (upd.get("type") or "").lower():
            retracted = True
    abstract = re.sub(r"<[^>]+>", " ", m.get("abstract") or "")
    return {
        "source": "Crossref", "title": re.sub(r"<[^>]+>", "", title).strip(), "authors": [a for a in authors if a],
        "author_given": [a.get("given", "") for a in (m.get("author") or [])],
        "year": year, "doi": m.get("DOI"), "url": f"https://doi.org/{m['DOI']}" if m.get("DOI") else m.get("URL"),
        "container": cont, "publisher": m.get("publisher", ""), "abstract": re.sub(r"\s+", " ", abstract).strip(),
        "type": m.get("type", ""), "volume": m.get("volume"), "issue": m.get("issue"), "page": m.get("page"),
        "retracted": retracted,
    }


def crossref_by_doi(doi: str) -> tuple[str, dict | None]:
    f = net.get_json(f"{CROSSREF}/works/{quote(doi, safe='/')}")
    if not f.ok:
        return f.status, None
    return "ok", _crossref_record((f.data or {}).get("message") or {})


def crossref_search(ref_text: str, rows: int = 5) -> tuple[str, list[dict]]:
    f = net.get_json(f"{CROSSREF}/works", {"query.bibliographic": ref_text[:400], "rows": rows,
                                           "select": "DOI,title,subtitle,author,issued,container-title,publisher,type,URL,abstract,update-to"})
    if not f.ok:
        return f.status, []
    items = (f.data or {}).get("message", {}).get("items", [])
    return "ok", [_crossref_record(i) for i in items]


def crossref_query(query: str, rows: int = 5) -> tuple[str, list[dict]]:
    f = net.get_json(f"{CROSSREF}/works", {"query": query[:300], "rows": rows,
                                           "select": "DOI,title,subtitle,author,issued,container-title,publisher,type,URL,abstract,update-to"})
    if not f.ok:
        return f.status, []
    items = (f.data or {}).get("message", {}).get("items", [])
    return "ok", [_crossref_record(i) for i in items]


# ---------------------------------------------------------------------------- DataCite and doi.org

def datacite_by_doi(doi: str) -> tuple[str, dict | None]:
    f = net.get_json(f"https://api.datacite.org/dois/{quote(doi, safe='/')}")
    if not f.ok:
        return f.status, None
    a = ((f.data or {}).get("data") or {}).get("attributes") or {}
    titles = a.get("titles") or [{}]
    return "ok", {
        "source": "DataCite", "title": (titles[0] or {}).get("title", ""),
        "authors": [c.get("familyName") or c.get("name", "") for c in a.get("creators") or []],
        "year": a.get("publicationYear"), "doi": a.get("doi"),
        "url": f"https://doi.org/{a['doi']}" if a.get("doi") else None,
        "container": a.get("publisher", ""), "publisher": a.get("publisher", ""),
        "abstract": " ".join(d.get("description", "") for d in (a.get("descriptions") or [])[:1]),
        "type": ((a.get("types") or {}).get("resourceTypeGeneral") or "").lower(), "retracted": False,
    }


def doi_handle_exists(doi: str) -> str:
    """'ok' when the DOI is registered at any agency, 'not_found' when not, 'error' on failure."""
    f = net.get_json(f"https://doi.org/api/handles/{quote(doi, safe='/')}", {"type": "URL"})
    if f.status != "ok":
        return f.status
    return "ok" if (f.data or {}).get("responseCode") == 1 else "not_found"


# ---------------------------------------------------------------------------- OpenAlex

def _abstract_from_index(inv: dict | None) -> str:
    if not inv:
        return ""
    pos = []
    for word, places in inv.items():
        for p in places:
            pos.append((p, word))
    pos.sort()
    return " ".join(w for _, w in pos)


def _openalex_record(w: dict) -> dict:
    doi = (w.get("doi") or "").replace("https://doi.org/", "") or None
    loc = (w.get("primary_location") or {}).get("source") or {}
    return {
        "source": "OpenAlex", "title": w.get("title") or w.get("display_name") or "",
        "authors": [((a.get("author") or {}).get("display_name") or "").split(" ")[-1]
                    for a in w.get("authorships") or [] if (a.get("author") or {}).get("display_name")],
        "author_names": [(a.get("author") or {}).get("display_name") for a in w.get("authorships") or []
                         if (a.get("author") or {}).get("display_name")],
        "year": w.get("publication_year"), "doi": doi,
        "url": w.get("doi") or (w.get("primary_location") or {}).get("landing_page_url") or w.get("id"),
        "container": loc.get("display_name", ""), "publisher": loc.get("host_organization_name") or "",
        "abstract": _abstract_from_index(w.get("abstract_inverted_index")),
        "retracted": bool(w.get("is_retracted")), "type": w.get("type", ""), "cited_by": w.get("cited_by_count"),
        "openalex": w.get("id"),
    }


_OA_SELECT = ("id,doi,title,display_name,publication_year,authorships,primary_location,"
              "abstract_inverted_index,is_retracted,type,cited_by_count")


def openalex_by_doi(doi: str) -> tuple[str, dict | None]:
    f = net.get_json(f"{OPENALEX}/works/doi:{quote(doi, safe='/')}", {"select": _OA_SELECT})
    if not f.ok:
        return f.status, None
    return "ok", _openalex_record(f.data or {})


def openalex_search(query: str, limit: int = 5) -> tuple[str, list[dict]]:
    """Keyless OpenAlex search. Uses the daily budget; when it is used up, returns ("error", []) and a
    'budget' note, so callers report 'could not check' rather than 'not found'."""
    toks = content_tokens(query)[:20]
    if not toks:
        return "ok", []
    params = {"search": " ".join(toks), "per-page": limit, "select": _OA_SELECT}
    cached = net.cache_get("json", f"{OPENALEX}/works", params, ttl=net.JSON_TTL)
    if cached is None and not net.budget_take("openalex_search"):
        return "error", []
    f = net.get_json(f"{OPENALEX}/works", params)
    if not f.ok:
        return f.status, []
    return "ok", [_openalex_record(w) for w in (f.data or {}).get("results", [])]


def now_year() -> int:
    return time.gmtime().tm_year
