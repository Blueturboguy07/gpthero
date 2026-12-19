"""The API backends of llm_provider (commandcode, openrouter, openai, gemini, anthropic), offline.

A small HTTP server in this process plays the provider: it records each request and answers in the
OpenAI Chat Completions or the Anthropic Messages format. No key, no network.
"""
import json
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import pytest

import llm_provider as lp

KEY = "sk-test-" + "b2" * 12  # never a real key
SCHEMA = {"type": "object", "properties": {"score": {"type": "integer"}}, "required": ["score"]}
STATE = {"requests": [], "reply": "Hello", "status": 200, "refuse_schema": False}


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        STATE["requests"].append({"path": self.path, "headers": {k.lower(): v for k, v in self.headers.items()}, "body": body})
        if STATE["status"] != 200:
            return self._send(STATE["status"], {"error": {"message": "nope " + KEY, "type": "x"}})
        rf = (body.get("response_format") or {}).get("type")
        if STATE["refuse_schema"] and rf == "json_schema":
            return self._send(400, {"error": {"message": "json_schema is not supported"}})
        text = STATE["reply"]
        if self.path.endswith("/messages"):
            if body.get("stream"):
                return self._sse([{"type": "message_start"},
                                  {"type": "content_block_delta", "delta": {"type": "text_delta", "text": text[:2]}},
                                  {"type": "content_block_delta", "delta": {"type": "text_delta", "text": text[2:]}},
                                  {"type": "message_stop"}])
            return self._send(200, {"model": body["model"], "content": [{"type": "text", "text": text}],
                                    "stop_reason": "end_turn", "usage": {"input_tokens": 3, "output_tokens": 2}})
        if body.get("stream"):
            return self._sse([{"choices": [{"delta": {"content": text[:2]}}]},
                              {"choices": [{"delta": {"content": text[2:]}}]}], done=True)
        return self._send(200, {"model": body["model"], "choices": [{"message": {"content": text}, "finish_reason": "stop"}],
                                "usage": {"prompt_tokens": 3, "completion_tokens": 2}})

    def _send(self, status, obj):
        data = json.dumps(obj).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def _sse(self, events, done=False):
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream")
        self.end_headers()
        for e in events:
            self.wfile.write(b"data: " + json.dumps(e).encode() + b"\n\n")
        if done:
            self.wfile.write(b"data: [DONE]\n\n")


@pytest.fixture(scope="module")
def server():
    srv = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    yield f"http://127.0.0.1:{srv.server_address[1]}/v1"
    srv.shutdown()


@pytest.fixture()
def use(server, monkeypatch):
    """use("commandcode") -> llm_provider on that backend, against the mock server."""
    for p in lp.API_PROVIDERS.values():
        for v in p["keys"]:
            monkeypatch.delenv(v, raising=False)
    for v in ("LITMUS_LLM_MODEL", "LITMUS_LLM_API_KEY", "LITMUS_LLM_SINGLE_MODEL", "LITMUS_HOSTED", "VERCEL"):
        monkeypatch.delenv(v, raising=False)
    STATE.update(requests=[], reply="Hello", status=200, refuse_schema=False)

    def _use(name, key=KEY):
        monkeypatch.setenv("LITMUS_LLM_BACKEND", name)
        monkeypatch.setenv("LITMUS_LLM_API_BASE", server)
        if key:
            monkeypatch.setenv(lp.API_PROVIDERS[name]["keys"][0], key)
        return lp
    return _use


def last():
    return STATE["requests"][-1]


def test_auto_backend_picks_the_provider_with_a_key(monkeypatch):
    for p in lp.API_PROVIDERS.values():
        for v in p["keys"]:
            monkeypatch.delenv(v, raising=False)
    monkeypatch.delenv("LITMUS_LLM_BACKEND", raising=False)
    monkeypatch.delenv("LITMUS_HOSTED", raising=False)
    monkeypatch.delenv("VERCEL", raising=False)
    assert lp.backend() == "ollama"
    monkeypatch.setenv("COMMAND_CODE_API_KEY", KEY)
    assert lp.backend() == "commandcode"
    assert lp.default_model() == "deepseek/deepseek-v4.1-flash-fast"


def test_commandcode_plain_chat(use):
    llm = use("commandcode")
    r = llm.chat([{"role": "system", "content": "Be short."}, {"role": "user", "content": "Hi"}],
                 model="qwen2.5:3b", options={"temperature": 0.3, "num_predict": 50, "num_ctx": 8192})
    assert r.content == "Hello" and r.prompt_tokens == 3 and r.output_tokens == 2
    req = last()
    assert req["path"] == "/v1/chat/completions"
    assert req["headers"]["authorization"] == "Bearer " + KEY
    assert req["headers"]["commandcode-session-id"]
    b = req["body"]
    assert b["model"] == "deepseek/deepseek-v4.1-flash-fast"  # the Ollama name maps to the default
    assert b["temperature"] == 0.3 and b["max_tokens"] == 50 + 16384 and "num_ctx" not in b
    assert llm.served_model("qwen2.5:7b") == "deepseek/deepseek-v4.1-flash-fast"


