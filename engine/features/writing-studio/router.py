"""Writing studio feature router, mounted at /v1/writing-studio.

Routes (all JSON unless noted; offsets are Python code points into the given text):
    GET  /info                      feature status: LLM, vocabulary size, templates, replay store
    POST /stats                     {text} -> readability and writing statistics (textstat)
    POST /proofread                 {text, focus?, stream?} -> suggestions [{start,end,original,replacement,note,group,kind}]
                                     stream=true -> NDJSON, one line per chunk
    POST /chat                      {text, question, selection?, history?} -> streamed text/plain (LITMUS_LLM_MODEL, default qwen2.5:7b)
    POST /vocab                     {text} -> AI vocabulary matches [{start,end,phrase,ratio,band}]
    POST /vocab/alternatives        {phrase, sentence?} -> 5 registers of alternatives (qwen2.5:3b)
    GET  /vocab/list                ?q=&band=&limit=&offset= -> searchable vocabulary list
    GET  /templates                 expert-feedback template library
    POST /review                    {text, template_id | reviewer} -> criteria scores, annotations, recommendations
    POST /reviewers/generate        {description, rubric_text?, tone?, grade_level?} -> reviewer JSON
    GET/POST /reviewers, GET/DELETE /reviewers/{id}   saved custom reviewers (SQLite)
    POST /replays, GET /replays, GET/PUT/DELETE /replays/{id}   writing replay logs (SQLite)
    POST /replays/{id}/investigate  {question, history?} -> streamed answer grounded in the edit log
LLM calls go through engine/llm_provider.py (local Ollama only).
"""
from __future__ import annotations

import json
import sys
import time
from pathlib import Path

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse, StreamingResponse
from starlette.concurrency import run_in_threadpool

HERE = Path(__file__).resolve().parent
if str(HERE) not in sys.path:
    sys.path.insert(0, str(HERE))

from llm_provider import LLMError, chat, default_model, served_model, status as llm_status  # noqa: E402

import ws_proofread  # noqa: E402
import ws_replays  # noqa: E402
import ws_review  # noqa: E402
import ws_stats  # noqa: E402
import ws_store  # noqa: E402
import ws_text  # noqa: E402
import ws_vocab  # noqa: E402

router = APIRouter(tags=["writing-studio"])

MAX_CHARS = 60_000


def _err(code: str, message: str, status: int = 400, details: dict | None = None) -> JSONResponse:
    return JSONResponse({"error": {"code": code, "message": message, "details": details or {}}}, status_code=status)


async def _body(request: Request) -> dict | JSONResponse:
    try:
        data = await request.json()
    except Exception:
        return _err("invalid_request", "The body must be JSON.")
    if not isinstance(data, dict):
        return _err("invalid_request", "The body must be a JSON object.")
    return data


def _text(data: dict, field: str = "text", min_chars: int = 1) -> str | JSONResponse:
    t = data.get(field)
    if not isinstance(t, str):
        return _err("invalid_request", f"`{field}` must be a string.")
    if len(t) > MAX_CHARS:
        return _err("text_too_long", f"At most {MAX_CHARS:,} characters.", 413, {"chars": len(t)})
    if len(t.strip()) < min_chars:
        return _err("text_too_short", f"Text needs at least {min_chars} characters.", 422,
                    {"chars": len(t.strip()), "min_chars": min_chars})
    return t


def _llm_error(e: LLMError) -> JSONResponse:
    return _err(e.code, e.message, e.status, e.details)


def _first(it):
    """next(it) for run_in_threadpool: (True, item) or (False, None) at the end."""
    try:
        return True, next(it)
    except StopIteration:
        return False, None


# --------------------------------------------------------------------------- info


@router.get("/info")
def info():
    out = {"ok": True, "llm": llm_status(), "features": ["stats", "proofread", "chat"]}
    for mod, key in (("ws_vocab", "vocab"), ("ws_review", "review"), ("ws_replays", "replays")):
        m = sys.modules.get(mod)
        if m is not None and hasattr(m, "info"):
            try:
                out[key] = m.info()
                out["features"].append(key)
            except Exception as e:  # pragma: no cover
                out[key] = {"error": str(e)}
    return out


