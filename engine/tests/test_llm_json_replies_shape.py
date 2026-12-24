"""Behavioral tests for JSON reply shape validation and selection in llm_provider.chat(..., json_schema=...).

Covers both the publik gateway and the local Ollama server offline via loopback HTTP servers.
"""
from __future__ import annotations

from contextlib import contextmanager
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

SCORE_SCHEMA: dict[str, Any] = {
    "type": "object",
    "properties": {
        "score": {"type": "integer"},
        "why": {"type": "string"},
    },
    "required": ["score", "why"],
}

TASK_SCHEMA: dict[str, Any] = {
    "type": "object",
    "properties": {
        "title": {"type": "string"},
        "priority": {"type": "integer"},
        "done": {"type": "boolean"},
        "tags": {"type": "array", "items": {"type": "string"}},
    },
    "required": ["title", "priority", "done", "tags"],
}

ORDER_SCHEMA: dict[str, Any] = {
    "type": "object",
    "properties": {
        "order_id": {"type": "string"},
        "total_cents": {"type": "integer"},
        "items": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "sku": {"type": "string"},
                    "qty": {"type": "integer"},
                },
                "required": ["sku", "qty"],
            },
        },
    },
    "required": ["order_id", "total_cents", "items"],
}

METRIC_SCHEMA: dict[str, Any] = {
    "type": "object",
    "properties": {
        "name": {"type": "string"},
        "passed": {"type": "boolean"},
        "counts": {"type": "array", "items": {"type": "integer"}},
        "meta": {
            "type": "object",
            "properties": {
                "source": {"type": "string"},
                "version": {"type": "integer"},
            },
            "required": ["source", "version"],
        },
    },
    "required": ["name", "passed", "counts", "meta"],
}

PROFILE_SCHEMA: dict[str, Any] = {
    "type": "object",
    "properties": {
        "handle": {"type": "string"},
        "age": {"type": "integer"},
        "verified": {"type": "boolean"},
    },
    "required": ["handle", "age", "verified"],
}

SCHEMAS: dict[str, dict[str, Any]] = {
    "score": SCORE_SCHEMA,
    "task": TASK_SCHEMA,
    "order": ORDER_SCHEMA,
    "metric": METRIC_SCHEMA,
    "profile": PROFILE_SCHEMA,
}

SCHEMA_NAMES = tuple(SCHEMAS.keys())
FENCE_OPENS = ("```json", "```JSON", "```", "```javascript")
MISMATCH_KINDS = ("missing_required", "wrong_type", "list_instead_of_object")
NESTING_STYLES = ("direct_child", "deep_child", "in_list_field", "bad_type_sibling")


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


# ---------------------------------------------------------------------------- Deterministic payload & reply helpers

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


def _make_prose(rng: random.Random, min_words: int = 3, max_words: int = 8) -> str:
    count = rng.randint(min_words, max_words)
    words = [rng.choice(_PROSE_WORDS) for _ in range(count)]
    ending = rng.choice((".", ":", "!"))
    return " ".join(words).capitalize() + ending


def _wrap_fence(payload: Any, fence_open: str = "```json") -> str:
    return f"{fence_open}\n{json.dumps(payload)}\n```"


def _make_valid_payload(schema_name: str, rng: random.Random, *, label: str) -> dict[str, Any]:
    if schema_name == "score":
        return {
            "score": rng.randint(1, 100),
            "why": f"{label}-reason-{rng.randint(10, 999)}",
        }
    if schema_name == "task":
        tag_count = rng.randint(1, 3)
        return {
            "title": f"{label}-task-{rng.randint(10, 999)}",
            "priority": rng.randint(1, 5),
            "done": rng.choice((True, False)),
            "tags": [f"{label}-tag-{rng.randint(1, 99)}" for _ in range(tag_count)],
        }
    if schema_name == "order":
        item_count = rng.randint(1, 3)
        return {
            "order_id": f"{label}-ord-{rng.randint(100, 999)}",
            "total_cents": rng.randint(100, 50_000),
            "items": [
                {"sku": f"{label}-sku-{i}-{rng.randint(1, 99)}", "qty": rng.randint(1, 10)}
                for i in range(item_count)
            ],
        }
    if schema_name == "metric":
        count_len = rng.randint(1, 4)
        return {
            "name": f"{label}-metric-{rng.randint(10, 999)}",
            "passed": rng.choice((True, False)),
            "counts": [rng.randint(0, 50) for _ in range(count_len)],
            "meta": {
                "source": f"{label}-src-{rng.randint(1, 99)}",
                "version": rng.randint(1, 9),
            },
        }
    if schema_name == "profile":
        return {
            "handle": f"{label}_user_{rng.randint(10, 999)}",
            "age": rng.randint(18, 90),
            "verified": rng.choice((True, False)),
        }
    raise ValueError(f"Unknown schema_name: {schema_name!r}")


