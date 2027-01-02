"""A mock of the publik API, for offline tests of the hosted version. Python standard library only.

Run it alone:   python engine/tests/mock_publik.py --port 8790
Use it in code: server, base = start(port=0); ...; server.shutdown()

Point the web app at it with PUBLIK_ORIGIN=http://127.0.0.1:<port> and the engine with
LITMUS_PUBLIK_API=http://127.0.0.1:<port>/api/v1.

publik endpoints (only the fields that GPTHero reads):
    POST /api/v1/installs           201 {key: "pk_test_...", install_id, embed_url, claim_url}; 200 on a replay (no key)
    GET  /api/v1/wallet             claim_state "anonymous" until a test flips it; embed_url, claim_url, balance_micros,
                                    plan, top_up_url, and plan_embed_url once claimed
    POST /api/v1/detect             a canned verdict in the engine's shape + billed_seconds, charge_micros, request_id
    POST /api/v1/chat/completions   OpenAI shape: plain, JSON (json_schema or json_object), SSE stream
    POST /api/v1/telemetry          204
Test endpoints (not publik):
    POST /__test/claim      {"all": true}: every install is signed in. {"latest": true}: only the newest one.
    POST /__test/unclaim    every install is anonymous again
    POST /__test/mode       {"detect": "ok"|"402"|"401"|"429"|"500"|"blocked", "chat": "ok"|"402"|"401"|"429"|"blocked"|"blocked:N",
                             "json_schema": "ok"|"refuse", "wallet": "ok"|"500"}
    POST /__test/reset      forget every install and set every mode to "ok"
    GET  /__test/stats      counts (installs, claimed, calls per route), the last chat request without its key,
                            and the last Authorization prefix ("pk_test_" or "none")
The mock never prints a key.
"""
from __future__ import annotations

import argparse
import json
import re
import secrets
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

LOCK = threading.Lock()
STATE: dict = {}


def reset() -> None:
    with LOCK:
        STATE.clear()
        STATE.update(
            installs={},  # install_id -> {"key", "claimed", "created"}
            keys={},  # key -> install_id
            mode={"detect": "ok", "chat": "ok", "json_schema": "ok", "wallet": "ok"},
            calls={},
            last_chat=None,
            last_auth="none",
        )


reset()


def _count(route: str) -> None:
    with LOCK:
        STATE["calls"][route] = STATE["calls"].get(route, 0) + 1


# ---------------------------------------------------------------------------- canned detector answer

def _split(text: str):
    """Paragraphs and sentences with code point offsets (Python str indices are code points)."""
    paras, sents = [], []
    for pm in re.finditer(r"\S(?:.*?\S)?(?=\s*\n\s*\n|\s*$)", text, flags=re.S):
        pi = len(paras)
        first = len(sents)
        for sm in re.finditer(r"[^.!?]+[.!?]*", pm.group(0)):
            chunk = sm.group(0)
            lead = len(chunk) - len(chunk.lstrip())
            body = chunk.strip()
            if not body:
                continue
            start = pm.start() + sm.start() + lead
            sents.append({"text": body, "start": start, "end": start + len(body), "paragraph": pi})
        paras.append({"text": pm.group(0), "start": pm.start(), "end": pm.end(), "sentences": [first, len(sents)]})
    return paras, sents


