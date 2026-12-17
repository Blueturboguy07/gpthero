"""SQLite store of the writing-studio feature: saved custom reviewers and writing replay logs.

The file is data/studio.sqlite next to this module (git ignores data/). One connection per call,
WAL mode, so the threaded FastAPI workers do not share a connection.
"""
from __future__ import annotations

import json
import secrets
import sqlite3
import time
from contextlib import contextmanager
from pathlib import Path

from litmus_engine import config as _config

HERE = Path(__file__).resolve().parent
DB_PATH = _config.data_path(HERE / "data" / "studio.sqlite", "writing-studio")

SCHEMA = """
CREATE TABLE IF NOT EXISTS reviewers (
  id TEXT PRIMARY KEY,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  body TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS replays (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  started_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  words INTEGER NOT NULL DEFAULT 0,
  events INTEGER NOT NULL DEFAULT 0,
  body TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS replays_updated ON replays(updated_at DESC);
"""


@contextmanager
def db():
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    con = sqlite3.connect(DB_PATH, timeout=10)
    try:
        con.execute("PRAGMA journal_mode=WAL")
        con.executescript(SCHEMA)
        yield con
        con.commit()
    finally:
        con.close()


def new_id(prefix: str = "") -> str:
    return prefix + secrets.token_urlsafe(8).replace("-", "x").replace("_", "y")


def now_ms() -> int:
    return int(time.time() * 1000)


# ------------------------------------------------------------------ reviewers


def save_reviewer(rev: dict) -> dict:
    rid = rev.get("id") if isinstance(rev.get("id"), str) and rev["id"].startswith("r-") else new_id("r-")
    t = now_ms()
    rev = {**rev, "id": rid, "custom": True, "category": "Custom"}
    with db() as con:
        row = con.execute("SELECT created_at FROM reviewers WHERE id=?", (rid,)).fetchone()
        created = row[0] if row else t
        rev["created_at"] = created
        con.execute(
            "INSERT OR REPLACE INTO reviewers(id, created_at, updated_at, body) VALUES (?,?,?,?)",
            (rid, created, t, json.dumps(rev, ensure_ascii=False)),
        )
    return rev


def get_reviewer(rid: str) -> dict | None:
    with db() as con:
        row = con.execute("SELECT body FROM reviewers WHERE id=?", (rid,)).fetchone()
    return json.loads(row[0]) if row else None


def list_reviewers() -> list[dict]:
    with db() as con:
        rows = con.execute("SELECT body FROM reviewers ORDER BY updated_at DESC LIMIT 200").fetchall()
    return [json.loads(r[0]) for r in rows]


def delete_reviewer(rid: str) -> bool:
    with db() as con:
        cur = con.execute("DELETE FROM reviewers WHERE id=?", (rid,))
    return cur.rowcount > 0


# ------------------------------------------------------------------ replays


def _words(text: str) -> int:
    return len(text.split())


def save_replay(body: dict, rid: str | None = None) -> dict:
    t = now_ms()
    rid = rid or new_id("w-")
    title = (body.get("title") or "Untitled Document")[:200]
    started = int(body.get("started_at") or t)
    rec = {
        "id": rid,
        "title": title,
        "started_at": started,
        "updated_at": t,
        "events": body.get("events") or [],
        "sessions": body.get("sessions") or [],
        "base_text": body.get("base_text") or "",
        "text": body.get("text") or "",
        "author": (body.get("author") or "")[:80] or None,
    }
    with db() as con:
        con.execute(
            "INSERT OR REPLACE INTO replays(id, title, started_at, updated_at, words, events, body) VALUES (?,?,?,?,?,?,?)",
            (rid, title, started, t, _words(rec["text"]), len(rec["events"]), json.dumps(rec, ensure_ascii=False)),
        )
    return {"id": rid, "title": title, "started_at": started, "updated_at": t, "words": _words(rec["text"]), "events": len(rec["events"])}


def get_replay(rid: str) -> dict | None:
    with db() as con:
        row = con.execute("SELECT body, updated_at FROM replays WHERE id=?", (rid,)).fetchone()
    if not row:
        return None
    rec = json.loads(row[0])
    rec["updated_at"] = row[1]
    return rec


def replay_exists(rid: str) -> bool:
    with db() as con:
        return con.execute("SELECT 1 FROM replays WHERE id=?", (rid,)).fetchone() is not None


def list_replays(limit: int = 100) -> list[dict]:
    with db() as con:
        rows = con.execute(
            "SELECT id, title, started_at, updated_at, words, events FROM replays ORDER BY updated_at DESC LIMIT ?", (limit,)
        ).fetchall()
    return [dict(zip(("id", "title", "started_at", "updated_at", "words", "events"), r)) for r in rows]


def delete_replay(rid: str) -> bool:
    with db() as con:
        cur = con.execute("DELETE FROM replays WHERE id=?", (rid,))
    return cur.rowcount > 0


def info() -> dict:
    with db() as con:
        nr = con.execute("SELECT COUNT(*) FROM reviewers").fetchone()[0]
        np = con.execute("SELECT COUNT(*) FROM replays").fetchone()[0]
    return {"path": str(DB_PATH.relative_to(HERE)), "reviewers": nr, "replays": np}
