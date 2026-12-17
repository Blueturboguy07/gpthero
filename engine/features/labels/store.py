"""SQLite store of the labels feature: scans, before-verdict answers, ratings, consent and kept texts.

The file is data/labels.sqlite next to this module (git ignores data/). Same pattern as
features/writing-studio/ws_store.py: one connection per call, WAL mode. Schema: the design notes
section 5.2. Changes to that schema: `ratings` also has user_key, surface, verdict, confidence and score_cal
(section 4.8 lists them; a dashboard rating has no `scans` row), so foreign keys are documentation only.

Privacy rules that this module enforces:
- user_key = SHA-256(salt + install id). The salt is a random file (data/salt), made on first use.
- `samples.text` is written only when the user has an open 'train' consent with adult_confirmed = 1, the
  answer is 'self', 'ai' or 'mixed', it was given before the verdict (verdict_visible = 0) and the text hash
  has no tombstone. A rating never writes a sample.
- Switching consent off clears every kept text of the user and writes tombstones ('consent_withdrawn').
- delete_all() removes every row of the user and writes tombstones ('user_request').
- secure_delete is on and deletes end with a WAL checkpoint, so deleted text does not stay in the file.
"""
from __future__ import annotations

import hashlib
import json
import os
import re
import secrets
import sqlite3
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from pathlib import Path

from . import textkey

from litmus_engine import config as _config

HERE = Path(__file__).resolve().parent
DB_PATH = _config.data_path(HERE / "data" / "labels.sqlite", "labels")
SALT_PATH = _config.data_path(HERE / "data" / "salt", "labels")

CONSENT_VERSION = "local-2026-12-v1"
QUARANTINE_DAYS = 7
HOLDOUT_PERCENT = 20
AUDIT_PERCENT = 5
NOTE_MAX = 280
TEXT_MAX = 60_000

ANSWERS = ("self", "ai", "mixed", "not_mine")
LABEL_OF = {"self": "human", "ai": "ai", "mixed": "mixed"}
EDIT_LEVELS = ("none", "light", "heavy")
INPUT_KINDS = ("paste", "upload", "example", "rescan", "editor")
SURFACES = ("scan_page", "dashboard")
RATING_VALUES = ("right", "wrong", "cleared")
REASONS = ("ai_but_mine", "human_but_ai", "sentences_wrong", "percent_wrong", "other")
TOKEN = re.compile(r"^[A-Za-z0-9][A-Za-z0-9:._-]{0,95}$")
TOOL = re.compile(r"^[a-z0-9_-]{1,32}$")

