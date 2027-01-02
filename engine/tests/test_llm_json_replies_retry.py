"""Behavioral tests for retry request invariants, limit sizing, cleanliness, and immutability
in llm_provider.chat(..., json_schema=...).

Covers both the publik gateway and the local Ollama server offline via loopback HTTP servers.
"""
from __future__ import annotations

from contextlib import contextmanager
import copy
from dataclasses import dataclass
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import random
import sys
import threading
from typing import Any

import pytest

ENGINE = Path(__file__).resolve().parent.parent
if str(ENGINE) not in sys.path:
    sys.path.insert(0, str(ENGINE))

KEY = "pk_test_" + "a1" * 16  # never a real key
BACKENDS = ("publik", "ollama")
DEFAULT_PUBLIK_HEADROOM = 4096
DEFAULT_PUBLIK_MODEL = "publik-fast"
DEFAULT_OLLAMA_MODEL = "qwen2.5:7b"

_PUBLIK_VENDORS = (
    "anthropic",
    "openai",
    "google",
    "mistral",
    "deepseek",
    "cohere",
)

_MODEL_WORDS = (
    "amber",
    "cedar",
    "delta",
    "ember",
    "flint",
    "grove",
    "hazel",
    "ivory",
    "jasper",
    "kestrel",
    "linden",
    "marble",
)

_PROSE_WORDS = (
    "summary",
    "draft",
    "review",
    "candidate",
    "result",
    "notes",
    "checked",
    "updated",
    "section",
    "final",
    "record",
    "output",
    "context",
    "detail",
    "step",
)

_FIELD_STEMS = (
    "title",
    "metric",
    "status",
    "count",
    "label",
    "active",
    "tags",
    "detail",
    "score",
    "rank",
    "topic",
    "bucket",
)

_TEMPERATURE_CHOICES = (0.05, 0.13, 0.27, 0.34, 0.42, 0.56, 0.63, 0.78, 0.84, 0.91)
_NUM_CTX_CHOICES = (4096, 5120, 6144, 7168, 8192, 10240, 12288, 16384)
_KEEP_ALIVE_CHOICES = ("45s", "90s", "3m", "7m", "12m", "18m", "25m", "1h")

NON_CUTOFF_FAILURE_KINDS = (
    "prose_only",
    "empty_stop",
    "truncated_stop",
    "wrong_shape_fenced",
    "wrong_shape_prose",
)

CUTOFF_FAILURE_KINDS = (
    "truncated_json_length",
    "truncated_think_length",
    "truncated_fenced_length",
    "empty_length",
)


@dataclass(frozen=True)
class ScriptedReply:
    content: str
    finish_reason: str = "stop"


@dataclass(frozen=True)
class RecordedRequest:
    path: str
    headers: dict[str, str]
    body: dict[str, Any]


@dataclass
class CallInputs:
    model: str
    messages: list[dict[str, Any]]
    schema: dict[str, Any]
    options: dict[str, Any]
    temperature: float
    num_ctx: int
    num_predict: int
    keep_alive: str | None
    valid_payload: dict[str, Any]
    wrong_payload: dict[str, Any]


class _ScriptedState:
    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._replies: list[ScriptedReply] = []
        self._requests: list[RecordedRequest] = []
        self._expected_key: str = KEY

    def reset(self, replies: list[ScriptedReply], *, expected_key: str = KEY) -> None:
        with self._lock:
            self._replies = list(replies)
            self._requests = []
            self._expected_key = expected_key

    def expected_key(self) -> str:
        with self._lock:
            return self._expected_key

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

    def reset(self, replies: list[ScriptedReply], *, expected_key: str = KEY) -> None:
        self.state.reset(replies, expected_key=expected_key)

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
                raw_path = self.path
                route_path = raw_path.split("?")[0]
                body = self._read_json()
                headers = self._headers_dict()

                if kind == "publik" and route_path == "/api/v1/chat/completions":
                    auth = self.headers.get("Authorization") or ""
                    token = auth[7:].strip() if auth.lower().startswith("bearer ") else ""
                    if token != state.expected_key():
                        self._send_json(
                            401,
                            {"error": {"type": "invalid_api_key", "message": "This publik key is not valid."}},
                        )
                        return
                    state.record(raw_path, headers, body)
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

                if kind == "ollama" and route_path == "/api/chat":
                    state.record(raw_path, headers, body)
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

                if kind == "ollama" and route_path == "/v1/chat/completions":
                    state.record(raw_path, headers, body)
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

                self._send_json(404, {"error": {"type": "not_found", "message": f"unknown route {route_path}"}})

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
    "LITMUS_LLM_SINGLE_MODEL",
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
    api_key: str = KEY,
    single_model: str | None = "0",
):
    import llm_provider as lp

    server = servers[backend_name]
    server.reset(replies, expected_key=api_key)

    saved_env = {k: os.environ.get(k) for k in _MANAGED_ENV_KEYS}
    token = None
    try:
        os.environ["LITMUS_LLM_BACKEND"] = backend_name
        os.environ.pop("LITMUS_PUBLIK_MODEL", None)
        if single_model is None:
            os.environ.pop("LITMUS_LLM_SINGLE_MODEL", None)
        else:
            os.environ["LITMUS_LLM_SINGLE_MODEL"] = single_model
        if headroom is None:
            os.environ.pop("LITMUS_PUBLIK_REASONING_HEADROOM", None)
        else:
            os.environ["LITMUS_PUBLIK_REASONING_HEADROOM"] = str(headroom)

        if backend_name == "publik":
            os.environ["LITMUS_PUBLIK_API"] = server.base_url + "/api/v1"
            token = lp.set_request_key(api_key)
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


