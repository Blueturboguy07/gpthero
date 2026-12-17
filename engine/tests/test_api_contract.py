"""API contract: response shapes, offsets, probabilities that sum to 1."""
import math

CLASSES = {"human", "mixed", "ai"}
CONF = {"high", "moderate", "uncertain"}


def test_health(client):
    r = client.get("/v1/health")
    assert r.status_code == 200
    j = r.json()
    assert j["ok"] is True
    assert set(j["model"]) >= {"loaded", "device", "repo", "error"}
    assert set(j["features"]) == {"loaded", "broken"}
    assert j["limits"]["min_chars"] > 0


def test_examples(client):
    r = client.get("/v1/examples")
    assert r.status_code == 200
    ex = r.json()["examples"]
    assert len(ex) == 6
    kinds = [e["kind"] for e in ex]
    assert kinds.count("human") == 1 and kinds.count("ai") == 3
    assert kinds.count("mixed") == 1 and kinds.count("paraphrased") == 1
    for e in ex:
        assert e["text"] and e["label"] and e["key"]


def check_detect(text, j):
    d = j["document"]
    assert d["class"] in CLASSES
    assert 0 <= d["raw_score"] <= 1 and 0 <= d["ai_probability"] <= 1
    cp = d["class_probabilities"]
    assert set(cp) == CLASSES
    assert math.isclose(sum(cp.values()), 1.0, abs_tol=1e-6)
    assert d["class"] == max(cp, key=cp.get)
    assert d["confidence"] in CONF
    assert d["result_key"].startswith("result.")
    assert d["result_message"]
    # sentences: exact offsets into the input
    prev_end = 0
    for s in j["sentences"]:
        assert text[s["start"]:s["end"]] == s["text"]
        assert s["start"] >= prev_end
        prev_end = s["end"]
        assert 0 <= s["ai_probability"] <= 1
        assert s["label"] in ("ai", "human")
        assert isinstance(s["highlight"], bool)
    for p in j["paragraphs"]:
        assert text[p["start"]:p["end"]] == p["text"]
        assert 0 <= p["ai_probability"] <= 1
    st = j["stats"]
    for k in ("words", "characters", "sentences", "paragraphs", "avg_words_per_sentence", "burstiness",
              "flesch_reading_ease", "type_token_ratio", "reading_time_seconds", "ai_vocab"):
        assert k in st
    assert st["sentences"] == len(j["sentences"])
    assert st["paragraphs"] == len(j["paragraphs"])


def test_detect_shape(client, examples, warm):
    for key in ("human", "gpt", "mixed"):
        text = examples[key]["text"]
        r = client.post("/v1/detect", json={"text": text})
        assert r.status_code == 200, r.text
        check_detect(text, r.json())


def test_detect_offsets_with_crlf(client, examples, warm):
    text = examples["mixed"]["text"].replace("\n", "\r\n")
    r = client.post("/v1/detect", json={"text": text})
    assert r.status_code == 200
    check_detect(text, r.json())


def test_detect_options_off(client, examples, warm):
    r = client.post("/v1/detect", json={"text": examples["gpt"]["text"],
                                        "options": {"sentences": False, "paragraphs": False, "stats": False}})
    assert r.status_code == 200
    j = r.json()
    assert "sentences" not in j and "paragraphs" not in j and "stats" not in j
    assert j["document"]["class"] in CLASSES


def test_batch(client, examples, warm):
    r = client.post("/v1/detect/batch", json={
        "items": [{"id": "a", "text": examples["human"]["text"]}, {"id": "b", "text": "too short"},
                  {"id": "c", "text": examples["claude"]["text"]}],
        "options": {"stats": False}})
    assert r.status_code == 200
    j = r.json()
    assert j["count"] == 3 and j["ok_count"] == 2
    res = {x["id"]: x for x in j["results"]}
    assert res["a"]["ok"] and res["c"]["ok"]
    assert res["b"]["ok"] is False and res["b"]["error"]["code"] == "text_too_short"
    assert [x["index"] for x in j["results"]] == [0, 1, 2]