def canned_detect(text: str, opts: dict) -> dict:
    paras, sents = _split(text)
    words = re.findall(r"\S+", text)
    out: dict = {
        "document": {
            "raw_score": 0.95, "raw_logit": 2.9444, "ai_probability": 0.93, "class": "ai",
            "class_probabilities": {"human": 0.05, "mixed": 0.02, "ai": 0.93}, "confidence": "high",
            "result_key": "result.ai.high", "result_message": "This text is very likely AI generated.",
            "ai_share": 1.0, "windows": 1,
        },
    }
    if opts.get("sentences", True):
        out["sentences"] = [dict(s, ai_probability=0.91, label="ai", highlight=True) for s in sents]
    if opts.get("paragraphs", True):
        out["paragraphs"] = [dict(p, ai_probability=0.91, label="ai", highlight=True) for p in paras]
    if opts.get("stats", True):
        lens = [len(re.findall(r"\S+", s["text"])) for s in sents] or [0]
        n = max(1, len(sents))
        out["stats"] = {
            "words": len(words), "characters": len(text), "characters_no_spaces": len(re.sub(r"\s", "", text)),
            "sentences": len(sents), "paragraphs": len(paras), "avg_words_per_sentence": round(len(words) / n, 2),
            "sentence_length_sd": 0.0, "burstiness": 0.0, "longest_sentence_words": max(lens),
            "shortest_sentence_words": min(lens), "avg_word_length": 4.8, "type_token_ratio": 0.6, "mattr_50": 0.7,
            "flesch_reading_ease": 50.0, "flesch_kincaid_grade": 10.0,
            "reading_time_seconds": round(len(words) / 4, 1), "speaking_time_seconds": round(len(words) / 2.5, 1),
            "ai_vocab": {"hits": [], "total": 0, "per_1000_words": 0},
        }
    out["meta"] = {"model": "mock-vanguard", "model_version": "mock", "seconds": 0.42, "compute_seconds": 0.42,
                   "backend": "mock", "model_calls": 1, "tokens": len(words)}
    # publik's own fields
    out["billed_seconds"] = 0.42
    out["charge_micros"] = 600
    out["request_id"] = "req_mock_" + secrets.token_hex(6)
    return out


def _example(schema):
    """A small value that matches a JSON schema (for the JSON mode of the mock chat)."""
    if not isinstance(schema, dict):
        return {}
    if "enum" in schema and schema["enum"]:
        return schema["enum"][0]
    t = schema.get("type")
    t = t[0] if isinstance(t, list) else t
    if t == "object" or "properties" in schema:
        props = schema.get("properties") or {}
        return {k: _example(v) for k, v in props.items()}
    if t == "array":
        return [_example(schema.get("items") or {})]
    if t == "integer":
        return 7
    if t == "number":
        return 0.5
    if t == "boolean":
        return True
    if t == "string":
        return "mock"
    return None


CHAT_TEXT = "Mock answer from publik. The text reads clearly."


# ---------------------------------------------------------------------------- HTTP