def _wrong_value_for_type(prop_type: str, rng: random.Random) -> Any:
    if prop_type == "integer":
        return f"wrong-int-{rng.randint(1, 99)}"
    if prop_type == "string":
        return rng.randint(100, 999)
    if prop_type == "boolean":
        return rng.choice(("true", "false", "yes"))
    if prop_type == "array":
        return f"not-a-list-{rng.randint(1, 99)}"
    if prop_type == "object":
        return f"not-an-object-{rng.randint(1, 99)}"
    raise ValueError(f"Unsupported property type: {prop_type!r}")


def _make_wrong_payload(schema_name: str, kind: str, rng: random.Random) -> Any:
    schema = SCHEMAS[schema_name]
    required = list(schema["required"])
    props = schema["properties"]

    if kind == "missing_required":
        obj = _make_valid_payload(schema_name, rng, label="missing")
        drop_count = rng.randint(1, len(required))
        for key in rng.sample(required, drop_count):
            del obj[key]
        return obj

    if kind == "wrong_type":
        obj = _make_valid_payload(schema_name, rng, label="badtype")
        bad_key = rng.choice(required)
        obj[bad_key] = _wrong_value_for_type(props[bad_key]["type"], rng)
        return obj

    if kind == "list_instead_of_object":
        variant = rng.choice(("ints", "strings", "wrong_dicts"))
        if variant == "ints":
            return [rng.randint(1, 20) for _ in range(rng.randint(1, 4))]
        if variant == "strings":
            return [f"entry-{rng.randint(1, 50)}" for _ in range(rng.randint(1, 3))]
        return [{"unrelated": rng.randint(1, 50)}, {"status": "draft"}]

    raise ValueError(f"Unknown mismatch kind: {kind!r}")


def _make_wrong_outer_with_nested_match(
    schema_name: str,
    nested_valid: dict[str, Any],
    style: str,
    rng: random.Random,
) -> dict[str, Any]:
    schema = SCHEMAS[schema_name]
    if style == "direct_child":
        return {
            "envelope": nested_valid,
            "status": f"draft-{rng.randint(1, 99)}",
        }
    if style == "deep_child":
        return {
            "outer": {
                "draft": {
                    "candidate": nested_valid,
                },
            },
            "revision": rng.randint(1, 9),
        }
    if style == "in_list_field":
        return {
            "candidates": [nested_valid],
            "count": 1,
            "note": "wrapper object",
        }
    if style == "bad_type_sibling":
        wrong_outer: dict[str, Any] = {}
        for key in schema["required"]:
            wrong_outer[key] = _wrong_value_for_type(schema["properties"][key]["type"], rng)
        wrong_outer["nested_backup"] = nested_valid
        return wrong_outer
    raise ValueError(f"Unknown nesting style: {style!r}")


# ---------------------------------------------------------------------------- B1: fenced wrong shape retries once