# ---------------------------------------------------------------------------- Comparison and assertion helpers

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


def _length_limit_field(req: RecordedRequest) -> tuple[str, int]:
    if req.body.get("max_tokens") is not None:
        return ("max_tokens", int(req.body["max_tokens"]))
    if req.body.get("max_completion_tokens") is not None:
        return ("max_completion_tokens", int(req.body["max_completion_tokens"]))
    opts = req.body.get("options")
    if isinstance(opts, dict) and opts.get("num_predict") is not None:
        return ("options.num_predict", int(opts["num_predict"]))
    raise AssertionError(f"No length limit found in request body: {req.body!r}")


def _with_length_limit(body: dict[str, Any], field_name: str, value: int) -> dict[str, Any]:
    updated = copy.deepcopy(body)
    if field_name == "options.num_predict":
        opts = updated.get("options")
        assert isinstance(opts, dict), f"Expected options dict in body: {updated!r}"
        opts["num_predict"] = value
    else:
        updated[field_name] = value
    return updated


def _expected_room(backend_name: str, num_predict: int, headroom: int = DEFAULT_PUBLIK_HEADROOM) -> int:
    if backend_name == "publik":
        return num_predict + headroom
    return num_predict


def _iter_dict_key_paths(obj: Any, prefix: str = ""):
    if isinstance(obj, dict):
        for k, v in obj.items():
            key_str = str(k)
            path = f"{prefix}.{key_str}" if prefix else key_str
            yield key_str, path
            yield from _iter_dict_key_paths(v, path)
    elif isinstance(obj, list):
        for idx, item in enumerate(obj):
            path = f"{prefix}[{idx}]"
            yield from _iter_dict_key_paths(item, path)


def _assert_no_underscore_keys(requests: list[RecordedRequest]) -> None:
    assert requests, "expected at least one recorded request"
    for req_idx, req in enumerate(requests):
        for key, key_path in _iter_dict_key_paths(req.body):
            assert not key.startswith("_"), (
                f"request {req_idx} body contains underscore key {key!r} at {key_path}: {req.body!r}"
            )


def _assert_caller_inputs_unchanged(
    inputs: CallInputs,
    messages_snapshot: list[dict[str, Any]],
    options_snapshot: dict[str, Any],
    schema_snapshot: dict[str, Any],
) -> None:
    assert _exact_json_equal(inputs.messages, messages_snapshot), (
        f"caller messages mutated: before={messages_snapshot!r}, after={inputs.messages!r}"
    )
    assert _exact_json_equal(inputs.options, options_snapshot), (
        f"caller options mutated: before={options_snapshot!r}, after={inputs.options!r}"
    )
    assert _exact_json_equal(inputs.schema, schema_snapshot), (
        f"caller schema mutated: before={schema_snapshot!r}, after={inputs.schema!r}"
    )


def _assert_request_sent_fields(
    req: RecordedRequest,
    backend_name: str,
    inputs: CallInputs,
    *,
    api_key: str = KEY,
    headroom: int = DEFAULT_PUBLIK_HEADROOM,
    expected_model: str | None = None,
) -> None:
    target_model = inputs.model if expected_model is None else expected_model
    assert req.body.get("model") == target_model, (
        f"expected model {target_model!r}, got {req.body.get('model')!r}"
    )

    sent_messages = req.body.get("messages")
    assert isinstance(sent_messages, list) and len(sent_messages) >= len(inputs.messages)
    for orig_msg in inputs.messages:
        assert any(
            isinstance(m, dict)
            and m.get("role") == orig_msg["role"]
            and orig_msg["content"] in str(m.get("content", ""))
            for m in sent_messages
        ), f"caller message {orig_msg!r} missing from sent messages {sent_messages!r}"

    _, limit = _length_limit_field(req)
    assert limit == _expected_room(backend_name, inputs.num_predict, headroom), (
        f"expected initial limit {_expected_room(backend_name, inputs.num_predict, headroom)}, got {limit}"
    )

    route_path = req.path.split("?")[0]
    if route_path == "/api/chat":
        assert "format" in req.body, f"expected schema in 'format' field: {req.body!r}"
        opts = req.body.get("options")
        assert isinstance(opts, dict), f"expected options dict in Ollama request: {req.body!r}"
        assert opts.get("temperature") == inputs.temperature
        assert opts.get("num_ctx") == inputs.num_ctx
        assert opts.get("num_predict") == inputs.num_predict
        if inputs.keep_alive is not None:
            assert req.body.get("keep_alive") == inputs.keep_alive
    else:
        assert "response_format" in req.body, f"expected schema in 'response_format' field: {req.body!r}"
        assert req.body.get("temperature") == inputs.temperature

    if backend_name == "publik":
        assert req.headers.get("authorization") == f"Bearer {api_key}"


def _assert_retry_requests_match(
    requests: list[RecordedRequest],
    backend_name: str,
    inputs: CallInputs,
    *,
    cut_off: bool,
    api_key: str = KEY,
    headroom: int = DEFAULT_PUBLIK_HEADROOM,
    expected_model: str | None = None,
) -> None:
    assert len(requests) == 2, f"expected exactly 2 requests, got {len(requests)}"
    _assert_no_underscore_keys(requests)

    first, second = requests[0], requests[1]
    _assert_request_sent_fields(
        first,
        backend_name,
        inputs,
        api_key=api_key,
        headroom=headroom,
        expected_model=expected_model,
    )

    # Same address and sign-in header across both attempts.
    assert second.path == first.path, f"request path changed: {first.path!r} -> {second.path!r}"
    assert second.headers.get("host") == first.headers.get("host"), (
        f"request host changed: {first.headers.get('host')!r} -> {second.headers.get('host')!r}"
    )
    assert second.headers.get("authorization") == first.headers.get("authorization"), (
        "sign-in header changed between first request and retry"
    )
    if backend_name == "publik":
        assert second.headers.get("authorization") == f"Bearer {api_key}"

    # Verify B7 length limit sizing and B6 full body equality.
    field1, limit1 = _length_limit_field(first)
    field2, limit2 = _length_limit_field(second)
    assert field2 == field1, f"length limit field changed: {field1!r} -> {field2!r}"

    expected_first_limit = _expected_room(backend_name, inputs.num_predict, headroom)
    expected_second_limit = _expected_room(
        backend_name,
        inputs.num_predict * 2 if cut_off else inputs.num_predict,
        headroom,
    )
    assert limit1 == expected_first_limit, f"first limit {limit1} != expected {expected_first_limit}"
    assert limit2 == expected_second_limit, f"second limit {limit2} != expected {expected_second_limit}"

    if cut_off:
        expected_second_body = _with_length_limit(first.body, field1, expected_second_limit)
        assert _exact_json_equal(second.body, expected_second_body), (
            f"retry body differed outside length limit:\nfirst={first.body!r}\nsecond={second.body!r}"
        )
    else:
        assert _exact_json_equal(second.body, first.body), (
            f"non-cutoff retry body differed from first request:\nfirst={first.body!r}\nsecond={second.body!r}"
        )


# ---------------------------------------------------------------------------- Deterministic fixed-seed generators

def _make_prose(rng: random.Random, min_words: int = 3, max_words: int = 8) -> str:
    count = rng.randint(min_words, max_words)
    words = [rng.choice(_PROSE_WORDS) for _ in range(count)]
    ending = rng.choice((".", ":", "!"))
    return " ".join(words).capitalize() + ending


def _make_model_name(backend_name: str, rng: random.Random) -> str:
    word = rng.choice(_MODEL_WORDS)
    if backend_name == "publik":
        vendor = rng.choice(_PUBLIK_VENDORS)
        return f"{vendor}/custom-{word}-{rng.randint(100, 999)}"
    return f"custom-{word}:{rng.randint(3, 32)}b-{rng.randint(10, 99)}"


def _fits_schema(value: Any, schema: dict[str, Any]) -> bool:
    expected_type = schema.get("type")
    if expected_type == "object":
        if not isinstance(value, dict):
            return False
        for req_key in schema.get("required", ()):
            if req_key not in value:
                return False
        props = schema.get("properties", {})
        for key, prop_schema in props.items():
            if key in value and not _fits_schema(value[key], prop_schema):
                return False
        return True
    if expected_type == "array":
        if not isinstance(value, list):
            return False
        item_schema = schema.get("items")
        if isinstance(item_schema, dict):
            return all(_fits_schema(item, item_schema) for item in value)
        return True
    if expected_type == "string":
        return isinstance(value, str)
    if expected_type == "integer":
        return isinstance(value, int) and not isinstance(value, bool)
    if expected_type == "boolean":
        return isinstance(value, bool)
    return True


