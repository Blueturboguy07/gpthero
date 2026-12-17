"""Error codes: one JSON shape {"error": {"code", "message", "details"?}} for every failure."""


def code(r):
    return r.json()["error"]["code"]


def test_too_short(client):
    r = client.post("/v1/detect", json={"text": "Only a few words here."})
    assert r.status_code == 422
    assert code(r) == "text_too_short"
    d = r.json()["error"]["details"]
    assert d["min_chars"] > d["chars"]


def test_whitespace_only(client):
    r = client.post("/v1/detect", json={"text": "   \n\n   "})
    assert r.status_code == 422 and code(r) == "text_too_short"


def test_too_long(client):
    r = client.post("/v1/detect", json={"text": "word " * 20000})
    assert r.status_code == 413 and code(r) == "text_too_long"


def test_missing_text(client):
    r = client.post("/v1/detect", json={"options": {}})
    assert r.status_code == 400 and code(r) == "invalid_request"


def test_wrong_type(client):
    r = client.post("/v1/detect", json={"text": 123})
    assert r.status_code == 400 and code(r) == "invalid_request"


def test_bad_json(client):
    r = client.post("/v1/detect", content=b"{not json", headers={"content-type": "application/json"})
    assert r.status_code == 400 and code(r) == "invalid_request"


def test_bad_option(client):
    r = client.post("/v1/detect", json={"text": "x " * 300, "options": {"context": 99}})
    assert r.status_code == 400 and code(r) == "invalid_request"


def test_batch_empty(client):
    r = client.post("/v1/detect/batch", json={})
    assert r.status_code == 400 and code(r) == "invalid_request"


def test_batch_too_large(client):
    r = client.post("/v1/detect/batch", json={"texts": ["x"] * 21})
    assert r.status_code == 413 and code(r) == "batch_too_large"


def test_not_found(client):
    r = client.get("/v1/nothing-here")
    assert r.status_code == 404 and code(r) == "not_found"


def test_cors_localhost(client):
    r = client.options("/v1/detect", headers={"Origin": "http://localhost:3000",
                                              "Access-Control-Request-Method": "POST"})
    assert r.headers.get("access-control-allow-origin") == "http://localhost:3000"
    r = client.options("/v1/detect", headers={"Origin": "https://example.com",
                                              "Access-Control-Request-Method": "POST"})
    assert "access-control-allow-origin" not in r.headers
