"""AI Vision sampler: a slow, opt-in background job.

It reads English posts from two keyless public sources, scores a few per minute with the GPTHero detector,
and keeps daily aggregates in SQLite (data/site-interactive/ai-vision.sqlite, git-ignored).

  Bluesky Jetstream  wss://jetstream2.us-east.bsky.network/subscribe?wantedCollections=app.bsky.feed.post
  Hacker News        https://hacker-news.firebaseio.com/v0/

Privacy: the database keeps NO author names or ids. A high-confidence AI post is stored as an excerpt + a link.
(A Bluesky link holds the account's opaque DID because the site needs it to build the post URL; the page never
shows it as a name.)

Run it (a) inside the engine: LITMUS_AI_VISION=1 engine/run.sh, or (b) alone:
  cd engine && ../../ai-detector-eval/.venv/bin/python features/site-interactive/sampler.py [--minutes N]
Export the static snapshot for the web page: sampler.py --snapshot web/lib/site-interactive/ai-vision-snapshot.json
"""
import asyncio
import html
import json
import logging
import random
import re
import sqlite3
import sys
import threading
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path

log = logging.getLogger("litmus.ai_vision")
ROOT = Path(__file__).resolve().parents[3]
from litmus_engine import config as _config  # noqa: E402

DB_PATH = _config.data_path(ROOT / "data" / "site-interactive" / "ai-vision.sqlite", "site-interactive")
JETSTREAM = "wss://jetstream2.us-east.bsky.network/subscribe?wantedCollections=app.bsky.feed.post"
HN = "https://hacker-news.firebaseio.com/v0"
MIN_CHARS = 250          # engine minimum. Bluesky caps posts at 300 characters, so >=300 would almost never match.
MIN_WORDS = 40
SECONDS_BETWEEN_SCORES = 15   # per source: at most 4 scored posts per minute and source
HIGH_P = 0.9
SOURCES = ("bluesky", "hackernews")

_lock = threading.Lock()


def db():
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    con = sqlite3.connect(DB_PATH, timeout=10)
    con.execute("CREATE TABLE IF NOT EXISTS daily (day TEXT, source TEXT, scanned INTEGER DEFAULT 0, ai INTEGER DEFAULT 0, PRIMARY KEY(day, source))")
    con.execute("""CREATE TABLE IF NOT EXISTS top_posts (
        id INTEGER PRIMARY KEY AUTOINCREMENT, source TEXT, day TEXT, ts REAL, p_ai REAL, chars INTEGER,
        excerpt TEXT, url TEXT UNIQUE)""")
    con.execute("CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT)")
    return con


def today():
    return datetime.now(timezone.utc).strftime("%Y-%m-%d")


def record(source, is_ai, p_ai, text, url):
    with _lock:
        con = db()
        try:
            day = today()
            con.execute("INSERT OR IGNORE INTO daily(day, source) VALUES (?, ?)", (day, source))
            con.execute("UPDATE daily SET scanned = scanned + 1, ai = ai + ? WHERE day = ? AND source = ?", (1 if is_ai else 0, day, source))
            if is_ai and p_ai >= HIGH_P:
                ex = re.sub(r"\s+", " ", text).strip()
                ex = ex[:280] + ("..." if len(ex) > 280 else "")
                con.execute("INSERT OR IGNORE INTO top_posts(source, day, ts, p_ai, chars, excerpt, url) VALUES (?,?,?,?,?,?,?)",
                            (source, day, time.time(), p_ai, len(text), ex, url))
            con.execute("INSERT OR REPLACE INTO meta VALUES ('last_scan', ?)", (str(time.time()),))
            con.commit()
        finally:
            con.close()


def score(text):
    from litmus_engine.detect import detect
    d = detect(text)["document"]
    p = d["class_probabilities"]["ai"]
    return d["class"] == "ai", p


def clean_html(s):
    s = re.sub(r"<p>", "\n", s or "")
    s = re.sub(r"<[^>]+>", "", s)
    return html.unescape(s).strip()


def ok_text(t):
    return len(t) >= MIN_CHARS and len(t.split()) >= MIN_WORDS


async def run_bluesky(stop):
    import websockets
    last = 0.0
    delay = 2
    while not stop.is_set():
        try:
            async with websockets.connect(JETSTREAM, max_size=2**20, open_timeout=15) as ws:
                delay = 2
                async for raw in ws:
                    if stop.is_set():
                        return
                    if time.time() - last < SECONDS_BETWEEN_SCORES:
                        continue
                    try:
                        d = json.loads(raw)
                        c = d.get("commit") or {}
                        if c.get("operation") != "create" or c.get("collection") != "app.bsky.feed.post":
                            continue
                        r = c.get("record") or {}
                        text = r.get("text") or ""
                        if "en" not in (r.get("langs") or []) or r.get("reply") or not ok_text(text):
                            continue
                        url = f"https://bsky.app/profile/{d['did']}/post/{c['rkey']}"
                    except Exception:
                        continue
                    last = time.time()
                    try:
                        is_ai, p = await asyncio.to_thread(score, text)
                        record("bluesky", is_ai, p, text, url)
                    except Exception as e:
                        log.warning("bluesky score failed: %s", e)
        except Exception as e:
            log.warning("jetstream: %s (retry in %ss)", e, delay)
            await asyncio.sleep(delay)
            delay = min(delay * 2, 120)