@pytest.mark.parametrize("backend_name", BACKENDS)
@pytest.mark.parametrize("schema_name", ("score", "task", "order", "metric"))
@pytest.mark.parametrize("mismatch_kind", MISMATCH_KINDS)
def test_b1_fenced_wrong_shape_retries_and_returns_second_reply(
    servers, backend_name, schema_name, mismatch_kind
):
    rng = random.Random(f"b1-{schema_name}-{mismatch_kind}")
    wrong_first = _make_wrong_payload(schema_name, mismatch_kind, rng)
    valid_second = _make_valid_payload(schema_name, rng, label="second")

    replies = [
        ScriptedReply(_wrap_fence(wrong_first, "```json"), finish_reason="stop"),
        ScriptedReply(json.dumps(valid_second), finish_reason="stop"),
    ]
    with backend_session(servers, backend_name, replies) as (lp, srv):
        r = lp.chat([{"role": "user", "content": "emit json"}], json_schema=SCHEMAS[schema_name])
        assert _exact_json_equal(r.data, valid_second)
        assert len(srv.requests) == 2


@pytest.mark.parametrize("backend_name", BACKENDS)
@pytest.mark.parametrize("fence_open", FENCE_OPENS)
def test_b1_fenced_wrong_shape_with_prose_and_fence_variants_retries(
    servers, backend_name, fence_open
):
    rng = random.Random(f"b1-fence-{fence_open}")
    wrong_first = _make_wrong_payload("profile", "missing_required", rng)
    valid_second = _make_valid_payload("profile", rng, label="retry-ok")

    first_reply = f"{_make_prose(rng)}\n{_wrap_fence(wrong_first, fence_open)}\n{_make_prose(rng)}"
    second_reply = _wrap_fence(valid_second, fence_open)
    with backend_session(servers, backend_name, [ScriptedReply(first_reply), ScriptedReply(second_reply)]) as (
        lp,
        srv,
    ):
        r = lp.chat([{"role": "user", "content": "emit profile"}], json_schema=PROFILE_SCHEMA)
        assert _exact_json_equal(r.data, valid_second)
        assert len(srv.requests) == 2


@pytest.mark.parametrize("backend_name", BACKENDS)
def test_b1_generated_fenced_wrong_shape_retries_with_fixed_seed(servers, backend_name):
    rng = random.Random(10101)
    for case_idx in range(15):
        schema_name = SCHEMA_NAMES[case_idx % len(SCHEMA_NAMES)]
        mismatch_kind = MISMATCH_KINDS[case_idx % len(MISMATCH_KINDS)]
        fence_open = rng.choice(FENCE_OPENS)

        wrong_first = _make_wrong_payload(schema_name, mismatch_kind, rng)
        valid_second = _make_valid_payload(schema_name, rng, label=f"b1-{case_idx}")

        first_parts: list[str] = []
        if rng.choice((True, False)):
            first_parts.append(_make_prose(rng))
        first_parts.append(_wrap_fence(wrong_first, fence_open))
        if rng.choice((True, False)):
            first_parts.append(_make_prose(rng))

        second_text = (
            _wrap_fence(valid_second, rng.choice(FENCE_OPENS))
            if rng.choice((True, False))
            else json.dumps(valid_second)
        )
        replies = [ScriptedReply("\n".join(first_parts)), ScriptedReply(second_text)]
        with backend_session(servers, backend_name, replies) as (lp, srv):
            r = lp.chat([{"role": "user", "content": "produce data"}], json_schema=SCHEMAS[schema_name])
            assert _exact_json_equal(r.data, valid_second), (
                f"B1 case {case_idx} ({schema_name}, {mismatch_kind}) returned {r.data!r}"
            )
            assert len(srv.requests) == 2, f"B1 case {case_idx} made {len(srv.requests)} requests"


# ---------------------------------------------------------------------------- B2: two wrong fenced replies raise LLMError

@pytest.mark.parametrize("backend_name", BACKENDS)
@pytest.mark.parametrize(
    ("schema_name", "first_kind", "second_kind"),
    [
        ("score", "missing_required", "missing_required"),
        ("score", "missing_required", "wrong_type"),
        ("task", "wrong_type", "list_instead_of_object"),
        ("order", "list_instead_of_object", "missing_required"),
        ("metric", "wrong_type", "wrong_type"),
        ("profile", "list_instead_of_object", "list_instead_of_object"),
    ],
)
def test_b2_two_fenced_wrong_shapes_raise_llm_bad_json_after_two_requests(
    servers, backend_name, schema_name, first_kind, second_kind
):
    rng = random.Random(f"b2-{schema_name}-{first_kind}-{second_kind}")
    wrong_first = _make_wrong_payload(schema_name, first_kind, rng)
    wrong_second = _make_wrong_payload(schema_name, second_kind, rng)
    unused_third = _make_valid_payload(schema_name, rng, label="never-reached")

    replies = [
        ScriptedReply(_wrap_fence(wrong_first, "```json"), finish_reason="stop"),
        ScriptedReply(_wrap_fence(wrong_second, "```"), finish_reason="stop"),
        ScriptedReply(json.dumps(unused_third), finish_reason="stop"),
    ]
    with backend_session(servers, backend_name, replies) as (lp, srv):
        with pytest.raises(lp.LLMError) as exc:
            lp.chat([{"role": "user", "content": "emit json"}], json_schema=SCHEMAS[schema_name])
        assert exc.value.code == "llm_bad_json"
        assert len(srv.requests) == 2


@pytest.mark.parametrize("backend_name", BACKENDS)
def test_b2_generated_two_wrong_fenced_replies_raise_after_two_requests(servers, backend_name):
    rng = random.Random(20202)
    for case_idx in range(15):
        schema_name = SCHEMA_NAMES[case_idx % len(SCHEMA_NAMES)]
        first_kind = rng.choice(MISMATCH_KINDS)
        second_kind = rng.choice(MISMATCH_KINDS)

        wrong_first = _make_wrong_payload(schema_name, first_kind, rng)
        wrong_second = _make_wrong_payload(schema_name, second_kind, rng)
        unused_third = _make_valid_payload(schema_name, rng, label=f"unused-{case_idx}")

        replies = [
            ScriptedReply(f"{_make_prose(rng)}\n{_wrap_fence(wrong_first, rng.choice(FENCE_OPENS))}"),
            ScriptedReply(_wrap_fence(wrong_second, rng.choice(FENCE_OPENS))),
            ScriptedReply(json.dumps(unused_third)),
        ]
        with backend_session(servers, backend_name, replies) as (lp, srv):
            with pytest.raises(lp.LLMError) as exc:
                lp.chat([{"role": "user", "content": "emit json"}], json_schema=SCHEMAS[schema_name])
            assert exc.value.code == "llm_bad_json", f"B2 case {case_idx} got code {exc.value.code!r}"
            assert len(srv.requests) == 2, f"B2 case {case_idx} made {len(srv.requests)} requests"


# ---------------------------------------------------------------------------- B3: nested matching value inside wrong outer object

@pytest.mark.parametrize("backend_name", BACKENDS)
@pytest.mark.parametrize("schema_name", ("score", "task", "order", "metric"))
@pytest.mark.parametrize("nesting_style", NESTING_STYLES)
def test_b3_nested_matching_value_inside_wrong_object_is_ignored_and_retried(
    servers, backend_name, schema_name, nesting_style
):
    rng = random.Random(f"b3-{schema_name}-{nesting_style}")
    nested_trap = _make_valid_payload(schema_name, rng, label="nested-trap")
    wrong_outer = _make_wrong_outer_with_nested_match(schema_name, nested_trap, nesting_style, rng)
    valid_second = _make_valid_payload(schema_name, rng, label="real-second")

    first_reply = f"{_make_prose(rng)}\n{json.dumps(wrong_outer)}\n{_make_prose(rng)}"
    replies = [
        ScriptedReply(first_reply, finish_reason="stop"),
        ScriptedReply(json.dumps(valid_second), finish_reason="stop"),
    ]
    with backend_session(servers, backend_name, replies) as (lp, srv):
        r = lp.chat([{"role": "user", "content": "extract record"}], json_schema=SCHEMAS[schema_name])
        assert not _exact_json_equal(r.data, nested_trap)
        assert _exact_json_equal(r.data, valid_second)
        assert len(srv.requests) == 2


