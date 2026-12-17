"""HTTP access for source-check: one client, polite per-host rate limits, a SQLite cache and a daily budget.

Rules
- Every call returns a `Fetch` with `status` "ok", "not_found" (a definitive negative answer, HTTP 404/410)
  or "error" (network failure, timeout, 429, 5xx). Callers must never turn "error" into "not found".
- Responses are cached in data/source-check/cache.sqlite (repo root, git-ignored). JSON answers: 7 days.
- Hosts have a minimum gap between calls (search engines 1.5 s, arXiv 3 s, others 0.1-0.3 s).
- No personal data is sent: a generic User-Agent, no e-mail, no API keys.
"""
from __future__ import annotations

import hashlib
import json
import os
import sqlite3
import threading
import time
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

import httpx

REPO = Path(__file__).resolve().parents[3]
from litmus_engine import config as _config  # noqa: E402

DATA_DIR = Path(os.environ.get("LITMUS_SOURCE_CHECK_DATA") or _config.data_path(REPO / "data" / "source-check" / "cache.sqlite", "source-check").parent)
DB_PATH = DATA_DIR / "cache.sqlite"

USER_AGENT = "GPTHero/0.1 (self-hosted open-source source checker)"
BROWSER_UA = (
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) "
    "Chrome/131.0 Safari/537.36"
)
TIMEOUT = float(os.environ.get("LITMUS_SOURCE_CHECK_TIMEOUT", "12"))
JSON_TTL = 7 * 86400
PAGE_TTL = 7 * 86400
SEARCH_TTL = 2 * 86400

# minimum seconds between two calls to the same host
HOST_GAP = {
    "export.arxiv.org": 3.0,
    "api.openalex.org": 0.25,
    "api.crossref.org": 0.15,
    "en.wikipedia.org": 1.0,  # anonymous API clients get 429 when they go faster
    "api.datacite.org": 0.2,
    "doi.org": 0.2,
    "search": 1.5,  # keyless web search (ddgs): polite pace
}
DEFAULT_GAP = 0.3

# keyless daily budgets (OpenAlex search: about 100 per day per IP without a key)
BUDGETS = {"openalex_search": int(os.environ.get("LITMUS_OPENALEX_SEARCH_BUDGET", "80"))}

_lock = threading.Lock()
_host_locks: dict[str, threading.Lock] = {}
_host_last: dict[str, float] = {}
_db_lock = threading.Lock()
_client: httpx.Client | None = None


@dataclass
class Fetch:
    status: str  # "ok" | "not_found" | "error"
    code: int = 0
    data: Any = None
    text: str = ""
    url: str = ""
    error: str = ""
    cached: bool = False
    meta: dict = field(default_factory=dict)

    @property
    def ok(self) -> bool:
        return self.status == "ok"


def client() -> httpx.Client:
    global _client
    with _lock:
        if _client is None:
            _client = httpx.Client(
                timeout=httpx.Timeout(TIMEOUT, connect=6.0),
                follow_redirects=True,
                headers={"User-Agent": USER_AGENT, "Accept": "application/json"},
                limits=httpx.Limits(max_connections=16, max_keepalive_connections=8),
            )
        return _client


def wait_turn(host: str) -> None:
    """Block until `host` may be called again (per-host minimum gap)."""
    gap = HOST_GAP.get(host, DEFAULT_GAP)
    with _lock:
        lk = _host_locks.setdefault(host, threading.Lock())
    with lk:
        last = _host_last.get(host, 0.0)
        now = time.monotonic()
        if now - last < gap:
            time.sleep(gap - (now - last))
        _host_last[host] = time.monotonic()


# ---------------------------------------------------------------------------- cache

def _db() -> sqlite3.Connection:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    con = sqlite3.connect(DB_PATH, timeout=10, check_same_thread=False)
    con.execute("PRAGMA journal_mode=WAL")
    con.execute(
        "CREATE TABLE IF NOT EXISTS cache (k TEXT PRIMARY KEY, v TEXT NOT NULL, at REAL NOT NULL)"
    )
    con.execute(
        "CREATE TABLE IF NOT EXISTS budget (day TEXT, name TEXT, n INTEGER, PRIMARY KEY (day, name))"
    )
    return con


def _key(*parts: Any) -> str:
    return hashlib.sha256(json.dumps(parts, sort_keys=True, default=str).encode()).hexdigest()


def cache_get(kind: str, *parts: Any, ttl: float = JSON_TTL) -> Any:
    k = kind + ":" + _key(*parts)
    try:
        with _db_lock:
            con = _db()
            try:
                row = con.execute("SELECT v, at FROM cache WHERE k = ?", (k,)).fetchone()
            finally:
                con.close()
    except sqlite3.Error:
        return None
    if not row or time.time() - row[1] > ttl:
        return None
    try:
        return json.loads(row[0])
    except ValueError:
        return None


def cache_put(kind: str, value: Any, *parts: Any) -> None:
    k = kind + ":" + _key(*parts)
    try:
        with _db_lock:
            con = _db()
            try:
                con.execute(
                    "INSERT OR REPLACE INTO cache (k, v, at) VALUES (?, ?, ?)",
                    (k, json.dumps(value, default=str), time.time()),
                )
                con.commit()
            finally:
                con.close()
    except sqlite3.Error:
        pass  # a full disk must not break a check; the call simply is not cached


def budget_take(name: str) -> bool:
    """Count one use of a daily keyless budget. False when today's budget is used up."""
    limit = BUDGETS.get(name)
    if limit is None:
        return True
    day = time.strftime("%Y-%m-%d", time.gmtime())
    try:
        with _db_lock:
            con = _db()
            try:
                row = con.execute("SELECT n FROM budget WHERE day = ? AND name = ?", (day, name)).fetchone()
                n = row[0] if row else 0
                if n >= limit:
                    return False
                con.execute(
                    "INSERT OR REPLACE INTO budget (day, name, n) VALUES (?, ?, ?)", (day, name, n + 1)
                )
                con.commit()
                return True
            finally:
                con.close()
    except sqlite3.Error:
        return True


def budget_left(name: str) -> int | None:
    limit = BUDGETS.get(name)
    if limit is None:
        return None
    day = time.strftime("%Y-%m-%d", time.gmtime())
    try:
        with _db_lock:
            con = _db()
            try:
                row = con.execute("SELECT n FROM budget WHERE day = ? AND name = ?", (day, name)).fetchone()
            finally:
                con.close()
        return max(0, limit - (row[0] if row else 0))
    except sqlite3.Error:
        return limit


# ---------------------------------------------------------------------------- requests

def get_json(url: str, params: dict | None = None, *, ttl: float = JSON_TTL, retries: int = 2,
             headers: dict | None = None) -> Fetch:
    """GET a JSON document. 404/410 -> not_found; network failure, 429, 5xx -> error (after one retry)."""
    cached = cache_get("json", url, params, ttl=ttl)
    if cached is not None:
        return Fetch(cached["status"], cached.get("code", 200), cached.get("data"), url=url, cached=True)
    host = urlparse(url).hostname or ""
    last_err = ""
    for attempt in range(retries + 1):
        wait_turn(host)
        try:
            r = client().get(url, params=params, headers=headers)
        except httpx.HTTPError as e:
            last_err = f"{type(e).__name__}: {e}"[:200]
            time.sleep(0.8)
            continue
        if r.status_code in (404, 410):
            cache_put("json", {"status": "not_found", "code": r.status_code}, url, params)
            return Fetch("not_found", r.status_code, url=url)
        if r.status_code == 200:
            try:
                data = r.json()
            except ValueError:
                return Fetch("error", r.status_code, url=url, error="answer was not JSON")
            cache_put("json", {"status": "ok", "code": 200, "data": data}, url, params)
            return Fetch("ok", 200, data, url=url)
        last_err = f"HTTP {r.status_code}"
        if r.status_code == 429 or r.status_code >= 500:
            time.sleep(_retry_after(r))
            continue
        return Fetch("error", r.status_code, url=url, error=last_err)
    return Fetch("error", 0, url=url, error=last_err or "unreachable")


