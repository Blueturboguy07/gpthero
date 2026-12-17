"""Labels feature router, mounted at /v1/labels. The local training store (docs/ENGINE.md, "Labels store").

Routes (JSON; every call names the browser's random `install_id`, stored only as SHA-256(salt + id)):
    POST   /scans      {scan_id, parent_scan_id?, install_id, surface, input_kind, text, document, model_version, answer?}
                       -> writes `scans` (+ `asks`); keeps the text in `samples` only with a 'train' consent and an
                          answer 'self', 'ai' or 'mixed' given before the verdict
    POST   /answers    {scan_id, install_id, op: set | followup | undo, ...} -> late answer, follow-up, or undo
    POST   /ratings    {scan_id, install_id, rating_id?, value, reason?, note?, surface, verdict?, confidence?, score_cal?}
    GET    /consent    ?install_id= -> {scope, version, given_at, adult_confirmed, asks_off}
    POST   /consent    {install_id, scope?: train | declined, version?, adult_confirmed?, asks_off?}
                       switching to 'declined' clears every kept text and writes tombstones
    GET    /mine       ?install_id= -> counts per table ("See what is stored")
    DELETE /mine       ?install_id= -> deletes every row of this install; writes tombstones
    GET    /info       store status (no user data)
Local only: the engine accepts only localhost origins. A hosted version needs sign-in on these routes.
"""
from __future__ import annotations

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse

from . import store

router = APIRouter(tags=["labels"])


def _err(e: store.LabelsError) -> JSONResponse:
    return JSONResponse({"error": {"code": e.code, "message": e.message}}, status_code=e.status)


async def _json(request: Request) -> dict:
    try:
        data = await request.json()
    except Exception:
        raise store.LabelsError("invalid_request", "The body must be JSON.")
    if not isinstance(data, dict):
        raise store.LabelsError("invalid_request", "The body must be a JSON object.")
    return data


async def _run(request: Request | None, fn, *args):
    from starlette.concurrency import run_in_threadpool

    try:
        if request is not None:
            args = (await _json(request), *args)
        return await run_in_threadpool(fn, *args)
    except store.LabelsError as e:
        return _err(e)


@router.get("/info")
def info():
    return {"ok": True, "consent_version": store.CONSENT_VERSION, "store": "features/labels/data/labels.sqlite"}


@router.post("/scans")
async def post_scan(request: Request):
    return await _run(request, store.record_scan)


@router.post("/answers")
async def post_answer(request: Request):
    return await _run(request, store.answer_op)


@router.post("/ratings")
async def post_rating(request: Request):
    return await _run(request, store.record_rating)


@router.get("/consent")
async def get_consent(install_id: str = ""):
    return await _run(None, store.get_consent, install_id)


def _set_consent(body: dict) -> dict:
    asks_off = body.get("asks_off")
    return store.set_consent(
        body.get("install_id"),
        scope=body.get("scope"),
        version=body.get("version"),
        adult_confirmed=body.get("adult_confirmed") is True,
        asks_off=asks_off if isinstance(asks_off, bool) else None,
    )


@router.post("/consent")
async def post_consent(request: Request):
    return await _run(request, _set_consent)


@router.get("/mine")
async def get_mine(install_id: str = ""):
    return await _run(None, store.counts, install_id)


@router.delete("/mine")
async def delete_mine(install_id: str = ""):
    return await _run(None, store.delete_all, install_id)