async def run_hn(stop):
    import httpx
    delay = 2
    async with httpx.AsyncClient(timeout=15) as cl:
        while not stop.is_set():
            try:
                mx = int((await cl.get(f"{HN}/maxitem.json")).text)
                found = None
                for _ in range(12):
                    i = mx - random.randint(0, 3000)
                    it = (await cl.get(f"{HN}/item/{i}.json")).json() or {}
                    if it.get("deleted") or it.get("dead") or it.get("type") not in ("comment", "story"):
                        continue
                    t = clean_html(it.get("text"))
                    if ok_text(t):
                        found = (t, f"https://news.ycombinator.com/item?id={i}")
                        break
                if found:
                    is_ai, p = await asyncio.to_thread(score, found[0])
                    record("hackernews", is_ai, p, found[0], found[1])
                delay = 2
                await asyncio.sleep(SECONDS_BETWEEN_SCORES)
            except Exception as e:
                log.warning("hn: %s (retry in %ss)", e, delay)
                await asyncio.sleep(delay)
                delay = min(delay * 2, 120)


async def run(stop, only=None):
    tasks = []
    if only in (None, "bluesky"):
        tasks.append(asyncio.create_task(run_bluesky(stop)))
    if only in (None, "hackernews"):
        tasks.append(asyncio.create_task(run_hn(stop)))
    await asyncio.gather(*tasks)


_thread = None
_stop = threading.Event()


def start_background():
    """Start the sampler in a daemon thread (called by router.py when LITMUS_AI_VISION=1)."""
    global _thread
    if _thread and _thread.is_alive():
        return
    _stop.clear()
    _thread = threading.Thread(target=lambda: asyncio.run(run(_stop)), name="ai-vision-sampler", daemon=True)
    _thread.start()
    log.info("AI Vision sampler started")


def running():
    return bool(_thread and _thread.is_alive())


def _agg(rows):
    sc = sum(r[0] for r in rows)
    ai = sum(r[1] for r in rows)
    return {"scanned": sc, "ai": ai, "rate": round(ai / sc, 4) if sc else None}


def summary(top_n=12):
    """Aggregates for the page. Reads only; safe while the sampler writes."""
    with _lock:
        con = db()
        try:
            t = datetime.now(timezone.utc).date()
            def since(n):
                return (t - timedelta(days=n)).isoformat() if n else "0000-00-00"
            out = {"generated": datetime.now(timezone.utc).isoformat(timespec="seconds"), "sources": {}, "windows": {}, "top": {}}
            for s in SOURCES:
                out["sources"][s] = _agg(con.execute("SELECT scanned, ai FROM daily WHERE source=?", (s,)).fetchall())
                out["sources"][s]["today"] = _agg(con.execute("SELECT scanned, ai FROM daily WHERE source=? AND day=?", (s, t.isoformat())).fetchall())
            out["total"] = _agg(con.execute("SELECT scanned, ai FROM daily").fetchall())
            out["today"] = _agg(con.execute("SELECT scanned, ai FROM daily WHERE day=?", (t.isoformat(),)).fetchall())
            for name, n in (("week", 7), ("month", 30), ("all", 0)):
                out["windows"][name] = _agg(con.execute("SELECT scanned, ai FROM daily WHERE day>=?", (since(n),)).fetchall())
                out["top"][name] = [
                    {"source": r[0], "day": r[1], "p_ai": round(r[2], 3), "excerpt": r[3], "url": r[4]}
                    for r in con.execute("SELECT source, day, p_ai, excerpt, url FROM top_posts WHERE day>=? ORDER BY p_ai DESC, ts DESC LIMIT ?", (since(n), top_n))]
            days = con.execute("SELECT DISTINCT day FROM daily ORDER BY day DESC LIMIT 30").fetchall()
            series = []
            for (day,) in reversed(days):
                row = {"day": day}
                for s in SOURCES:
                    a = _agg(con.execute("SELECT scanned, ai FROM daily WHERE day=? AND source=?", (day, s)).fetchall())
                    row[s] = a["rate"]
                    row[s + "_n"] = a["scanned"]
                series.append(row)
            out["series"] = series
            m = con.execute("SELECT v FROM meta WHERE k='last_scan'").fetchone()
            out["last_scan"] = float(m[0]) if m else None
            return out
        finally:
            con.close()


if __name__ == "__main__":
    import argparse
    sys.path.insert(0, str(ROOT / "engine"))
    ap = argparse.ArgumentParser()
    ap.add_argument("--minutes", type=float, default=0, help="stop after N minutes (0 = run until Ctrl-C)")
    ap.add_argument("--snapshot", help="write the summary JSON to this path and exit")
    ap.add_argument("--interval", type=float, help="override seconds between scored posts (collection runs only)")
    a = ap.parse_args()
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(message)s")
    if a.snapshot:
        s = summary(top_n=12)
        Path(a.snapshot).write_text(json.dumps(s, indent=1))
        print("wrote", a.snapshot, s["total"])
        sys.exit(0)
    if a.interval:
        SECONDS_BETWEEN_SCORES = a.interval
    stop = threading.Event()
    if a.minutes:
        threading.Timer(a.minutes * 60, stop.set).start()
    asyncio.run(run(stop))
    print(summary()["total"])