def test_single_model_guard_and_override(use, monkeypatch):
    llm = use("openrouter")
    llm.chat([{"role": "user", "content": "Hi"}], model="anthropic/claude-sonnet-4-6")
    assert last()["body"]["model"] == "deepseek/deepseek-v4.1-flash"
    monkeypatch.setenv("LITMUS_LLM_SINGLE_MODEL", "0")
    llm.chat([{"role": "user", "content": "Hi"}], model="anthropic/claude-sonnet-4-6")
    assert last()["body"]["model"] == "anthropic/claude-sonnet-4-6"
    monkeypatch.setenv("LITMUS_LLM_MODEL", "deepseek/deepseek-v4.1-flash-fast")
    llm.chat([{"role": "user", "content": "Hi"}], model="qwen2.5:3b")
    assert last()["body"]["model"] == "deepseek/deepseek-v4.1-flash-fast"


def test_json_schema_with_fallback_and_fences(use):
    llm = use("openrouter")
    STATE.update(refuse_schema=True, reply='```json\n{"score": 7}\n```')
    r = llm.chat([{"role": "user", "content": "Rate"}], json_schema=SCHEMA)
    assert r.data == {"score": 7}
    first, second = STATE["requests"][-2:]
    assert first["body"]["response_format"]["type"] == "json_schema"
    assert second["body"]["response_format"] == {"type": "json_object"}
    assert "JSON" in second["body"]["messages"][0]["content"]


def test_bad_json_raises(use):
    llm = use("gemini")
    STATE["reply"] = "not json at all"
    with pytest.raises(lp.LLMError) as e:
        llm.chat([{"role": "user", "content": "Rate"}], json_schema=SCHEMA)
    assert e.value.code == "llm_bad_json"


def test_stream(use):
    llm = use("commandcode")
    assert "".join(llm.chat([{"role": "user", "content": "Hi"}], stream=True)) == "Hello"
    assert last()["body"]["stream"] is True


def test_openai_uses_max_completion_tokens_and_no_temperature(use):
    llm = use("openai")
    llm.chat([{"role": "user", "content": "Hi"}], options={"temperature": 0.2, "num_predict": 40})
    b = last()["body"]
    assert b["model"] == "gpt-5.4-mini" and b["max_completion_tokens"] == 40 + 16384
    assert "temperature" not in b and "max_tokens" not in b


def test_anthropic_messages(use):
    llm = use("anthropic")
    r = llm.chat([{"role": "system", "content": "Be short."}, {"role": "user", "content": "Hi"}],
                 options={"temperature": 0.2})
    assert r.content == "Hello" and r.prompt_tokens == 3
    req = last()
    assert req["path"] == "/v1/messages"
    assert req["headers"]["x-api-key"] == KEY and req["headers"]["anthropic-version"]
    assert "authorization" not in req["headers"]
    b = req["body"]
    assert b["system"] == "Be short." and b["messages"] == [{"role": "user", "content": "Hi"}]
    assert b["model"] == "claude-haiku-5-5" and b["max_tokens"] == 4096 and b["temperature"] == 0.2
    assert "".join(llm.chat([{"role": "user", "content": "Hi"}], stream=True)) == "Hello"
    STATE["reply"] = '{"score": 3}'
    assert llm.chat([{"role": "user", "content": "Rate"}], json_schema=SCHEMA).data == {"score": 3}


def test_missing_key(use):
    llm = use("commandcode", key=None)
    with pytest.raises(lp.LLMError) as e:
        llm.chat([{"role": "user", "content": "Hi"}])
    assert e.value.code == "llm_no_key" and e.value.status == 503
    st = llm.status()
    assert st["ok"] is False and st["backend"] == "commandcode" and "COMMANDCODE_API_KEY" in st["error"]


def test_errors_never_leak_the_key(use):
    llm = use("openrouter")
    for status, code in ((401, "llm_bad_key"), (429, "llm_unavailable"), (500, "llm_unavailable"), (402, "llm_error")):
        STATE["status"] = status
        with pytest.raises(lp.LLMError) as e:
            llm.chat([{"role": "user", "content": "Hi"}])
        assert e.value.code == code, status
        assert KEY not in e.value.message and KEY not in json.dumps(e.value.details)


def test_status_ok(use):
    st = use("commandcode").status()
    assert st["ok"] is True and st["default_model"] == "deepseek/deepseek-v4.1-flash-fast" and st["provider"] == "Command Code"
