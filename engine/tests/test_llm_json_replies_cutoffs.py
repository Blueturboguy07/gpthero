"""Behavioral and property tests for cut-off, middle-broken, and unclosed-think JSON replies.

Covers llm_provider.chat(..., json_schema=...) on both the publik gateway and the local
Ollama server (configured via LITMUS_LLM_URL) offline using loopback HTTP servers.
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

from hypothesis import assume, given, settings, strategies as st
import pytest

ENGINE = Path(__file__).resolve().parent.parent
if str(ENGINE) not in sys.path:
    sys.path.insert(0, str(ENGINE))

KEY = "pk_test_" + "a1" * 16  # never a real key
BACKENDS = ("publik", "ollama")

SCHEMA: dict[str, Any] = {
    "type": "object",
    "properties": {
        "score": {"type": "integer"},
        "why": {"type": "string"},
    },
    "required": ["score", "why"],
}

N_SCHEMA: dict[str, Any] = {
    "type": "object",
    "properties": {"n": {"type": "integer"}},
    "required": ["n"],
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

NESTED_N_SCHEMA: dict[str, Any] = {
    "type": "object",
    "properties": {
        "n": {"type": "integer"},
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
    "required": ["n"],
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
    "LITMUS_LLM_URL",
)


@contextmanager
def backend_session(
    servers: dict[str, ScriptedServer],
    backend_name: str,
    replies: list[ScriptedReply],
):
    import llm_provider as lp

    server = servers[backend_name]
    server.reset(replies)

    saved_env = {k: os.environ.get(k) for k in _MANAGED_ENV_KEYS}
    token = None
    try:
        os.environ["LITMUS_LLM_BACKEND"] = backend_name
        os.environ.pop("LITMUS_PUBLIK_MODEL", None)
        os.environ.pop("LITMUS_PUBLIK_REASONING_HEADROOM", None)

        if backend_name == "publik":
            os.environ["LITMUS_PUBLIK_API"] = server.base_url + "/api/v1"
            token = lp.set_request_key(KEY)
        else:
            os.environ["LITMUS_LLM_URL"] = server.base_url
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


def _is_complete_json(text: str) -> bool:
    try:
        json.loads(text)
        return True
    except ValueError:
        return False


# ---------------------------------------------------------------------------- Rule 1: small JSON in prefix before cut-off

@pytest.mark.parametrize("backend_name", BACKENDS)
@pytest.mark.parametrize("finish_reason", ["length", "stop"])
@pytest.mark.parametrize(
    "first_reply",
    [
        'See note [1]. {"score": 7, "why": "mostly',
        'Compare [1, 2] before rating: {"score": 7, "why": "mostly',
        'Draft {"draft": true} revised: {"score": 7, "why": "mostly',
        'See note [1].\n```json\n{"score": 7, "why": "mostly',
    ],
)
def test_prefix_small_json_before_cutoff_retries_and_succeeds(
    servers, backend_name, finish_reason, first_reply
):
    replies = [
        ScriptedReply(first_reply, finish_reason=finish_reason),
        ScriptedReply('{"score": 7, "why": "mostly clear"}', finish_reason="stop"),
    ]
    with backend_session(servers, backend_name, replies) as (lp, srv):
        r = lp.chat([{"role": "user", "content": "rate"}], json_schema=SCHEMA, options={"num_predict": 1400})
        assert _exact_json_equal(r.data, {"score": 7, "why": "mostly clear"})
        assert len(srv.requests) == 2


@pytest.mark.parametrize("backend_name", BACKENDS)
@pytest.mark.parametrize("schema", [SCHEMA, "json"])
@pytest.mark.parametrize("finish_reason", ["length", "stop"])
def test_prefix_small_json_before_cutoff_twice_raises_llm_bad_json(
    servers, backend_name, schema, finish_reason
):
    truncated = 'See note [1]. {"score": 7, "why": "mostly'
    replies = [
        ScriptedReply(truncated, finish_reason=finish_reason),
        ScriptedReply(truncated, finish_reason=finish_reason),
        ScriptedReply('{"score": 7, "why": "never requested"}', finish_reason="stop"),
    ]
    with backend_session(servers, backend_name, replies) as (lp, srv):
        with pytest.raises(lp.LLMError) as exc:
            lp.chat([{"role": "user", "content": "rate"}], json_schema=schema, options={"num_predict": 1400})
        assert exc.value.code == "llm_bad_json"
        assert len(srv.requests) == 2


@pytest.mark.parametrize("backend_name", BACKENDS)
@pytest.mark.parametrize("finish_reason", ["length", "stop"])
def test_prefix_small_json_before_cutoff_json_mode_retries_and_succeeds(
    servers, backend_name, finish_reason
):
    replies = [
        ScriptedReply('See note [1]. {"score": 7, "why": "mostly', finish_reason=finish_reason),
        ScriptedReply('{"score": 7, "why": "complete"}', finish_reason="stop"),
    ]
    with backend_session(servers, backend_name, replies) as (lp, srv):
        r = lp.chat([{"role": "user", "content": "rate"}], json_schema="json", options={"num_predict": 1400})
        assert _exact_json_equal(r.data, {"score": 7, "why": "complete"})
        assert len(srv.requests) == 2


# ---------------------------------------------------------------------------- Rule 2: cut-off never yields schema-fitting inner piece

@pytest.mark.parametrize("backend_name", BACKENDS)
@pytest.mark.parametrize("finish_reason", ["length", "stop"])
@pytest.mark.parametrize(
    "truncated",
    [
        '{"n": {"n": 1}, "more": "trun',
        '{"items": [{"n": 1}], "more": "trunc',
        '{"outer": {"inner": {"n": 1}}, "tail": "trunc',
        '{"items": [{"n": 1}, {"n": 2}], "more": "trunc',
        'Here is the result:\n```json\n{"n": {"n": 1}, "more": "trun',
        '[{"n": 1}, {"n": 2',
    ],
)
def test_cutoff_never_yields_schema_fitting_inner_piece_retries_and_succeeds(
    servers, backend_name, finish_reason, truncated
):
    replies = [
        ScriptedReply(truncated, finish_reason=finish_reason),
        ScriptedReply('{"n": 42}', finish_reason="stop"),
    ]
    with backend_session(servers, backend_name, replies) as (lp, srv):
        r = lp.chat([{"role": "user", "content": "count"}], json_schema=N_SCHEMA, options={"num_predict": 1400})
        assert _exact_json_equal(r.data, {"n": 42})
        assert len(srv.requests) == 2


@pytest.mark.parametrize("backend_name", BACKENDS)
@pytest.mark.parametrize("finish_reason", ["length", "stop"])
@pytest.mark.parametrize("schema", [N_SCHEMA, ITEMS_SCHEMA, "json"])
@pytest.mark.parametrize(
    "truncated",
    [
        '{"n": {"n": 1}, "more": "trun',
        '{"items": [{"n": 1}], "more": "trunc',
    ],
)
def test_cutoff_never_yields_schema_fitting_inner_piece_twice_raises_llm_bad_json(
    servers, backend_name, finish_reason, schema, truncated
):
    replies = [
        ScriptedReply(truncated, finish_reason=finish_reason),
        ScriptedReply(truncated, finish_reason=finish_reason),
        ScriptedReply('{"n": 42}', finish_reason="stop"),
    ]
    with backend_session(servers, backend_name, replies) as (lp, srv):
        with pytest.raises(lp.LLMError) as exc:
            lp.chat([{"role": "user", "content": "count"}], json_schema=schema, options={"num_predict": 1400})
        assert exc.value.code == "llm_bad_json"
        assert len(srv.requests) == 2


# ---------------------------------------------------------------------------- Rule 3: middle-broken outer object never yields inner piece

@pytest.mark.parametrize("backend_name", BACKENDS)
@pytest.mark.parametrize(
    "broken",
    [
        '{"items": [{"n": 1}] oops "more": 2}',
        '{"n": {"n": 1} oops "more": 2}',
        '{"a": {"n": 1}, : 2}',
        '{"items": [{"n": 1}], "other": {"n": 2} oops}',
        'Result:\n```json\n{"items": [{"n": 1}] oops "more": 2}\n```',
    ],
)
def test_middle_broken_outer_object_retries_instead_of_yielding_inner_piece(
    servers, backend_name, broken
):
    replies = [
        ScriptedReply(broken, finish_reason="stop"),
        ScriptedReply('{"n": 99}', finish_reason="stop"),
    ]
    with backend_session(servers, backend_name, replies) as (lp, srv):
        r = lp.chat([{"role": "user", "content": "count"}], json_schema=N_SCHEMA, options={"num_predict": 1400})
        assert _exact_json_equal(r.data, {"n": 99})
        assert len(srv.requests) == 2


@pytest.mark.parametrize("backend_name", BACKENDS)
@pytest.mark.parametrize("schema", [N_SCHEMA, ITEMS_SCHEMA, "json"])
@pytest.mark.parametrize(
    "broken",
    [
        '{"items": [{"n": 1}] oops "more": 2}',
        '{"n": {"n": 1} oops "more": 2}',
    ],
)
def test_middle_broken_outer_object_twice_raises_llm_bad_json(
    servers, backend_name, schema, broken
):
    replies = [
        ScriptedReply(broken, finish_reason="stop"),
        ScriptedReply(broken, finish_reason="stop"),
        ScriptedReply('{"n": 99}', finish_reason="stop"),
    ]
    with backend_session(servers, backend_name, replies) as (lp, srv):
        with pytest.raises(lp.LLMError) as exc:
            lp.chat([{"role": "user", "content": "count"}], json_schema=schema, options={"num_predict": 1400})
        assert exc.value.code == "llm_bad_json"
        assert len(srv.requests) == 2


# ---------------------------------------------------------------------------- Rule 4: thinking text without opening tag

@pytest.mark.parametrize("backend_name", BACKENDS)
@pytest.mark.parametrize(
    "reply",
    [
        'Checking clarity and flow.\nThe score should be 7.\n</think>\n{"score": 7, "why": "clear"}',
        'Checking clarity and flow.</think>{"score": 7, "why": "clear"}',
        'Reasoning about the passage.\n</think>\nHere is the rating:\n```json\n{"score": 7, "why": "clear"}\n```',
    ],
)
def test_thinking_without_opening_tag_gives_json_after_close_tag(servers, backend_name, reply):
    with backend_session(servers, backend_name, [ScriptedReply(reply)]) as (lp, srv):
        r = lp.chat([{"role": "user", "content": "rate"}], json_schema=SCHEMA)
        assert _exact_json_equal(r.data, {"score": 7, "why": "clear"})
        assert len(srv.requests) == 1


@pytest.mark.parametrize("backend_name", BACKENDS)
@pytest.mark.parametrize(
    "reply",
    [
        'First thought {"score": 1, "why": "draft"}, wait no, that is too harsh.\n</think>\n{"score": 8, "why": "final"}',
        (
            'Draft 1: {"score": 1, "why": "first"}. '
            'Draft 2: {"score": 2, "why": "second"}.\n'
            '</think>\n```json\n{"score": 8, "why": "final"}\n```'
        ),
        'Maybe {"score": 1, "why": "draft"}? Let me revise.\n</think>\nSure, here it is:\n{"score": 8, "why": "final"}',
        'Abandoned attempt {"score": 1, "why": "broken\nWait, restart.\n</think>\n{"score": 8, "why": "final"}',
    ],
)
def test_thinking_without_opening_tag_ignores_schema_fitting_draft_json(servers, backend_name, reply):
    with backend_session(servers, backend_name, [ScriptedReply(reply)]) as (lp, srv):
        r = lp.chat([{"role": "user", "content": "rate"}], json_schema=SCHEMA)
        assert _exact_json_equal(r.data, {"score": 8, "why": "final"})
        assert len(srv.requests) == 1


@pytest.mark.parametrize("backend_name", BACKENDS)
def test_thinking_without_opening_tag_json_mode_gives_json_after_close_tag(servers, backend_name):
    reply = 'Draft {"draft": 1} looks off.\n</think>\n{"final": 2}'
    with backend_session(servers, backend_name, [ScriptedReply(reply)]) as (lp, srv):
        r = lp.chat([{"role": "user", "content": "emit"}], json_schema="json")
        assert _exact_json_equal(r.data, {"final": 2})
        assert len(srv.requests) == 1


@pytest.mark.parametrize("backend_name", BACKENDS)
@pytest.mark.parametrize("finish_reason", ["length", "stop"])
def test_thinking_without_opening_tag_followed_by_cutoff_does_not_return_draft(
    servers, backend_name, finish_reason
):
    replies = [
        ScriptedReply(
            'Draft {"score": 1, "why": "draft"}.\n</think>\n{"score": 8, "why": "trunc',
            finish_reason=finish_reason,
        ),
        ScriptedReply('{"score": 8, "why": "final"}', finish_reason="stop"),
    ]
    with backend_session(servers, backend_name, replies) as (lp, srv):
        r = lp.chat([{"role": "user", "content": "rate"}], json_schema=SCHEMA, options={"num_predict": 1400})
        assert _exact_json_equal(r.data, {"score": 8, "why": "final"})
        assert len(srv.requests) == 2


@pytest.mark.parametrize("backend_name", BACKENDS)
def test_plain_json_containing_closing_think_tag_in_string_is_preserved(servers, backend_name):
    payload = {"score": 5, "why": "mentions </think> literally"}
    with backend_session(servers, backend_name, [ScriptedReply(json.dumps(payload))]) as (lp, srv):
        r = lp.chat([{"role": "user", "content": "rate"}], json_schema=SCHEMA)
        assert _exact_json_equal(r.data, payload)
        assert len(srv.requests) == 1


# ---------------------------------------------------------------------------- Rule 5: property tests

_PROSE_ALPHABET = (
    "abcdefghijklmnopqrstuvwxyz"
    "ABCDEFGHIJKLMNOPQRSTUVWXYZ"
    "0123456789"
    " ,.;:!?'-()"
)

_ORDINARY_PROSE = st.text(alphabet=_PROSE_ALPHABET, min_size=1, max_size=32).filter(lambda s: s.strip() != "")

_SAFE_STR = st.text(max_size=35).filter(lambda s: "</think>" not in s.lower())

_SMALL_JSON_PIECES = st.one_of(
    st.sampled_from([
        "[1]",
        "[1, 2]",
        "[]",
        "{}",
        '{"note": 1}',
        '{"draft": true}',
        '{"score": "seven", "why": "wrong type"}',
    ]),
    st.lists(st.integers(min_value=-20, max_value=20), min_size=1, max_size=3).map(json.dumps),
    st.fixed_dictionaries({"note": st.integers(min_value=-20, max_value=20)}).map(json.dumps),
)

_PREFIX_SENTENCES = st.one_of(
    st.just(""),
    st.builds(lambda p, sep: f"{p}{sep}", _ORDINARY_PROSE, st.sampled_from([" ", "\n"])),
    st.builds(
        lambda p, piece, sep: f"{p} {piece}.{sep}",
        _ORDINARY_PROSE,
        _SMALL_JSON_PIECES,
        st.sampled_from([" ", "\n"]),
    ),
    st.builds(
        lambda before, piece, after, sep: f"{before} {piece} {after}{sep}",
        _ORDINARY_PROSE,
        _SMALL_JSON_PIECES,
        _ORDINARY_PROSE,
        st.sampled_from([" ", "\n"]),
    ),
)

_PROP_OBJECTS = st.fixed_dictionaries({
    "score": st.integers(min_value=-10_000, max_value=10_000),
    "why": _SAFE_STR,
    "tags": st.lists(_SAFE_STR, max_size=4),
    "flag": st.booleans(),
})


@pytest.mark.parametrize("backend_name", BACKENDS)
@settings(derandomize=True, max_examples=40, deadline=None)
@given(
    obj=_PROP_OBJECTS,
    prefix=_PREFIX_SENTENCES,
    finish_reason=st.sampled_from(["length", "stop"]),
    data=st.data(),
)
def test_prop_cutoff_schema_object_with_optional_prefix_always_retries(
    servers,
    backend_name,
    obj,
    prefix,
    finish_reason,
    data,
):
    obj_json = json.dumps(obj)
    cut = data.draw(st.integers(min_value=1, max_value=len(obj_json) - 1))
    fragment = obj_json[:cut]
    truncated = prefix + fragment
    assume(not _is_complete_json(fragment))
    assume(not _is_complete_json(truncated))

    recovery_obj = {
        "score": obj["score"] + 1,
        "why": "recovered on second request",
        "tags": ["retry"],
        "flag": not obj["flag"],
    }
    replies = [
        ScriptedReply(truncated, finish_reason=finish_reason),
        ScriptedReply(json.dumps(recovery_obj), finish_reason="stop"),
    ]
    with backend_session(servers, backend_name, replies) as (lp, srv):
        r = lp.chat([{"role": "user", "content": "rate"}], json_schema=PROP_SCHEMA, options={"num_predict": 1400})
        assert len(srv.requests) == 2
        assert _exact_json_equal(r.data, recovery_obj)


@pytest.mark.parametrize("backend_name", BACKENDS)
@settings(derandomize=True, max_examples=35, deadline=None)
@given(
    outer_n=st.integers(min_value=-1000, max_value=1000),
    inner_ns=st.lists(st.integers(min_value=-1000, max_value=1000), min_size=1, max_size=3),
    more=_SAFE_STR,
    prefix=_PREFIX_SENTENCES,
    finish_reason=st.sampled_from(["length", "stop"]),
    data=st.data(),
)
def test_prop_cutoff_nested_schema_object_with_optional_prefix_always_retries(
    servers,
    backend_name,
    outer_n,
    inner_ns,
    more,
    prefix,
    finish_reason,
    data,
):
    obj = {
        "n": outer_n,
        "items": [{"n": x} for x in inner_ns],
        "more": more,
    }
    obj_json = json.dumps(obj)
    cut = data.draw(st.integers(min_value=1, max_value=len(obj_json) - 1))
    fragment = obj_json[:cut]
    truncated = prefix + fragment
    assume(not _is_complete_json(fragment))
    assume(not _is_complete_json(truncated))

    fresh_n = max(abs(outer_n), *(abs(x) for x in inner_ns)) + 1
    recovery_obj = {"n": fresh_n, "items": [], "more": "recovered"}
    replies = [
        ScriptedReply(truncated, finish_reason=finish_reason),
        ScriptedReply(json.dumps(recovery_obj), finish_reason="stop"),
    ]
    with backend_session(servers, backend_name, replies) as (lp, srv):
        r = lp.chat(
            [{"role": "user", "content": "count"}],
            json_schema=NESTED_N_SCHEMA,
            options={"num_predict": 1400},
        )
        assert len(srv.requests) == 2
        assert _exact_json_equal(r.data, recovery_obj)
