"""Small provider interface for LLM calls: a local Ollama server, a hosted API with your own key,
or publik API for the hosted version.

Every LLM feature in GPTHero calls `chat()` from this module. Backends:

    ollama       a local Ollama server. No text leaves the computer and no key is needed.
    commandcode  Command Code Provider API (OpenAI-compatible)   key: COMMANDCODE_API_KEY (or COMMAND_CODE_API_KEY, CMD_API_KEY)
    openrouter   OpenRouter (OpenAI-compatible)                  key: OPENROUTER_API_KEY
    openai       OpenAI Chat Completions                         key: OPENAI_API_KEY
    gemini       Google Gemini, OpenAI-compatible endpoint       key: GEMINI_API_KEY or GOOGLE_API_KEY
    anthropic    Anthropic Messages API                          key: ANTHROPIC_API_KEY
    publik       (default when hosted) publik API (OpenAI-compatible /chat/completions). Each call is paid
                 with the publik key of the person who sent the request: the web app sends it in the
                 `x-publik-key` header, a middleware in main.py puts it in a context variable
                 (set_request_key), and this module reads it.

With the API backends the text of a request is sent to that provider.

Environment (also read from engine/.env; a variable that is already set wins):
    LITMUS_LLM_BACKEND  one of the names above. Default: publik when hosted; else the first API backend
                        that has a key (commandcode, openrouter, openai, anthropic, gemini); else ollama.
    LITMUS_LLM_MODEL    default model of the backend (ollama: qwen2.5:7b; commandcode: deepseek/deepseek-v4.1-flash-fast;
                        openrouter: deepseek/deepseek-v4.1-flash; see API_PROVIDERS for the others)
    LITMUS_LLM_API_KEY  key for the API backend in use (instead of the provider's own variable)
    LITMUS_LLM_API_BASE base URL for the API backend in use (instead of the provider's default)
    LITMUS_LLM_THINKING_TOKENS  extra output tokens for thinking models on the API backends (default 16384)
    LITMUS_LLM_URL      Ollama base URL       (default http://127.0.0.1:11434)
    LITMUS_PUBLIK_API   publik API base URL   (default https://publikhq.com/api/v1)
    LITMUS_PUBLIK_MODEL publik tier name      (default publik-fast; the Ollama names map to it)

By default every call uses the backend's default model, whatever model a feature asks for
(LITMUS_LLM_SINGLE_MODEL=0 lets features choose; Ollama names such as qwen2.5:3b still map to the default).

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

    llm_no_key          503  an API backend is selected but its key is not set

A publik key or an API key is a secret: this module never puts it in an error message, a detail or a log line.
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
import uuid
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Iterator


def _load_env_file(path: Path = Path(__file__).with_name(".env")) -> None:
    """KEY=VALUE lines from engine/.env into os.environ. A variable that is already set wins."""
    try:
        lines = path.read_text(encoding="utf-8-sig").splitlines()  # -sig: Notepad may add a BOM
    except OSError:
        return
    for line in lines:
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        k, v = k.strip().removeprefix("export ").strip(), v.strip()
        if len(v) >= 2 and v[0] == v[-1] and v[0] in "\"'":
            v = v[1:-1]
        if k:
            os.environ.setdefault(k, v)


_load_env_file()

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

# API backends with a key of your own. "kind": the request format ("openai" Chat Completions or
# "anthropic" Messages). Model ids checked against the providers' model lists on 2026-12-19.
API_PROVIDERS: dict[str, dict[str, Any]] = {
    "commandcode": {"label": "Command Code", "kind": "openai", "base": "https://api.commandcode.ai/provider/v1",
                    "keys": ("COMMANDCODE_API_KEY", "COMMAND_CODE_API_KEY", "CMD_API_KEY"),
                    # the same model on faster serving: about 4x quicker answers at the same price (2026-12-20)
                    "model": "deepseek/deepseek-v4.1-flash-fast"},
    "openrouter": {"label": "OpenRouter", "kind": "openai", "base": "https://openrouter.ai/api/v1",
                   "keys": ("OPENROUTER_API_KEY",), "model": "deepseek/deepseek-v4.1-flash"},
    "openai": {"label": "OpenAI", "kind": "openai", "base": "https://api.openai.com/v1",
               "keys": ("OPENAI_API_KEY",), "model": "gpt-5.4-mini"},
    "anthropic": {"label": "Anthropic", "kind": "anthropic", "base": "https://api.anthropic.com/v1",
                  "keys": ("ANTHROPIC_API_KEY",), "model": "claude-haiku-5-5"},
    "gemini": {"label": "Gemini", "kind": "openai", "base": "https://generativelanguage.googleapis.com/v1beta/openai",
               "keys": ("GEMINI_API_KEY", "GOOGLE_API_KEY"), "model": "gemini-3.8-flash"},
}
BACKENDS = ("ollama", "publik") + tuple(API_PROVIDERS)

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


def api_key(name: str | None = None) -> str | None:
    """The key of an API backend (default: the one in use), or None. A secret: never log it or return it."""
    name = name or backend()
    if name not in API_PROVIDERS:
        return None
    if name == backend() and os.environ.get("LITMUS_LLM_API_KEY", "").strip():
        return os.environ["LITMUS_LLM_API_KEY"].strip()
    for var in API_PROVIDERS[name]["keys"]:
        if os.environ.get(var, "").strip():
            return os.environ[var].strip()
    return None


def backend() -> str:
    """One of BACKENDS (read at each call, so a test can change it)."""
    b = os.environ.get("LITMUS_LLM_BACKEND", "").strip().lower()
    if b in BACKENDS:
        return b
    if _hosted():
        return "publik"
    for name, p in API_PROVIDERS.items():
        if any(os.environ.get(v, "").strip() for v in p["keys"]):
            return name
    return "ollama"


def is_api() -> bool:
    return backend() in API_PROVIDERS


def api_base() -> str:
    p = API_PROVIDERS[backend()]
    return (os.environ.get("LITMUS_LLM_API_BASE", "").strip() or p["base"]).rstrip("/")


def _is_ollama_name(model: str | None) -> bool:
    return bool(model) and (model in PUBLIK_TIERS or (":" in model and "/" not in model) or model.startswith("qwen"))


def api_model(model: str | None = None) -> str:
    """The model an API backend calls: the default unless LITMUS_LLM_SINGLE_MODEL=0 and a real API model is asked for."""
    default = os.environ.get("LITMUS_LLM_MODEL", "").strip()
    if not default or _is_ollama_name(default):
        default = API_PROVIDERS[backend()]["model"]
    if os.environ.get("LITMUS_LLM_SINGLE_MODEL", "1") != "0" or not model or _is_ollama_name(model):
        return default
    return model


def base_url() -> str:
    if backend() == "publik":
        return publik_base()
    if is_api():
        return api_base()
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
    if is_api():
        return api_model()
    return os.environ.get("LITMUS_LLM_MODEL", DEFAULT_MODEL)


def served_model(model: str | None = None) -> str:
    """The model name a result reports: the publik tier in the hosted version, else the local model that was asked for."""
    if backend() == "publik":
        return publik_model(model)
    if is_api():
        return api_model(model)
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
    if backend() == "publik":
        return _publik_chat(messages, model, json_schema, stream, timeout, options)
    if is_api():
        conn = _api_conn()
        if conn.kind == "anthropic":
            return _anthropic_chat(conn, messages, model, json_schema, stream, timeout, options)
        return _publik_chat(messages, model, json_schema, stream, timeout, options, conn)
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


@dataclass
class _Conn:
    """Where an OpenAI-compatible (or Anthropic) request goes. publik when name == "publik"."""
    name: str
    label: str
    base: str
    key: str | None
    kind: str = "openai"
    headers: dict = field(default_factory=dict)


def _key_hint(name: str) -> str:
    return " or ".join(API_PROVIDERS[name]["keys"])


def _api_conn() -> _Conn:
    name = backend()
    p = API_PROVIDERS[name]
    key = api_key(name)
    if not key:
        raise LLMError("llm_no_key", f"{p['label']} is selected but no API key is set. Put {_key_hint(name)} "
                       "in engine/.env (or run setup again) and restart the engine.", 503, {"backend": name})
    headers = {}
    if name == "commandcode":
        headers["CommandCode-Session-Id"] = str(uuid.uuid4())  # one conversation per call
    if name == "openrouter":
        headers["X-Title"] = "GPTHero"
    return _Conn(name, p["label"], api_base(), key, p["kind"], headers)


def _scrub(text: Any, key: str | None) -> str:
    """Text for an error message, with any copy of the key removed."""
    s = str(text or "")
    if key:
        s = s.replace(key, "[key]")
    return s[:500]


def _publik_body(messages, model, stream, options, conn: _Conn | None = None) -> dict:
    if not isinstance(messages, list) or not messages:
        raise LLMError("invalid_request", "messages must be a non-empty list of {role, content}.", 400)
    name = conn.name if conn else "publik"
    body: dict[str, Any] = {"model": api_model(model) if conn else publik_model(model), "messages": messages,
                            "stream": bool(stream)}
    opts = options or {}
    # The Ollama options that have an OpenAI field; the others (num_ctx, keep_alive, ...) have no meaning here.
    # OpenAI's GPT-5 models take only the default temperature and want max_completion_tokens.
    if name != "openai":
        if isinstance(opts.get("temperature"), (int, float)):
            body["temperature"] = opts["temperature"]
        if isinstance(opts.get("top_p"), (int, float)):
            body["top_p"] = opts["top_p"]
    if isinstance(opts.get("num_predict"), int) and opts["num_predict"] > 0:
        n = opts["num_predict"]
        if conn is not None:
            # The features' caps were sized for a model that does not think first. Thinking models
            # (DeepSeek V4.1, GPT-5, Gemini) count their reasoning in the same cap, so add room for it.
            n += _thinking_tokens()
        body["max_completion_tokens" if name == "openai" else "max_tokens"] = n
    return body


def _thinking_tokens() -> int:
    try:
        return max(0, int(os.environ.get("LITMUS_LLM_THINKING_TOKENS", "16384")))
    except ValueError:
        return 16384


class _Refused(Exception):
    """publik answered 400 (for example, a response_format that it does not take)."""

    def __init__(self, message: str):
        super().__init__(message)
        self.message = message


def _publik_error(status: int, raw: bytes, key: str | None, conn: _Conn | None = None) -> Exception:
    try:
        body = json.loads(raw.decode("utf-8", "replace"))
        err = (body[0] if isinstance(body, list) and body else body or {}).get("error") or {}
        if not isinstance(err, dict):
            err = {"message": str(err)}
    except (ValueError, AttributeError):
        err = {"message": raw.decode("utf-8", "replace").strip()[:200]} if conn is not None else {}
    msg = _scrub(err.get("message"), key)
    if conn is not None:  # an API backend with the user's own key
        who = conn.label
        if status == 401 or err.get("type") == "authentication_error":
            return LLMError("llm_bad_key", f"{who} refused the API key. Check {_key_hint(conn.name)} in engine/.env.",
                            502, {"status": status, "backend": conn.name})
        if status in (402, 403):
            return LLMError("llm_error", f"{who} refused the request (HTTP {status}). {msg}".strip(), 502,
                            {"status": status, "backend": conn.name})
        if status in (408, 429) or status >= 500:
            return LLMError("llm_unavailable", f"{who} is busy or did not answer (HTTP {status}). Try again in a minute.",
                            503, {"status": status, "backend": conn.name})
        if status == 400:
            return _Refused(msg or "The request was refused.")
        return LLMError("llm_error", f"{who} answered with HTTP {status}. {msg}".strip(), 502,
                        {"status": status, "backend": conn.name})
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


def _publik_open(body: dict, key: str, timeout: float, conn: _Conn | None = None, path: str = "/chat/completions"):
    base = conn.base if conn else publik_base()
    headers = {
        "Content-Type": "application/json",
        "Accept": "text/event-stream" if body.get("stream") else "application/json",
        # Some providers sit behind Cloudflare, which refuses urllib's default agent (403, error code 1010).
        "User-Agent": "GPTHero/0.1",
    }
    if conn is not None and conn.kind == "anthropic":
        headers.update({"x-api-key": key, "anthropic-version": "2023-06-01"})
    else:
        headers["Authorization"] = "Bearer " + key
    if conn is not None:
        headers.update(conn.headers)
    req = urllib.request.Request(base + path, data=json.dumps(body).encode("utf-8"), headers=headers, method="POST")
    try:
        return urllib.request.urlopen(req, timeout=timeout)
    except urllib.error.HTTPError as e:
        raw = e.read()
        e.close()
        raise _publik_error(e.code, raw, key, conn) from None
    except urllib.error.URLError as e:
        if isinstance(e.reason, (socket.timeout, TimeoutError)):
            raise LLMError("llm_timeout", f"The language model did not answer within {timeout:.0f} s.", 504) from None
        raise LLMError("llm_unavailable", "The language model service does not answer. Check the connection.", 503,
                       {"url": base}) from None
    except (socket.timeout, TimeoutError):
        raise LLMError("llm_timeout", f"The language model did not answer within {timeout:.0f} s.", 504) from None
    except (ConnectionError, OSError):
        raise LLMError("llm_unavailable", "The language model service does not answer. Check the connection.", 503,
                       {"url": base}) from None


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


def _publik_chat(messages, model, json_schema, stream, timeout, options, conn: _Conn | None = None):
    # read now, in the request's context: a generator may run later in another thread
    key = conn.key if conn else request_key()
    body = _publik_body(messages, model, stream, options, conn)
    if json_schema is not None and "temperature" not in body and not (conn and conn.name == "openai"):
        body["temperature"] = 0
    if stream:
        return _publik_stream(body, key, json_schema, timeout, conn)
    if not key:
        raise LLMError("sign_in_required", _SIGN_IN, 401)
    t0 = time.monotonic()
    raw = None
    if json_schema is not None:
        try:
            raw = _publik_json(dict(body, response_format=_response_format(json_schema)), key, timeout, conn)
        except _Refused:
            if not isinstance(json_schema, dict):
                raise LLMError("llm_error", "The language model service refused the JSON request.", 502) from None
            raw = None  # json_schema not taken: ask for a JSON object, with the schema in the system message
        if raw is None:
            fallback = dict(body, messages=_with_system(messages, _json_instruction(json_schema)),
                            response_format={"type": "json_object"})
            try:
                raw = _publik_json(fallback, key, timeout, conn)
            except _Refused as e:
                raise LLMError("llm_error", f"The language model service refused the request: {e.message}", 502) from None
    else:
        try:
            raw = _publik_json(body, key, timeout, conn)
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
        _parse_json_result(result, json_schema)
    return result


def _strip_fences(text: str) -> str:
    """A JSON answer without a ```json fence or text around the object (some API models add them)."""
    s = text.strip()
    if s.startswith("```"):
        s = s.split("\n", 1)[1] if "\n" in s else ""
        s = s.rsplit("```", 1)[0]
    s = s.strip()
    if s and s[0] not in "{[":
        i, j = s.find("{"), s.rfind("}")
        if 0 <= i < j:
            s = s[i:j + 1]
    return s


