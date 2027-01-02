"""Behavioral and property tests for JSON replies from llm_provider.chat(..., json_schema=...).

Covers both the publik gateway and the local Ollama server offline via loopback HTTP servers.
"""
from __future__ import annotations

from contextlib import contextmanager
from dataclasses import dataclass
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import sys
import threading
from typing import Any

from hypothesis import given, settings, strategies as st
import pytest

ENGINE = Path(__file__).resolve().parent.parent
if str(ENGINE) not in sys.path:
    sys.path.insert(0, str(ENGINE))

KEY = "pk_test_" + "a1" * 16  # never a real key
BACKENDS = ("publik", "ollama")
DEFAULT_PUBLIK_HEADROOM = 4096

SCHEMA: dict[str, Any] = {
    "type": "object",
    "properties": {
        "score": {"type": "integer"},
        "why": {"type": "string"},
    },
    "required": ["score", "why"],
}

ITEMS_SCHEMA: dict[str, Any] = {
    "type": "object",
    "properties": {
        "items": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {"n": {"type": "integer"}},
                "required": ["n"],
            },
        },
        "more": {"type": "string"},
    },
    "required": ["items", "more"],
}

INNER_N_SCHEMA: dict[str, Any] = {
    "type": "object",
    "properties": {"n": {"type": "integer"}},
    "required": ["n"],
}

NESTED_SCHEMA: dict[str, Any] = {
    "type": "object",
    "properties": {
        "score": {"type": "integer"},
        "why": {"type": "string"},
        "tags": {"type": "array", "items": {"type": "string"}},
        "flag": {"type": "boolean"},
        "note": {"type": ["string", "null"]},
    },
    "required": ["score", "why", "tags", "flag", "note"],
}

PROP_SCHEMA: dict[str, Any] = {
    "type": "object",
    "properties": {
        "score": {"type": "integer"},
        "why": {"type": "string"},
        "tags": {"type": "array", "items": {"type": "string"}},
        "flag": {"type": "boolean"},
    },
    "required": ["score", "why", "tags", "flag"],
}

PUBLIK_TOP_KEYS = frozenset({
    "model",
    "messages",
    "stream",
    "max_tokens",
    "max_completion_tokens",
    "temperature",
    "top_p",
    "response_format",
    "seed",
    "stop",
    "presence_penalty",
    "frequency_penalty",
    "user",
    "n",
    "tools",
    "tool_choice",
    "reasoning_effort",
    "stream_options",
    "metadata",
})

OLLAMA_CHAT_TOP_KEYS = frozenset({
    "model",
    "messages",
    "stream",
    "format",
    "options",
    "keep_alive",
    "tools",
    "think",
    "truncate",
    "logprobs",
    "top_logprobs",
})

OLLAMA_OPTION_KEYS = frozenset({
    "num_predict",
    "num_ctx",
    "temperature",
    "top_p",
    "top_k",
    "min_p",
    "typical_p",
    "tfs_z",
    "repeat_last_n",
    "repeat_penalty",
    "presence_penalty",
    "frequency_penalty",
    "mirostat",
    "mirostat_tau",
    "mirostat_eta",
    "penalize_newline",
    "seed",
    "stop",
    "num_keep",
    "num_batch",
    "num_gpu",
    "main_gpu",
    "low_vram",
    "vocab_only",
    "use_mmap",
    "use_mlock",
    "num_thread",
    "numa",
    "f16_kv",
})

MESSAGE_KEYS = frozenset({
    "role",
    "content",
    "name",
    "images",
    "tool_calls",
    "tool_call_id",
    "thinking",
})

FORBIDDEN_KEY_FRAGMENTS = ("retry", "retried", "attempt", "marker", "internal")


@dataclass(frozen=True)
class ScriptedReply:
    content: str
    finish_reason: str = "stop"


@dataclass(frozen=True)
class RecordedRequest:
    path: str
    headers: dict[str, str]
    body: dict[str, Any]


class _ScriptedState:
    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._replies: list[ScriptedReply] = []
        self._requests: list[RecordedRequest] = []

    def reset(self, replies: list[ScriptedReply]) -> None:
        with self._lock:
            self._replies = list(replies)
            self._requests = []

    def record(self, path: str, headers: dict[str, str], body: dict[str, Any]) -> None:
        with self._lock:
            self._requests.append(RecordedRequest(path=path, headers=headers, body=body))

    def next_reply(self) -> ScriptedReply:
        with self._lock:
            if self._replies:
                return self._replies.pop(0)
            return ScriptedReply(content="", finish_reason="stop")

    def requests(self) -> list[RecordedRequest]:
        with self._lock:
            return list(self._requests)