def _make_fake_api_key(rng: random.Random) -> str:
    return "pk_test_" + "".join(rng.choice("0123456789abcdef") for _ in range(32))  # never a real key


def _make_messages(rng: random.Random, case_id: str) -> list[dict[str, Any]]:
    messages: list[dict[str, Any]] = []
    if rng.choice((True, False)):
        messages.append({
            "role": "system",
            "content": f"Structured evaluator {case_id}. {_make_prose(rng)}",
        })
    messages.append({
        "role": "user",
        "content": f"Evaluate case {case_id}: {_make_prose(rng)}",
    })
    if rng.choice((True, False)):
        messages.append({
            "role": "assistant",
            "content": f"Acknowledged {case_id}: {_make_prose(rng)}",
        })
        messages.append({
            "role": "user",
            "content": f"Finalize case {case_id}: {_make_prose(rng)}",
        })
    return messages


def _make_schema_and_payloads(
    rng: random.Random,
    case_id: str,
) -> tuple[dict[str, Any], dict[str, Any], dict[str, Any]]:
    field_count = rng.randint(3, 5)
    stems = rng.sample(_FIELD_STEMS, field_count)
    type_pool = ("string", "integer", "boolean", "string_array", "nested_object")

    properties: dict[str, Any] = {}
    required: list[str] = []
    valid: dict[str, Any] = {}
    field_kinds: dict[str, str] = {}

    for idx, stem in enumerate(stems):
        key = f"{stem}{idx}"
        kind = type_pool[idx % len(type_pool)] if idx < 2 else rng.choice(type_pool)
        required.append(key)
        field_kinds[key] = kind

        if kind == "string":
            properties[key] = {"type": "string"}
            valid[key] = f"{case_id}-{stem}-{rng.randint(10, 999)}"
        elif kind == "integer":
            properties[key] = {"type": "integer"}
            valid[key] = rng.randint(1, 500)
        elif kind == "boolean":
            properties[key] = {"type": "boolean"}
            valid[key] = rng.choice((True, False))
        elif kind == "string_array":
            properties[key] = {"type": "array", "items": {"type": "string"}}
            valid[key] = [f"{stem}-item-{rng.randint(1, 99)}" for _ in range(rng.randint(1, 3))]
        else:
            properties[key] = {
                "type": "object",
                "properties": {
                    "code": {"type": "string"},
                    "rank": {"type": "integer"},
                },
                "required": ["code", "rank"],
            }
            valid[key] = {
                "code": f"{case_id}-nested-{rng.randint(10, 99)}",
                "rank": rng.randint(1, 20),
            }

    schema: dict[str, Any] = {
        "type": "object",
        "properties": properties,
        "required": required,
    }

    wrong = copy.deepcopy(valid)
    if rng.choice((True, False)):
        del wrong[rng.choice(required)]
    else:
        bad_key = rng.choice(required)
        bad_kind = field_kinds[bad_key]
        if bad_kind == "integer":
            wrong[bad_key] = "not-an-integer"
        elif bad_kind == "string":
            wrong[bad_key] = rng.randint(100, 999)
        elif bad_kind == "boolean":
            wrong[bad_key] = "not-a-boolean"
        elif bad_kind == "string_array":
            wrong[bad_key] = "not-an-array"
        else:
            wrong[bad_key] = "not-an-object"

    assert _fits_schema(valid, schema), f"generated valid payload does not fit schema: {valid!r}"
    assert not _fits_schema(wrong, schema), f"generated wrong payload unexpectedly fits schema: {wrong!r}"
    return schema, valid, wrong


def _make_call_inputs(backend_name: str, rng: random.Random, case_id: str) -> CallInputs:
    model = _make_model_name(backend_name, rng)
    messages = _make_messages(rng, case_id)
    schema, valid_payload, wrong_payload = _make_schema_and_payloads(rng, case_id)
    temperature = rng.choice(_TEMPERATURE_CHOICES)
    num_ctx = rng.choice(_NUM_CTX_CHOICES)
    num_predict = rng.randint(450, 1750)
    if num_predict in (512, 1000, 1024, 1400, 1500):
        num_predict += 37
    keep_alive = rng.choice(_KEEP_ALIVE_CHOICES) if backend_name == "ollama" else None
    options: dict[str, Any] = {
        "temperature": temperature,
        "num_ctx": num_ctx,
        "num_predict": num_predict,
    }
    return CallInputs(
        model=model,
        messages=messages,
        schema=schema,
        options=options,
        temperature=temperature,
        num_ctx=num_ctx,
        num_predict=num_predict,
        keep_alive=keep_alive,
        valid_payload=valid_payload,
        wrong_payload=wrong_payload,
    )