def _parse_json_result(result: ChatResult, json_schema) -> None:
    try:
        result.data = json.loads(result.content)
    except ValueError:
        try:
            result.data = json.loads(_strip_fences(result.content))
        except ValueError:
            raise LLMError("llm_bad_json", "The language model did not return valid JSON.", 502,
                           {"content": result.content[:500]}) from None
    errs = _schema_errors(result.data, json_schema) if isinstance(json_schema, dict) else []
    if errs:
        raise LLMError("llm_bad_json", "The language model returned JSON that does not match the schema.", 502,
                       {"errors": errs[:10]})


def _publik_json(body: dict, key: str, timeout: float, conn: _Conn | None = None, path: str = "/chat/completions") -> dict:
    with _publik_open(body, key, timeout, conn, path) as resp:
        text = resp.read().decode("utf-8", "replace")
    try:
        data = json.loads(text)
    except ValueError:
        raise LLMError("llm_error", "The language model service sent an answer that is not JSON.", 502) from None
    if not isinstance(data, dict):
        raise LLMError("llm_error", "The language model service sent an answer that is not a JSON object.", 502)
    return data


def _publik_stream(body: dict, key: str | None, json_schema, timeout: float,
                   conn: _Conn | None = None) -> Iterator[str]:
    if not key:
        raise LLMError("sign_in_required", _SIGN_IN, 401)
    if json_schema is not None:
        body = dict(body, messages=_with_system(body["messages"], _json_instruction(json_schema)),
                    response_format={"type": "json_object"})
    try:
        resp = _publik_open(body, key, timeout, conn)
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
                if conn is None and (e.get("type") == "insufficient_credit" or status == 402):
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