def _retry_after(r: httpx.Response) -> float:
    try:
        return max(1.2, min(6.0, float(r.headers.get("retry-after", "2"))))
    except ValueError:
        return 2.0


def get_text(url: str, params: dict | None = None, *, ttl: float = JSON_TTL, retries: int = 1,
             accept: str = "*/*") -> Fetch:
    """GET a text document (XML feeds). Same status rules as get_json."""
    cached = cache_get("text", url, params, ttl=ttl)
    if cached is not None:
        return Fetch(cached["status"], cached.get("code", 200), text=cached.get("text", ""), url=url, cached=True)
    host = urlparse(url).hostname or ""
    last_err = ""
    for attempt in range(retries + 1):
        wait_turn(host)
        try:
            r = client().get(url, params=params, headers={"Accept": accept})
        except httpx.HTTPError as e:
            last_err = f"{type(e).__name__}: {e}"[:200]
            time.sleep(0.8)
            continue
        if r.status_code in (404, 410):
            cache_put("text", {"status": "not_found", "code": r.status_code}, url, params)
            return Fetch("not_found", r.status_code, url=url)
        if r.status_code == 200:
            cache_put("text", {"status": "ok", "code": 200, "text": r.text}, url, params)
            return Fetch("ok", 200, text=r.text, url=url)
        last_err = f"HTTP {r.status_code}"
        if r.status_code == 429 or r.status_code >= 500:
            time.sleep(_retry_after(r))
            continue
        return Fetch("error", r.status_code, url=url, error=last_err)
    return Fetch("error", 0, url=url, error=last_err or "unreachable")


def fetch_page(url: str) -> Fetch:
    """Download a web page and extract its main text with trafilatura (cached).

    data = {"title", "text", "sitename", "author", "date", "url"}.
    """
    cached = cache_get("page", url, ttl=PAGE_TTL)
    if cached is not None:
        return Fetch(cached["status"], cached.get("code", 200), cached.get("data"), url=url, cached=True)
    host = urlparse(url).hostname or ""
    wait_turn(host)
    try:
        r = client().get(url, headers={"User-Agent": BROWSER_UA, "Accept": "text/html,application/xhtml+xml,*/*;q=0.8"})
    except httpx.HTTPError as e:
        return Fetch("error", 0, url=url, error=f"{type(e).__name__}"[:200])
    if r.status_code in (404, 410):
        cache_put("page", {"status": "not_found", "code": r.status_code}, url)
        return Fetch("not_found", r.status_code, url=url)
    if r.status_code != 200:
        return Fetch("error", r.status_code, url=url, error=f"HTTP {r.status_code}")
    ctype = r.headers.get("content-type", "")
    if "html" not in ctype and "xml" not in ctype and "text/plain" not in ctype:
        return Fetch("error", r.status_code, url=url, error=f"unsupported content type {ctype[:40]}")
    html = r.text[:3_000_000]
    data = extract_html(html, str(r.url))
    if not data or not data.get("text"):
        return Fetch("error", 200, url=url, error="no main text found")
    cache_put("page", {"status": "ok", "code": 200, "data": data}, url)
    return Fetch("ok", 200, data, url=url)


def extract_html(html: str, url: str) -> dict | None:
    import trafilatura

    try:
        doc = trafilatura.bare_extraction(
            html, url=url, with_metadata=True, include_comments=False, include_tables=False,
            favor_recall=True,
        )
    except Exception:
        return None
    if doc is None:
        return None
    d = doc.as_dict() if hasattr(doc, "as_dict") else dict(doc)
    text = d.get("text") or ""
    return {
        "title": (d.get("title") or "").strip(),
        "text": text[:400_000],
        "sitename": (d.get("sitename") or d.get("hostname") or "").strip(),
        "author": (d.get("author") or "").strip(),
        "date": (d.get("date") or "").strip(),
        "url": url,
    }
