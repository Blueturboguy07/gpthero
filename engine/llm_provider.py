"""Small provider interface for LLM calls: a local Ollama server, or publik API for the hosted version.

Every LLM feature in GPTHero calls `chat()` from this module. Two backends:

    ollama  (default on a computer) a local Ollama server. No text leaves the computer and no key is needed.
    publik  (default when hosted)   publik API (OpenAI-compatible /chat/completions). Each call is paid
                                    with the publik key of the person who sent the request: the web app
                                    sends it in the `x-publik-key` header, a middleware in main.py puts it
                                    in a context variable (set_request_key), and this module reads it.

Environment:
    LITMUS_LLM_BACKEND  "ollama" or "publik"  (default: publik when the engine is hosted, else ollama)
    LITMUS_LLM_URL      Ollama base URL       (default http://127.0.0.1:11434)
    LITMUS_LLM_MODEL    Ollama default model  (default qwen2.5:7b; qwen2.5:3b is the fast choice)
    LITMUS_PUBLIK_API   publik API base URL   (default https://publikhq.com/api/v1)
    LITMUS_PUBLIK_MODEL publik tier name      (default publik-fast; the Ollama names map to it)

Usage (from a feature router in engine/features/<key>/router.py):

    from llm_provider import chat, LLMError

    r = chat([{"role": "user", "content": "Say hi"}])
    r.content            # "Hi!"

    schema = {"type": "object", "properties": {"score": {"type": "integer"}}, "required": ["score"]}
    r = chat(messages, json_schema=schema, model="qwen2.5:3b")
    r.data               # {"score": 7}  (parsed JSON; LLMError "llm_bad_json" when the reply is not JSON)

    for piece in chat(messages, stream=True):   # generator of text pieces
        ...

Errors: every failure raises LLMError (code, message, status, details). LLMError is a subclass
of the engine's DetectError, so if a router lets it escape, the engine returns the normal error
JSON {"error": {"code", "message", "details"}} with the right HTTP status:
    llm_unavailable     503  the LLM server does not answer (or publik is busy: 429, 5xx)
    llm_model_missing   503  the Ollama model is not pulled (ollama pull <model>)
    llm_timeout         504  no answer before `timeout` seconds
    llm_bad_json        502  json_schema was given but the reply is not valid JSON (or does not match it)
    llm_error           502  any other error from the LLM server
    sign_in_required    401  publik backend: the request has no publik key, or publik refused the key
    insufficient_credit 402  publik backend: the person's publik balance is too low
                             (details: top_up_url, plan_embed_url, embed_url)
    daily_cap_reached   429  publik backend: the account reached its daily limit, which starts again at 00:00 UTC

A publik key is a secret: this module never puts it in an error message, a detail or a log line.
Only the Python standard library is used (urllib), so the module adds no dependency.
"""

from __future__ import annotations

import contextvars
import json
import os
import re
import socket
import time
import urllib.error
import urllib.request
from dataclasses import dataclass, field
from typing import Any, Iterator

try:  # inside the engine: reuse its error type so the global handler formats the response
    from litmus_engine.detect import DetectError as _BaseError
except Exception:  # pragma: no cover - module used outside the engine
    class _BaseError(Exception):  # type: ignore[no-redef]
        def __init__(self, code, message, status=422, details=None):
            super().__init__(message)
            self.code, self.message, self.status, self.details = code, message, status, details or {}


DEFAULT_URL = "http://127.0.0.1:11434"
DEFAULT_MODEL = "qwen2.5:7b"
FAST_MODEL = "qwen2.5:3b"
DEFAULT_PUBLIK_API = "https://publikhq.com/api/v1"
DEFAULT_PUBLIK_MODEL = "publik-fast"
PUBLIK_TIERS = ("publik-fast", "publik-balanced", "publik-smart")
# A new try does not help: the person must act, or a new day must start.
REFUSALS = ("insufficient_credit", "sign_in_required", "daily_cap_reached")