@pytest.mark.parametrize("backend_name", BACKENDS)
@pytest.mark.parametrize("schema_name", ("score", "profile"))
def test_b3_two_nested_only_replies_raise_llm_bad_json_after_two_requests(
    servers, backend_name, schema_name
):
    rng = random.Random(f"b3-fail-{schema_name}")
    trap_one = _make_valid_payload(schema_name, rng, label="trap-1")
    trap_two = _make_valid_payload(schema_name, rng, label="trap-2")
    unused_third = _make_valid_payload(schema_name, rng, label="unused-3")

    outer_one = _make_wrong_outer_with_nested_match(schema_name, trap_one, "direct_child", rng)
    outer_two = _make_wrong_outer_with_nested_match(schema_name, trap_two, "deep_child", rng)

    replies = [
        ScriptedReply(f"{_make_prose(rng)}\n{json.dumps(outer_one)}"),
        ScriptedReply(f"{_make_prose(rng)}\n{json.dumps(outer_two)}"),
        ScriptedReply(json.dumps(unused_third)),
    ]
    with backend_session(servers, backend_name, replies) as (lp, srv):
        with pytest.raises(lp.LLMError) as exc:
            lp.chat([{"role": "user", "content": "extract record"}], json_schema=SCHEMAS[schema_name])
        assert exc.value.code == "llm_bad_json"
        assert len(srv.requests) == 2


@pytest.mark.parametrize("backend_name", BACKENDS)
def test_b3_generated_nested_values_never_returned_with_fixed_seed(servers, backend_name):
    rng = random.Random(30303)
    for case_idx in range(15):
        schema_name = SCHEMA_NAMES[case_idx % len(SCHEMA_NAMES)]
        nesting_style = NESTING_STYLES[case_idx % len(NESTING_STYLES)]

        nested_trap = _make_valid_payload(schema_name, rng, label=f"trap-{case_idx}")
        wrong_outer = _make_wrong_outer_with_nested_match(schema_name, nested_trap, nesting_style, rng)
        valid_second = _make_valid_payload(schema_name, rng, label=f"second-{case_idx}")

        first_reply = f"{_make_prose(rng)}\n{json.dumps(wrong_outer)}"
        if rng.choice((True, False)):
            first_reply = f"{first_reply}\n{_make_prose(rng)}"

        replies = [ScriptedReply(first_reply), ScriptedReply(json.dumps(valid_second))]
        with backend_session(servers, backend_name, replies) as (lp, srv):
            r = lp.chat([{"role": "user", "content": "extract"}], json_schema=SCHEMAS[schema_name])
            assert not _exact_json_equal(r.data, nested_trap), f"B3 case {case_idx} returned nested trap"
            assert _exact_json_equal(r.data, valid_second), f"B3 case {case_idx} returned {r.data!r}"
            assert len(srv.requests) == 2, f"B3 case {case_idx} made {len(srv.requests)} requests"


# ---------------------------------------------------------------------------- B4: wrong fenced block then right fenced block

@pytest.mark.parametrize("backend_name", BACKENDS)
@pytest.mark.parametrize("schema_name", ("score", "task", "order", "profile"))
@pytest.mark.parametrize("wrong_kind", MISMATCH_KINDS)
def test_b4_wrong_fenced_block_then_right_fenced_block_succeeds_in_one_request(
    servers, backend_name, schema_name, wrong_kind
):
    rng = random.Random(f"b4-{schema_name}-{wrong_kind}")
    wrong_block = _make_wrong_payload(schema_name, wrong_kind, rng)
    expected = _make_valid_payload(schema_name, rng, label="right-block")
    decoy_second = _make_valid_payload(schema_name, rng, label="decoy-retry")

    reply = "\n".join([
        _make_prose(rng),
        _wrap_fence(wrong_block, "```json"),
        _make_prose(rng),
        _wrap_fence(expected, "```json"),
        _make_prose(rng),
    ])
    with backend_session(servers, backend_name, [ScriptedReply(reply), ScriptedReply(json.dumps(decoy_second))]) as (
        lp,
        srv,
    ):
        r = lp.chat([{"role": "user", "content": "emit json"}], json_schema=SCHEMAS[schema_name])
        assert _exact_json_equal(r.data, expected)
        assert len(srv.requests) == 1