# ---------------------------------------------------------------------------- anthropic backend


def _anthropic_body(conn: _Conn, messages, model, json_schema, stream, options) -> dict:
    if not isinstance(messages, list) or not messages:
        raise LLMError("invalid_request", "messages must be a non-empty list of {role, content}.", 400)
    if json_schema is not None:
        messages = _with_system(messages, _json_instruction(json_schema))
    system = "\n\n".join(str(m.get("content", "")) for m in messages if m.get("role") == "system")
    turns = [{"role": m["role"], "content": m.get("content", "")} for m in messages if m.get("role") != "system"]
    if not turns:
        turns = [{"role": "user", "content": system}]
        system = ""
    opts = options or {}
    n = opts.get("num_predict")
    body: dict[str, Any] = {"model": api_model(model), "messages": turns, "stream": bool(stream),
                            "max_tokens": n if isinstance(n, int) and n > 0 else 4096}
    if system:
        body["system"] = system
    if isinstance(opts.get("temperature"), (int, float)):
        body["temperature"] = opts["temperature"]
    elif json_schema is not None:
        body["temperature"] = 0
    return body


def _anthropic_chat(conn: _Conn, messages, model, json_schema, stream, timeout, options):
    body = _anthropic_body(conn, messages, model, json_schema, stream, options)
    if stream:
        return _anthropic_stream(conn, body, timeout)
    t0 = time.monotonic()
    try:
        raw = _publik_json(body, conn.key, timeout, conn, "/messages")
    except _Refused as e:
        raise LLMError("llm_error", f"{conn.label} refused the request: {e.message}", 502) from None
    content = "".join(b.get("text", "") for b in raw.get("content") or [] if isinstance(b, dict) and b.get("type") == "text")
    usage = raw.get("usage") or {}
    result = ChatResult(content=content, model=raw.get("model") or body["model"], done_reason=raw.get("stop_reason"),
                        prompt_tokens=usage.get("input_tokens"), output_tokens=usage.get("output_tokens"),
                        duration_ms=int((time.monotonic() - t0) * 1000), raw=raw)
    if json_schema is not None:
        _parse_json_result(result, json_schema)
    return result