# The publik key of the request that is running now (set by the middleware in main.py).
_REQUEST_KEY: contextvars.ContextVar[str | None] = contextvars.ContextVar("litmus_publik_key", default=None)


def set_request_key(key: str | None) -> contextvars.Token:
    """Set the publik key of the current request. Give the token to reset_request_key() at the end."""
    key = (key or "").strip() or None
    return _REQUEST_KEY.set(key)


def reset_request_key(token: contextvars.Token) -> None:
    _REQUEST_KEY.reset(token)


def request_key() -> str | None:
    """The publik key of the current request, or None. A secret: never log it or return it."""
    return _REQUEST_KEY.get()


def _hosted() -> bool:
    try:
        from litmus_engine import config
        return bool(config.HOSTED)
    except Exception:  # pragma: no cover - module used outside the engine
        return os.environ.get("LITMUS_HOSTED", "") == "1" or bool(os.environ.get("VERCEL"))


def backend() -> str:
    """"publik" or "ollama" (read at each call, so a test can change it)."""
    b = os.environ.get("LITMUS_LLM_BACKEND", "").strip().lower()
    if b in ("publik", "ollama"):
        return b
    return "publik" if _hosted() else "ollama"


def base_url() -> str:
    if backend() == "publik":
        return publik_base()
    return os.environ.get("LITMUS_LLM_URL", DEFAULT_URL).rstrip("/")


def publik_base() -> str:
    return (os.environ.get("LITMUS_PUBLIK_API", "").strip() or DEFAULT_PUBLIK_API).rstrip("/")


def publik_model(model: str | None = None) -> str:
    """The publik tier for a model name: a tier name stays, any other name (an Ollama name) maps to LITMUS_PUBLIK_MODEL."""
    if model in PUBLIK_TIERS:
        return model  # type: ignore[return-value]
    if model and "/" in model:
        return model  # a pinned publik model, e.g. "anthropic/claude-sonnet-4-6"
    return os.environ.get("LITMUS_PUBLIK_MODEL", "").strip() or DEFAULT_PUBLIK_MODEL


def default_model() -> str:
    if backend() == "publik":
        return publik_model()
    return os.environ.get("LITMUS_LLM_MODEL", DEFAULT_MODEL)


def served_model(model: str | None = None) -> str:
    """The model name a result reports: the publik tier in the hosted version, else the local model that was asked for."""
    if backend() == "publik":
        return publik_model(model)
    return model or default_model()


class LLMError(_BaseError):
    """Raised for every LLM failure. Fields: code, message, status, details."""

    def __init__(self, code: str, message: str, status: int = 502, details: dict | None = None):
        super().__init__(code, message, status, details or {})

    def payload(self) -> dict:
        body: dict[str, Any] = {"code": self.code, "message": self.message}
        if self.details:
            body["details"] = self.details
        return {"error": body}


@dataclass
class ChatResult:
    content: str
    model: str
    data: Any = None  # parsed JSON when json_schema was given
    done_reason: str | None = None
    prompt_tokens: int | None = None
    output_tokens: int | None = None
    duration_ms: int | None = None
    raw: dict = field(default_factory=dict, repr=False)


def _unavailable(url: str, why: str) -> LLMError:
    return LLMError(
        "llm_unavailable",
        f"The local LLM server at {url} does not answer ({why}). "
        "Start Ollama (`ollama serve`) or set LITMUS_LLM_URL.",
        503,
        {"url": url},
    )


