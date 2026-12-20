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

A publik key is a secret: this module never puts it in an error message, a detail or a log line.
Only the Python standard library is used (urllib), so the module adds no dependency.
"""

from __future__ import annotations

import contextvars
import json
import os
import socket
import time
import urllib.error
import urllib.request
from dataclasses import dataclass, field
from pathlib import Path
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
DEFAULT_DEEPSEEK_API = "https://api.deepseek.com/v1"
DEFAULT_DEEPSEEK_MODEL = "deepseek-chat"
DEFAULT_OPENAI_API = "https://api.openai.com/v1"
DEFAULT_OPENAI_MODEL = "gpt-4o-mini"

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


def settings_path() -> Path:
    try:
        from litmus_engine import config
        return config.data_path(config.DATA_DIR / "llm_settings.json", "settings")
    except Exception:  # pragma: no cover - module used outside the engine
        return Path(__file__).resolve().parent / "data" / "llm_settings.json"


def _load_saved_settings() -> dict[str, Any]:
    if _hosted():
        return {}
    p = settings_path()
    try:
        if not p.exists():
            return {}
        data = json.loads(p.read_text(encoding="utf-8"))
        return data if isinstance(data, dict) else {}
    except Exception:
        return {}


def _mask_key(key: str | None) -> str:
    if not key:
        return ""
    if len(key) >= 8:
        return "••••" + key[-4:]
    return "••••"


def save_settings(
    backend: str | None = None,
    api_key: str | None = None,
    clear_api_key: bool = False,
    base_url: str | None = None,
    model: str | None = None,
) -> dict[str, Any]:
    """Persist user-configured LLM settings atomically (local/Docker mode only)."""
    p = settings_path()
    p.parent.mkdir(parents=True, exist_ok=True)
    current = _load_saved_settings()
    if backend is not None:
        b = backend.strip().lower()
        if b not in ("ollama", "deepseek", "openai"):
            raise LLMError("invalid_request", "backend must be 'ollama', 'deepseek', or 'openai'.", 400)
        current["backend"] = b
    if clear_api_key:
        current.pop("api_key", None)
    elif api_key is not None:
        cleaned = api_key.strip()
        if cleaned:
            current["api_key"] = cleaned
    if base_url is not None:
        cleaned_url = base_url.strip().rstrip("/")
        if cleaned_url:
            current["base_url"] = cleaned_url
        else:
            current.pop("base_url", None)
    if model is not None:
        cleaned_model = model.strip()
        if cleaned_model:
            current["model"] = cleaned_model
        else:
            current.pop("model", None)

    tmp = p.with_suffix(".json.tmp")
    tmp.write_text(json.dumps(current, indent=2), encoding="utf-8")
    try:
        os.chmod(tmp, 0o600)
    except OSError:
        pass
    os.replace(tmp, p)
    return get_public_settings()


def backend() -> str:
    """"publik", "deepseek", "openai" or "ollama" (read at each call, so a test or settings change applies immediately)."""
    if _hosted():
        b = os.environ.get("LITMUS_LLM_BACKEND", "").strip().lower()
        return b if b in ("publik", "ollama", "deepseek", "openai") else "publik"
    saved = _load_saved_settings()
    sb = str(saved.get("backend") or "").strip().lower()
    if sb in ("ollama", "deepseek", "openai"):
        return sb
    b = os.environ.get("LITMUS_LLM_BACKEND", "").strip().lower()
    if b in ("publik", "ollama", "deepseek", "openai"):
        return b
    if (os.environ.get("DEEPSEEK_API_KEY") or "").strip():
        return "deepseek"
    if (os.environ.get("LITMUS_LLM_API_KEY") or "").strip():
        return "openai"
    return "ollama"


def openai_api_key() -> str | None:
    """API key for DeepSeek or OpenAI-compatible backend. Never log or expose it."""
    saved = _load_saved_settings()
    saved_key = str(saved.get("api_key") or "").strip()
    if saved_key:
        return saved_key
    key = (os.environ.get("LITMUS_LLM_API_KEY") or os.environ.get("DEEPSEEK_API_KEY") or "").strip()
    return key or None


def openai_base() -> str:
    saved = _load_saved_settings()
    saved_url = str(saved.get("base_url") or "").strip()
    if saved_url:
        return saved_url.rstrip("/")
    env_url = os.environ.get("LITMUS_LLM_URL", "").strip()
    if env_url:
        return env_url.rstrip("/")
    return (DEFAULT_DEEPSEEK_API if backend() == "deepseek" else DEFAULT_OPENAI_API).rstrip("/")


def openai_model(model: str | None = None) -> str:
    """Model name for DeepSeek/OpenAI backend. Ollama names (e.g. qwen2.5:7b) map to saved/env model or default."""
    saved = _load_saved_settings()
    saved_model = str(saved.get("model") or "").strip()
    if saved_model:
        return saved_model
    env_model = os.environ.get("LITMUS_LLM_MODEL", "").strip()
    if env_model:
        return env_model
    if model and ":" not in model and not model.startswith("publik-"):
        if not (backend() == "deepseek" and "/" in model):
            return model
    return DEFAULT_DEEPSEEK_MODEL if backend() == "deepseek" else DEFAULT_OPENAI_MODEL


def base_url() -> str:
    b = backend()
    if b == "publik":
        return publik_base()
    if b in ("deepseek", "openai"):
        return openai_base()
    saved = _load_saved_settings()
    saved_url = str(saved.get("base_url") or "").strip()
    if saved_url:
        return saved_url.rstrip("/")
    return (os.environ.get("LITMUS_LLM_URL") or "").strip().rstrip("/") or DEFAULT_URL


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
    b = backend()
    if b == "publik":
        return publik_model()
    if b in ("deepseek", "openai"):
        return openai_model()
    saved = _load_saved_settings()
    saved_model = str(saved.get("model") or "").strip()
    if saved_model:
        return saved_model
    return (os.environ.get("LITMUS_LLM_MODEL") or "").strip() or DEFAULT_MODEL


def get_public_settings() -> dict[str, Any]:
    """Return safe (masked) LLM settings plus current provider status."""
    key = openai_api_key()
    return {
        "backend": backend(),
        "base_url": base_url(),
        "model": default_model(),
        "has_api_key": bool(key),
        "api_key_masked": _mask_key(key),
        "status": status(),
    }


def served_model(model: str | None = None) -> str:
    """The model name a result reports."""
    b = backend()
    if b == "publik":
        return publik_model(model)
    if b in ("deepseek", "openai"):
        return openai_model(model)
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
    url = base_url()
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
        opts.update(options)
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
    b = backend()
    if b == "publik":
        return _publik_chat(messages, model, json_schema, stream, timeout, options)
    if b in ("deepseek", "openai"):
        return _openai_chat(messages, model, json_schema, stream, timeout, options)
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
            result.data = json.loads(content)
        except ValueError:
            raise LLMError("llm_bad_json", "The local LLM did not return valid JSON.", 502,
                           {"content": content[:500]}) from None
    return result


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
        body["max_tokens"] = opts["num_predict"]
    return body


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
        return LLMError("sign_in_required", _SIGN_IN, 401)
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


def _publik_open(body: dict, key: str, timeout: float, api_base: str | None = None, is_publik: bool = True):
    target_base = (api_base or publik_base()).rstrip("/")
    req = urllib.request.Request(
        target_base + "/chat/completions",
        data=json.dumps(body).encode("utf-8"),
        headers={
            "Content-Type": "application/json",
            "Accept": "text/event-stream" if body.get("stream") else "application/json",
            "Authorization": "Bearer " + key,
        },
        method="POST",
    )
    try:
        return urllib.request.urlopen(req, timeout=timeout)
    except urllib.error.HTTPError as e:
        raw = e.read()
        e.close()
        if is_publik:
            raise _publik_error(e.code, raw, key) from None
        raise _openai_error(e.code, raw, key) from None
    except urllib.error.URLError as e:
        if isinstance(e.reason, (socket.timeout, TimeoutError)):
            raise LLMError("llm_timeout", f"The language model did not answer within {timeout:.0f} s.", 504) from None
        raise LLMError("llm_unavailable", "The language model service does not answer. Check the connection.", 503,
                       {"url": target_base}) from None
    except (socket.timeout, TimeoutError):
        raise LLMError("llm_timeout", f"The language model did not answer within {timeout:.0f} s.", 504) from None
    except (ConnectionError, OSError):
        raise LLMError("llm_unavailable", "The language model service does not answer. Check the connection.", 503,
                       {"url": target_base}) from None


def _openai_error(status: int, raw: bytes, key: str | None) -> Exception:
    try:
        err = (json.loads(raw.decode("utf-8", "replace")) or {}).get("error") or {}
        if not isinstance(err, dict):
            err = {"message": str(err)}
    except ValueError:
        err = {}
    msg = _scrub(err.get("message"), key)
    if status in (401, 403):
        return LLMError("llm_error", msg or "The API key was rejected by the language model provider.", 401,
                        {"status": status})
    if status in (408, 429):
        return LLMError("llm_unavailable", msg or "The language model service is busy. Try again in a minute.", 503,
                        {"status": status})
    if status >= 500:
        return LLMError("llm_unavailable", msg or "The language model service did not answer. Try again later.", 503,
                        {"status": status})
    if status == 400:
        return _Refused(msg or "The request was refused.")
    return LLMError("llm_error", f"The language model service answered with HTTP {status}. {msg}".strip(), 502,
                    {"status": status})


def _openai_chat(messages, model, json_schema, stream, timeout, options):
    key = openai_api_key()
    b = backend()
    if not key:
        hint = "Set DEEPSEEK_API_KEY (or LITMUS_LLM_API_KEY)." if b == "deepseek" else "Set LITMUS_LLM_API_KEY."
        raise LLMError("llm_unavailable", f"No API key configured for the {b} backend. {hint}", 503)
    body = _publik_body(messages, model, stream, options)
    body["model"] = openai_model(model)
    if b == "deepseek" and isinstance(body.get("max_tokens"), int) and body["max_tokens"] > 8192:
        body["max_tokens"] = 8192
    if json_schema is not None and "temperature" not in body:
        body["temperature"] = 0
    api_base = openai_base()
    if stream:
        return _publik_stream(body, key, json_schema, timeout, api_base=api_base, is_publik=False)
    t0 = time.monotonic()
    raw = None
    # DeepSeek requires json_object + schema instructions rather than json_schema response_format.
    if json_schema is not None:
        if b == "deepseek":
            fallback = dict(body, messages=_with_system(messages, _json_instruction(json_schema)),
                            response_format={"type": "json_object"})
            try:
                raw = _publik_json(fallback, key, timeout, api_base=api_base, is_publik=False)
            except _Refused as e:
                raise LLMError("llm_error", f"The language model service refused the request: {e.message}", 502) from None
        else:
            try:
                raw = _publik_json(dict(body, response_format=_response_format(json_schema)), key, timeout,
                                   api_base=api_base, is_publik=False)
            except _Refused:
                if not isinstance(json_schema, dict):
                    raise LLMError("llm_error", "The language model service refused the JSON request.", 502) from None
                raw = None
            if raw is None:
                fallback = dict(body, messages=_with_system(messages, _json_instruction(json_schema)),
                                response_format={"type": "json_object"})
                try:
                    raw = _publik_json(fallback, key, timeout, api_base=api_base, is_publik=False)
                except _Refused as e:
                    raise LLMError("llm_error", f"The language model service refused the request: {e.message}", 502) from None
    else:
        try:
            raw = _publik_json(body, key, timeout, api_base=api_base, is_publik=False)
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
            result.data = json.loads(content)
        except ValueError:
            raise LLMError("llm_bad_json", "The language model did not return valid JSON.", 502,
                           {"content": content[:500]}) from None
        errs = _schema_errors(result.data, json_schema) if isinstance(json_schema, dict) else []
        if errs:
            raise LLMError("llm_bad_json", "The language model returned JSON that does not match the schema.", 502,
                           {"errors": errs[:10]})
    return result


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
            result.data = json.loads(content)
        except ValueError:
            raise LLMError("llm_bad_json", "The language model did not return valid JSON.", 502,
                           {"content": content[:500]}) from None
        errs = _schema_errors(result.data, json_schema) if isinstance(json_schema, dict) else []
        if errs:
            raise LLMError("llm_bad_json", "The language model returned JSON that does not match the schema.", 502,
                           {"errors": errs[:10]})
    return result


def _publik_json(body: dict, key: str, timeout: float, api_base: str | None = None, is_publik: bool = True) -> dict:
    with _publik_open(body, key, timeout, api_base=api_base, is_publik=is_publik) as resp:
        text = resp.read().decode("utf-8", "replace")
    try:
        data = json.loads(text)
    except ValueError:
        raise LLMError("llm_error", "The language model service sent an answer that is not JSON.", 502) from None
    if not isinstance(data, dict):
        raise LLMError("llm_error", "The language model service sent an answer that is not a JSON object.", 502)
    return data


def _publik_stream(
    body: dict,
    key: str | None,
    json_schema,
    timeout: float,
    api_base: str | None = None,
    is_publik: bool = True,
) -> Iterator[str]:
    if not key:
        raise LLMError("sign_in_required", _SIGN_IN, 401)
    if json_schema is not None:
        body = dict(body, messages=_with_system(body["messages"], _json_instruction(json_schema)),
                    response_format={"type": "json_object"})
    try:
        resp = _publik_open(body, key, timeout, api_base=api_base, is_publik=is_publik)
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
    """Names of the installed Ollama models (publik/deepseek/openai: the configured model). Raises LLMError("llm_unavailable")."""
    b = backend()
    if b == "publik":
        return [publik_model()]
    if b in ("deepseek", "openai"):
        return [openai_model()]
    url = base_url()
    try:
        with urllib.request.urlopen(url + "/api/tags", timeout=timeout) as resp:
            data = json.loads(resp.read().decode("utf-8"))
    except (urllib.error.URLError, OSError) as e:
        raise _unavailable(url, str(getattr(e, "reason", e))) from None
    return [m.get("name", "") for m in data.get("models", [])]


def status(timeout: float = 3.0) -> dict:
    """{"ok", "backend", "url", "default_model", "models", "default_model_installed", "error"} - never raises.

    publik/deepseek/openai backends: no network call."""
    b = backend()
    if b == "publik":
        has_key = bool(request_key())
        out: dict[str, Any] = {"ok": bool(publik_base()) and has_key, "backend": "publik", "url": publik_base(),
                               "default_model": publik_model(), "models": [publik_model()],
                               "default_model_installed": True, "signed_in": has_key}
        if not has_key:
            out["error"] = _SIGN_IN
        return out
    if b in ("deepseek", "openai"):
        has_key = bool(openai_api_key())
        m = openai_model()
        out = {"ok": bool(openai_base()) and has_key, "backend": b, "url": openai_base(),
               "default_model": m, "models": [m], "default_model_installed": True}
        if not has_key:
            out["error"] = f"No API key configured for {b}. Set DEEPSEEK_API_KEY or LITMUS_LLM_API_KEY."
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