class ScriptedServer:
    """Loopback HTTP server that replays scripted replies for publik or Ollama."""

    def __init__(self, kind: str) -> None:
        self.kind = kind
        self.state = _ScriptedState()
        handler_cls = self._make_handler()
        self._httpd = ThreadingHTTPServer(("127.0.0.1", 0), handler_cls)
        self._httpd.daemon_threads = True
        self.base_url = f"http://127.0.0.1:{self._httpd.server_address[1]}"
        self._thread = threading.Thread(target=self._httpd.serve_forever, daemon=True)
        self._thread.start()

    def reset(self, replies: list[ScriptedReply]) -> None:
        self.state.reset(replies)

    @property
    def requests(self) -> list[RecordedRequest]:
        return self.state.requests()

    def close(self) -> None:
        self._httpd.shutdown()
        self._httpd.server_close()

    def _make_handler(self) -> type[BaseHTTPRequestHandler]:
        state = self.state
        kind = self.kind

        class Handler(BaseHTTPRequestHandler):
            server_version = f"fake-{kind}/1"

            def log_message(self, fmt: str, *args: Any) -> None:
                pass

            def _read_json(self) -> dict[str, Any]:
                length = int(self.headers.get("Content-Length") or 0)
                raw = self.rfile.read(length) if length else b""
                if not raw:
                    return {}
                parsed = json.loads(raw.decode("utf-8"))
                return parsed if isinstance(parsed, dict) else {}

            def _send_json(self, status: int, payload: Any) -> None:
                data = json.dumps(payload).encode("utf-8")
                self.send_response(status)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(data)))
                self.end_headers()
                self.wfile.write(data)

            def _headers_dict(self) -> dict[str, str]:
                return {k.lower(): v for k, v in self.headers.items()}

            def do_GET(self) -> None:  # noqa: N802
                path = self.path.split("?")[0]
                if kind == "ollama" and path == "/api/tags":
                    self._send_json(200, {"models": [{"name": "qwen2.5:7b", "model": "qwen2.5:7b"}]})
                    return
                if kind == "ollama" and path == "/api/version":
                    self._send_json(200, {"version": "0.6.0"})
                    return
                if kind == "ollama" and path == "/":
                    data = b"Ollama is running"
                    self.send_response(200)
                    self.send_header("Content-Type", "text/plain")
                    self.send_header("Content-Length", str(len(data)))
                    self.end_headers()
                    self.wfile.write(data)
                    return
                if kind == "publik" and path == "/api/v1/wallet":
                    self._send_json(
                        200,
                        {
                            "object": "wallet",
                            "claim_state": "claimed",
                            "balance_micros": 5_000_000,
                            "plan": {"kind": "trial"},
                        },
                    )
                    return
                self._send_json(404, {"error": {"type": "not_found", "message": "not found"}})

            def do_POST(self) -> None:  # noqa: N802
                path = self.path.split("?")[0]
                body = self._read_json()
                headers = self._headers_dict()

                if kind == "publik" and path == "/api/v1/chat/completions":
                    auth = self.headers.get("Authorization") or ""
                    token = auth[7:].strip() if auth.lower().startswith("bearer ") else ""
                    if token != KEY:
                        self._send_json(
                            401,
                            {"error": {"type": "invalid_api_key", "message": "This publik key is not valid."}},
                        )
                        return
                    state.record(path, headers, body)
                    reply = state.next_reply()
                    self._send_json(
                        200,
                        {
                            "id": "chatcmpl-mock",
                            "object": "chat.completion",
                            "model": body.get("model") or "publik-fast",
                            "choices": [
                                {
                                    "index": 0,
                                    "message": {"role": "assistant", "content": reply.content},
                                    "finish_reason": reply.finish_reason,
                                }
                            ],
                            "usage": {"prompt_tokens": 20, "completion_tokens": 9, "total_tokens": 29},
                        },
                    )
                    return

                if kind == "ollama" and path == "/api/chat":
                    state.record(path, headers, body)
                    reply = state.next_reply()
                    self._send_json(
                        200,
                        {
                            "model": body.get("model") or "qwen2.5:7b",
                            "created_at": "2026-01-01T00:00:00Z",
                            "message": {"role": "assistant", "content": reply.content},
                            "done": True,
                            "done_reason": reply.finish_reason,
                            "prompt_eval_count": 20,
                            "eval_count": 9,
                        },
                    )
                    return

                if kind == "ollama" and path == "/v1/chat/completions":
                    state.record(path, headers, body)
                    reply = state.next_reply()
                    self._send_json(
                        200,
                        {
                            "id": "chatcmpl-ollama-mock",
                            "object": "chat.completion",
                            "model": body.get("model") or "qwen2.5:7b",
                            "choices": [
                                {
                                    "index": 0,
                                    "message": {"role": "assistant", "content": reply.content},
                                    "finish_reason": reply.finish_reason,
                                }
                            ],
                            "usage": {"prompt_tokens": 20, "completion_tokens": 9, "total_tokens": 29},
                        },
                    )
                    return

                self._send_json(404, {"error": {"type": "not_found", "message": f"unknown route {path}"}})

        return Handler


@pytest.fixture(scope="module")
def servers():
    publik_server = ScriptedServer("publik")
    ollama_server = ScriptedServer("ollama")
    try:
        yield {"publik": publik_server, "ollama": ollama_server}
    finally:
        publik_server.close()
        ollama_server.close()


_MANAGED_ENV_KEYS = (
    "LITMUS_LLM_BACKEND",
    "LITMUS_PUBLIK_API",
    "LITMUS_PUBLIK_MODEL",
    "LITMUS_PUBLIK_REASONING_HEADROOM",
    "OLLAMA_HOST",
    "OLLAMA_URL",
    "OLLAMA_BASE_URL",
    "LITMUS_OLLAMA_URL",
    "LITMUS_LLM_URL",
    "LITMUS_OLLAMA_HOST",
)


@contextmanager
def backend_session(
    servers: dict[str, ScriptedServer],
    backend_name: str,
    replies: list[ScriptedReply],
    *,
    headroom: int | None = None,
):
    import llm_provider as lp

    server = servers[backend_name]
    server.reset(replies)

    saved_env = {k: os.environ.get(k) for k in _MANAGED_ENV_KEYS}
    token = None
    try:
        os.environ["LITMUS_LLM_BACKEND"] = backend_name
        os.environ.pop("LITMUS_PUBLIK_MODEL", None)
        if headroom is None:
            os.environ.pop("LITMUS_PUBLIK_REASONING_HEADROOM", None)
        else:
            os.environ["LITMUS_PUBLIK_REASONING_HEADROOM"] = str(headroom)

        if backend_name == "publik":
            os.environ["LITMUS_PUBLIK_API"] = server.base_url + "/api/v1"
            token = lp.set_request_key(KEY)
        else:
            for env_key in (
                "OLLAMA_HOST",
                "OLLAMA_URL",
                "OLLAMA_BASE_URL",
                "LITMUS_OLLAMA_URL",
                "LITMUS_LLM_URL",
                "LITMUS_OLLAMA_HOST",
            ):
                os.environ[env_key] = server.base_url
            token = lp.set_request_key(None)

        yield lp, server
    finally:
        if token is not None:
            lp.reset_request_key(token)
        for k, v in saved_env.items():
            if v is None:
                os.environ.pop(k, None)
            else:
                os.environ[k] = v


def _recorded_room(req: RecordedRequest) -> int:
    if req.body.get("max_tokens") is not None:
        return int(req.body["max_tokens"])
    if req.body.get("max_completion_tokens") is not None:
        return int(req.body["max_completion_tokens"])
    opts = req.body.get("options")
    if isinstance(opts, dict) and opts.get("num_predict") is not None:
        return int(opts["num_predict"])
    raise AssertionError(f"No token room found in request body: {req.body!r}")


def _expected_room(backend_name: str, num_predict: int, headroom: int = DEFAULT_PUBLIK_HEADROOM) -> int:
    if backend_name == "publik":
        return num_predict + headroom
    return num_predict


def _exact_json_equal(actual: Any, expected: Any) -> bool:
    if type(actual) is not type(expected):
        return False
    if isinstance(expected, dict):
        if set(actual.keys()) != set(expected.keys()):
            return False
        return all(_exact_json_equal(actual[k], expected[k]) for k in expected)
    if isinstance(expected, list):
        if len(actual) != len(expected):
            return False
        return all(_exact_json_equal(a, b) for a, b in zip(actual, expected))
    return actual == expected


def _iter_dict_keys(obj: Any):
    if isinstance(obj, dict):
        for k, v in obj.items():
            yield str(k)
            yield from _iter_dict_keys(v)
    elif isinstance(obj, list):
        for item in obj:
            yield from _iter_dict_keys(item)


def _assert_no_internal_markers(requests: list[RecordedRequest], backend_name: str) -> None:
    assert requests, "expected at least one request"
    for req in requests:
        for header_name in req.headers:
            low = header_name.lower()
            assert not low.startswith("_"), f"internal header sent: {header_name}"
            for frag in ("retry", "retried", "attempt", "marker"):
                assert frag not in low, f"internal retry header sent: {header_name}"

        for key in _iter_dict_keys(req.body):
            low = key.lower()
            assert not key.startswith("_"), f"internal marker key sent: {key!r} in {req.body!r}"
            for frag in FORBIDDEN_KEY_FRAGMENTS:
                assert frag not in low, f"internal retry key sent: {key!r} in {req.body!r}"

        if req.path == "/api/chat":
            unknown_top = set(req.body.keys()) - OLLAMA_CHAT_TOP_KEYS
            assert not unknown_top, f"unexpected Ollama /api/chat keys: {unknown_top}"
            opts = req.body.get("options")
            if isinstance(opts, dict):
                unknown_opts = set(opts.keys()) - OLLAMA_OPTION_KEYS
                assert not unknown_opts, f"unexpected Ollama option keys: {unknown_opts}"
        else:
            unknown_top = set(req.body.keys()) - PUBLIK_TOP_KEYS
            assert not unknown_top, f"unexpected chat/completions keys: {unknown_top}"

        for msg in req.body.get("messages") or []:
            assert isinstance(msg, dict)
            unknown_msg = set(msg.keys()) - MESSAGE_KEYS
            assert not unknown_msg, f"unexpected message keys: {unknown_msg}"

    if len(requests) >= 2:
        first, second = requests[0], requests[1]
        if first.path == "/api/chat" and second.path == "/api/chat":
            added_top = set(second.body.keys()) - set(first.body.keys())
            assert added_top <= {"options"}, f"retry added unexpected top-level keys: {added_top}"
            first_opts = first.body.get("options") if isinstance(first.body.get("options"), dict) else {}
            second_opts = second.body.get("options") if isinstance(second.body.get("options"), dict) else {}
            added_opts = set(second_opts.keys()) - set(first_opts.keys())
            assert added_opts <= {"num_predict", "temperature"}, f"retry added unexpected options: {added_opts}"
        else:
            added_top = set(second.body.keys()) - set(first.body.keys())
            assert added_top <= {"max_tokens", "max_completion_tokens", "temperature"}, (
                f"retry added unexpected keys ({backend_name}): {added_top}"
            )


# ---------------------------------------------------------------------------- Rule 1: wrapped JSON

@pytest.mark.parametrize("backend_name", BACKENDS)
def test_thinking_block_before_json_succeeds(servers, backend_name):
    reply = '<think>Checking clarity and tone.\nThe score should be 7.</think>\n{"score": 7, "why": "clear"}'
    with backend_session(servers, backend_name, [ScriptedReply(reply)]) as (lp, srv):
        r = lp.chat([{"role": "user", "content": "rate"}], json_schema=SCHEMA)
        assert _exact_json_equal(r.data, {"score": 7, "why": "clear"})
        assert len(srv.requests) == 1


@pytest.mark.parametrize("backend_name", BACKENDS)
def test_thinking_block_with_draft_json_is_ignored(servers, backend_name):
    reply = (
        '<think>Maybe {"score": 1, "why": "first draft"}? No, that is too low.</think>\n'
        '{"score": 7, "why": "final"}'
    )
    with backend_session(servers, backend_name, [ScriptedReply(reply)]) as (lp, srv):
        r = lp.chat([{"role": "user", "content": "rate"}], json_schema=SCHEMA)
        assert _exact_json_equal(r.data, {"score": 7, "why": "final"})
        assert len(srv.requests) == 1


@pytest.mark.parametrize("backend_name", BACKENDS)
@pytest.mark.parametrize("fence_open", ["```json", "```JSON", "```", "```javascript"])
def test_markdown_code_fence_variants_succeed(servers, backend_name, fence_open):
    reply = f'{fence_open}\n{{"score": 8, "why": "concise"}}\n```'
    with backend_session(servers, backend_name, [ScriptedReply(reply)]) as (lp, srv):
        r = lp.chat([{"role": "user", "content": "rate"}], json_schema=SCHEMA)
        assert _exact_json_equal(r.data, {"score": 8, "why": "concise"})
        assert len(srv.requests) == 1


@pytest.mark.parametrize("backend_name", BACKENDS)
@pytest.mark.parametrize(
    "reply",
    [
        'Here is my rating of the passage:\n{"score": 6, "why": "mostly clear"}',
        '{"score": 6, "why": "mostly clear"}\nHope this helps with your revision.',
        'Sure, I reviewed the text.\n{"score": 6, "why": "mostly clear"}\nLet me know if you want edits.',
    ],
)
def test_ordinary_sentences_before_and_after_json_succeed(servers, backend_name, reply):
    with backend_session(servers, backend_name, [ScriptedReply(reply)]) as (lp, srv):
        r = lp.chat([{"role": "user", "content": "rate"}], json_schema=SCHEMA)
        assert _exact_json_equal(r.data, {"score": 6, "why": "mostly clear"})
        assert len(srv.requests) == 1


@pytest.mark.parametrize("backend_name", BACKENDS)
def test_combined_wrappers_yield_exact_nested_json(servers, backend_name):
    expected = {
        "score": 9,
        "why": "well structured",
        "tags": ["clear", "direct"],
        "flag": True,
        "note": None,
    }
    reply = (
        "<think>Thinking through each criterion carefully.</think>\n"
        "Here is the structured assessment:\n"
        f"```json\n{json.dumps(expected)}\n```\n"
        "All checks are complete."
    )
    with backend_session(servers, backend_name, [ScriptedReply(reply)]) as (lp, srv):
        r = lp.chat([{"role": "user", "content": "rate"}], json_schema=NESTED_SCHEMA)
        assert _exact_json_equal(r.data, expected)
        assert len(srv.requests) == 1


# ---------------------------------------------------------------------------- Rule 2: schema-fitting piece wins

@pytest.mark.parametrize("backend_name", BACKENDS)
@pytest.mark.parametrize(
    "reply",
    [
        'See footnote [1] in paragraph two:\n{"score": 7, "why": "solid"}',
        'Earlier draft {"draft": true} was dropped. Final answer:\n{"score": 7, "why": "solid"}',
        'Wrong example {"score": "seven", "why": "bad type"}. Actual result: {"score": 7, "why": "solid"}',
    ],
)
def test_schema_fitting_json_wins_over_preceding_small_json(servers, backend_name, reply):
    with backend_session(servers, backend_name, [ScriptedReply(reply)]) as (lp, srv):
        r = lp.chat([{"role": "user", "content": "rate"}], json_schema=SCHEMA)
        assert _exact_json_equal(r.data, {"score": 7, "why": "solid"})
        assert len(srv.requests) == 1


@pytest.mark.parametrize("backend_name", BACKENDS)
def test_schema_fitting_json_wins_over_surrounding_small_json(servers, backend_name):
    reply = (
        "References [1] and [2] apply here.\n"
        '```json\n{"score": 9, "why": "strong"}\n```\n'
        'Also compare [3] and {"unused": 0}.'
    )
    with backend_session(servers, backend_name, [ScriptedReply(reply)]) as (lp, srv):
        r = lp.chat([{"role": "user", "content": "rate"}], json_schema=SCHEMA)
        assert _exact_json_equal(r.data, {"score": 9, "why": "strong"})
        assert len(srv.requests) == 1


# ---------------------------------------------------------------------------- Rule 3: plain JSON never altered

@pytest.mark.parametrize("backend_name", BACKENDS)
@pytest.mark.parametrize(
    "payload",
    [
        {"score": 5, "why": "The text literally says <think>wait</think> here."},
        {"score": 5, "why": "Contains an unclosed <think> tag inside the string."},
        {"score": 5, "why": "Keep ```\nplain code fence\n``` intact."},
        {"score": 5, "why": 'Contains ```json\n{"score": 99, "why": "trap"}\n``` inside the string.'},
        {"score": 5, "why": '<think>trap</think> and ```json\n{"score": 99, "why": "trap"}\n```'},
    ],
)
def test_plain_json_with_think_tags_and_code_fences_is_not_altered(servers, backend_name, payload):
    raw = json.dumps(payload)
    with backend_session(servers, backend_name, [ScriptedReply(raw)]) as (lp, srv):
        r = lp.chat([{"role": "user", "content": "rate"}], json_schema=SCHEMA)
        assert _exact_json_equal(r.data, payload)
        assert len(srv.requests) == 1


# ---------------------------------------------------------------------------- Rule 4: cut-off never yields inner piece

@pytest.mark.parametrize("backend_name", BACKENDS)
@pytest.mark.parametrize("schema", [ITEMS_SCHEMA, INNER_N_SCHEMA, "json"])
@pytest.mark.parametrize("finish_reason", ["length", "stop"])
def test_cutoff_reply_never_yields_inner_piece_on_failure(servers, backend_name, schema, finish_reason):
    truncated = '{"items": [{"n": 1}], "more": "trunc'
    replies = [
        ScriptedReply(truncated, finish_reason=finish_reason),
        ScriptedReply(truncated, finish_reason=finish_reason),
        ScriptedReply('{"items": [{"n": 1}], "more": "never reached"}', finish_reason="stop"),
    ]
    with backend_session(servers, backend_name, replies) as (lp, srv):
        with pytest.raises(lp.LLMError) as exc:
            lp.chat([{"role": "user", "content": "list"}], json_schema=schema, options={"num_predict": 1400})
        assert exc.value.code == "llm_bad_json"
        assert len(srv.requests) == 2


@pytest.mark.parametrize("backend_name", BACKENDS)
def test_cutoff_reply_retries_instead_of_returning_inner_piece(servers, backend_name):
    replies = [
        ScriptedReply('{"items": [{"n": 1}], "more": "trunc', finish_reason="length"),
        ScriptedReply('{"items": [{"n": 1}], "more": "complete"}', finish_reason="stop"),
    ]
    with backend_session(servers, backend_name, replies) as (lp, srv):
        r = lp.chat([{"role": "user", "content": "list"}], json_schema="json", options={"num_predict": 1400})
        assert _exact_json_equal(r.data, {"items": [{"n": 1}], "more": "complete"})
        assert len(srv.requests) == 2


@pytest.mark.parametrize("backend_name", BACKENDS)
def test_cutoff_fenced_reply_never_yields_inner_piece(servers, backend_name):
    truncated = 'Here is the JSON:\n```json\n{"items": [{"n": 1}], "more": "trunc'
    replies = [
        ScriptedReply(truncated, finish_reason="length"),
        ScriptedReply(truncated, finish_reason="length"),
    ]
    with backend_session(servers, backend_name, replies) as (lp, srv):
        with pytest.raises(lp.LLMError) as exc:
            lp.chat([{"role": "user", "content": "list"}], json_schema="json", options={"num_predict": 1400})
        assert exc.value.code == "llm_bad_json"
        assert len(srv.requests) == 2


# ---------------------------------------------------------------------------- Rule 5: single retry & room sizing

@pytest.mark.parametrize("backend_name", BACKENDS)
def test_single_retry_succeeds_after_bad_reply_with_same_room(servers, backend_name):
    replies = [
        ScriptedReply("Sorry, I cannot rate this text right now.", finish_reason="stop"),
        ScriptedReply('{"score": 7, "why": "ok"}', finish_reason="stop"),
    ]
    with backend_session(servers, backend_name, replies) as (lp, srv):
        r = lp.chat([{"role": "user", "content": "rate"}], json_schema=SCHEMA, options={"num_predict": 1400})
        assert _exact_json_equal(r.data, {"score": 7, "why": "ok"})
        assert len(srv.requests) == 2
        assert _recorded_room(srv.requests[0]) == _expected_room(backend_name, 1400)
        assert _recorded_room(srv.requests[1]) == _expected_room(backend_name, 1400)
        _assert_no_internal_markers(srv.requests, backend_name)


@pytest.mark.parametrize("backend_name", BACKENDS)
@pytest.mark.parametrize("num_predict", [600, 1400])
def test_single_retry_succeeds_after_cutoff_with_double_room(servers, backend_name, num_predict):
    replies = [
        ScriptedReply('{"score": 7, "why": "trunc', finish_reason="length"),
        ScriptedReply('{"score": 7, "why": "ok"}', finish_reason="stop"),
    ]
    with backend_session(servers, backend_name, replies) as (lp, srv):
        r = lp.chat([{"role": "user", "content": "rate"}], json_schema=SCHEMA, options={"num_predict": num_predict})
        assert _exact_json_equal(r.data, {"score": 7, "why": "ok"})
        assert len(srv.requests) == 2
        assert _recorded_room(srv.requests[0]) == _expected_room(backend_name, num_predict)
        assert _recorded_room(srv.requests[1]) == _expected_room(backend_name, num_predict * 2)
        _assert_no_internal_markers(srv.requests, backend_name)


@pytest.mark.parametrize("backend_name", BACKENDS)
def test_cutoff_during_thinking_retries_with_double_room(servers, backend_name):
    replies = [
        ScriptedReply("<think>Still weighing the paragraphs when the cap runs out", finish_reason="length"),
        ScriptedReply('{"score": 8, "why": "completed on retry"}', finish_reason="stop"),
    ]
    with backend_session(servers, backend_name, replies) as (lp, srv):
        r = lp.chat([{"role": "user", "content": "rate"}], json_schema=SCHEMA, options={"num_predict": 1400})
        assert _exact_json_equal(r.data, {"score": 8, "why": "completed on retry"})
        assert len(srv.requests) == 2
        assert _recorded_room(srv.requests[0]) == _expected_room(backend_name, 1400)
        assert _recorded_room(srv.requests[1]) == _expected_room(backend_name, 2800)
        _assert_no_internal_markers(srv.requests, backend_name)


def test_publik_room_sizing_with_zero_reasoning_headroom(servers):
    cutoff_replies = [
        ScriptedReply('{"score": 7, "why": "trunc', finish_reason="length"),
        ScriptedReply('{"score": 7, "why": "ok"}', finish_reason="stop"),
    ]
    with backend_session(servers, "publik", cutoff_replies, headroom=0) as (lp, srv):
        r = lp.chat([{"role": "user", "content": "rate"}], json_schema=SCHEMA, options={"num_predict": 1400})
        assert _exact_json_equal(r.data, {"score": 7, "why": "ok"})
        assert len(srv.requests) == 2
        assert _recorded_room(srv.requests[0]) == 1400
        assert _recorded_room(srv.requests[1]) == 2800

    bad_replies = [
        ScriptedReply("Not JSON at all.", finish_reason="stop"),
        ScriptedReply('{"score": 7, "why": "ok"}', finish_reason="stop"),
    ]
    with backend_session(servers, "publik", bad_replies, headroom=0) as (lp, srv):
        r = lp.chat([{"role": "user", "content": "rate"}], json_schema=SCHEMA, options={"num_predict": 1400})
        assert _exact_json_equal(r.data, {"score": 7, "why": "ok"})
        assert len(srv.requests) == 2
        assert _recorded_room(srv.requests[0]) == 1400
        assert _recorded_room(srv.requests[1]) == 1400


