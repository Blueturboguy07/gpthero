"""Engine router for the source-check package, mounted at /v1/source-check.

POST /plagiarism {text}  -> similarity, matched words, passages, sources, missing citations
POST /citations  {text}  -> references with status and field-by-field matches, flagged sentences
POST /claims     {text}  -> checkable claims with a Support / Conflict / No clear answer verdict and evidence
POST /sources    {claim, context?} -> suggested sources for one claim (also accepts {text}); context = the
                 sentences before the claim, used when the claim needs them ("These changes ...")
GET  /status             -> local LLM state, search backends, keyless budgets

Details and test evidence: the build notes.
"""
from __future__ import annotations

import importlib.util
import sys
from pathlib import Path

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse
from starlette.concurrency import run_in_threadpool

_HERE = Path(__file__).resolve().parent
_PKG = "litmus_source_check"
if _PKG not in sys.modules:  # the folder name has a dash: load it as a package under another name
    _spec = importlib.util.spec_from_file_location(_PKG, _HERE / "__init__.py", submodule_search_locations=[str(_HERE)])
    _mod = importlib.util.module_from_spec(_spec)
    sys.modules[_PKG] = _mod
    _spec.loader.exec_module(_mod)

from litmus_source_check import citations, claims, finder, net, plagiarism, search  # noqa: E402

router = APIRouter(tags=["source-check"])

MAX_CHARS = 60_000
MIN_WORDS = 15


def _err(code: str, message: str, status: int, details: dict | None = None) -> JSONResponse:
    return JSONResponse({"error": {"code": code, "message": message, "details": details or {}}}, status_code=status)


async def _text(request: Request, field: str = "text", min_words: int = MIN_WORDS):
    try:
        body = await request.json()
    except Exception:
        return None, _err("invalid_request", "The body must be JSON.", 400)
    if not isinstance(body, dict):
        return None, _err("invalid_request", "The body must be a JSON object.", 400)
    value = body.get(field)
    if value is None and field == "claim":
        value = body.get("text")
    if not isinstance(value, str):
        return None, _err("invalid_request", f"`{field}` must be a string.", 400)
    value_s = value.strip()
    if len(value) > MAX_CHARS:
        return None, _err("text_too_long", f"The limit is {MAX_CHARS:,} characters.", 413, {"chars": len(value)})
    words = len(value_s.split())
    if words < min_words:
        return None, _err("text_too_short", f"Enter at least {min_words} words.", 422,
                          {"words": words, "min_words": min_words})
    return (value, body), None


@router.get("/status")
def status():
    try:
        from llm_provider import status as llm_status

        llm = llm_status()
    except Exception as e:  # pragma: no cover
        llm = {"ok": False, "error": str(e)}
    return {
        "ok": True,
        "llm": llm,
        "web_backends": search.WEB_BACKENDS,
        "budgets": {"openalex_search_left_today": net.budget_left("openalex_search")},
        "cache": str(net.DB_PATH),
    }


@router.post("/plagiarism")
async def plagiarism_route(request: Request):
    got, err = await _text(request)
    if err:
        return err
    text, body = got
    opts = body.get("options") or {}
    mq = opts.get("max_queries")
    mq = int(mq) if isinstance(mq, int) and 1 <= mq <= 30 else None
    want_claims = opts.get("claims", True) is not False

    return await run_in_threadpool(plagiarism.check, text, max_queries=mq, want_claims=want_claims)


@router.post("/citations")
async def citations_route(request: Request):
    got, err = await _text(request, min_words=3)
    if err:
        return err
    text, _ = got

    return await run_in_threadpool(citations.check_citations, text)


@router.post("/claims")
async def claims_route(request: Request):
    got, err = await _text(request, min_words=5)
    if err:
        return err
    text, _ = got

    return await run_in_threadpool(claims.check_claims, text)


@router.post("/sources")
async def sources_route(request: Request):
    got, err = await _text(request, field="claim", min_words=3)
    if err:
        return err
    claim, body = got
    limit = body.get("limit") if isinstance(body.get("limit"), int) else 5
    context = body.get("context") if isinstance(body.get("context"), str) else ""
    return await run_in_threadpool(finder.find_sources, claim.strip()[:600], max(1, min(8, limit)), context.strip()[:600])