@pytest.mark.parametrize("backend_name", BACKENDS)
@pytest.mark.parametrize("schema_name", ("score", "task"))
def test_b4_multiple_wrong_fenced_blocks_and_nested_trap_before_right_block(
    servers, backend_name, schema_name
):
    rng = random.Random(f"b4-multi-{schema_name}")
    wrong_list = _make_wrong_payload(schema_name, "list_instead_of_object", rng)
    nested_trap = _make_valid_payload(schema_name, rng, label="fenced-trap")
    wrong_wrapper = _make_wrong_outer_with_nested_match(schema_name, nested_trap, "direct_child", rng)
    expected = _make_valid_payload(schema_name, rng, label="final-block")
    decoy_second = _make_valid_payload(schema_name, rng, label="decoy-retry")

    reply = "\n".join([
        "First draft list:",
        _wrap_fence(wrong_list, "```JSON"),
        "Second draft wrapper:",
        _wrap_fence(wrong_wrapper, "```"),
        "Final answer:",
        _wrap_fence(expected, "```json"),
    ])
    with backend_session(servers, backend_name, [ScriptedReply(reply), ScriptedReply(json.dumps(decoy_second))]) as (
        lp,
        srv,
    ):
        r = lp.chat([{"role": "user", "content": "emit json"}], json_schema=SCHEMAS[schema_name])
        assert not _exact_json_equal(r.data, nested_trap)
        assert _exact_json_equal(r.data, expected)
        assert len(srv.requests) == 1


@pytest.mark.parametrize("backend_name", BACKENDS)
def test_b4_generated_fenced_blocks_select_matching_shape_with_fixed_seed(servers, backend_name):
    rng = random.Random(40404)
    for case_idx in range(15):
        schema_name = SCHEMA_NAMES[case_idx % len(SCHEMA_NAMES)]
        wrong_count = rng.randint(1, 3)

        parts: list[str] = []
        if rng.choice((True, False)):
            parts.append(_make_prose(rng))
        for _ in range(wrong_count):
            wrong_kind = rng.choice(MISMATCH_KINDS)
            wrong_payload = _make_wrong_payload(schema_name, wrong_kind, rng)
            parts.append(_wrap_fence(wrong_payload, rng.choice(FENCE_OPENS)))
            if rng.choice((True, False)):
                parts.append(_make_prose(rng))

        expected = _make_valid_payload(schema_name, rng, label=f"b4-ok-{case_idx}")
        decoy_second = _make_valid_payload(schema_name, rng, label=f"b4-decoy-{case_idx}")
        parts.append(_wrap_fence(expected, rng.choice(FENCE_OPENS)))
        if rng.choice((True, False)):
            parts.append(_make_prose(rng))

        replies = [ScriptedReply("\n".join(parts)), ScriptedReply(json.dumps(decoy_second))]
        with backend_session(servers, backend_name, replies) as (lp, srv):
            r = lp.chat([{"role": "user", "content": "emit json"}], json_schema=SCHEMAS[schema_name])
            assert _exact_json_equal(r.data, expected), f"B4 case {case_idx} returned {r.data!r}"
            assert len(srv.requests) == 1, f"B4 case {case_idx} made {len(srv.requests)} requests"


# ---------------------------------------------------------------------------- B5: prose, complete wrong object, then complete right object

@pytest.mark.parametrize("backend_name", BACKENDS)
@pytest.mark.parametrize("schema_name", ("score", "task", "order", "metric"))
@pytest.mark.parametrize("wrong_kind", ("missing_required", "wrong_type"))
def test_b5_prose_wrong_object_then_right_object_succeeds_in_one_request(
    servers, backend_name, schema_name, wrong_kind
):
    rng = random.Random(f"b5-{schema_name}-{wrong_kind}")
    wrong_obj = _make_wrong_payload(schema_name, wrong_kind, rng)
    expected = _make_valid_payload(schema_name, rng, label="right-obj")
    decoy_second = _make_valid_payload(schema_name, rng, label="decoy-retry")

    reply = (
        f"{_make_prose(rng)}\n"
        f"{json.dumps(wrong_obj)}\n"
        f"{_make_prose(rng)}\n"
        f"{json.dumps(expected)}\n"
        f"{_make_prose(rng)}"
    )
    with backend_session(servers, backend_name, [ScriptedReply(reply), ScriptedReply(json.dumps(decoy_second))]) as (
        lp,
        srv,
    ):
        r = lp.chat([{"role": "user", "content": "emit json"}], json_schema=SCHEMAS[schema_name])
        assert _exact_json_equal(r.data, expected)
        assert len(srv.requests) == 1


@pytest.mark.parametrize("backend_name", BACKENDS)
@pytest.mark.parametrize("schema_name", ("score", "task", "profile"))
def test_b5_wrong_outer_object_with_nested_trap_then_right_object_succeeds_in_one_request(
    servers, backend_name, schema_name
):
    rng = random.Random(f"b5-trap-{schema_name}")
    nested_trap = _make_valid_payload(schema_name, rng, label="nested-trap")
    wrong_outer = _make_wrong_outer_with_nested_match(schema_name, nested_trap, "direct_child", rng)
    expected = _make_valid_payload(schema_name, rng, label="top-level-right")
    decoy_second = _make_valid_payload(schema_name, rng, label="decoy-retry")

    reply = (
        f"{_make_prose(rng)} {json.dumps(wrong_outer)} "
        f"{_make_prose(rng)} {json.dumps(expected)}"
    )
    with backend_session(servers, backend_name, [ScriptedReply(reply), ScriptedReply(json.dumps(decoy_second))]) as (
        lp,
        srv,
    ):
        r = lp.chat([{"role": "user", "content": "emit json"}], json_schema=SCHEMAS[schema_name])
        assert not _exact_json_equal(r.data, nested_trap)
        assert _exact_json_equal(r.data, expected)
        assert len(srv.requests) == 1


@pytest.mark.parametrize("backend_name", BACKENDS)
def test_b5_generated_prose_wrong_objects_then_right_object_with_fixed_seed(servers, backend_name):
    rng = random.Random(50505)
    for case_idx in range(15):
        schema_name = SCHEMA_NAMES[case_idx % len(SCHEMA_NAMES)]
        wrong_count = rng.randint(1, 3)

        parts = [_make_prose(rng)]
        nested_traps: list[dict[str, Any]] = []
        for idx in range(wrong_count):
            mode = rng.choice(("missing_required", "wrong_type", "nested_trap"))
            if mode == "nested_trap":
                trap = _make_valid_payload(schema_name, rng, label=f"b5-trap-{case_idx}-{idx}")
                nested_traps.append(trap)
                style = rng.choice(NESTING_STYLES)
                wrong_obj = _make_wrong_outer_with_nested_match(schema_name, trap, style, rng)
            else:
                wrong_obj = _make_wrong_payload(schema_name, mode, rng)
            parts.append(json.dumps(wrong_obj))
            parts.append(_make_prose(rng))

        expected = _make_valid_payload(schema_name, rng, label=f"b5-ok-{case_idx}")
        decoy_second = _make_valid_payload(schema_name, rng, label=f"b5-decoy-{case_idx}")
        parts.append(json.dumps(expected))
        if rng.choice((True, False)):
            parts.append(_make_prose(rng))

        sep = rng.choice(("\n", " "))
        replies = [ScriptedReply(sep.join(parts)), ScriptedReply(json.dumps(decoy_second))]
        with backend_session(servers, backend_name, replies) as (lp, srv):
            r = lp.chat([{"role": "user", "content": "emit json"}], json_schema=SCHEMAS[schema_name])
            for trap in nested_traps:
                assert not _exact_json_equal(r.data, trap), f"B5 case {case_idx} returned nested trap"
            assert _exact_json_equal(r.data, expected), f"B5 case {case_idx} returned {r.data!r}"
            assert len(srv.requests) == 1, f"B5 case {case_idx} made {len(srv.requests)} requests"
