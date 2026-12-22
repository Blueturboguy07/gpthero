"""Behavioral tests for reasoning (<think>...</think>) handling in llm_provider.chat(..., json_schema=...).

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
DRAFT_MODES = ("plain", "fenced")

THINK_TAG_PAIRS = (
    ("<think>", "</think>"),
    ("<THINK>", "</THINK>"),
    ("<Think>", "</Think>"),
    ("<tHiNk>", "</tHiNk>"),
    ("<THINK>", "</think>"),
    ("<think>", "</THINK>"),
)
OPEN_THINK_TAGS = ("<think>", "<THINK>", "<Think>", "<tHiNk>")
CLOSE_THINK_TAGS = ("</think>", "</THINK>", "</Think>", "</tHiNk>")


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
    "weighing",
    "revising",
    "criteria",
)


def _make_prose(rng: random.Random, min_words: int = 3, max_words: int = 8) -> str:
    count = rng.randint(min_words, max_words)
    words = [rng.choice(_PROSE_WORDS) for _ in range(count)]
    ending = rng.choice((".", ":", "!"))
    return " ".join(words).capitalize() + ending


def _make_unfinished_prose(rng: random.Random) -> str:
    words = [rng.choice(_PROSE_WORDS) for _ in range(rng.randint(3, 6))]
    return " ".join(words).capitalize()


def _format_payload(payload: dict[str, Any], mode: str, fence_open: str = "```json") -> str:
    raw = json.dumps(payload)
    if mode == "plain":
        return raw
    if mode == "fenced":
        return f"{fence_open}\n{raw}\n```"
    raise ValueError(f"Unknown format mode: {mode!r}")


def _make_valid_payload(
    schema_name: str,
    rng: random.Random,
    *,
    label: str,
    variant_index: int = 0,
) -> dict[str, Any]:
    base_offset = variant_index * 100
    if schema_name == "score":
        payload: dict[str, Any] = {
            "score": base_offset + rng.randint(1, 90),
            "why": f"{label}-reason-{rng.randint(10, 999)}",
        }
    elif schema_name == "task":
        tag_count = rng.randint(1, 3)
        payload = {
            "title": f"{label}-task-{rng.randint(10, 999)}",
            "priority": (variant_index % 5) + 1,
            "done": bool(variant_index % 2),
            "tags": [f"{label}-tag-{i}-{rng.randint(1, 99)}" for i in range(tag_count)],
        }
    elif schema_name == "order":
        item_count = rng.randint(1, 3)
        payload = {
            "order_id": f"{label}-ord-{rng.randint(100, 999)}",
            "total_cents": base_offset * 10 + rng.randint(100, 900),
            "items": [
                {"sku": f"{label}-sku-{i}-{rng.randint(1, 99)}", "qty": variant_index + i + 1}
                for i in range(item_count)
            ],
        }
    elif schema_name == "metric":
        count_len = rng.randint(1, 4)
        payload = {
            "name": f"{label}-metric-{rng.randint(10, 999)}",
            "passed": bool(variant_index % 2),
            "counts": [base_offset + rng.randint(1, 40) for _ in range(count_len)],
            "meta": {
                "source": f"{label}-src-{rng.randint(1, 99)}",
                "version": variant_index + 1,
            },
        }
    elif schema_name == "profile":
        payload = {
            "handle": f"{label}_user_{rng.randint(10, 999)}",
            "age": 20 + variant_index * 7 + rng.randint(0, 5),
            "verified": bool(variant_index % 2),
        }
    else:
        raise ValueError(f"Unknown schema_name: {schema_name!r}")

    assert _fits_schema(payload, SCHEMAS[schema_name]), (
        f"generated payload does not fit schema {schema_name!r}: {payload!r}"
    )
    # T8 is intentionally out of scope: payloads must never contain <think> or </think>.
    lowered = json.dumps(payload).lower()
    assert "<think>" not in lowered and "</think>" not in lowered
    return payload


def _make_distinct_payloads(
    schema_name: str,
    rng: random.Random,
    labels: tuple[str, ...],
) -> list[dict[str, Any]]:
    payloads = [
        _make_valid_payload(schema_name, rng, label=label, variant_index=idx)
        for idx, label in enumerate(labels)
    ]
    for i in range(len(payloads)):
        for j in range(i + 1, len(payloads)):
            assert not _exact_json_equal(payloads[i], payloads[j]), (
                f"expected distinct payloads for {labels[i]!r} and {labels[j]!r}"
            )
    return payloads


# ---------------------------------------------------------------------------- T1: reasoning with draft, </think>, then answer

@pytest.mark.parametrize("backend_name", BACKENDS)
@pytest.mark.parametrize("schema_name", ("score", "task", "order", "metric"))
@pytest.mark.parametrize("draft_mode", DRAFT_MODES)
@pytest.mark.parametrize("answer_mode", DRAFT_MODES)
def test_t1_reasoning_with_draft_then_answer_returns_answer_in_one_request(
    servers, backend_name, schema_name, draft_mode, answer_mode
):
    rng = random.Random(f"t1-{schema_name}-{draft_mode}-{answer_mode}")
    draft, answer, decoy_second = _make_distinct_payloads(
        schema_name, rng, ("draft", "answer", "decoy-retry")
    )
    open_tag, close_tag = THINK_TAG_PAIRS[
        (SCHEMA_NAMES.index(schema_name) + (1 if draft_mode == "fenced" else 0)) % len(THINK_TAG_PAIRS)
    ]

    draft_text = _format_payload(draft, draft_mode, "```json")
    answer_text = _format_payload(answer, answer_mode, "```json")
    reply = f"{open_tag}{_make_prose(rng)}\n{draft_text}\n{_make_prose(rng)}{close_tag}\n{answer_text}"

    replies = [
        ScriptedReply(reply, finish_reason="stop"),
        ScriptedReply(json.dumps(decoy_second), finish_reason="stop"),
    ]
    with backend_session(servers, backend_name, replies) as (lp, srv):
        r = lp.chat([{"role": "user", "content": "emit json"}], json_schema=SCHEMAS[schema_name])
        assert not _exact_json_equal(r.data, draft)
        assert _exact_json_equal(r.data, answer)
        assert len(srv.requests) == 1


@pytest.mark.parametrize("backend_name", BACKENDS)
@pytest.mark.parametrize("tag_pair", THINK_TAG_PAIRS)
@pytest.mark.parametrize("draft_mode", DRAFT_MODES)
def test_t1_letter_case_variants_and_adjacent_tags_return_answer(
    servers, backend_name, tag_pair, draft_mode
):
    open_tag, close_tag = tag_pair
    rng = random.Random(f"t1-case-{open_tag}-{close_tag}-{draft_mode}")
    draft, answer, decoy_second = _make_distinct_payloads(
        "profile", rng, ("case-draft", "case-answer", "case-decoy")
    )

    draft_text = _format_payload(draft, draft_mode, "```JSON")
    reply = f"{open_tag}{draft_text}{close_tag}{json.dumps(answer)}"

    replies = [
        ScriptedReply(reply, finish_reason="stop"),
        ScriptedReply(json.dumps(decoy_second), finish_reason="stop"),
    ]
    with backend_session(servers, backend_name, replies) as (lp, srv):
        r = lp.chat([{"role": "user", "content": "emit profile"}], json_schema=PROFILE_SCHEMA)
        assert not _exact_json_equal(r.data, draft)
        assert _exact_json_equal(r.data, answer)
        assert len(srv.requests) == 1


@pytest.mark.parametrize("backend_name", BACKENDS)
def test_t1_generated_reasoning_drafts_with_fixed_seed(servers, backend_name):
    rng = random.Random(11101)
    for case_idx in range(15):
        schema_name = SCHEMA_NAMES[case_idx % len(SCHEMA_NAMES)]
        draft_count = rng.randint(1, 2)
        labels = tuple(f"t1-{case_idx}-d{i}" for i in range(draft_count)) + (
            f"t1-{case_idx}-ans",
            f"t1-{case_idx}-decoy",
        )
        payloads = _make_distinct_payloads(schema_name, rng, labels)
        drafts = payloads[:draft_count]
        answer = payloads[-2]
        decoy_second = payloads[-1]

        open_tag, close_tag = rng.choice(THINK_TAG_PAIRS)
        think_parts: list[str] = []
        if rng.choice((True, False)):
            think_parts.append(_make_prose(rng))
        for draft in drafts:
            mode = rng.choice(DRAFT_MODES)
            think_parts.append(_format_payload(draft, mode, rng.choice(FENCE_OPENS)))
            if rng.choice((True, False)):
                think_parts.append(_make_prose(rng))

        answer_mode = rng.choice(DRAFT_MODES)
        answer_parts: list[str] = []
        if rng.choice((True, False)):
            answer_parts.append(_make_prose(rng))
        answer_parts.append(_format_payload(answer, answer_mode, rng.choice(FENCE_OPENS)))
        if rng.choice((True, False)):
            answer_parts.append(_make_prose(rng))

        reply = f"{open_tag}" + "\n".join(think_parts) + f"{close_tag}\n" + "\n".join(answer_parts)
        replies = [
            ScriptedReply(reply, finish_reason="stop"),
            ScriptedReply(json.dumps(decoy_second), finish_reason="stop"),
        ]
        with backend_session(servers, backend_name, replies) as (lp, srv):
            r = lp.chat([{"role": "user", "content": "emit json"}], json_schema=SCHEMAS[schema_name])
            for draft in drafts:
                assert not _exact_json_equal(r.data, draft), f"T1 case {case_idx} returned draft"
            assert _exact_json_equal(r.data, answer), f"T1 case {case_idx} returned {r.data!r}"
            assert len(srv.requests) == 1, f"T1 case {case_idx} made {len(srv.requests)} requests"


# ---------------------------------------------------------------------------- T2: cut-off reasoning (length) with draft retries

@pytest.mark.parametrize("backend_name", BACKENDS)
@pytest.mark.parametrize("schema_name", ("score", "task", "order", "metric"))
@pytest.mark.parametrize("draft_mode", DRAFT_MODES)
def test_t2_cutoff_reasoning_length_with_draft_retries_and_returns_second_reply(
    servers, backend_name, schema_name, draft_mode
):
    rng = random.Random(f"t2-{schema_name}-{draft_mode}")
    draft, second_answer = _make_distinct_payloads(schema_name, rng, ("cutoff-draft", "second-answer"))
    open_tag = OPEN_THINK_TAGS[SCHEMA_NAMES.index(schema_name) % len(OPEN_THINK_TAGS)]

    draft_text = _format_payload(draft, draft_mode, "```json")
    first_reply = f"{open_tag}{_make_prose(rng)}\n{draft_text}\n{_make_unfinished_prose(rng)}"
    replies = [
        ScriptedReply(first_reply, finish_reason="length"),
        ScriptedReply(json.dumps(second_answer), finish_reason="stop"),
    ]
    with backend_session(servers, backend_name, replies) as (lp, srv):
        r = lp.chat([{"role": "user", "content": "emit json"}], json_schema=SCHEMAS[schema_name])
        assert not _exact_json_equal(r.data, draft)
        assert _exact_json_equal(r.data, second_answer)
        assert len(srv.requests) == 2


@pytest.mark.parametrize("backend_name", BACKENDS)
@pytest.mark.parametrize("open_tag", OPEN_THINK_TAGS)
@pytest.mark.parametrize("draft_mode", DRAFT_MODES)
def test_t2_cutoff_reasoning_letter_cases_ending_right_after_draft_retries(
    servers, backend_name, open_tag, draft_mode
):
    rng = random.Random(f"t2-case-{open_tag}-{draft_mode}")
    draft, second_answer = _make_distinct_payloads("profile", rng, ("case-draft", "case-second"))

    draft_text = _format_payload(draft, draft_mode, "```")
    first_reply = f"{open_tag}{draft_text}"
    second_reply = _format_payload(second_answer, "fenced", "```json")
    replies = [
        ScriptedReply(first_reply, finish_reason="length"),
        ScriptedReply(second_reply, finish_reason="stop"),
    ]
    with backend_session(servers, backend_name, replies) as (lp, srv):
        r = lp.chat([{"role": "user", "content": "emit profile"}], json_schema=PROFILE_SCHEMA)
        assert not _exact_json_equal(r.data, draft)
        assert _exact_json_equal(r.data, second_answer)
        assert len(srv.requests) == 2


@pytest.mark.parametrize("backend_name", BACKENDS)
def test_t2_generated_cutoff_reasoning_length_with_fixed_seed(servers, backend_name):
    rng = random.Random(22202)
    for case_idx in range(15):
        schema_name = SCHEMA_NAMES[case_idx % len(SCHEMA_NAMES)]
        draft, second_draft, second_answer = _make_distinct_payloads(
            schema_name,
            rng,
            (f"t2-{case_idx}-d1", f"t2-{case_idx}-d2", f"t2-{case_idx}-ans"),
        )
        open_tag = rng.choice(OPEN_THINK_TAGS)
        draft_mode = rng.choice(DRAFT_MODES)
        draft_text = _format_payload(draft, draft_mode, rng.choice(FENCE_OPENS))

        first_parts: list[str] = []
        if rng.choice((True, False)):
            first_parts.append(_make_prose(rng))
        first_parts.append(draft_text)
        if rng.choice((True, False)):
            first_parts.append(_make_unfinished_prose(rng))
        first_reply = open_tag + "\n".join(first_parts)

        if rng.choice((True, False)):
            s_open, s_close = rng.choice(THINK_TAG_PAIRS)
            s_draft_text = _format_payload(second_draft, rng.choice(DRAFT_MODES), rng.choice(FENCE_OPENS))
            second_reply = (
                f"{s_open}{_make_prose(rng)}\n{s_draft_text}{s_close}\n"
                f"{_format_payload(second_answer, rng.choice(DRAFT_MODES), rng.choice(FENCE_OPENS))}"
            )
        else:
            second_reply = _format_payload(second_answer, rng.choice(DRAFT_MODES), rng.choice(FENCE_OPENS))

        replies = [
            ScriptedReply(first_reply, finish_reason="length"),
            ScriptedReply(second_reply, finish_reason="stop"),
        ]
        with backend_session(servers, backend_name, replies) as (lp, srv):
            r = lp.chat([{"role": "user", "content": "emit json"}], json_schema=SCHEMAS[schema_name])
            assert not _exact_json_equal(r.data, draft), f"T2 case {case_idx} returned first draft"
            assert not _exact_json_equal(r.data, second_draft), f"T2 case {case_idx} returned second draft"
            assert _exact_json_equal(r.data, second_answer), f"T2 case {case_idx} returned {r.data!r}"
            assert len(srv.requests) == 2, f"T2 case {case_idx} made {len(srv.requests)} requests"


# ---------------------------------------------------------------------------- T3: unclosed reasoning with finish_reason "stop" retries

@pytest.mark.parametrize("backend_name", BACKENDS)
@pytest.mark.parametrize("schema_name", ("score", "task", "order", "profile"))
@pytest.mark.parametrize("draft_mode", DRAFT_MODES)
def test_t3_unclosed_reasoning_stop_with_draft_retries_and_returns_second_reply(
    servers, backend_name, schema_name, draft_mode
):
    rng = random.Random(f"t3-{schema_name}-{draft_mode}")
    draft, second_answer = _make_distinct_payloads(schema_name, rng, ("stop-draft", "stop-second"))
    open_tag = OPEN_THINK_TAGS[SCHEMA_NAMES.index(schema_name) % len(OPEN_THINK_TAGS)]

    draft_text = _format_payload(draft, draft_mode, "```json")
    first_reply = f"{open_tag}{_make_prose(rng)}\n{draft_text}\n{_make_prose(rng)}"
    replies = [
        ScriptedReply(first_reply, finish_reason="stop"),
        ScriptedReply(json.dumps(second_answer), finish_reason="stop"),
    ]
    with backend_session(servers, backend_name, replies) as (lp, srv):
        r = lp.chat([{"role": "user", "content": "emit json"}], json_schema=SCHEMAS[schema_name])
        assert not _exact_json_equal(r.data, draft)
        assert _exact_json_equal(r.data, second_answer)
        assert len(srv.requests) == 2


@pytest.mark.parametrize("backend_name", BACKENDS)
@pytest.mark.parametrize("open_tag", OPEN_THINK_TAGS)
@pytest.mark.parametrize("draft_mode", DRAFT_MODES)
def test_t3_unclosed_reasoning_stop_letter_cases_retry(servers, backend_name, open_tag, draft_mode):
    rng = random.Random(f"t3-case-{open_tag}-{draft_mode}")
    draft, second_answer = _make_distinct_payloads("metric", rng, ("stop-case-draft", "stop-case-ans"))

    first_reply = f"{open_tag}{_format_payload(draft, draft_mode, '```JSON')}"
    replies = [
        ScriptedReply(first_reply, finish_reason="stop"),
        ScriptedReply(json.dumps(second_answer), finish_reason="stop"),
    ]
    with backend_session(servers, backend_name, replies) as (lp, srv):
        r = lp.chat([{"role": "user", "content": "emit metric"}], json_schema=METRIC_SCHEMA)
        assert not _exact_json_equal(r.data, draft)
        assert _exact_json_equal(r.data, second_answer)
        assert len(srv.requests) == 2


@pytest.mark.parametrize("backend_name", BACKENDS)
def test_t3_generated_unclosed_reasoning_stop_with_fixed_seed(servers, backend_name):
    rng = random.Random(33303)
    for case_idx in range(15):
        schema_name = SCHEMA_NAMES[case_idx % len(SCHEMA_NAMES)]
        draft, second_answer = _make_distinct_payloads(
            schema_name, rng, (f"t3-{case_idx}-draft", f"t3-{case_idx}-ans")
        )
        open_tag = rng.choice(OPEN_THINK_TAGS)
        draft_text = _format_payload(draft, rng.choice(DRAFT_MODES), rng.choice(FENCE_OPENS))

        parts: list[str] = []
        if rng.choice((True, False)):
            parts.append(_make_prose(rng))
        parts.append(draft_text)
        if rng.choice((True, False)):
            parts.append(_make_prose(rng))
        first_reply = open_tag + "\n".join(parts)
        second_reply = _format_payload(second_answer, rng.choice(DRAFT_MODES), rng.choice(FENCE_OPENS))

        replies = [
            ScriptedReply(first_reply, finish_reason="stop"),
            ScriptedReply(second_reply, finish_reason="stop"),
        ]
        with backend_session(servers, backend_name, replies) as (lp, srv):
            r = lp.chat([{"role": "user", "content": "emit json"}], json_schema=SCHEMAS[schema_name])
            assert not _exact_json_equal(r.data, draft), f"T3 case {case_idx} returned draft"
            assert _exact_json_equal(r.data, second_answer), f"T3 case {case_idx} returned {r.data!r}"
            assert len(srv.requests) == 2, f"T3 case {case_idx} made {len(srv.requests)} requests"


# ---------------------------------------------------------------------------- T4: two cut-off replies with drafts raise LLMError after 2 requests

@pytest.mark.parametrize("backend_name", BACKENDS)
@pytest.mark.parametrize("schema_name", ("score", "task", "order", "metric"))
@pytest.mark.parametrize(
    ("first_mode", "second_mode"),
    [
        ("plain", "plain"),
        ("plain", "fenced"),
        ("fenced", "plain"),
        ("fenced", "fenced"),
    ],
)
def test_t4_two_cutoff_reasoning_replies_with_drafts_raise_llm_bad_json(
    servers, backend_name, schema_name, first_mode, second_mode
):
    rng = random.Random(f"t4-{schema_name}-{first_mode}-{second_mode}")
    draft1, draft2, unused_third = _make_distinct_payloads(
        schema_name, rng, ("cut-draft-1", "cut-draft-2", "unused-third")
    )
    open1 = OPEN_THINK_TAGS[SCHEMA_NAMES.index(schema_name) % len(OPEN_THINK_TAGS)]
    open2 = OPEN_THINK_TAGS[(SCHEMA_NAMES.index(schema_name) + 1) % len(OPEN_THINK_TAGS)]

    reply1 = f"{open1}{_make_prose(rng)}\n{_format_payload(draft1, first_mode, '```json')}\n{_make_unfinished_prose(rng)}"
    reply2 = f"{open2}{_make_prose(rng)}\n{_format_payload(draft2, second_mode, '```JSON')}\n{_make_unfinished_prose(rng)}"
    replies = [
        ScriptedReply(reply1, finish_reason="length"),
        ScriptedReply(reply2, finish_reason="length"),
        ScriptedReply(json.dumps(unused_third), finish_reason="stop"),
    ]
    with backend_session(servers, backend_name, replies) as (lp, srv):
        with pytest.raises(lp.LLMError) as exc:
            lp.chat([{"role": "user", "content": "emit json"}], json_schema=SCHEMAS[schema_name])
        assert exc.value.code == "llm_bad_json"
        assert len(srv.requests) == 2


@pytest.mark.parametrize("backend_name", BACKENDS)
@pytest.mark.parametrize(
    ("first_reason", "second_reason"),
    [
        ("length", "length"),
        ("length", "stop"),
        ("stop", "length"),
        ("stop", "stop"),
    ],
)
def test_t4_two_unclosed_reasoning_replies_across_finish_reasons_raise_after_two_requests(
    servers, backend_name, first_reason, second_reason
):
    rng = random.Random(f"t4-reasons-{first_reason}-{second_reason}")
    draft1, draft2, unused_third = _make_distinct_payloads(
        "profile", rng, ("unclosed-1", "unclosed-2", "unused-3")
    )
    reply1 = f"<THINK>{_format_payload(draft1, 'plain')}"
    reply2 = f"<Think>{_format_payload(draft2, 'fenced', '```json')}"
    replies = [
        ScriptedReply(reply1, finish_reason=first_reason),
        ScriptedReply(reply2, finish_reason=second_reason),
        ScriptedReply(json.dumps(unused_third), finish_reason="stop"),
    ]
    with backend_session(servers, backend_name, replies) as (lp, srv):
        with pytest.raises(lp.LLMError) as exc:
            lp.chat([{"role": "user", "content": "emit profile"}], json_schema=PROFILE_SCHEMA)
        assert exc.value.code == "llm_bad_json"
        assert len(srv.requests) == 2


@pytest.mark.parametrize("backend_name", BACKENDS)
def test_t4_generated_double_cutoff_with_fixed_seed(servers, backend_name):
    rng = random.Random(44404)
    for case_idx in range(15):
        schema_name = SCHEMA_NAMES[case_idx % len(SCHEMA_NAMES)]
        draft1, draft2, unused_third = _make_distinct_payloads(
            schema_name, rng, (f"t4-{case_idx}-d1", f"t4-{case_idx}-d2", f"t4-{case_idx}-unused")
        )
        open1 = rng.choice(OPEN_THINK_TAGS)
        open2 = rng.choice(OPEN_THINK_TAGS)
        d1_text = _format_payload(draft1, rng.choice(DRAFT_MODES), rng.choice(FENCE_OPENS))
        d2_text = _format_payload(draft2, rng.choice(DRAFT_MODES), rng.choice(FENCE_OPENS))

        reply1 = f"{open1}{_make_prose(rng)}\n{d1_text}\n{_make_unfinished_prose(rng)}"
        reply2 = f"{open2}{_make_prose(rng)}\n{d2_text}\n{_make_unfinished_prose(rng)}"
        replies = [
            ScriptedReply(reply1, finish_reason="length"),
            ScriptedReply(reply2, finish_reason="length"),
            ScriptedReply(json.dumps(unused_third), finish_reason="stop"),
        ]
        with backend_session(servers, backend_name, replies) as (lp, srv):
            with pytest.raises(lp.LLMError) as exc:
                lp.chat([{"role": "user", "content": "emit json"}], json_schema=SCHEMAS[schema_name])
            assert exc.value.code == "llm_bad_json", f"T4 case {case_idx} got code {exc.value.code!r}"
            assert len(srv.requests) == 2, f"T4 case {case_idx} made {len(srv.requests)} requests"


# ---------------------------------------------------------------------------- T5: missing opening tag (text + draft + </think> + answer)

@pytest.mark.parametrize("backend_name", BACKENDS)
@pytest.mark.parametrize("schema_name", ("score", "task", "order", "metric"))
@pytest.mark.parametrize("draft_mode", DRAFT_MODES)
@pytest.mark.parametrize("answer_mode", DRAFT_MODES)
def test_t5_missing_opening_tag_with_draft_returns_answer_in_one_request(
    servers, backend_name, schema_name, draft_mode, answer_mode
):
    rng = random.Random(f"t5-{schema_name}-{draft_mode}-{answer_mode}")
    draft, answer, decoy_second = _make_distinct_payloads(
        schema_name, rng, ("no-open-draft", "no-open-answer", "no-open-decoy")
    )
    close_tag = CLOSE_THINK_TAGS[SCHEMA_NAMES.index(schema_name) % len(CLOSE_THINK_TAGS)]

    draft_text = _format_payload(draft, draft_mode, "```json")
    answer_text = _format_payload(answer, answer_mode, "```json")
    reply = f"{_make_prose(rng)}\n{draft_text}\n{_make_prose(rng)}{close_tag}\n{answer_text}"

    replies = [
        ScriptedReply(reply, finish_reason="stop"),
        ScriptedReply(json.dumps(decoy_second), finish_reason="stop"),
    ]
    with backend_session(servers, backend_name, replies) as (lp, srv):
        r = lp.chat([{"role": "user", "content": "emit json"}], json_schema=SCHEMAS[schema_name])
        assert not _exact_json_equal(r.data, draft)
        assert _exact_json_equal(r.data, answer)
        assert len(srv.requests) == 1


@pytest.mark.parametrize("backend_name", BACKENDS)
@pytest.mark.parametrize("close_tag", CLOSE_THINK_TAGS)
@pytest.mark.parametrize("draft_mode", DRAFT_MODES)
def test_t5_missing_opening_tag_letter_cases_return_answer(
    servers, backend_name, close_tag, draft_mode
):
    rng = random.Random(f"t5-case-{close_tag}-{draft_mode}")
    draft, answer, decoy_second = _make_distinct_payloads(
        "profile", rng, ("close-draft", "close-answer", "close-decoy")
    )

    draft_text = _format_payload(draft, draft_mode, "```JSON")
    reply = f"Initial candidate:\n{draft_text}\nRevised notes.{close_tag}{json.dumps(answer)}"
    replies = [
        ScriptedReply(reply, finish_reason="stop"),
        ScriptedReply(json.dumps(decoy_second), finish_reason="stop"),
    ]
    with backend_session(servers, backend_name, replies) as (lp, srv):
        r = lp.chat([{"role": "user", "content": "emit profile"}], json_schema=PROFILE_SCHEMA)
        assert not _exact_json_equal(r.data, draft)
        assert _exact_json_equal(r.data, answer)
        assert len(srv.requests) == 1


@pytest.mark.parametrize("backend_name", BACKENDS)
def test_t5_generated_missing_opening_tag_with_fixed_seed(servers, backend_name):
    rng = random.Random(55505)
    for case_idx in range(15):
        schema_name = SCHEMA_NAMES[case_idx % len(SCHEMA_NAMES)]
        draft_count = rng.randint(1, 2)
        labels = tuple(f"t5-{case_idx}-d{i}" for i in range(draft_count)) + (
            f"t5-{case_idx}-ans",
            f"t5-{case_idx}-decoy",
        )
        payloads = _make_distinct_payloads(schema_name, rng, labels)
        drafts = payloads[:draft_count]
        answer = payloads[-2]
        decoy_second = payloads[-1]

        close_tag = rng.choice(CLOSE_THINK_TAGS)
        prefix_parts = [_make_prose(rng)]
        for draft in drafts:
            prefix_parts.append(_format_payload(draft, rng.choice(DRAFT_MODES), rng.choice(FENCE_OPENS)))
            if rng.choice((True, False)):
                prefix_parts.append(_make_prose(rng))

        answer_parts: list[str] = []
        if rng.choice((True, False)):
            answer_parts.append(_make_prose(rng))
        answer_parts.append(_format_payload(answer, rng.choice(DRAFT_MODES), rng.choice(FENCE_OPENS)))
        if rng.choice((True, False)):
            answer_parts.append(_make_prose(rng))

        reply = "\n".join(prefix_parts) + f"\n{close_tag}\n" + "\n".join(answer_parts)
        replies = [
            ScriptedReply(reply, finish_reason="stop"),
            ScriptedReply(json.dumps(decoy_second), finish_reason="stop"),
        ]
        with backend_session(servers, backend_name, replies) as (lp, srv):
            r = lp.chat([{"role": "user", "content": "emit json"}], json_schema=SCHEMAS[schema_name])
            for draft in drafts:
                assert not _exact_json_equal(r.data, draft), f"T5 case {case_idx} returned draft"
            assert _exact_json_equal(r.data, answer), f"T5 case {case_idx} returned {r.data!r}"
            assert len(srv.requests) == 1, f"T5 case {case_idx} made {len(srv.requests)} requests"


# ---------------------------------------------------------------------------- T6: complete reasoning block and then nothing retries

@pytest.mark.parametrize("backend_name", BACKENDS)
@pytest.mark.parametrize("schema_name", ("score", "task", "order", "profile"))
@pytest.mark.parametrize("content_kind", ("plain_draft", "fenced_draft", "prose_only"))
def test_t6_complete_reasoning_block_then_nothing_retries(
    servers, backend_name, schema_name, content_kind
):
    rng = random.Random(f"t6-{schema_name}-{content_kind}")
    draft, second_answer = _make_distinct_payloads(schema_name, rng, ("only-think-draft", "only-think-ans"))
    open_tag, close_tag = THINK_TAG_PAIRS[SCHEMA_NAMES.index(schema_name) % len(THINK_TAG_PAIRS)]

    if content_kind == "plain_draft":
        inner = f"{_make_prose(rng)}\n{_format_payload(draft, 'plain')}\n{_make_prose(rng)}"
    elif content_kind == "fenced_draft":
        inner = f"{_make_prose(rng)}\n{_format_payload(draft, 'fenced', '```json')}\n{_make_prose(rng)}"
    else:
        inner = f"{_make_prose(rng)} {_make_prose(rng)}"

    replies = [
        ScriptedReply(f"{open_tag}{inner}{close_tag}", finish_reason="stop"),
        ScriptedReply(json.dumps(second_answer), finish_reason="stop"),
    ]
    with backend_session(servers, backend_name, replies) as (lp, srv):
        r = lp.chat([{"role": "user", "content": "emit json"}], json_schema=SCHEMAS[schema_name])
        if content_kind != "prose_only":
            assert not _exact_json_equal(r.data, draft)
        assert _exact_json_equal(r.data, second_answer)
        assert len(srv.requests) == 2


@pytest.mark.parametrize("backend_name", BACKENDS)
@pytest.mark.parametrize("trailing", ("", "   ", "\n\n\t "))
@pytest.mark.parametrize("finish_reason", ("stop", "length"))
@pytest.mark.parametrize("tag_pair", (("<think>", "</think>"), ("<THINK>", "</THINK>")))
def test_t6_complete_reasoning_then_whitespace_or_length_retries(
    servers, backend_name, trailing, finish_reason, tag_pair
):
    open_tag, close_tag = tag_pair
    rng = random.Random(f"t6-ws-{len(trailing)}-{finish_reason}-{open_tag}")
    draft, second_answer = _make_distinct_payloads("metric", rng, ("ws-draft", "ws-answer"))

    first_reply = f"{open_tag}{_format_payload(draft, 'fenced', '```json')}{close_tag}{trailing}"
    replies = [
        ScriptedReply(first_reply, finish_reason=finish_reason),
        ScriptedReply(json.dumps(second_answer), finish_reason="stop"),
    ]
    with backend_session(servers, backend_name, replies) as (lp, srv):
        r = lp.chat([{"role": "user", "content": "emit metric"}], json_schema=METRIC_SCHEMA)
        assert not _exact_json_equal(r.data, draft)
        assert _exact_json_equal(r.data, second_answer)
        assert len(srv.requests) == 2


@pytest.mark.parametrize("backend_name", BACKENDS)
@pytest.mark.parametrize("draft_mode", DRAFT_MODES)
def test_t6_two_complete_reasoning_only_replies_raise_llm_bad_json(servers, backend_name, draft_mode):
    rng = random.Random(f"t6-fail-{draft_mode}")
    draft1, draft2, unused_third = _make_distinct_payloads(
        "score", rng, ("empty-after-1", "empty-after-2", "unused-3")
    )
    replies = [
        ScriptedReply(f"<think>{_format_payload(draft1, draft_mode, '```json')}</think>", finish_reason="stop"),
        ScriptedReply(f"<THINK>{_format_payload(draft2, draft_mode, '```')}</THINK>\n", finish_reason="stop"),
        ScriptedReply(json.dumps(unused_third), finish_reason="stop"),
    ]
    with backend_session(servers, backend_name, replies) as (lp, srv):
        with pytest.raises(lp.LLMError) as exc:
            lp.chat([{"role": "user", "content": "rate"}], json_schema=SCORE_SCHEMA)
        assert exc.value.code == "llm_bad_json"
        assert len(srv.requests) == 2


@pytest.mark.parametrize("backend_name", BACKENDS)
def test_t6_generated_complete_reasoning_only_with_fixed_seed(servers, backend_name):
    rng = random.Random(66606)
    for case_idx in range(15):
        schema_name = SCHEMA_NAMES[case_idx % len(SCHEMA_NAMES)]
        draft, second_answer = _make_distinct_payloads(
            schema_name, rng, (f"t6-{case_idx}-draft", f"t6-{case_idx}-ans")
        )
        open_tag, close_tag = rng.choice(THINK_TAG_PAIRS)
        kind = rng.choice(("plain", "fenced", "prose"))
        if kind == "prose":
            inner = f"{_make_prose(rng)} {_make_prose(rng)}"
        else:
            inner = f"{_make_prose(rng)}\n{_format_payload(draft, kind, rng.choice(FENCE_OPENS))}"
        trailing = rng.choice(("", " ", "\n", "\n  \n"))
        finish_reason = rng.choice(("stop", "length"))

        replies = [
            ScriptedReply(f"{open_tag}{inner}{close_tag}{trailing}", finish_reason=finish_reason),
            ScriptedReply(
                _format_payload(second_answer, rng.choice(DRAFT_MODES), rng.choice(FENCE_OPENS)),
                finish_reason="stop",
            ),
        ]
        with backend_session(servers, backend_name, replies) as (lp, srv):
            r = lp.chat([{"role": "user", "content": "emit json"}], json_schema=SCHEMAS[schema_name])
            if kind != "prose":
                assert not _exact_json_equal(r.data, draft), f"T6 case {case_idx} returned draft"
            assert _exact_json_equal(r.data, second_answer), f"T6 case {case_idx} returned {r.data!r}"
            assert len(srv.requests) == 2, f"T6 case {case_idx} made {len(srv.requests)} requests"


# ---------------------------------------------------------------------------- T7: two reasoning blocks, each with a draft, then answer

@pytest.mark.parametrize("backend_name", BACKENDS)
@pytest.mark.parametrize("schema_name", ("score", "task", "order", "metric"))
@pytest.mark.parametrize(
    ("first_mode", "second_mode"),
    [
        ("plain", "plain"),
        ("plain", "fenced"),
        ("fenced", "plain"),
        ("fenced", "fenced"),
    ],
)
def test_t7_two_reasoning_blocks_each_with_draft_returns_answer_in_one_request(
    servers, backend_name, schema_name, first_mode, second_mode
):
    rng = random.Random(f"t7-{schema_name}-{first_mode}-{second_mode}")
    draft1, draft2, answer, decoy_second = _make_distinct_payloads(
        schema_name, rng, ("block1-draft", "block2-draft", "final-answer", "decoy-retry")
    )
    open1, close1 = THINK_TAG_PAIRS[SCHEMA_NAMES.index(schema_name) % len(THINK_TAG_PAIRS)]
    open2, close2 = THINK_TAG_PAIRS[(SCHEMA_NAMES.index(schema_name) + 1) % len(THINK_TAG_PAIRS)]

    block1 = f"{open1}{_make_prose(rng)}\n{_format_payload(draft1, first_mode, '```json')}\n{close1}"
    block2 = f"{open2}{_make_prose(rng)}\n{_format_payload(draft2, second_mode, '```JSON')}\n{close2}"
    reply = f"{block1}\n{block2}\n{json.dumps(answer)}"

    replies = [
        ScriptedReply(reply, finish_reason="stop"),
        ScriptedReply(json.dumps(decoy_second), finish_reason="stop"),
    ]
    with backend_session(servers, backend_name, replies) as (lp, srv):
        r = lp.chat([{"role": "user", "content": "emit json"}], json_schema=SCHEMAS[schema_name])
        assert not _exact_json_equal(r.data, draft1)
        assert not _exact_json_equal(r.data, draft2)
        assert _exact_json_equal(r.data, answer)
        assert len(srv.requests) == 1


@pytest.mark.parametrize("backend_name", BACKENDS)
@pytest.mark.parametrize("answer_mode", DRAFT_MODES)
@pytest.mark.parametrize("between", ("", "\n", "\nRevising the draft.\n"))
def test_t7_two_reasoning_blocks_letter_cases_and_answer_styles(
    servers, backend_name, answer_mode, between
):
    rng = random.Random(f"t7-style-{answer_mode}-{len(between)}")
    draft1, draft2, answer, decoy_second = _make_distinct_payloads(
        "profile", rng, ("two-b1", "two-b2", "two-ans", "two-decoy")
    )

    block1 = f"<THINK>{_format_payload(draft1, 'fenced', '```json')}</THINK>"
    block2 = f"<Think>{_format_payload(draft2, 'plain')}</Think>"
    answer_text = _format_payload(answer, answer_mode, "```json")
    reply = f"{block1}{between}{block2}\n{answer_text}"

    replies = [
        ScriptedReply(reply, finish_reason="stop"),
        ScriptedReply(json.dumps(decoy_second), finish_reason="stop"),
    ]
    with backend_session(servers, backend_name, replies) as (lp, srv):
        r = lp.chat([{"role": "user", "content": "emit profile"}], json_schema=PROFILE_SCHEMA)
        assert not _exact_json_equal(r.data, draft1)
        assert not _exact_json_equal(r.data, draft2)
        assert _exact_json_equal(r.data, answer)
        assert len(srv.requests) == 1


@pytest.mark.parametrize("backend_name", BACKENDS)
def test_t7_generated_two_reasoning_blocks_with_fixed_seed(servers, backend_name):
    rng = random.Random(77707)
    for case_idx in range(15):
        schema_name = SCHEMA_NAMES[case_idx % len(SCHEMA_NAMES)]
        draft1, draft2, answer, decoy_second = _make_distinct_payloads(
            schema_name,
            rng,
            (f"t7-{case_idx}-d1", f"t7-{case_idx}-d2", f"t7-{case_idx}-ans", f"t7-{case_idx}-decoy"),
        )
        open1, close1 = rng.choice(THINK_TAG_PAIRS)
        open2, close2 = rng.choice(THINK_TAG_PAIRS)
        d1_text = _format_payload(draft1, rng.choice(DRAFT_MODES), rng.choice(FENCE_OPENS))
        d2_text = _format_payload(draft2, rng.choice(DRAFT_MODES), rng.choice(FENCE_OPENS))
        answer_text = _format_payload(answer, rng.choice(DRAFT_MODES), rng.choice(FENCE_OPENS))

        block1 = f"{open1}{_make_prose(rng)}\n{d1_text}{close1}"
        block2 = f"{open2}{_make_prose(rng)}\n{d2_text}{close2}"
        middle = "\n" + _make_prose(rng) + "\n" if rng.choice((True, False)) else "\n"
        suffix = "\n" + _make_prose(rng) if rng.choice((True, False)) else ""
        reply = f"{block1}{middle}{block2}\n{answer_text}{suffix}"

        replies = [
            ScriptedReply(reply, finish_reason="stop"),
            ScriptedReply(json.dumps(decoy_second), finish_reason="stop"),
        ]
        with backend_session(servers, backend_name, replies) as (lp, srv):
            r = lp.chat([{"role": "user", "content": "emit json"}], json_schema=SCHEMAS[schema_name])
            assert not _exact_json_equal(r.data, draft1), f"T7 case {case_idx} returned draft1"
            assert not _exact_json_equal(r.data, draft2), f"T7 case {case_idx} returned draft2"
            assert _exact_json_equal(r.data, answer), f"T7 case {case_idx} returned {r.data!r}"
            assert len(srv.requests) == 1, f"T7 case {case_idx} made {len(srv.requests)} requests"