SCHEMA = """
CREATE TABLE IF NOT EXISTS users (
  user_key        TEXT PRIMARY KEY,
  created_at      TEXT NOT NULL,
  adult_confirmed INTEGER NOT NULL DEFAULT 0,
  asks_off        INTEGER NOT NULL DEFAULT 0,
  trust_a REAL NOT NULL DEFAULT 2, trust_b REAL NOT NULL DEFAULT 2,
  blocked         INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS consents (
  consent_id TEXT PRIMARY KEY,
  user_key   TEXT NOT NULL REFERENCES users(user_key),
  scope      TEXT NOT NULL CHECK (scope IN ('train','declined')),
  version    TEXT NOT NULL,
  given_at   TEXT NOT NULL,
  withdrawn_at TEXT
);
CREATE TABLE IF NOT EXISTS scans (
  scan_id TEXT PRIMARY KEY, parent_scan_id TEXT REFERENCES scans(scan_id),
  family_id TEXT NOT NULL,
  user_key TEXT NOT NULL REFERENCES users(user_key),
  created_at TEXT NOT NULL,
  surface TEXT NOT NULL,
  input_kind TEXT NOT NULL CHECK (input_kind IN ('paste','upload','example','rescan','editor')),
  text_sha256 TEXT NOT NULL, minhash BLOB NOT NULL,
  n_words INTEGER NOT NULL, n_chars INTEGER NOT NULL,
  model_version TEXT NOT NULL,
  score_raw REAL NOT NULL, score_cal REAL NOT NULL,
  verdict TEXT NOT NULL, confidence TEXT NOT NULL, ai_share REAL
);
CREATE INDEX IF NOT EXISTS scans_hash ON scans(text_sha256);
CREATE INDEX IF NOT EXISTS scans_user ON scans(user_key);
CREATE TABLE IF NOT EXISTS asks (
  scan_id TEXT PRIMARY KEY REFERENCES scans(scan_id),
  ask_mode TEXT NOT NULL CHECK (ask_mode IN ('row','random_card')),
  p_ask REAL NOT NULL,
  answered INTEGER NOT NULL DEFAULT 0,
  answer TEXT CHECK (answer IN ('self','ai','mixed','not_mine')),
  ai_tool TEXT, edit_level TEXT CHECK (edit_level IN ('none','light','heavy')),
  verdict_visible INTEGER NOT NULL,
  answer_ms INTEGER, wording_version TEXT NOT NULL, order_variant TEXT NOT NULL,
  skips_before INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS ratings (
  rating_id TEXT PRIMARY KEY, scan_id TEXT NOT NULL REFERENCES scans(scan_id),
  user_key TEXT, surface TEXT,
  value TEXT NOT NULL CHECK (value IN ('right','wrong','cleared')),
  reason TEXT CHECK (reason IN ('ai_but_mine','human_but_ai','sentences_wrong','percent_wrong','other')),
  note TEXT,
  verdict TEXT, confidence TEXT, score_cal REAL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ratings_user ON ratings(user_key);
CREATE TABLE IF NOT EXISTS events (event_id TEXT PRIMARY KEY, scan_id TEXT, user_key TEXT,
  name TEXT NOT NULL, detail TEXT, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS generations (
  gen_id TEXT PRIMARY KEY, generator TEXT NOT NULL, provider TEXT,
  prompt_id TEXT NOT NULL,
  prompt_style TEXT NOT NULL,
  params TEXT NOT NULL,
  source_sample_id TEXT,
  attack TEXT, cost_usd REAL, terms_ok_for_training INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL, text_sha256 TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS samples (
  sample_id TEXT PRIMARY KEY,
  scan_id TEXT REFERENCES scans(scan_id), gen_id TEXT REFERENCES generations(gen_id),
  user_key TEXT REFERENCES users(user_key), consent_id TEXT REFERENCES consents(consent_id),
  text_sha256 TEXT NOT NULL, minhash BLOB NOT NULL,
  text TEXT,
  label TEXT NOT NULL CHECK (label IN ('human','ai','mixed')),
  ai_spans TEXT,
  label_source TEXT NOT NULL CHECK (label_source IN
    ('gen','dated','editor_typed','editor_paste_marked','self_pre','edit_pair','audit')),
  source_detail TEXT,
  license TEXT,
  text_type TEXT, language TEXT, n_words INTEGER,
  collected_at TEXT NOT NULL,
  eligible_at TEXT NOT NULL,
  split_group TEXT NOT NULL,
  holdout INTEGER NOT NULL,
  audit INTEGER NOT NULL,
  weight REAL,
  status TEXT NOT NULL DEFAULT 'quarantine' CHECK (status IN
    ('quarantine','candidate','review','train','calib','test','rejected','deleted')),
  reject_reason TEXT
);
CREATE INDEX IF NOT EXISTS samples_hash ON samples(text_sha256);
CREATE INDEX IF NOT EXISTS samples_status ON samples(status);
CREATE INDEX IF NOT EXISTS samples_user ON samples(user_key);
CREATE TABLE IF NOT EXISTS audits (sample_id TEXT NOT NULL REFERENCES samples(sample_id), audit_id TEXT PRIMARY KEY,
  reviewer TEXT NOT NULL, label TEXT NOT NULL CHECK (label IN ('human','ai','mixed','cannot_tell')),
  saw_score INTEGER NOT NULL DEFAULT 0, notes TEXT, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS test_sets (test_set_id TEXT PRIMARY KEY, frozen_at TEXT NOT NULL,
  manifest_sha256 TEXT NOT NULL, description TEXT);
CREATE TABLE IF NOT EXISTS test_members (test_set_id TEXT NOT NULL REFERENCES test_sets(test_set_id),
  sample_id TEXT NOT NULL REFERENCES samples(sample_id),
  slice TEXT NOT NULL,
  PRIMARY KEY (test_set_id, sample_id));
CREATE TABLE IF NOT EXISTS training_runs (run_id TEXT PRIMARY KEY, started_at TEXT NOT NULL, base_model TEXT NOT NULL,
  data_manifest_sha256 TEXT NOT NULL, counts TEXT NOT NULL, params TEXT NOT NULL,
  metrics TEXT NOT NULL, decision TEXT NOT NULL CHECK (decision IN ('release','reject')), reason TEXT);
CREATE TABLE IF NOT EXISTS tombstones (text_sha256 TEXT PRIMARY KEY, deleted_at TEXT NOT NULL,
  reason TEXT NOT NULL);
"""