class Handler(BaseHTTPRequestHandler):
    server_version = "mock-publik/1"

    def log_message(self, fmt, *args):  # quiet: no request lines (they never hold a key anyway)
        pass

    # helpers
    def _origin(self) -> str:
        return "http://" + (self.headers.get("Host") or "127.0.0.1")

    def _json_body(self) -> dict:
        n = int(self.headers.get("Content-Length") or 0)
        raw = self.rfile.read(n) if n else b""
        try:
            data = json.loads(raw or b"{}")
            return data if isinstance(data, dict) else {}
        except ValueError:
            return {}

    def _send(self, status: int, body=None, headers: dict | None = None) -> None:
        data = b"" if body is None else json.dumps(body).encode()
        self.send_response(status)
        if body is not None:
            self.send_header("Content-Type", "application/json")
        for k, v in (headers or {}).items():
            self.send_header(k, v)
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        if data:
            self.wfile.write(data)

    def _error(self, status: int, typ: str, message: str, **extra) -> None:
        self._send(status, {"error": {"type": typ, "message": message, **extra}})

    def _blocked(self) -> None:
        """What the attack protection in front of publik answers: 403 with a web page, not publik's JSON."""
        raw = b"<!DOCTYPE html><title>Vercel Security Checkpoint</title>"
        self.send_response(403)
        self.send_header("content-type", "text/html; charset=utf-8")
        self.send_header("x-vercel-mitigated", "challenge")
        self.send_header("content-length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def _install(self):
        """(install_id, record) for the Bearer key, or None after answering 401."""
        auth = self.headers.get("Authorization") or ""
        key = auth[7:].strip() if auth.lower().startswith("bearer ") else ""
        with LOCK:
            STATE["last_auth"] = "pk_test_" if key.startswith("pk_test_") else ("other" if key else "none")
            iid = STATE["keys"].get(key)
            rec = STATE["installs"].get(iid) if iid else None
        if not rec:
            self._error(401, "invalid_api_key", "This publik key is not valid.")
            return None
        return iid, rec

    def _urls(self, iid: str, rec: dict) -> dict:
        o = self._origin()
        code = iid.replace("-", "")[:12]
        u = {"claim_url": f"{o}/claim/{code}", "embed_url": None if rec["claimed"] else f"{o}/embed/claim/{code}",
             "top_up_url": f"{o}/wallet"}
        if rec["claimed"]:
            u["plan_embed_url"] = f"{o}/embed/plan/t_{secrets.token_hex(6)}"
        return u

    def _need_credit(self, iid: str, rec: dict) -> None:
        u = self._urls(iid, rec)
        extra = {"top_up_url": u["top_up_url"]}
        if rec["claimed"]:
            extra["plan_embed_url"] = u["plan_embed_url"]
        else:
            extra["embed_url"] = u["embed_url"]
        self._error(402, "insufficient_credit", "Your publik balance is too low. Get a plan to go on.", **extra)

    # routes
    def do_GET(self):  # noqa: N802
        path = self.path.split("?")[0]
        if path == "/api/v1/wallet":
            _count("wallet")
            if STATE["mode"]["wallet"] == "500":
                return self._error(503, "unavailable", "publik is busy.")
            got = self._install()
            if not got:
                return
            iid, rec = got
            body = {"object": "wallet", "claim_state": "claimed" if rec["claimed"] else "anonymous",
                    "balance_micros": 5_000_000 if rec["claimed"] else 0,
                    "plan": {"kind": "trial"} if rec["claimed"] else None, **self._urls(iid, rec)}
            return self._send(200, body)
        if path == "/__test/stats":
            with LOCK:
                inst = STATE["installs"]
                return self._send(200, {"installs": len(inst), "claimed": sum(1 for r in inst.values() if r["claimed"]),
                                        "calls": dict(STATE["calls"]), "mode": dict(STATE["mode"]),
                                        "last_chat": STATE["last_chat"], "last_auth": STATE["last_auth"]})
        if path in ("/embed.js",):
            return self._send(404, {"error": {"type": "not_found", "message": "The mock serves no embed.js."}})
        self._error(404, "not_found", "No such route in the mock.")

    def do_POST(self):  # noqa: N802
        path = self.path.split("?")[0]
        body = self._json_body()
        if path == "/api/v1/installs":
            _count("installs")
            if not str(body.get("app_token", "")).startswith("pat_"):
                return self._error(401, "invalid_app_token", "The app token is not valid.")
            iid = str(body.get("install_id") or "")
            if not re.fullmatch(r"[0-9a-f-]{36}", iid):
                return self._error(400, "invalid_request", "install_id must be a UUID.", param="install_id")
            with LOCK:
                if iid in STATE["installs"]:
                    return self._send(200, {"install_id": iid, "replay": True})
                key = "pk_test_" + secrets.token_hex(16)
                rec = {"key": key, "claimed": False, "created": time.time()}
                STATE["installs"][iid] = rec
                STATE["keys"][key] = iid
            return self._send(201, {"install_id": iid, "key": key, **self._urls(iid, rec)})
        if path == "/api/v1/telemetry":
            _count("telemetry")
            if self._install():
                self._send(204)
            return
        if path == "/api/v1/detect":
            _count("detect")
            got = self._install()
            if not got:
                return
            iid, rec = got
            mode = STATE["mode"]["detect"]
            if mode == "402" or not rec["claimed"]:
                return self._need_credit(iid, rec)
            if mode == "blocked":
                return self._blocked()
            if mode == "401":
                return self._error(401, "key_revoked", "This publik key was revoked.")
            if mode == "429":
                return self._error(429, "daily_cap_reached", "This key has reached its daily limit. It resets at midnight UTC.")
            if mode == "500":
                return self._error(503, "unavailable", "The detector is busy.")
            text = body.get("text")
            if not isinstance(text, str) or len(text.strip()) < 250 or len(text.split()) < 40:
                return self._error(400, "invalid_request", "The text needs at least 250 characters and 40 words.",
                                   param="text")
            if len(text) > 60_000:
                return self._error(400, "invalid_request", "The text can have at most 60,000 characters.", param="text")
            return self._send(200, canned_detect(text, body.get("options") or {}))
        if path == "/api/v1/chat/completions":
            _count("chat")
            got = self._install()
            if not got:
                return
            iid, rec = got
            rf = body.get("response_format") or {}
            with LOCK:
                STATE["last_chat"] = {"model": body.get("model"), "stream": bool(body.get("stream")),
                                      "response_format": rf.get("type"), "messages": len(body.get("messages") or []),
                                      "system": next((m.get("content", "")[:200] for m in body.get("messages") or []
                                                      if m.get("role") == "system"), None),
                                      "max_tokens": body.get("max_tokens"), "temperature": body.get("temperature")}
            mode = STATE["mode"]["chat"]
            if mode == "402" or not rec["claimed"]:
                return self._need_credit(iid, rec)
            if mode == "blocked" or (mode.startswith("blocked:") and STATE["calls"].get("chat", 0) <= int(mode[8:])):
                return self._blocked()
            if mode == "401":
                return self._error(401, "key_revoked", "This publik key was revoked.")
            if mode == "429":
                return self._error(429, "daily_cap_reached", "This key has reached its daily limit. It resets at midnight UTC.")
            if rf.get("type") == "json_schema" and STATE["mode"]["json_schema"] == "refuse":
                return self._error(400, "invalid_request", "response_format json_schema is not supported.",
                                   param="response_format")
            if rf.get("type") == "json_schema":
                content = json.dumps(_example((rf.get("json_schema") or {}).get("schema")))
            elif rf.get("type") == "json_object":
                m = re.search(r"JSON schema:\n(\{.*\})", next((x.get("content", "") for x in body.get("messages") or []
                                                               if x.get("role") == "system"), ""), flags=re.S)
                content = json.dumps(_example(json.loads(m.group(1)))) if m else json.dumps({"ok": True})
            else:
                content = CHAT_TEXT
            model = body.get("model") or "publik-fast"
            finish = "stop"
            if STATE["mode"].get("truncate", 0) > 0 and not body.get("stream"):
                # A reasoning model that spent the cap on thinking: the JSON is cut off.
                STATE["mode"]["truncate"] -= 1
                content, finish = content[: max(1, len(content) // 2)], "length"
            if body.get("stream"):
                self.send_response(200)
                self.send_header("Content-Type", "text/event-stream")
                self.send_header("Cache-Control", "no-store")
                self.end_headers()
                pieces = [content[i:i + 12] for i in range(0, len(content), 12)]
                self.wfile.write(b": ping\n\n")
                for p in pieces:
                    chunk = {"id": "chatcmpl-mock", "object": "chat.completion.chunk", "model": model,
                             "choices": [{"index": 0, "delta": {"content": p}, "finish_reason": None}]}
                    self.wfile.write(b"data: " + json.dumps(chunk).encode() + b"\n\n")
                    self.wfile.flush()
                self.wfile.write(b"data: [DONE]\n\n")
                self.wfile.flush()
                self.close_connection = True
                return
            return self._send(200, {"id": "chatcmpl-mock", "object": "chat.completion", "model": model,
                                    "choices": [{"index": 0, "message": {"role": "assistant", "content": content},
                                                 "finish_reason": finish}],
                                    "usage": {"prompt_tokens": 20, "completion_tokens": 9, "total_tokens": 29}})
        if path == "/__test/claim":
            with LOCK:
                inst = STATE["installs"]
                if body.get("latest") and inst:
                    newest = max(inst.values(), key=lambda r: r["created"])
                    newest["claimed"] = True
                else:
                    for r in inst.values():
                        r["claimed"] = True
                n = sum(1 for r in inst.values() if r["claimed"])
            return self._send(200, {"claimed": n})
        if path == "/__test/unclaim":
            with LOCK:
                for r in STATE["installs"].values():
                    r["claimed"] = False
            return self._send(200, {"claimed": 0})
        if path == "/__test/mode":
            with LOCK:
                for k in ("detect", "chat", "json_schema", "wallet"):
                    if isinstance(body.get(k), str):
                        STATE["mode"][k] = body[k]
                mode = dict(STATE["mode"])
            return self._send(200, {"mode": mode})
        if path == "/__test/reset":
            reset()
            return self._send(200, {"ok": True})
        self._error(404, "not_found", "No such route in the mock.")


def start(port: int = 0, host: str = "127.0.0.1"):
    """Start the mock in a background thread. Returns (server, base URL)."""
    server = ThreadingHTTPServer((host, port), Handler)
    server.daemon_threads = True
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server, f"http://{host}:{server.server_address[1]}"


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--port", type=int, default=8790)
    ap.add_argument("--host", default="127.0.0.1")
    a = ap.parse_args()
    srv = ThreadingHTTPServer((a.host, a.port), Handler)
    print(f"mock publik on http://{a.host}:{srv.server_address[1]}", flush=True)
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass
