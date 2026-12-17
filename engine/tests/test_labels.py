"""Labels store (engine/features/labels): privacy rules and the acceptance checks that the engine can prove.

No running service and no model: the router is mounted on a fresh FastAPI app and the store writes to a
temporary SQLite file. Acceptance checks (the design notes section 4.10):
  (1) consent off: after 3 labeled scans no samples.text is filled (also not in the raw file bytes)
  (2) consent on: a labeled scan keeps its text; "Delete all" removes it and writes a tombstone
  (4) answers from the scanner card are stored with verdict_visible = 0; a later answer after the verdict is refused
  (5) a rating never creates a samples row
"""
import sqlite3

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from features.labels import router as labels_router
from features.labels import store, textkey
from litmus_engine import detect as D

INSTALL = "test-install-0001-aaaa"
OTHER = "test-install-0002-bbbb"
DOC = {"raw_score": 0.91, "ai_probability": 0.88, "class": "ai", "confidence": "moderate", "ai_share": 0.7}


def text_for(n: int, marker: str = "plum") -> str:
    base = (f"Sample {n} about the {marker} orchard. The rain came early that year and the workers moved the ladders "
            "into the barn before noon. Nobody expected the river to rise so fast, but the old wall held. ")
    return (base * 4).strip()


def answer(value, **kw):
    a = {"value": value, "answer_ms": 1200, "verdict_visible": 0, "ask_mode": "row", "p_ask": 1,
         "wording_version": "row-v1", "order_variant": "fixed", "skips_before": 0}
    a.update(kw)
    return a


@pytest.fixture()
def api(tmp_path, monkeypatch):
    monkeypatch.setattr(store, "DB_PATH", tmp_path / "labels.sqlite")
    monkeypatch.setattr(store, "SALT_PATH", tmp_path / "salt")
    app = FastAPI()
    app.include_router(labels_router.router, prefix="/v1/labels")
    with TestClient(app) as c:
        yield c


def q(sql, *args):
    con = sqlite3.connect(store.DB_PATH)
    try:
        return con.execute(sql, args).fetchall()
    finally:
        con.close()


def raw_bytes() -> bytes:
    out = b""
    for suffix in ("", "-wal", "-shm"):
        p = store.DB_PATH.with_name(store.DB_PATH.name + suffix)
        if p.exists():
            out += p.read_bytes()
    return out


def post_scan(api, scan_id, text, ans=None, install=INSTALL, parent=None, kind="paste"):
    body = {"scan_id": scan_id, "parent_scan_id": parent, "install_id": install, "surface": "scan_page",
            "input_kind": kind, "text": text, "document": DOC, "model_version": "test-model+cal-2026-12-13"}
    if ans is not None:
        body["answer"] = ans
    r = api.post("/v1/labels/scans", json=body)
    assert r.status_code == 200, r.text
    return r.json()


def consent(api, scope, adult=True, install=INSTALL):
    r = api.post("/v1/labels/consent", json={"install_id": install, "scope": scope, "version": store.CONSENT_VERSION,
                                             "adult_confirmed": adult})
    return r


# ------------------------------------------------------------------ text keys


def test_textkey_normalize_hash_minhash():
    assert textkey.normalize("  á  b\n\nc ") == "á b c"
    assert textkey.sha256("one  two\nthree") == textkey.sha256(" one two three ")
    a = text_for(1)
    b = a.replace("noon", "dusk", 1)
    assert textkey.jaccard(textkey.minhash(a), textkey.minhash(b)) >= 0.8
    assert textkey.jaccard(textkey.minhash(a), textkey.minhash("A completely different text about ships " * 10)) < 0.2
    sig = textkey.minhash(a)
    assert len(sig) == 128 and textkey.unpack(textkey.pack(sig)) == sig


def test_user_key_is_salted_hash(api):
    r = api.get("/v1/labels/consent", params={"install_id": INSTALL})
    assert r.status_code == 200 and r.json()["scope"] is None
    post_scan(api, "scan-uk", text_for(0), answer("self"))
    keys = [k for (k,) in q("SELECT user_key FROM users")]
    assert len(keys) == 1 and INSTALL not in keys[0] and len(keys[0]) == 64
    assert store.SALT_PATH.exists()
    assert api.get("/v1/labels/consent", params={"install_id": "x"}).status_code == 400


# ------------------------------------------------------------------ (1) consent off keeps no text


@pytest.mark.parametrize("scope", [None, "declined"])
def test_consent_off_keeps_no_text(api, scope):
    if scope:
        assert consent(api, scope).status_code == 200
    marker = "zanzibarquill"
    for i, value in enumerate(["self", "ai", "mixed"]):
        res = post_scan(api, f"scan-off-{i}", text_for(i, marker), answer(value, ai_tool="chatgpt" if value != "self" else None))
        assert res["kept_text"] is False
    assert q("SELECT COUNT(*) FROM samples WHERE text IS NOT NULL")[0][0] == 0
    assert q("SELECT COUNT(*) FROM samples")[0][0] == 0
    assert q("SELECT COUNT(*) FROM scans")[0][0] == 3
    assert q("SELECT COUNT(*) FROM asks WHERE answered=1")[0][0] == 3
    assert marker.encode() not in raw_bytes()


# ------------------------------------------------------------------ (2) consent on keeps text; Delete all


def test_consent_on_keeps_text_and_delete_all_tombstones(api):
    assert consent(api, "train", adult=False).status_code == 400  # "Yes" needs the 18+ confirmation
    r = consent(api, "train")
    assert r.status_code == 200 and r.json()["scope"] == "train" and r.json()["adult_confirmed"] is True
    marker = "quokkalantern"
    text = text_for(7, marker)
    res = post_scan(api, "scan-on-1", text, answer("ai", ai_tool="claude", edit_level="light"))
    assert res["kept_text"] is True
    row = q("SELECT text, label, label_source, status, user_key, consent_id, holdout, audit, eligible_at > collected_at"
            " FROM samples WHERE scan_id='scan-on-1'")[0]
    assert row[0] == text and row[1] == "ai" and row[2] == "self_pre" and row[3] == "quarantine"
    assert row[4] and row[5] and row[6] in (0, 1) and row[7] in (0, 1) and row[8] == 1
    # "not_mine" never keeps text, even with consent
    assert post_scan(api, "scan-on-2", text_for(8, marker), answer("not_mine"))["kept_text"] is False
    # a scan with no answer keeps no text
    assert post_scan(api, "scan-on-3", text_for(9, marker))["kept_text"] is False
    mine = api.get("/v1/labels/mine", params={"install_id": INSTALL}).json()
    assert mine["texts"] == 1 and mine["scans"] == 3 and mine["answers"] == 2
    assert marker.encode() in raw_bytes()  # the byte check below can see a kept text

    r = api.delete("/v1/labels/mine", params={"install_id": INSTALL})
    assert r.status_code == 200, r.text
    for table in ("samples", "scans", "asks", "ratings", "events"):
        assert q(f"SELECT COUNT(*) FROM {table}")[0][0] == 0, table
    tomb = dict(q("SELECT text_sha256, reason FROM tombstones"))
    assert tomb.get(textkey.sha256(text)) == "user_request"
    assert marker.encode() not in raw_bytes()
    # the text cannot come back: a new labeled scan of the same text keeps no text
    assert post_scan(api, "scan-on-4", text, answer("ai"))["kept_text"] is False
    # settings stay after Delete all
    assert api.get("/v1/labels/consent", params={"install_id": INSTALL}).json()["scope"] == "train"


def test_switching_consent_off_deletes_kept_texts(api):
    consent(api, "train")
    text = text_for(3, "marmotbanjo")
    assert post_scan(api, "scan-w-1", text, answer("self"))["kept_text"] is True
    r = consent(api, "declined")
    assert r.status_code == 200 and r.json()["scope"] == "declined" and r.json()["texts_deleted"] == 1
    assert q("SELECT COUNT(*) FROM samples WHERE text IS NOT NULL")[0][0] == 0
    assert q("SELECT reason FROM tombstones WHERE text_sha256=?", textkey.sha256(text))[0][0] == "consent_withdrawn"
    assert q("SELECT COUNT(*) FROM consents WHERE scope='train' AND withdrawn_at IS NOT NULL")[0][0] == 1
    assert b"marmotbanjo" not in raw_bytes()


# ------------------------------------------------------------------ (4) verdict_visible


def test_answers_are_before_verdict_and_late_answers_refused(api):
    post_scan(api, "scan-v-1", text_for(1), answer("self", skips_before=2))
    assert q("SELECT verdict_visible, answer, skips_before, ask_mode, p_ask, wording_version FROM asks") == [
        (0, "self", 2, "row", 1.0, "row-v1")]
    post_scan(api, "scan-v-2", text_for(2))
    r = api.post("/v1/labels/answers", json={"scan_id": "scan-v-2", "install_id": INSTALL, "op": "set",
                                             "value": "ai", "verdict_visible": 1})
    assert r.status_code == 422
    assert q("SELECT COUNT(*) FROM asks WHERE scan_id='scan-v-2'")[0][0] == 0