def _anthropic_stream(conn: _Conn, body: dict, timeout: float) -> Iterator[str]:
    try:
        resp = _publik_open(body, conn.key, timeout, conn, "/messages")
    except _Refused as e:
        raise LLMError("llm_error", f"{conn.label} refused the request: {e.message}", 502) from None
    try:
        for raw_line in resp:
            line = raw_line.decode("utf-8", "replace").strip()
            if not line.startswith("data:"):
                continue
            try:
                part = json.loads(line[5:].strip())
            except ValueError:
                continue
            if not isinstance(part, dict):
                continue
            if part.get("type") == "error":
                e = part.get("error") or {}
                raise LLMError("llm_error", _scrub(e.get("message"), conn.key) or "The language model stopped.", 502)
            if part.get("type") == "content_block_delta":
                piece = (part.get("delta") or {}).get("text") or ""
                if piece:
                    yield piece
            if part.get("type") == "message_stop":
                break
    except (socket.timeout, TimeoutError):
        raise LLMError("llm_timeout", f"The language model stopped answering for {timeout:.0f} s.", 504) from None
    finally:
        resp.close()


# ---------------------------------------------------------------------------- status


def models(timeout: float = 5.0) -> list[str]:
    """Names of the installed Ollama models (publik backend: the tier in use). Raises LLMError("llm_unavailable")."""
    if backend() == "publik":
        return [publik_model()]
    if is_api():
        return [api_model()]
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
    if is_api():  # no network call: ok = a key is set
        name = backend()
        has = bool(api_key(name))
        out = {"ok": has, "backend": name, "provider": API_PROVIDERS[name]["label"], "url": api_base(),
               "default_model": api_model(), "models": [api_model()], "default_model_installed": True}
        if not has:
            out["error"] = f"No API key for {API_PROVIDERS[name]['label']}. Set {_key_hint(name)} in engine/.env."
        return out
    out = {"ok": False, "backend": "ollama", "url": base_url(), "default_model": default_model()}
    try:
        names = models(timeout)
        out.update(ok=True, models=names, default_model_installed=default_model() in names)
    except LLMError as e:
        out["error"] = e.message
    return out


if __name__ == "__main__":  # quick self-test: python engine/llm_provider.py
    import sys
    sys.stdout.reconfigure(encoding="utf-8")  # type: ignore[attr-defined]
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