# --------------------------------------------------------------------------- stats


@router.post("/stats")
async def stats(request: Request):
    data = await _body(request)
    if isinstance(data, JSONResponse):
        return data
    text = _text(data)
    if isinstance(text, JSONResponse):
        return text
    return await run_in_threadpool(ws_stats.stats, text)


# --------------------------------------------------------------------------- proofread

PROOFREAD_MIN = 250


@router.post("/proofread")
async def proofread(request: Request):
    data = await _body(request)
    if isinstance(data, JSONResponse):
        return data
    text = _text(data, min_chars=PROOFREAD_MIN)
    if isinstance(text, JSONResponse):
        return text
    focus = data.get("focus", "all")
    if focus not in ("all", "grammar", "clarity"):
        return _err("invalid_request", "`focus` must be all, grammar or clarity.")
    model = data.get("model") or ws_proofread.MODEL
    if model not in ("qwen2.5:7b", "qwen2.5:3b"):
        return _err("invalid_request", "`model` must be qwen2.5:7b or qwen2.5:3b.")
    it = ws_proofread.proofread_iter(text, focus, model)
    t0 = time.monotonic()
    # Run the first chunk before answering, so an LLM failure becomes a normal HTTP error.
    try:
        ok, first = await run_in_threadpool(_first, it)
    except LLMError as e:
        return _llm_error(e)

    if data.get("stream"):
        def gen():
            if first is not None:
                yield json.dumps(first) + "\n"
            try:
                for part in it:
                    yield json.dumps(part) + "\n"
            except LLMError as e:
                yield json.dumps({"error": e.payload()["error"] if hasattr(e, "payload") else {"code": e.code, "message": e.message}}) + "\n"
            yield json.dumps({"done": True, "seconds": round(time.monotonic() - t0, 2)}) + "\n"
        return StreamingResponse(gen(), media_type="application/x-ndjson")

    suggestions = list(first["suggestions"]) if first else []
    try:
        for part in await run_in_threadpool(list, it):
            suggestions.extend(part["suggestions"])
    except LLMError as e:
        return _llm_error(e)
    suggestions.sort(key=lambda s: s["start"])
    return {"suggestions": suggestions, "model": served_model(model), "seconds": round(time.monotonic() - t0, 2),
            "chunks": first["of"] if first else 0}


# --------------------------------------------------------------------------- chat

CHAT_SYSTEM = """You are the writing assistant inside the GPTHero editor. You help the author improve their own text.
Answer the question about the document. When the author selected a passage, focus on that passage.
Be specific and brief: at most 8 sentences or a short list. When you propose a rewrite, quote it on its own line.
Do not invent facts about the author. Do not claim to know whether the text was written by AI."""


