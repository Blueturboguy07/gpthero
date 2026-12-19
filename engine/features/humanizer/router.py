"""Humanizer feature router, mounted at /v1/humanizer.

    GET  /info       feature status
    POST /humanize   {text} -> {text, changed, before: {ai_probability}, after: {ai_probability}, tries, model, seconds}

The rewrite uses the LLM of llm_provider (local Ollama, or publik API with the person's key when hosted).
The detector picks the rewrite. `before` and `after` are quick scores (one model pass); scan the new text with
POST /v1/detect for the full result.
"""
from __future__ import annotations

import sys
from pathlib import Path

from fastapi import APIRouter
from pydantic import BaseModel, ConfigDict
from starlette.concurrency import run_in_threadpool

HERE = Path(__file__).resolve().parent
if str(HERE) not in sys.path:
    sys.path.insert(0, str(HERE))

from litmus_engine import config  # noqa: E402
from litmus_engine.detect import validate  # noqa: E402

import hz_core  # noqa: E402

router = APIRouter(tags=["humanizer"])
MAX_WORDS = 3000


class HumanizeRequest(BaseModel):
    model_config = ConfigDict(extra="ignore")
    text: str


@router.get("/info")
def info():
    return {"ok": True, "styles": hz_core.ORDER, "max_words": MAX_WORDS, "min_chars": config.MIN_CHARS, "min_words": config.MIN_WORDS}


@router.post("/humanize")
async def humanize(req: HumanizeRequest):
    from litmus_engine.detect import DetectError

    validate(req.text)
    if hz_core.words(req.text) > MAX_WORDS:
        raise DetectError("text_too_long", f"The humanizer takes at most {MAX_WORDS} words in one request.", 413, {"max_words": MAX_WORDS})
    return await run_in_threadpool(hz_core.humanize, req.text)