def _make_unusable_reply(inputs: CallInputs, kind: str, rng: random.Random) -> ScriptedReply:
    raw_valid = json.dumps(inputs.valid_payload)
    cut = raw_valid[: max(6, len(raw_valid) // 2)]

    if kind == "prose_only":
        return ScriptedReply(f"{_make_prose(rng)} Unable to return JSON right now.", finish_reason="stop")
    if kind == "empty_stop":
        return ScriptedReply("", finish_reason="stop")
    if kind == "truncated_stop":
        return ScriptedReply(cut, finish_reason="stop")
    if kind == "wrong_shape_fenced":
        return ScriptedReply(f"```json\n{json.dumps(inputs.wrong_payload)}\n```", finish_reason="stop")
    if kind == "wrong_shape_prose":
        return ScriptedReply(f"{_make_prose(rng)}\n{json.dumps(inputs.wrong_payload)}", finish_reason="stop")
    if kind == "truncated_json_length":
        return ScriptedReply(cut, finish_reason="length")
    if kind == "truncated_think_length":
        return ScriptedReply(f"<think>{_make_prose(rng)} still working when budget ended", finish_reason="length")
    if kind == "truncated_fenced_length":
        return ScriptedReply(f"Here is the JSON:\n```json\n{cut}", finish_reason="length")
    if kind == "empty_length":
        return ScriptedReply("", finish_reason="length")
    raise ValueError(f"Unknown failure kind: {kind!r}")


def _invoke_chat(lp: Any, inputs: CallInputs) -> Any:
    kwargs: dict[str, Any] = {
        "model": inputs.model,
        "json_schema": inputs.schema,
        "options": inputs.options,
    }
    if inputs.keep_alive is not None:
        kwargs["keep_alive"] = inputs.keep_alive
    return lp.chat(inputs.messages, **kwargs)


# ---------------------------------------------------------------------------- B6 & B7: non-cutoff retry preserves full request and limit

@pytest.mark.parametrize("backend_name", BACKENDS)
@pytest.mark.parametrize("failure_kind", NON_CUTOFF_FAILURE_KINDS)
def test_b6_b7_non_cutoff_retry_keeps_complete_request_identical_and_same_limit(
    servers, backend_name, failure_kind
):
    rng = random.Random(f"b6-b7-stop-{backend_name}-{failure_kind}")
    inputs = _make_call_inputs(backend_name, rng, f"stop-{failure_kind}")
    messages_snapshot = copy.deepcopy(inputs.messages)
    options_snapshot = copy.deepcopy(inputs.options)
    schema_snapshot = copy.deepcopy(inputs.schema)

    replies = [
        _make_unusable_reply(inputs, failure_kind, rng),
        ScriptedReply(json.dumps(inputs.valid_payload), finish_reason="stop"),
    ]
    with backend_session(servers, backend_name, replies) as (lp, srv):
        r = _invoke_chat(lp, inputs)
        assert _exact_json_equal(r.data, inputs.valid_payload)
        _assert_retry_requests_match(srv.requests, backend_name, inputs, cut_off=False)
        _assert_caller_inputs_unchanged(inputs, messages_snapshot, options_snapshot, schema_snapshot)


@pytest.mark.parametrize("backend_name", BACKENDS)
def test_b6_b7_generated_non_cutoff_retries_with_fixed_seed(servers, backend_name):
    rng = random.Random(f"b6-b7-gen-stop-{backend_name}-60606")
    for case_idx in range(12):
        inputs = _make_call_inputs(backend_name, rng, f"gen-stop-{case_idx}")
        messages_snapshot = copy.deepcopy(inputs.messages)
        options_snapshot = copy.deepcopy(inputs.options)
        schema_snapshot = copy.deepcopy(inputs.schema)
        api_key = _make_fake_api_key(rng) if backend_name == "publik" else KEY
        failure_kind = NON_CUTOFF_FAILURE_KINDS[case_idx % len(NON_CUTOFF_FAILURE_KINDS)]

        replies = [
            _make_unusable_reply(inputs, failure_kind, rng),
            ScriptedReply(json.dumps(inputs.valid_payload), finish_reason="stop"),
        ]
        with backend_session(servers, backend_name, replies, api_key=api_key) as (lp, srv):
            r = _invoke_chat(lp, inputs)
            assert _exact_json_equal(r.data, inputs.valid_payload)
            _assert_retry_requests_match(
                srv.requests,
                backend_name,
                inputs,
                cut_off=False,
                api_key=api_key,
            )
            _assert_caller_inputs_unchanged(inputs, messages_snapshot, options_snapshot, schema_snapshot)


# ---------------------------------------------------------------------------- B6 & B7: cutoff retry doubles limit and keeps all else identical

@pytest.mark.parametrize("backend_name", BACKENDS)
@pytest.mark.parametrize("failure_kind", CUTOFF_FAILURE_KINDS)
def test_b6_b7_cutoff_retry_doubles_limit_and_keeps_all_other_fields_identical(
    servers, backend_name, failure_kind
):
    rng = random.Random(f"b6-b7-length-{backend_name}-{failure_kind}")
    inputs = _make_call_inputs(backend_name, rng, f"len-{failure_kind}")
    messages_snapshot = copy.deepcopy(inputs.messages)
    options_snapshot = copy.deepcopy(inputs.options)
    schema_snapshot = copy.deepcopy(inputs.schema)

    replies = [
        _make_unusable_reply(inputs, failure_kind, rng),
        ScriptedReply(json.dumps(inputs.valid_payload), finish_reason="stop"),
    ]
    with backend_session(servers, backend_name, replies) as (lp, srv):
        r = _invoke_chat(lp, inputs)
        assert _exact_json_equal(r.data, inputs.valid_payload)
        _assert_retry_requests_match(srv.requests, backend_name, inputs, cut_off=True)
        _assert_caller_inputs_unchanged(inputs, messages_snapshot, options_snapshot, schema_snapshot)


@pytest.mark.parametrize("backend_name", BACKENDS)
def test_b6_b7_generated_cutoff_retries_with_fixed_seed(servers, backend_name):
    rng = random.Random(f"b6-b7-gen-length-{backend_name}-70707")
    for case_idx in range(12):
        inputs = _make_call_inputs(backend_name, rng, f"gen-len-{case_idx}")
        messages_snapshot = copy.deepcopy(inputs.messages)
        options_snapshot = copy.deepcopy(inputs.options)
        schema_snapshot = copy.deepcopy(inputs.schema)
        api_key = _make_fake_api_key(rng) if backend_name == "publik" else KEY
        failure_kind = CUTOFF_FAILURE_KINDS[case_idx % len(CUTOFF_FAILURE_KINDS)]

        replies = [
            _make_unusable_reply(inputs, failure_kind, rng),
            ScriptedReply(json.dumps(inputs.valid_payload), finish_reason="stop"),
        ]
        with backend_session(servers, backend_name, replies, api_key=api_key) as (lp, srv):
            r = _invoke_chat(lp, inputs)
            assert _exact_json_equal(r.data, inputs.valid_payload)
            _assert_retry_requests_match(
                srv.requests,
                backend_name,
                inputs,
                cut_off=True,
                api_key=api_key,
            )
            _assert_caller_inputs_unchanged(inputs, messages_snapshot, options_snapshot, schema_snapshot)


@pytest.mark.parametrize("headroom", [0, 512])
@pytest.mark.parametrize("cut_off", [False, True])
def test_b6_b7_publik_explicit_headroom_preserves_request_and_exact_limit_rule(
    servers, headroom, cut_off
):
    rng = random.Random(f"b6-b7-publik-headroom-{headroom}-{cut_off}")
    inputs = _make_call_inputs("publik", rng, f"hr-{headroom}-{cut_off}")
    messages_snapshot = copy.deepcopy(inputs.messages)
    options_snapshot = copy.deepcopy(inputs.options)
    schema_snapshot = copy.deepcopy(inputs.schema)
    api_key = _make_fake_api_key(rng)

    first_kind = "truncated_json_length" if cut_off else "prose_only"
    replies = [
        _make_unusable_reply(inputs, first_kind, rng),
        ScriptedReply(json.dumps(inputs.valid_payload), finish_reason="stop"),
    ]
    with backend_session(servers, "publik", replies, headroom=headroom, api_key=api_key) as (lp, srv):
        r = _invoke_chat(lp, inputs)
        assert _exact_json_equal(r.data, inputs.valid_payload)
        _assert_retry_requests_match(
            srv.requests,
            "publik",
            inputs,
            cut_off=cut_off,
            api_key=api_key,
            headroom=headroom,
        )
        _, limit1 = _length_limit_field(srv.requests[0])
        _, limit2 = _length_limit_field(srv.requests[1])
        assert limit1 == inputs.num_predict + headroom
        assert limit2 == (inputs.num_predict * 2 if cut_off else inputs.num_predict) + headroom
        _assert_caller_inputs_unchanged(inputs, messages_snapshot, options_snapshot, schema_snapshot)


# ---------------------------------------------------------------------------- Model selection guard and default tier fallback

def test_ollama_without_single_model_zero_uses_default_model_on_both_requests(servers):
    rng = random.Random("ollama-default-model-guard")
    for cut_off in (False, True):
        inputs = _make_call_inputs("ollama", rng, f"ollama-guard-{cut_off}")
        assert inputs.model != DEFAULT_OLLAMA_MODEL
        messages_snapshot = copy.deepcopy(inputs.messages)
        options_snapshot = copy.deepcopy(inputs.options)
        schema_snapshot = copy.deepcopy(inputs.schema)

        first_kind = "truncated_json_length" if cut_off else "prose_only"
        replies = [
            _make_unusable_reply(inputs, first_kind, rng),
            ScriptedReply(json.dumps(inputs.valid_payload), finish_reason="stop"),
        ]
        with backend_session(servers, "ollama", replies, single_model=None) as (lp, srv):
            r = _invoke_chat(lp, inputs)
            assert _exact_json_equal(r.data, inputs.valid_payload)
            assert len(srv.requests) == 2
            assert srv.requests[0].body.get("model") == DEFAULT_OLLAMA_MODEL
            assert srv.requests[1].body.get("model") == DEFAULT_OLLAMA_MODEL
            _assert_retry_requests_match(
                srv.requests,
                "ollama",
                inputs,
                cut_off=cut_off,
                expected_model=DEFAULT_OLLAMA_MODEL,
            )
            _assert_caller_inputs_unchanged(inputs, messages_snapshot, options_snapshot, schema_snapshot)


def test_publik_unknown_model_without_slash_uses_default_tier_on_both_requests(servers):
    rng = random.Random("publik-unknown-model-default-tier")
    for cut_off in (False, True):
        inputs = _make_call_inputs("publik", rng, f"publik-unknown-{cut_off}")
        inputs.model = f"publik-unknown-{rng.choice(_MODEL_WORDS)}-{rng.randint(100, 999)}"
        assert "/" not in inputs.model
        assert inputs.model != DEFAULT_PUBLIK_MODEL
        messages_snapshot = copy.deepcopy(inputs.messages)
        options_snapshot = copy.deepcopy(inputs.options)
        schema_snapshot = copy.deepcopy(inputs.schema)
        api_key = _make_fake_api_key(rng)

        first_kind = "truncated_json_length" if cut_off else "prose_only"
        replies = [
            _make_unusable_reply(inputs, first_kind, rng),
            ScriptedReply(json.dumps(inputs.valid_payload), finish_reason="stop"),
        ]
        with backend_session(servers, "publik", replies, api_key=api_key) as (lp, srv):
            r = _invoke_chat(lp, inputs)
            assert _exact_json_equal(r.data, inputs.valid_payload)
            assert len(srv.requests) == 2
            assert srv.requests[0].body.get("model") == DEFAULT_PUBLIK_MODEL
            assert srv.requests[1].body.get("model") == DEFAULT_PUBLIK_MODEL
            _assert_retry_requests_match(
                srv.requests,
                "publik",
                inputs,
                cut_off=cut_off,
                api_key=api_key,
                expected_model=DEFAULT_PUBLIK_MODEL,
            )
            _assert_caller_inputs_unchanged(inputs, messages_snapshot, options_snapshot, schema_snapshot)


# ---------------------------------------------------------------------------- B6 & B7 on exhausted retries (LLMError)

@pytest.mark.parametrize("backend_name", BACKENDS)
@pytest.mark.parametrize(
    ("first_cut_off", "second_cut_off"),
    [
        (False, False),
        (False, True),
        (True, False),
        (True, True),
    ],
)
def test_b6_b7_failed_retry_preserves_request_invariants_and_limit_rules(
    servers, backend_name, first_cut_off, second_cut_off
):
    rng = random.Random(f"b6-b7-fail-{backend_name}-{first_cut_off}-{second_cut_off}")
    inputs = _make_call_inputs(backend_name, rng, f"fail-{first_cut_off}-{second_cut_off}")
    messages_snapshot = copy.deepcopy(inputs.messages)
    options_snapshot = copy.deepcopy(inputs.options)
    schema_snapshot = copy.deepcopy(inputs.schema)
    api_key = _make_fake_api_key(rng) if backend_name == "publik" else KEY

    first_kind = rng.choice(CUTOFF_FAILURE_KINDS if first_cut_off else NON_CUTOFF_FAILURE_KINDS)
    second_kind = rng.choice(CUTOFF_FAILURE_KINDS if second_cut_off else NON_CUTOFF_FAILURE_KINDS)
    replies = [
        _make_unusable_reply(inputs, first_kind, rng),
        _make_unusable_reply(inputs, second_kind, rng),
        ScriptedReply(json.dumps(inputs.valid_payload), finish_reason="stop"),
    ]
    with backend_session(servers, backend_name, replies, api_key=api_key) as (lp, srv):
        with pytest.raises(lp.LLMError) as exc:
            _invoke_chat(lp, inputs)
        assert exc.value.code == "llm_bad_json"
        _assert_retry_requests_match(
            srv.requests,
            backend_name,
            inputs,
            cut_off=first_cut_off,
            api_key=api_key,
        )
        _assert_caller_inputs_unchanged(inputs, messages_snapshot, options_snapshot, schema_snapshot)


# ---------------------------------------------------------------------------- B8: no underscore keys in any request body

@pytest.mark.parametrize("backend_name", BACKENDS)
@pytest.mark.parametrize("outcome", ("first_ok", "retry_stop_ok", "retry_length_ok", "two_failures"))
def test_b8_no_underscore_keys_in_any_request_body(servers, backend_name, outcome):
    rng = random.Random(f"b8-{backend_name}-{outcome}-80808")
    for case_idx in range(6):
        inputs = _make_call_inputs(backend_name, rng, f"b8-{outcome}-{case_idx}")
        if outcome == "first_ok":
            replies = [ScriptedReply(json.dumps(inputs.valid_payload), finish_reason="stop")]
        elif outcome == "retry_stop_ok":
            replies = [
                _make_unusable_reply(inputs, rng.choice(NON_CUTOFF_FAILURE_KINDS), rng),
                ScriptedReply(json.dumps(inputs.valid_payload), finish_reason="stop"),
            ]
        elif outcome == "retry_length_ok":
            replies = [
                _make_unusable_reply(inputs, rng.choice(CUTOFF_FAILURE_KINDS), rng),
                ScriptedReply(json.dumps(inputs.valid_payload), finish_reason="stop"),
            ]
        else:
            replies = [
                _make_unusable_reply(inputs, rng.choice(CUTOFF_FAILURE_KINDS), rng),
                _make_unusable_reply(inputs, rng.choice(NON_CUTOFF_FAILURE_KINDS), rng),
            ]

        with backend_session(servers, backend_name, replies) as (lp, srv):
            if outcome == "two_failures":
                with pytest.raises(lp.LLMError) as exc:
                    _invoke_chat(lp, inputs)
                assert exc.value.code == "llm_bad_json"
                assert len(srv.requests) == 2
            else:
                r = _invoke_chat(lp, inputs)
                assert _exact_json_equal(r.data, inputs.valid_payload)
                assert len(srv.requests) == (1 if outcome == "first_ok" else 2)

            _assert_no_underscore_keys(srv.requests)


# ---------------------------------------------------------------------------- B9: caller messages, options, and schema are never mutated

@pytest.mark.parametrize("backend_name", BACKENDS)
@pytest.mark.parametrize("outcome", ("first_ok", "retry_stop_ok", "retry_length_ok", "two_failures"))
def test_b9_caller_messages_options_and_schema_not_mutated(servers, backend_name, outcome):
    rng = random.Random(f"b9-{backend_name}-{outcome}-90909")
    for case_idx in range(6):
        inputs = _make_call_inputs(backend_name, rng, f"b9-{outcome}-{case_idx}")
        # Snapshot before the call using deep copies.
        messages_snapshot = copy.deepcopy(inputs.messages)
        options_snapshot = copy.deepcopy(inputs.options)
        schema_snapshot = copy.deepcopy(inputs.schema)

        if outcome == "first_ok":
            replies = [ScriptedReply(json.dumps(inputs.valid_payload), finish_reason="stop")]
        elif outcome == "retry_stop_ok":
            replies = [
                _make_unusable_reply(inputs, rng.choice(NON_CUTOFF_FAILURE_KINDS), rng),
                ScriptedReply(json.dumps(inputs.valid_payload), finish_reason="stop"),
            ]
        elif outcome == "retry_length_ok":
            replies = [
                _make_unusable_reply(inputs, rng.choice(CUTOFF_FAILURE_KINDS), rng),
                ScriptedReply(json.dumps(inputs.valid_payload), finish_reason="stop"),
            ]
        else:
            replies = [
                _make_unusable_reply(inputs, rng.choice(NON_CUTOFF_FAILURE_KINDS), rng),
                _make_unusable_reply(inputs, rng.choice(CUTOFF_FAILURE_KINDS), rng),
            ]

        with backend_session(servers, backend_name, replies) as (lp, srv):
            if outcome == "two_failures":
                with pytest.raises(lp.LLMError) as exc:
                    _invoke_chat(lp, inputs)
                assert exc.value.code == "llm_bad_json"
                assert len(srv.requests) == 2
            else:
                r = _invoke_chat(lp, inputs)
                assert _exact_json_equal(r.data, inputs.valid_payload)
                assert len(srv.requests) == (1 if outcome == "first_ok" else 2)

            _assert_caller_inputs_unchanged(inputs, messages_snapshot, options_snapshot, schema_snapshot)
            _assert_no_underscore_keys(srv.requests)