def _post(path: str, body: dict, timeout: float):
    url = os.environ.get("LITMUS_LLM_URL", DEFAULT_URL).rstrip("/")
    req = urllib.request.Request(
        url + path,
        data=json.dumps(body).encode("utf-8"),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    try:
        return urllib.request.urlopen(req, timeout=timeout)
    except urllib.error.HTTPError as e:
        text = e.read().decode("utf-8", "replace")
        try:
            msg = json.loads(text).get("error", text)
        except ValueError:
            msg = text
        model = body.get("model")
        if e.code == 404 and "not found" in str(msg).lower():
            raise LLMError(
                "llm_model_missing",
                f"The model '{model}' is not installed in Ollama. Run `ollama pull {model}`.",
                503,
                {"model": model},
            ) from None
        raise LLMError("llm_error", f"Ollama returned HTTP {e.code}: {msg}", 502, {"status": e.code}) from None
    except urllib.error.URLError as e:
        reason = e.reason
        if isinstance(reason, (socket.timeout, TimeoutError)):
            raise LLMError("llm_timeout", f"The local LLM did not answer within {timeout:.0f} s.", 504) from None
        raise _unavailable(url, str(reason)) from None
    except (socket.timeout, TimeoutError):
        raise LLMError("llm_timeout", f"The local LLM did not answer within {timeout:.0f} s.", 504) from None
    except (ConnectionError, OSError) as e:
        raise _unavailable(url, str(e)) from None


def _body(messages, model, json_schema, stream, options, keep_alive):
    if not isinstance(messages, list) or not messages:
        raise LLMError("invalid_request", "messages must be a non-empty list of {role, content}.", 400)
    # Memory guard (24 GB Mac): by default every call uses ONE model, so Ollama never holds two models at once.
    # Set LITMUS_LLM_SINGLE_MODEL=0 to let callers choose a model again.
    if os.environ.get("LITMUS_LLM_SINGLE_MODEL", "1") != "0":
        model = default_model()
    body: dict[str, Any] = {"model": model or default_model(), "messages": messages, "stream": stream}
    if json_schema is not None:
        body["format"] = json_schema  # Ollama structured output: a JSON schema or the string "json"
    opts = {"temperature": 0} if json_schema is not None else {}
    if options:
        opts.update({k: v for k, v in options.items() if not k.startswith("_")})
    if opts:
        body["options"] = opts
    # Unload the model soon after the last call (default 2 minutes) to keep memory free.
    body["keep_alive"] = keep_alive if keep_alive is not None else os.environ.get("LITMUS_LLM_KEEP_ALIVE", "2m")
    return body


def chat(
    messages: list[dict],
    model: str | None = None,
    json_schema: dict | str | None = None,
    stream: bool = False,
    timeout: float = 120.0,
    options: dict | None = None,
    keep_alive: str | None = None,
):
    """Send a chat to the LLM (the local Ollama server, or publik API when the backend is publik).

    messages     [{"role": "system"|"user"|"assistant", "content": str}, ...]
    model        Ollama model name; default LITMUS_LLM_MODEL (qwen2.5:7b). The publik backend maps it to a tier.
    json_schema  JSON schema dict (or "json") for structured output; temperature defaults to 0
    stream       False -> ChatResult; True -> generator of text pieces (str)
    timeout      seconds to wait for the first byte (and between stream pieces)
    options      Ollama options, e.g. {"temperature": 0.2, "num_ctx": 8192, "num_predict": 512}
    keep_alive   how long Ollama keeps the model in memory, e.g. "10m" (Ollama only)
    """
    if backend() == "publik":
        return _publik_chat(messages, model, json_schema, stream, timeout, options)
    body = _body(messages, model, json_schema, stream, options, keep_alive)
    if stream:
        return _stream(body, timeout)
    t0 = time.monotonic()
    with _post("/api/chat", body, timeout) as resp:
        raw = json.loads(resp.read().decode("utf-8"))
    content = (raw.get("message") or {}).get("content", "")
    result = ChatResult(
        content=content,
        model=raw.get("model", body["model"]),
        done_reason=raw.get("done_reason"),
        prompt_tokens=raw.get("prompt_eval_count"),
        output_tokens=raw.get("eval_count"),
        duration_ms=int((time.monotonic() - t0) * 1000),
        raw=raw,
    )
    if json_schema is not None:
        try:
            result.data = _parse_json_reply(content, json_schema)
        except ValueError:
            if not options_retried(options):
                more = _retry_options(options, result.done_reason)
                return chat(messages, model, json_schema, stream, timeout, more, keep_alive)
            raise LLMError("llm_bad_json", "The local LLM did not return valid JSON.", 502,
                           {"content": content[:500], "finish_reason": result.done_reason}) from None
    return result


_THINK_RE = re.compile(r"<think>.*?</think>", re.DOTALL | re.IGNORECASE)
_THINK_OPEN_RE = re.compile(r"<think>.*$", re.DOTALL | re.IGNORECASE)
_THINK_CLOSE_RE = re.compile(r"</think>", re.IGNORECASE)
_FENCE_RE = re.compile(r"```(?:[a-zA-Z0-9_-]*[ \t]*\r?\n|json\s*)?(.*?)\s*```", re.DOTALL | re.IGNORECASE)


def _strip_thinking(text: str) -> str:
    # Remove closed <think>...</think>, unclosed trailing <think>..., and leading reasoning before </think>.
    cleaned = _THINK_RE.sub("", text)
    cleaned = _THINK_OPEN_RE.sub("", cleaned).strip()
    if not cleaned.startswith("```") and _THINK_CLOSE_RE.search(cleaned):
        cleaned = _THINK_CLOSE_RE.split(cleaned)[-1].strip()
    return cleaned


def _matches_schema(value: Any, json_schema: dict | str | None) -> bool:
    if isinstance(json_schema, dict):
        return not _schema_errors(value, json_schema)
    if json_schema == "json":
        return isinstance(value, dict)
    return True


def _parse_json_reply(content: str, json_schema: dict | str | None = None) -> Any:
    """Extract a JSON value from model output (strips <think>, markdown fences, surrounding prose)."""
    raw = (content or "").strip()
    if not raw:
        raise ValueError("empty reply")
    # Try raw text first so valid JSON strings containing literal <think> tags stay intact.
    try:
        return json.loads(raw)
    except ValueError:
        pass
    text = _strip_thinking(raw)
    if not text:
        raise ValueError("empty reply")
    try:
        return json.loads(text)
    except ValueError:
        pass
    for match in _FENCE_RE.finditer(text):
        snippet = match.group(1).strip()
        if not snippet:
            continue
        try:
            val = json.loads(snippet)
        except ValueError:
            continue
        if _matches_schema(val, json_schema):
            return val
    decoder = json.JSONDecoder()
    i = 0
    n = len(text)
    while i < n:
        if text[i] not in "{[":
            i += 1
            continue
        try:
            val, end = decoder.raw_decode(text, i)
        except json.JSONDecodeError as e:
            if e.pos >= n or "Unterminated string" in e.msg:
                break
            # Advance past e.pos so an inner value inside a broken outer object is not extracted.
            i = max(i + 1, e.pos)
            continue
        if _matches_schema(val, json_schema):
            return val
        i = end
    raise ValueError("no valid JSON found")


def _stream(body: dict, timeout: float) -> Iterator[str]:
    resp = _post("/api/chat", body, timeout)
    try:
        for line in resp:
            line = line.strip()
            if not line:
                continue
            try:
                part = json.loads(line)
            except ValueError:
                continue
            if part.get("error"):
                raise LLMError("llm_error", str(part["error"]), 502)
            piece = (part.get("message") or {}).get("content", "")
            if piece:
                yield piece
            if part.get("done"):
                break
    except (socket.timeout, TimeoutError):
        raise LLMError("llm_timeout", f"The local LLM stopped answering for {timeout:.0f} s.", 504) from None
    finally:
        resp.close()


# ---------------------------------------------------------------------------- publik backend

_SIGN_IN = "Sign in with publik to use this feature."


def _scrub(text: Any, key: str | None) -> str:
    """Text for an error message, with any copy of the key removed."""
    s = str(text or "")
    if key:
        s = s.replace(key, "[key]")
    return s[:500]


def _publik_body(messages, model, stream, options) -> dict:
    if not isinstance(messages, list) or not messages:
        raise LLMError("invalid_request", "messages must be a non-empty list of {role, content}.", 400)
    body: dict[str, Any] = {"model": publik_model(model), "messages": messages, "stream": bool(stream)}
    opts = options or {}
    # The Ollama options that have an OpenAI field; the others (num_ctx, keep_alive, ...) have no meaning here.
    if isinstance(opts.get("temperature"), (int, float)):
        body["temperature"] = opts["temperature"]
    if isinstance(opts.get("top_p"), (int, float)):
        body["top_p"] = opts["top_p"]
    if isinstance(opts.get("num_predict"), int) and opts["num_predict"] > 0:
        body["max_tokens"] = opts["num_predict"] + reasoning_headroom()
    return body


def reasoning_headroom() -> int:
    """Tokens added to every publik output cap for the model's hidden thinking.

    The publik tiers can serve a reasoning model (publik-fast was z-ai/glm-5.3-flash
    on 2026-12-20). Its thinking counts against max_tokens: 300 to 1,100 tokens of
    thinking used up the review's 1,400-token cap, the JSON was cut off, and the
    person saw llm_bad_json (bug report 2026-12-20). The caps in the features were
    set for Ollama, which does not think, so the headroom goes on top of each one.
    Thinking ran up to 3,700 tokens in production, hence 4,096. A model stops when its
    answer is done, so the headroom costs nothing unless used.
    """
    try:
        return max(0, int(os.environ.get("LITMUS_PUBLIK_REASONING_HEADROOM", "4096")))
    except ValueError:
        return 4096


class _Refused(Exception):
    """publik answered 400 (for example, a response_format that it does not take)."""

    def __init__(self, message: str):
        super().__init__(message)
        self.message = message


def _publik_error(status: int, raw: bytes, key: str | None) -> Exception:
    try:
        err = (json.loads(raw.decode("utf-8", "replace")) or {}).get("error") or {}
        if not isinstance(err, dict):
            err = {"message": str(err)}
    except ValueError:
        err = {}
    msg = _scrub(err.get("message"), key)
    if status == 402:
        details = {k: err.get(k) for k in ("top_up_url", "plan_embed_url", "embed_url") if isinstance(err.get(k), str)}
        return LLMError("insufficient_credit", msg or "Not enough publik balance for this feature.", 402, details)
    if status in (401, 403):
        if isinstance(err.get("type"), str):
            return LLMError("sign_in_required", _SIGN_IN, 401)
        # Not publik's own answer (that is always JSON with a type): the attack protection in front of publik took this
        # server for an attacker. It ends after some minutes, and a new sign-in does not help.
        return LLMError("llm_unavailable", _BUSY, 503, {"status": status, "blocked": True})
    if status == 429 and err.get("type") == "daily_cap_reached":
        # The web app shows the time of the person instead (dailyLimitMessage in web/lib/scan/engine.ts).
        return LLMError("daily_cap_reached", "You reached the daily limit of publik. It starts again at midnight UTC.", 429)
    if status in (408, 429):
        return LLMError("llm_unavailable", "The language model service is busy. Try again in a minute.", 503,
                        {"status": status})
    if status >= 500:
        return LLMError("llm_unavailable", "The language model service did not answer. Try again later.", 503,
                        {"status": status})
    if status == 400:
        return _Refused(msg or "The request was refused.")
    return LLMError("llm_error", f"The language model service answered with HTTP {status}. {msg}".strip(), 502,
                    {"status": status})


# The hosted version calls publik for all its users from a few addresses. On 2026-12-22, 12-23 and 12-29 Vercel's
# attack protection answered 403 with a web page for 2 to 5 minutes. Wait and try again before the person sees it.
_BUSY = "The language model service is busy. Try again in a minute."
_BLOCK_WAITS = (3.0, 8.0, 15.0)


def _publik_open(body: dict, key: str, timeout: float):
    for wait in _BLOCK_WAITS:
        try:
            return _publik_open_once(body, key, timeout)
        except LLMError as e:
            if not (e.details or {}).get("blocked"):
                raise
        time.sleep(wait)
    return _publik_open_once(body, key, timeout)


def _publik_open_once(body: dict, key: str, timeout: float):
    req = urllib.request.Request(
        publik_base() + "/chat/completions",
        data=json.dumps(body).encode("utf-8"),
        headers={
            "Content-Type": "application/json",
            "Accept": "text/event-stream" if body.get("stream") else "application/json",
            "Authorization": "Bearer " + key,
            "User-Agent": "GPTHero-engine (+https://www.gpthero.app)",
        },
        method="POST",
    )
    try:
        return urllib.request.urlopen(req, timeout=timeout)
    except urllib.error.HTTPError as e:
        raw = e.read()
        e.close()
        raise _publik_error(e.code, raw, key) from None
    except urllib.error.URLError as e:
        if isinstance(e.reason, (socket.timeout, TimeoutError)):
            raise LLMError("llm_timeout", f"The language model did not answer within {timeout:.0f} s.", 504) from None
        raise LLMError("llm_unavailable", "The language model service does not answer. Check the connection.", 503,
                       {"url": publik_base()}) from None
    except (socket.timeout, TimeoutError):
        raise LLMError("llm_timeout", f"The language model did not answer within {timeout:.0f} s.", 504) from None
    except (ConnectionError, OSError):
        raise LLMError("llm_unavailable", "The language model service does not answer. Check the connection.", 503,
                       {"url": publik_base()}) from None


def _json_instruction(schema: dict | str) -> str:
    text = "Answer with one JSON object and nothing else."
    if isinstance(schema, dict):
        text += " The object must match this JSON schema:\n" + json.dumps(schema)
    return text


def _with_system(messages: list[dict], extra: str) -> list[dict]:
    out = [dict(m) for m in messages]
    if out and out[0].get("role") == "system":
        out[0]["content"] = f"{out[0].get('content', '')}\n\n{extra}"
    else:
        out.insert(0, {"role": "system", "content": extra})
    return out


_TYPES = {"object": dict, "array": list, "string": str, "boolean": bool, "null": type(None)}


def _schema_errors(value: Any, schema: Any, path: str = "$") -> list[str]:
    """A small JSON schema check (type, required, properties, items, enum). Enough for the feature schemas."""
    if not isinstance(schema, dict):
        return []
    errs: list[str] = []
    t = schema.get("type")
    types = t if isinstance(t, list) else [t] if t else []
    if types:
        def ok(v, name):
            if name == "integer":
                return isinstance(v, int) and not isinstance(v, bool)
            if name == "number":
                return isinstance(v, (int, float)) and not isinstance(v, bool)
            py = _TYPES.get(name)
            return py is None or isinstance(v, py)
        if not any(ok(value, n) for n in types):
            return [f"{path}: expected {'/'.join(types)}"]
    if "enum" in schema and value not in schema["enum"]:
        errs.append(f"{path}: not one of the allowed values")
    if isinstance(value, dict):
        for k in schema.get("required") or []:
            if k not in value:
                errs.append(f"{path}.{k}: missing")
        for k, sub in (schema.get("properties") or {}).items():
            if k in value:
                errs.extend(_schema_errors(value[k], sub, f"{path}.{k}"))
    if isinstance(value, list) and isinstance(schema.get("items"), dict):
        for i, item in enumerate(value[:200]):
            errs.extend(_schema_errors(item, schema["items"], f"{path}[{i}]"))
    return errs


def _response_format(json_schema: dict | str) -> dict:
    if isinstance(json_schema, dict):
        return {"type": "json_schema", "json_schema": {"name": "result", "schema": json_schema, "strict": True}}
    return {"type": "json_object"}


def _publik_chat(messages, model, json_schema, stream, timeout, options):
    key = request_key()  # read now, in the request's context: a generator may run later in another thread
    body = _publik_body(messages, model, stream, options)
    if json_schema is not None and "temperature" not in body:
        body["temperature"] = 0
    if stream:
        return _publik_stream(body, key, json_schema, timeout)
    if not key:
        raise LLMError("sign_in_required", _SIGN_IN, 401)
    t0 = time.monotonic()
    raw = None
    if json_schema is not None:
        try:
            raw = _publik_json(dict(body, response_format=_response_format(json_schema)), key, timeout)
        except _Refused:
            if not isinstance(json_schema, dict):
                raise LLMError("llm_error", "The language model service refused the JSON request.", 502) from None
            raw = None  # json_schema not taken: ask for a JSON object, with the schema in the system message
        if raw is None:
            fallback = dict(body, messages=_with_system(messages, _json_instruction(json_schema)),
                            response_format={"type": "json_object"})
            try:
                raw = _publik_json(fallback, key, timeout)
            except _Refused as e:
                raise LLMError("llm_error", f"The language model service refused the request: {e.message}", 502) from None
    else:
        try:
            raw = _publik_json(body, key, timeout)
        except _Refused as e:
            raise LLMError("llm_error", f"The language model service refused the request: {e.message}", 502) from None
    choice = (raw.get("choices") or [{}])[0] or {}
    content = ((choice.get("message") or {}).get("content")) or ""
    usage = raw.get("usage") or {}
    result = ChatResult(
        content=content,
        model=raw.get("model") or body["model"],
        done_reason=choice.get("finish_reason"),
        prompt_tokens=usage.get("prompt_tokens"),
        output_tokens=usage.get("completion_tokens"),
        duration_ms=int((time.monotonic() - t0) * 1000),
        raw=raw,
    )
    if json_schema is not None:
        try:
            result.data = _parse_json_reply(content, json_schema)
        except ValueError:
            if not options_retried(options):
                # At most one retry per call (paid API): double room on length cutoff, keep cap otherwise.
                more = _retry_options(options, result.done_reason)
                return _publik_chat(messages, model, json_schema, stream, timeout, more)
            raise LLMError("llm_bad_json", "The language model did not return valid JSON.", 502,
                           {"content": content[:500], "finish_reason": result.done_reason}) from None
        errs = _schema_errors(result.data, json_schema) if isinstance(json_schema, dict) else []
        if errs:
            raise LLMError("llm_bad_json", "The language model returned JSON that does not match the schema.", 502,
                           {"errors": errs[:10]})
    return result


def _retry_options(options: dict | None, done_reason: str | None) -> dict:
    # Single shared retry flag so a bad-JSON retry never stacks on top of a length retry.
    more = dict(options or {}, _retried=True)
    if done_reason == "length":
        more["num_predict"] = 2 * int((options or {}).get("num_predict") or 1400)
    return more


def options_retried(options) -> bool:
    return bool((options or {}).get("_retried") or (options or {}).get("_retried_for_length"))


def _publik_json(body: dict, key: str, timeout: float) -> dict:
    with _publik_open(body, key, timeout) as resp:
        text = resp.read().decode("utf-8", "replace")
    try:
        data = json.loads(text)
    except ValueError:
        raise LLMError("llm_error", "The language model service sent an answer that is not JSON.", 502) from None
    if not isinstance(data, dict):
        raise LLMError("llm_error", "The language model service sent an answer that is not a JSON object.", 502)
    return data


def _publik_stream(body: dict, key: str | None, json_schema, timeout: float) -> Iterator[str]:
    if not key:
        raise LLMError("sign_in_required", _SIGN_IN, 401)
    if json_schema is not None:
        body = dict(body, messages=_with_system(body["messages"], _json_instruction(json_schema)),
                    response_format={"type": "json_object"})
    try:
        resp = _publik_open(body, key, timeout)
    except _Refused as e:
        raise LLMError("llm_error", f"The language model service refused the request: {e.message}", 502) from None
    try:
        for raw_line in resp:
            line = raw_line.decode("utf-8", "replace").strip()
            if not line.startswith("data:"):
                continue  # blank lines, comments (": ping") and event names
            data = line[5:].strip()
            if data == "[DONE]":
                break
            try:
                part = json.loads(data)
            except ValueError:
                continue
            if isinstance(part, dict) and part.get("error"):
                e = part["error"] if isinstance(part["error"], dict) else {"message": str(part["error"])}
                status = e.get("status") if isinstance(e.get("status"), int) else 0
                if e.get("type") == "insufficient_credit" or status == 402:
                    raise _publik_error(402, json.dumps({"error": e}).encode(), key)
                raise LLMError("llm_error", _scrub(e.get("message"), key) or "The language model stopped.", 502)
            for ch in (part.get("choices") or []) if isinstance(part, dict) else []:
                piece = ((ch or {}).get("delta") or {}).get("content") or ""
                if piece:
                    yield piece
    except (socket.timeout, TimeoutError):
        raise LLMError("llm_timeout", f"The language model stopped answering for {timeout:.0f} s.", 504) from None
    finally:
        resp.close()


# ---------------------------------------------------------------------------- status


def models(timeout: float = 5.0) -> list[str]:
    """Names of the installed Ollama models (publik backend: the tier in use). Raises LLMError("llm_unavailable")."""
    if backend() == "publik":
        return [publik_model()]
    url = base_url()
    try:
        with urllib.request.urlopen(url + "/api/tags", timeout=timeout) as resp:
            data = json.loads(resp.read().decode("utf-8"))
    except (urllib.error.URLError, OSError) as e:
        raise _unavailable(url, str(getattr(e, "reason", e))) from None
    return [m.get("name", "") for m in data.get("models", [])]


def status(timeout: float = 3.0) -> dict:
    """{"ok", "backend", "url", "default_model", "models", "default_model_installed", "error"} - never raises.

    publik backend: no network call. ok = the base URL is set and the current request has a publik key."""
    if backend() == "publik":
        has_key = bool(request_key())
        out: dict[str, Any] = {"ok": bool(publik_base()) and has_key, "backend": "publik", "url": publik_base(),
                               "default_model": publik_model(), "models": [publik_model()],
                               "default_model_installed": True, "signed_in": has_key}
        if not has_key:
            out["error"] = _SIGN_IN
        return out
    out = {"ok": False, "backend": "ollama", "url": base_url(), "default_model": default_model()}
    try:
        names = models(timeout)
        out.update(ok=True, models=names, default_model_installed=default_model() in names)
    except LLMError as e:
        out["error"] = e.message
    return out


if __name__ == "__main__":  # quick self-test: python engine/llm_provider.py
    print(json.dumps(status(), indent=2))
    r = chat([{"role": "user", "content": "Reply with the single word: ready"}], model=FAST_MODEL,
             options={"num_predict": 8})
    print("plain:", repr(r.content), r.duration_ms, "ms")
    r = chat(
        [{"role": "user", "content": "Rate the sentence 'The cat sat.' for clarity from 1 to 10."}],
        model=FAST_MODEL,
        json_schema={"type": "object", "properties": {"score": {"type": "integer"}}, "required": ["score"]},
    )
    print("json:", r.data, r.duration_ms, "ms")
    print("stream:", "".join(chat([{"role": "user", "content": "Count 1 to 3."}], model=FAST_MODEL, stream=True,
                                  options={"num_predict": 20})))