def _doc_context(text: str, sel: dict | None, limit: int = 7000) -> str:
    if len(text) <= limit:
        return text
    if sel and isinstance(sel.get("start"), int):
        mid = sel["start"]
        a = max(0, mid - limit // 2)
        return ("..." if a else "") + text[a:a + limit] + "..."
    return text[:limit] + "..."


async def _stream_answer(messages: list[dict], model: str):
    it = chat(messages, model=model, stream=True, options={"temperature": 0.3, "num_ctx": 8192, "num_predict": 700},
              timeout=180)
    try:
        ok, first = await run_in_threadpool(_first, it)
    except LLMError as e:
        return _llm_error(e)
    first = first or ""

    def gen():
        yield first
        try:
            for piece in it:
                yield piece
        except LLMError as e:
            yield f"\n\n[The local model stopped: {e.message}]"
    return StreamingResponse(gen(), media_type="text/plain; charset=utf-8", headers={"X-Model": model})


@router.post("/chat")
async def editor_chat(request: Request):
    data = await _body(request)
    if isinstance(data, JSONResponse):
        return data
    text = data.get("text", "")
    q = data.get("question")
    if not isinstance(text, str) or not isinstance(q, str) or not q.strip():
        return _err("invalid_request", "Send `text` (string) and `question` (non-empty string).")
    if len(text) > MAX_CHARS:
        return _err("text_too_long", f"At most {MAX_CHARS:,} characters.", 413)
    sel = data.get("selection") if isinstance(data.get("selection"), dict) else None
    hist = data.get("history") if isinstance(data.get("history"), list) else []
    doc = _doc_context(text, sel)
    parts = [f"Document:\n<<<\n{doc}\n>>>"]
    if sel and isinstance(sel.get("text"), str) and sel["text"].strip():
        parts.append(f"Selected passage:\n<<<\n{sel['text'][:2000]}\n>>>")
    messages = [{"role": "system", "content": CHAT_SYSTEM}, {"role": "user", "content": "\n\n".join(parts)},
                {"role": "assistant", "content": "I have read the document. What would you like to know?"}]
    for h in hist[-8:]:
        if isinstance(h, dict) and h.get("role") in ("user", "assistant") and isinstance(h.get("content"), str):
            messages.append({"role": h["role"], "content": h["content"][:4000]})
    messages.append({"role": "user", "content": q.strip()[:2000]})
    return await _stream_answer(messages, default_model())


# --------------------------------------------------------------------------- AI vocabulary


@router.post("/vocab")
async def vocab(request: Request):
    data = await _body(request)
    if isinstance(data, JSONResponse):
        return data
    text = _text(data)
    if isinstance(text, JSONResponse):
        return text
    try:
        return await run_in_threadpool(ws_vocab.find, text)
    except FileNotFoundError:
        return _err("vocab_missing", "The vocabulary list is not built. Run scripts/build_vocab.py.", 503)


@router.post("/vocab/alternatives")
async def vocab_alternatives(request: Request):
    data = await _body(request)
    if isinstance(data, JSONResponse):
        return data
    phrase = data.get("phrase")
    sentence = data.get("sentence") or ""
    if not isinstance(phrase, str) or not phrase.strip() or len(phrase) > 120:
        return _err("invalid_request", "`phrase` must be a non-empty string of at most 120 characters.")
    if not isinstance(sentence, str):
        return _err("invalid_request", "`sentence` must be a string.")
    try:
        return await run_in_threadpool(ws_vocab.alternatives, phrase.strip(), sentence.strip()[:600] or phrase.strip())
    except LLMError as e:
        return _llm_error(e)


@router.get("/vocab/list")
def vocab_list(q: str = "", band: str = "", limit: int = 50, offset: int = 0, source: str = ""):
    try:
        return ws_vocab.listing(q, band, max(1, min(limit, 200)), max(0, offset), source)
    except FileNotFoundError:
        return _err("vocab_missing", "The vocabulary list is not built. Run scripts/build_vocab.py.", 503)


# --------------------------------------------------------------------------- expert feedback


@router.get("/templates")
def templates():
    return ws_review.templates()


@router.post("/review")
async def review(request: Request):
    data = await _body(request)
    if isinstance(data, JSONResponse):
        return data
    text = _text(data, min_chars=PROOFREAD_MIN)
    if isinstance(text, JSONResponse):
        return text
    tid = data.get("template_id")
    rev = data.get("reviewer")
    if tid is not None and not isinstance(tid, str):
        return _err("invalid_request", "`template_id` must be a string.")
    if rev is not None and not isinstance(rev, dict):
        return _err("invalid_request", "`reviewer` must be an object.")
    try:
        reviewer = ws_review.resolve(tid, rev)
    except LookupError as e:
        return _err("not_found", str(e), 404)
    except ValueError as e:
        return _err("invalid_request", str(e))
    try:
        return await run_in_threadpool(ws_review.review, text, reviewer)
    except LLMError as e:
        return _llm_error(e)


@router.post("/reviewers/generate")
async def reviewers_generate(request: Request):
    data = await _body(request)
    if isinstance(data, JSONResponse):
        return data
    desc = data.get("description")
    if not isinstance(desc, str) or len(desc.strip()) < 10:
        return _err("invalid_request", "Describe the reviewer in at least 10 characters.")
    rubric = data.get("rubric_text") or ""
    if not isinstance(rubric, str):
        return _err("invalid_request", "`rubric_text` must be a string.")
    tone = data.get("tone") if data.get("tone") in ws_review.TONES else None
    grade = data.get("grade_level") if data.get("grade_level") in ws_review.GRADE_LEVELS else None
    name = data.get("name") if isinstance(data.get("name"), str) and data.get("name").strip() else None
    try:
        return await run_in_threadpool(ws_review.generate_reviewer, desc, rubric, tone, grade, name)
    except LLMError as e:
        return _llm_error(e)
    except ValueError as e:
        return _err("llm_bad_json", f"The model returned an unusable reviewer: {e}", 502)


@router.get("/reviewers")
def reviewers_list():
    return {"reviewers": ws_store.list_reviewers()}


@router.post("/reviewers")
async def reviewers_save(request: Request):
    data = await _body(request)
    if isinstance(data, JSONResponse):
        return data
    try:
        rev = ws_review.clean_reviewer({**data, "custom": True, "category": "Custom"})
    except ValueError as e:
        return _err("invalid_request", str(e))
    if isinstance(data.get("id"), str):
        rev["id"] = data["id"]
    return ws_store.save_reviewer(rev)


@router.get("/reviewers/{rid}")
def reviewers_get(rid: str):
    r = ws_store.get_reviewer(rid) or ws_review.get_template(rid)
    if r is None:
        return _err("not_found", "No reviewer with this id.", 404)
    return r


@router.delete("/reviewers/{rid}")
def reviewers_delete(rid: str):
    if not ws_store.delete_reviewer(rid):
        return _err("not_found", "No reviewer with this id.", 404)
    return {"ok": True}


# --------------------------------------------------------------------------- writing replays


@router.post("/replays")
async def replays_create(request: Request):
    data = await _body(request)
    if isinstance(data, JSONResponse):
        return data
    msg = ws_replays.validate(data)
    if msg:
        return _err("invalid_request", msg)
    return ws_store.save_replay(data)


@router.get("/replays")
def replays_list():
    return {"replays": ws_store.list_replays()}


@router.get("/replays/{rid}")
def replays_get(rid: str):
    r = ws_store.get_replay(rid)
    if r is None:
        return _err("not_found", "No writing replay with this id.", 404)
    return r


@router.put("/replays/{rid}")
async def replays_update(rid: str, request: Request):
    data = await _body(request)
    if isinstance(data, JSONResponse):
        return data
    msg = ws_replays.validate(data)
    if msg:
        return _err("invalid_request", msg)
    if not ws_store.replay_exists(rid):
        return _err("not_found", "No writing replay with this id.", 404)
    return ws_store.save_replay(data, rid)


@router.delete("/replays/{rid}")
def replays_delete(rid: str):
    if not ws_store.delete_replay(rid):
        return _err("not_found", "No writing replay with this id.", 404)
    return {"ok": True}


@router.get("/replays/{rid}/digest")
def replays_digest(rid: str):
    r = ws_store.get_replay(rid)
    if r is None:
        return _err("not_found", "No writing replay with this id.", 404)
    return ws_replays.digest(r)


@router.post("/replays/{rid}/investigate")
async def replays_investigate(rid: str, request: Request):
    data = await _body(request)
    if isinstance(data, JSONResponse):
        return data
    q = data.get("question")
    if not isinstance(q, str) or not q.strip():
        return _err("invalid_request", "Send a non-empty `question`.")
    r = ws_store.get_replay(rid)
    if r is None:
        return _err("not_found", "No writing replay with this id.", 404)
    hist = data.get("history") if isinstance(data.get("history"), list) else []
    analysis = data.get("analysis") if isinstance(data.get("analysis"), dict) else None
    return await _stream_answer(ws_replays.investigate_messages(r, q, hist, analysis), default_model())