_FAILURE_REPLIES = {
    "bad": ScriptedReply("No JSON here at all.", finish_reason="stop"),
    "cut_off": ScriptedReply('{"score": 7, "why": "trunc', finish_reason="length"),
}


@pytest.mark.parametrize("backend_name", BACKENDS)
@pytest.mark.parametrize(
    ("first_kind", "second_kind"),
    [
        ("bad", "bad"),
        ("bad", "cut_off"),
        ("cut_off", "bad"),
        ("cut_off", "cut_off"),
    ],
)
def test_all_two_failure_orders_stop_at_two_requests_and_raise_llm_bad_json(
    servers, backend_name, first_kind, second_kind
):
    replies = [
        _FAILURE_REPLIES[first_kind],
        _FAILURE_REPLIES[second_kind],
        ScriptedReply('{"score": 7, "why": "should never be requested"}', finish_reason="stop"),
    ]
    with backend_session(servers, backend_name, replies) as (lp, srv):
        with pytest.raises(lp.LLMError) as exc:
            lp.chat([{"role": "user", "content": "rate"}], json_schema=SCHEMA, options={"num_predict": 1400})
        assert exc.value.code == "llm_bad_json"
        assert len(srv.requests) == 2
        expected_second = _expected_room(backend_name, 2800 if first_kind == "cut_off" else 1400)
        assert _recorded_room(srv.requests[0]) == _expected_room(backend_name, 1400)
        assert _recorded_room(srv.requests[1]) == expected_second
        _assert_no_internal_markers(srv.requests, backend_name)


@pytest.mark.parametrize("backend_name", BACKENDS)
def test_each_chat_call_gets_its_own_retry_budget(servers, backend_name):
    replies = [
        ScriptedReply("Not JSON.", finish_reason="stop"),
        ScriptedReply('{"score": 4, "why": "first call"}', finish_reason="stop"),
        ScriptedReply('{"score": 8, "why": "trunc', finish_reason="length"),
        ScriptedReply('{"score": 8, "why": "second call"}', finish_reason="stop"),
    ]
    with backend_session(servers, backend_name, replies) as (lp, srv):
        r1 = lp.chat([{"role": "user", "content": "first"}], json_schema=SCHEMA, options={"num_predict": 1000})
        r2 = lp.chat([{"role": "user", "content": "second"}], json_schema=SCHEMA, options={"num_predict": 1000})
        assert _exact_json_equal(r1.data, {"score": 4, "why": "first call"})
        assert _exact_json_equal(r2.data, {"score": 8, "why": "second call"})
        assert len(srv.requests) == 4


# ---------------------------------------------------------------------------- Rule 6: no internal retry markers

@pytest.mark.parametrize("backend_name", BACKENDS)
@pytest.mark.parametrize("first_kind", ["bad", "cut_off"])
def test_no_internal_retry_markers_sent_to_server(servers, backend_name, first_kind):
    replies = [
        _FAILURE_REPLIES[first_kind],
        ScriptedReply('{"score": 7, "why": "clean"}', finish_reason="stop"),
    ]
    caller_options = {"num_predict": 1000}
    with backend_session(servers, backend_name, replies) as (lp, srv):
        r = lp.chat([{"role": "user", "content": "rate"}], json_schema=SCHEMA, options=caller_options)
        assert _exact_json_equal(r.data, {"score": 7, "why": "clean"})
        assert len(srv.requests) == 2
        _assert_no_internal_markers(srv.requests, backend_name)
        assert caller_options == {"num_predict": 1000}


# ---------------------------------------------------------------------------- Property tests

_PROSE_ALPHABET = (
    "abcdefghijklmnopqrstuvwxyz"
    "ABCDEFGHIJKLMNOPQRSTUVWXYZ"
    "0123456789"
    " ,.;:!?'-()\n"
)

_ORDINARY_PROSE = st.text(alphabet=_PROSE_ALPHABET, min_size=1, max_size=40).filter(lambda s: s.strip() != "")

_SCHEMA_OBJECTS = st.fixed_dictionaries({
    "score": st.integers(min_value=-10_000, max_value=10_000),
    "why": st.text(max_size=40),
    "tags": st.lists(st.text(max_size=20), max_size=4),
    "flag": st.booleans(),
})

_TRICKY_STRINGS = st.sampled_from([
    "<think>",
    "</think>",
    "<think>internal reasoning</think>",
    "```",
    "```json",
    '```json\n{"trap": true}\n```',
    "{",
    "}",
    "[1]",
    '{"nested": "value"}',
])

_ARBITRARY_STRINGS = st.one_of(
    st.text(max_size=40),
    st.builds(
        lambda a, tok, b: a + tok + b,
        st.text(max_size=12),
        _TRICKY_STRINGS,
        st.text(max_size=12),
    ),
)