def test_undo_deletes_answer_and_kept_text(api):
    consent(api, "train")
    post_scan(api, "scan-u-1", text_for(4, "walrusmitten"), answer("mixed", ai_tool="gemini", edit_level="heavy"))
    assert q("SELECT COUNT(*) FROM samples WHERE text IS NOT NULL")[0][0] == 1
    assert b"walrusmitten" in raw_bytes()
    r = api.post("/v1/labels/answers", json={"scan_id": "scan-u-1", "install_id": INSTALL, "op": "undo"})
    assert r.status_code == 200 and r.json()["undone"] is True
    assert q("SELECT COUNT(*) FROM asks")[0][0] == 0
    assert q("SELECT COUNT(*) FROM samples")[0][0] == 0
    assert q("SELECT name FROM events WHERE scan_id='scan-u-1'") == [("answer_undone",)]
    assert b"walrusmitten" not in raw_bytes()
    # another install cannot undo this install's answer
    r = api.post("/v1/labels/answers", json={"scan_id": "scan-u-1", "install_id": OTHER, "op": "undo"})
    assert r.status_code == 404


def test_skip_and_pause_events_and_rescan_family(api):
    post_scan(api, "scan-s-1", text_for(5), answer(None, skipped=True, paused=True, skips_before=2))
    assert q("SELECT answered FROM asks WHERE scan_id='scan-s-1'") == [(0,)]
    assert sorted(n for (n,) in q("SELECT name FROM events")) == ["pause", "skip"]
    post_scan(api, "scan-s-2", text_for(5) + " One more sentence.", parent="scan-s-1", kind="rescan")
    assert q("SELECT parent_scan_id, family_id, input_kind FROM scans WHERE scan_id='scan-s-2'") == [
        ("scan-s-1", "scan-s-1", "rescan")]
    # same scan id again is a no-op
    assert post_scan(api, "scan-s-2", text_for(5))["duplicate"] is True


# ------------------------------------------------------------------ (5) ratings never make samples


def test_rating_never_creates_sample(api):
    consent(api, "train")
    post_scan(api, "scan-r-1", text_for(6))
    base = {"scan_id": "scan-r-1", "install_id": INSTALL, "surface": "scan_page", "verdict": "ai",
            "confidence": "moderate", "score_cal": 0.88}
    r = api.post("/v1/labels/ratings", json={**base, "rating_id": "rt-1", "value": "wrong"})
    assert r.status_code == 200
    r = api.post("/v1/labels/ratings", json={**base, "rating_id": "rt-1", "value": "wrong", "reason": "ai_but_mine",
                                             "note": "x" * 400})
    assert r.status_code == 200 and r.json()["note_kept"] is True
    assert q("SELECT value, reason, length(note), verdict FROM ratings") == [("wrong", "ai_but_mine", 280, "ai")]
    # a dashboard rating has no scans row; it still stores no sample
    r = api.post("/v1/labels/ratings", json={**base, "scan_id": "dash-123", "surface": "dashboard", "value": "right"})
    assert r.status_code == 200
    assert q("SELECT COUNT(*) FROM samples")[0][0] == 0
    # the same thumb again clears the rating
    api.post("/v1/labels/ratings", json={**base, "rating_id": "rt-1", "value": "cleared"})
    assert q("SELECT value, reason, note FROM ratings WHERE rating_id='rt-1'") == [("cleared", None, None)]
    # without a 'train' consent a note is not kept
    consent(api, "declined")
    r = api.post("/v1/labels/ratings", json={**base, "rating_id": "rt-2", "value": "wrong", "reason": "other",
                                             "note": "private words"})
    assert r.json()["note_kept"] is False
    assert q("SELECT note FROM ratings WHERE rating_id='rt-2'") == [(None,)]
    assert q("SELECT COUNT(*) FROM samples")[0][0] == 0


def test_bad_requests(api):
    assert api.post("/v1/labels/scans", content=b"not json").status_code == 400
    r = api.post("/v1/labels/scans", json={"scan_id": "a b", "install_id": INSTALL, "text": "x", "document": DOC})
    assert r.status_code == 400 and r.json()["error"]["code"] == "invalid_request"
    r = api.post("/v1/labels/ratings", json={"scan_id": "s", "install_id": INSTALL, "value": "meh"})
    assert r.status_code == 400
    r = api.post("/v1/labels/scans", json={"scan_id": "s1", "install_id": INSTALL, "text": "x" * 61_000, "document": DOC})
    assert r.status_code == 413


def test_asks_off_setting(api):
    r = api.post("/v1/labels/consent", json={"install_id": INSTALL, "asks_off": True})
    assert r.status_code == 200 and r.json()["asks_off"] is True and r.json()["scope"] is None


# ------------------------------------------------------------------ detect meta.model_version


class _Fake:
    def count_tokens(self, texts):
        return [len(t.split()) for t in texts]

    def score_logits(self, texts):
        return [0.0 for _ in texts]


def test_detect_meta_model_version():
    r = D.detect(text_for(1), {}, backend=_Fake())
    mv = r["meta"]["model_version"]
    assert "+cal-" in mv and mv.split("+cal-")[1] != ""