class LabelsError(Exception):
    def __init__(self, code: str, message: str, status: int = 400):
        super().__init__(message)
        self.code, self.message, self.status = code, message, status


@contextmanager
def db():
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    con = sqlite3.connect(DB_PATH, timeout=10)
    try:
        con.execute("PRAGMA journal_mode=WAL")
        con.execute("PRAGMA secure_delete=ON")
        con.executescript(SCHEMA)
        yield con
        con.commit()
    finally:
        con.close()


def _checkpoint():
    """Move the WAL into the main file and empty it, so deleted rows do not stay in the WAL file."""
    with db() as con:
        con.execute("PRAGMA wal_checkpoint(TRUNCATE)")


def now(delta_days: int = 0) -> str:
    t = datetime.now(timezone.utc) + timedelta(days=delta_days)
    return t.isoformat(timespec="seconds").replace("+00:00", "Z")


def new_id(prefix: str) -> str:
    return prefix + secrets.token_hex(8)


def _salt() -> bytes:
    if SALT_PATH.exists():
        return SALT_PATH.read_bytes()
    SALT_PATH.parent.mkdir(parents=True, exist_ok=True)
    salt = secrets.token_hex(32).encode()
    try:
        fd = os.open(SALT_PATH, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    except FileExistsError:
        return SALT_PATH.read_bytes()
    with os.fdopen(fd, "wb") as f:
        f.write(salt)
    return salt


def user_key(install_id: str) -> str:
    if not isinstance(install_id, str) or not TOKEN.match(install_id) or len(install_id) < 8:
        raise LabelsError("invalid_install_id", "install_id must be 8 to 96 letters, digits or - _ : .")
    return hashlib.sha256(_salt() + install_id.encode()).hexdigest()


def _token(v, name: str, required: bool = True) -> str | None:
    if v is None or v == "":
        if required:
            raise LabelsError("invalid_request", f"{name} is required.")
        return None
    if not isinstance(v, str) or not TOKEN.match(v):
        raise LabelsError("invalid_request", f"{name} must be 1 to 96 letters, digits or - _ : .")
    return v


def _ensure_user(con, uk: str):
    con.execute("INSERT OR IGNORE INTO users(user_key, created_at) VALUES (?, ?)", (uk, now()))


def _event(con, uk: str, name: str, scan_id: str | None = None, detail: dict | None = None):
    con.execute(
        "INSERT INTO events(event_id, scan_id, user_key, name, detail, created_at) VALUES (?,?,?,?,?,?)",
        (new_id("e-"), scan_id, uk, name, json.dumps(detail) if detail else None, now()),
    )


def _open_consent(con, uk: str):
    """The open consent row (withdrawn_at IS NULL), or None."""
    return con.execute(
        "SELECT consent_id, scope, version, given_at FROM consents WHERE user_key=? AND withdrawn_at IS NULL "
        "ORDER BY given_at DESC, rowid DESC LIMIT 1",
        (uk,),
    ).fetchone()


def _train_consent(con, uk: str) -> str | None:
    """consent_id when the user may have texts kept: open 'train' consent, adult confirmed, not blocked."""
    row = _open_consent(con, uk)
    if not row or row[1] != "train":
        return None
    u = con.execute("SELECT adult_confirmed, blocked FROM users WHERE user_key=?", (uk,)).fetchone()
    if not u or not u[0] or u[1]:
        return None
    return row[0]


def _state(con, uk: str) -> dict:
    row = _open_consent(con, uk)
    u = con.execute("SELECT adult_confirmed, asks_off FROM users WHERE user_key=?", (uk,)).fetchone()
    return {
        "scope": row[1] if row else None,
        "version": row[2] if row else None,
        "given_at": row[3] if row else None,
        "adult_confirmed": bool(u[0]) if u else False,
        "asks_off": bool(u[1]) if u else False,
    }


# ------------------------------------------------------------------ consent


def get_consent(install_id: str) -> dict:
    uk = user_key(install_id)
    with db() as con:
        return _state(con, uk)


def set_consent(install_id: str, scope: str | None = None, version: str | None = None,
                adult_confirmed: bool = False, asks_off: bool | None = None) -> dict:
    uk = user_key(install_id)
    if scope not in (None, "train", "declined"):
        raise LabelsError("invalid_request", "scope must be 'train' or 'declined'.")
    if scope == "train" and not adult_confirmed:
        raise LabelsError("adult_not_confirmed", "A 'train' consent needs adult_confirmed = true.")
    withdrawn = 0
    with db() as con:
        _ensure_user(con, uk)
        if asks_off is not None:
            con.execute("UPDATE users SET asks_off=? WHERE user_key=?", (1 if asks_off else 0, uk))
        if scope:
            cur = _open_consent(con, uk)
            if not cur or cur[1] != scope:
                t = now()
                con.execute("UPDATE consents SET withdrawn_at=? WHERE user_key=? AND withdrawn_at IS NULL", (t, uk))
                con.execute(
                    "INSERT INTO consents(consent_id, user_key, scope, version, given_at) VALUES (?,?,?,?,?)",
                    (new_id("c-"), uk, scope, (version or CONSENT_VERSION)[:64], t),
                )
                if scope == "train":
                    con.execute("UPDATE users SET adult_confirmed=1 WHERE user_key=?", (uk,))
                else:
                    withdrawn = _withdraw_texts(con, uk, "consent_withdrawn")
        state = _state(con, uk)
    if withdrawn:
        _checkpoint()
    state["texts_deleted"] = withdrawn
    return state


def _withdraw_texts(con, uk: str, reason: str) -> int:
    rows = con.execute("SELECT sample_id, text_sha256 FROM samples WHERE user_key=? AND text IS NOT NULL", (uk,)).fetchall()
    t = now()
    for _, h in rows:
        con.execute("INSERT OR IGNORE INTO tombstones(text_sha256, deleted_at, reason) VALUES (?,?,?)", (h, t, reason))
    con.execute(
        "UPDATE samples SET text=NULL, status='deleted', reject_reason=? WHERE user_key=? AND text IS NOT NULL",
        (reason, uk),
    )
    return len(rows)


# ------------------------------------------------------------------ scans and answers


def _num(v, name: str, lo: float | None = None, hi: float | None = None, required: bool = True) -> float | None:
    if v is None:
        if required:
            raise LabelsError("invalid_request", f"{name} is required.")
        return None
    if isinstance(v, bool) or not isinstance(v, (int, float)):
        raise LabelsError("invalid_request", f"{name} must be a number.")
    v = float(v)
    if (lo is not None and v < lo) or (hi is not None and v > hi):
        raise LabelsError("invalid_request", f"{name} is out of range.")
    return v


def _clean_answer(a: dict) -> dict:
    if not isinstance(a, dict):
        raise LabelsError("invalid_request", "answer must be an object.")
    value = a.get("value")
    if value is not None and value not in ANSWERS:
        raise LabelsError("invalid_request", f"answer.value must be one of {', '.join(ANSWERS)}.")
    tool = a.get("ai_tool")
    if tool is not None and (not isinstance(tool, str) or not TOOL.match(tool)):
        raise LabelsError("invalid_request", "answer.ai_tool must be a short lower-case key.")
    edit = a.get("edit_level")
    if edit is not None and edit not in EDIT_LEVELS:
        raise LabelsError("invalid_request", "answer.edit_level must be none, light or heavy.")
    if value not in ("ai", "mixed"):
        tool, edit = None, None
    ms = a.get("answer_ms")
    ms = int(_num(ms, "answer.answer_ms", 0, 86_400_000)) if ms is not None and value is not None else None
    vv = a.get("verdict_visible", 0)
    if vv not in (0, 1, False, True):
        raise LabelsError("invalid_request", "answer.verdict_visible must be 0 or 1.")
    mode = a.get("ask_mode", "row")
    if mode not in ("row", "random_card"):
        raise LabelsError("invalid_request", "answer.ask_mode must be 'row' or 'random_card'.")
    skips = a.get("skips_before", 0)
    skips = int(_num(skips, "answer.skips_before", 0, 1000))
    return {
        "value": value,
        "ai_tool": tool,
        "edit_level": edit,
        "answer_ms": ms,
        "verdict_visible": int(bool(vv)),
        "ask_mode": mode,
        "p_ask": _num(a.get("p_ask", 1.0), "answer.p_ask", 0, 1),
        "wording_version": str(a.get("wording_version") or "row-v1")[:32],
        "order_variant": str(a.get("order_variant") or "fixed")[:32],
        "skips_before": skips,
        "skipped": bool(a.get("skipped")),
        "paused": bool(a.get("paused")),
        "consent_shown": bool(a.get("consent_shown")),
    }


def _write_ask(con, scan_id: str, a: dict):
    con.execute(
        "INSERT OR REPLACE INTO asks(scan_id, ask_mode, p_ask, answered, answer, ai_tool, edit_level, verdict_visible,"
        " answer_ms, wording_version, order_variant, skips_before) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",
        (scan_id, a["ask_mode"], a["p_ask"], 1 if a["value"] else 0, a["value"], a["ai_tool"], a["edit_level"],
         a["verdict_visible"], a["answer_ms"], a["wording_version"], a["order_variant"], a["skips_before"]),
    )


def _maybe_keep_text(con, uk: str, scan_id: str, family_id: str, text: str, sha: str, mh: bytes,
                     a: dict, input_kind: str) -> bool:
    """Write a samples row with the text when every privacy and label rule holds. Returns True when kept."""
    if a["value"] not in LABEL_OF or a["verdict_visible"] != 0:
        return False
    consent_id = _train_consent(con, uk)
    if not consent_id:
        return False
    if con.execute("SELECT 1 FROM tombstones WHERE text_sha256=?", (sha,)).fetchone():
        return False
    con.execute("DELETE FROM samples WHERE scan_id=?", (scan_id,))
    detail = {"answer": a["value"], "ai_tool": a["ai_tool"], "edit_level": a["edit_level"],
              "answer_ms": a["answer_ms"], "input_kind": input_kind, "wording_version": a["wording_version"]}
    t = now()
    con.execute(
        "INSERT INTO samples(sample_id, scan_id, user_key, consent_id, text_sha256, minhash, text, label, label_source,"
        " source_detail, license, n_words, collected_at, eligible_at, split_group, holdout, audit, status)"
        " VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?, 'quarantine')",
        (new_id("s-"), scan_id, uk, consent_id, sha, mh, text, LABEL_OF[a["value"]], "self_pre", json.dumps(detail),
         "user-consent", len(text.split()), t, now(QUARANTINE_DAYS), family_id,
         1 if int(hashlib.sha256(family_id.encode()).hexdigest(), 16) % 100 < HOLDOUT_PERCENT else 0,
         1 if secrets.randbelow(100) < AUDIT_PERCENT else 0),
    )
    return True


def record_scan(body: dict) -> dict:
    uk = user_key(body.get("install_id"))
    scan_id = _token(body.get("scan_id"), "scan_id")
    parent = _token(body.get("parent_scan_id"), "parent_scan_id", required=False)
    surface = body.get("surface") or "scan_page"
    if surface not in SURFACES:
        raise LabelsError("invalid_request", f"surface must be one of {', '.join(SURFACES)}.")
    kind = body.get("input_kind") or "paste"
    if kind not in INPUT_KINDS:
        raise LabelsError("invalid_request", f"input_kind must be one of {', '.join(INPUT_KINDS)}.")
    text = body.get("text")
    if not isinstance(text, str) or not text.strip():
        raise LabelsError("invalid_request", "text is required.")
    if len(text) > TEXT_MAX:
        raise LabelsError("text_too_long", f"text is longer than {TEXT_MAX} characters.", 413)
    doc = body.get("document")
    if not isinstance(doc, dict):
        raise LabelsError("invalid_request", "document is required.")
    raw = _num(doc.get("raw_score"), "document.raw_score", 0, 1)
    cal = _num(doc.get("ai_probability"), "document.ai_probability", 0, 1)
    share = _num(doc.get("ai_share"), "document.ai_share", 0, 1, required=False)
    verdict, conf = doc.get("class"), doc.get("confidence")
    if verdict not in ("ai", "human", "mixed"):
        raise LabelsError("invalid_request", "document.class must be ai, human or mixed.")
    conf = str(conf or "")[:16]
    model_version = str(body.get("model_version") or "unknown")[:200]
    answer = _clean_answer(body["answer"]) if body.get("answer") is not None else None

    norm = textkey.normalize(text)
    sha = textkey.sha256(text)
    mh = textkey.pack(textkey.minhash(text))
    with db() as con:
        _ensure_user(con, uk)
        old = con.execute("SELECT user_key FROM scans WHERE scan_id=?", (scan_id,)).fetchone()
        if old:
            if old[0] != uk:
                raise LabelsError("conflict", "This scan_id belongs to another install.", 409)
            return {"ok": True, "scan_id": scan_id, "duplicate": True, "kept_text": False}
        family = scan_id
        if parent:
            p = con.execute("SELECT family_id FROM scans WHERE scan_id=? AND user_key=?", (parent, uk)).fetchone()
            family = p[0] if p else parent
        con.execute(
            "INSERT INTO scans(scan_id, parent_scan_id, family_id, user_key, created_at, surface, input_kind, text_sha256,"
            " minhash, n_words, n_chars, model_version, score_raw, score_cal, verdict, confidence, ai_share)"
            " VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
            (scan_id, parent, family, uk, now(), surface, kind, sha, mh, len(norm.split()), len(norm), model_version,
             raw, cal, verdict, conf, share),
        )
        kept = False
        if answer:
            _write_ask(con, scan_id, answer)
            for name in ("skipped", "paused", "consent_shown"):
                if answer[name]:
                    _event(con, uk, {"skipped": "skip", "paused": "pause"}.get(name, name), scan_id)
            kept = _maybe_keep_text(con, uk, scan_id, family, text, sha, mh, answer, kind)
    return {"ok": True, "scan_id": scan_id, "duplicate": False, "kept_text": kept}


def answer_op(body: dict) -> dict:
    uk = user_key(body.get("install_id"))
    scan_id = _token(body.get("scan_id"), "scan_id")
    op = body.get("op")
    if op not in ("set", "followup", "undo"):
        raise LabelsError("invalid_request", "op must be set, followup or undo.")
    removed = False
    with db() as con:
        scan = con.execute("SELECT family_id, text_sha256, minhash, input_kind FROM scans WHERE scan_id=? AND user_key=?",
                           (scan_id, uk)).fetchone()
        if not scan:
            raise LabelsError("not_found", "No scan with this id for this install.", 404)
        if op == "undo":
            n = con.execute("DELETE FROM asks WHERE scan_id=?", (scan_id,)).rowcount
            s = con.execute("DELETE FROM samples WHERE scan_id=? AND user_key=?", (scan_id, uk)).rowcount
            _event(con, uk, "answer_undone", scan_id)
            removed = bool(n or s)
            result = {"ok": True, "op": op, "undone": removed}
        elif op == "set":
            a = _clean_answer(body)
            if a["verdict_visible"] != 0:
                raise LabelsError("after_verdict", "An answer given after the verdict is not stored.", 422)
            _write_ask(con, scan_id, a)
            kept = False
            text = body.get("text")
            if isinstance(text, str) and textkey.sha256(text) == scan[1]:
                kept = _maybe_keep_text(con, uk, scan_id, scan[0], text, scan[1], scan[2], a, scan[3])
            result = {"ok": True, "op": op, "kept_text": kept}
        else:
            row = con.execute("SELECT answer FROM asks WHERE scan_id=?", (scan_id,)).fetchone()
            if not row or row[0] not in ("ai", "mixed"):
                raise LabelsError("not_found", "A follow-up needs an earlier answer 'ai' or 'mixed'.", 404)
            tool, edit = body.get("ai_tool"), body.get("edit_level")
            if tool is not None and (not isinstance(tool, str) or not TOOL.match(tool)):
                raise LabelsError("invalid_request", "ai_tool must be a short lower-case key.")
            if edit is not None and edit not in EDIT_LEVELS:
                raise LabelsError("invalid_request", "edit_level must be none, light or heavy.")
            con.execute("UPDATE asks SET ai_tool=COALESCE(?, ai_tool), edit_level=COALESCE(?, edit_level) WHERE scan_id=?",
                        (tool, edit, scan_id))
            result = {"ok": True, "op": op}
    if removed:
        _checkpoint()
    return result


# ------------------------------------------------------------------ ratings


def record_rating(body: dict) -> dict:
    uk = user_key(body.get("install_id"))
    scan_id = _token(body.get("scan_id"), "scan_id")
    rating_id = _token(body.get("rating_id"), "rating_id", required=False) or new_id("r-")
    value = body.get("value")
    if value not in RATING_VALUES:
        raise LabelsError("invalid_request", "value must be right, wrong or cleared.")
    reason = body.get("reason")
    if reason is not None and reason not in REASONS:
        raise LabelsError("invalid_request", f"reason must be one of {', '.join(REASONS)}.")
    if value != "wrong":
        reason = None
    note = body.get("note")
    if note is not None:
        if not isinstance(note, str):
            raise LabelsError("invalid_request", "note must be text.")
        note = note.strip()[:NOTE_MAX] or None
    surface = body.get("surface") or "scan_page"
    if surface not in SURFACES:
        raise LabelsError("invalid_request", f"surface must be one of {', '.join(SURFACES)}.")
    verdict = body.get("verdict")
    verdict = verdict if verdict in ("ai", "human", "mixed") else None
    conf = str(body.get("confidence") or "")[:16] or None
    score = _num(body.get("score_cal"), "score_cal", 0, 1, required=False)
    with db() as con:
        _ensure_user(con, uk)
        old = con.execute("SELECT user_key FROM ratings WHERE rating_id=?", (rating_id,)).fetchone()
        if old and old[0] != uk:
            raise LabelsError("conflict", "This rating_id belongs to another install.", 409)
        if value != "wrong" or not _train_consent(con, uk):
            note = None  # a note is kept only with a 'train' consent
        con.execute(
            "INSERT OR REPLACE INTO ratings(rating_id, scan_id, user_key, surface, value, reason, note, verdict, confidence,"
            " score_cal, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
            (rating_id, scan_id, uk, surface, value, reason, note, verdict, conf, score, now()),
        )
    return {"ok": True, "rating_id": rating_id, "note_kept": note is not None}


# ------------------------------------------------------------------ "See what is stored" and "Delete all"


def counts(install_id: str) -> dict:
    uk = user_key(install_id)
    with db() as con:
        one = lambda sql: con.execute(sql, (uk,)).fetchone()[0]  # noqa: E731
        out = {
            "scans": one("SELECT COUNT(*) FROM scans WHERE user_key=?"),
            "answers": one("SELECT COUNT(*) FROM asks a JOIN scans s USING(scan_id) WHERE s.user_key=? AND a.answered=1"),
            "ratings": one("SELECT COUNT(*) FROM ratings WHERE user_key=? AND value!='cleared'"),
            "texts": one("SELECT COUNT(*) FROM samples WHERE user_key=? AND text IS NOT NULL"),
            "notes": one("SELECT COUNT(*) FROM ratings WHERE user_key=? AND note IS NOT NULL"),
        }
        out["consent"] = _state(con, uk)
    return out


def delete_all(install_id: str) -> dict:
    uk = user_key(install_id)
    with db() as con:
        hashes = {r[0] for r in con.execute(
            "SELECT text_sha256 FROM scans WHERE user_key=? UNION SELECT text_sha256 FROM samples WHERE user_key=?",
            (uk, uk))}
        t = now()
        for h in hashes:
            con.execute("INSERT OR IGNORE INTO tombstones(text_sha256, deleted_at, reason) VALUES (?,?,?)",
                        (h, t, "user_request"))
        mine = "(SELECT scan_id FROM scans WHERE user_key=?)"
        n = {
            "texts": con.execute("SELECT COUNT(*) FROM samples WHERE user_key=? AND text IS NOT NULL", (uk,)).fetchone()[0],
            "ratings": con.execute(f"DELETE FROM ratings WHERE user_key=? OR scan_id IN {mine}", (uk, uk)).rowcount,
            "answers": con.execute(f"DELETE FROM asks WHERE scan_id IN {mine}", (uk,)).rowcount,
        }
        con.execute("DELETE FROM samples WHERE user_key=?", (uk,))
        con.execute("DELETE FROM events WHERE user_key=?", (uk,))
        n["scans"] = con.execute("DELETE FROM scans WHERE user_key=?", (uk,)).rowcount
        n["tombstones"] = len(hashes)
    _checkpoint()
    return {"ok": True, "deleted": n}