_JSON_PRIMITIVES = st.one_of(
    st.none(),
    st.booleans(),
    st.integers(min_value=-10**9, max_value=10**9),
    st.floats(allow_nan=False, allow_infinity=False),
    _ARBITRARY_STRINGS,
)

_JSON_VALUES = st.recursive(
    _JSON_PRIMITIVES,
    lambda children: st.one_of(
        st.lists(children, max_size=4),
        st.dictionaries(_ARBITRARY_STRINGS, children, max_size=4),
    ),
    max_leaves=10,
)

_SEQUENCE_REPLIES = {
    "good": ScriptedReply('{"score": 7, "why": "ok"}', finish_reason="stop"),
    "bad": ScriptedReply("Unable to format response.", finish_reason="stop"),
    "cut_off": ScriptedReply('{"score": 7, "why": "trunc', finish_reason="length"),
    "truncated_stop": ScriptedReply('{"items": [{"n": 1}], "more": "trunc', finish_reason="stop"),
}


@pytest.mark.parametrize("backend_name", BACKENDS)
@settings(derandomize=True, max_examples=35, deadline=None)
@given(
    obj=_SCHEMA_OBJECTS,
    use_think=st.booleans(),
    think_body=_ORDINARY_PROSE,
    use_prefix=st.booleans(),
    prefix=_ORDINARY_PROSE,
    fence_lang=st.sampled_from([None, "", "json", "JSON", "javascript"]),
    use_suffix=st.booleans(),
    suffix=_ORDINARY_PROSE,
)
def test_prop_wrapped_schema_object_roundtrips(
    servers,
    backend_name,
    obj,
    use_think,
    think_body,
    use_prefix,
    prefix,
    fence_lang,
    use_suffix,
    suffix,
):
    body = json.dumps(obj)
    if fence_lang is not None:
        body = f"```{fence_lang}\n{body}\n```"
    parts: list[str] = []
    if use_think:
        parts.append(f"<think>{think_body}</think>")
    if use_prefix:
        parts.append(prefix)
    parts.append(body)
    if use_suffix:
        parts.append(suffix)
    reply = "\n".join(parts)

    with backend_session(servers, backend_name, [ScriptedReply(reply)]) as (lp, srv):
        r = lp.chat([{"role": "user", "content": "rate"}], json_schema=PROP_SCHEMA)
        assert _exact_json_equal(r.data, obj)
        assert len(srv.requests) == 1


@pytest.mark.parametrize("backend_name", BACKENDS)
@settings(derandomize=True, max_examples=50, deadline=None)
@given(value=_JSON_VALUES)
def test_prop_plain_json_value_unaltered(servers, backend_name, value):
    raw = json.dumps(value)
    with backend_session(servers, backend_name, [ScriptedReply(raw)]) as (lp, srv):
        r = lp.chat([{"role": "user", "content": "emit"}], json_schema="json")
        assert _exact_json_equal(r.data, value)
        assert len(srv.requests) == 1


@pytest.mark.parametrize("backend_name", BACKENDS)
@settings(derandomize=True, max_examples=40, deadline=None)
@given(
    seq=st.lists(
        st.sampled_from(["good", "bad", "cut_off", "truncated_stop"]),
        min_size=2,
        max_size=6,
    )
)
def test_prop_reply_sequence_makes_at_most_two_requests(servers, backend_name, seq):
    replies = [_SEQUENCE_REPLIES[kind] for kind in seq]
    with backend_session(servers, backend_name, replies) as (lp, srv):
        if seq[0] == "good":
            r = lp.chat([{"role": "user", "content": "rate"}], json_schema=SCHEMA, options={"num_predict": 1400})
            assert _exact_json_equal(r.data, {"score": 7, "why": "ok"})
            assert len(srv.requests) == 1
        elif seq[1] == "good":
            r = lp.chat([{"role": "user", "content": "rate"}], json_schema=SCHEMA, options={"num_predict": 1400})
            assert _exact_json_equal(r.data, {"score": 7, "why": "ok"})
            assert len(srv.requests) == 2
        else:
            with pytest.raises(lp.LLMError) as exc:
                lp.chat([{"role": "user", "content": "rate"}], json_schema=SCHEMA, options={"num_predict": 1400})
            assert exc.value.code == "llm_bad_json"
            assert len(srv.requests) == 2

        assert 1 <= len(srv.requests) <= 2
        if len(srv.requests) == 2:
            expected_second = _expected_room(backend_name, 2800 if seq[0] == "cut_off" else 1400)
            assert _recorded_room(srv.requests[0]) == _expected_room(backend_name, 1400)
            assert _recorded_room(srv.requests[1]) == expected_second
        _assert_no_internal_markers(srv.requests, backend_name)
