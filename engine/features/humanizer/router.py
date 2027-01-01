"""Humanizer feature router, mounted at /v1/humanizer.

    GET  /info       feature status
    POST /humanize   {text} -> {text, changed, before: {ai_probability}, after: {ai_probability}, tries, model, seconds}
    POST /round      {original, text, round} -> one review round: humanize `text`, Claude repairs it against
                     `original` (meaning and flow), full scan. {text, round, done, scan, after_humanize, editor, ...}.
                     The web app repeats rounds until done (class human) or MAX_ROUNDS.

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
    return {"ok": True, "styles": hz_core.ORDER, "max_rounds": hz_core.MAX_ROUNDS, "editor": hz_core.EDITOR_MODEL, "max_words": MAX_WORDS, "min_chars": config.MIN_CHARS, "min_words": config.MIN_WORDS}


@router.post("/humanize")
async def humanize(req: HumanizeRequest):
    from litmus_engine.detect import DetectError

    validate(req.text)
    if hz_core.words(req.text) > MAX_WORDS:
        raise DetectError("text_too_long", f"The humanizer takes at most {MAX_WORDS} words in one request.", 413, {"max_words": MAX_WORDS})
    return await run_in_threadpool(hz_core.humanize, req.text)


class RoundRequest(BaseModel):
    model_config = ConfigDict(extra="ignore")
    original: str
    text: str
    round: int = 1


@router.post("/round")
async def review_round(req: RoundRequest):
    from litmus_engine.detect import DetectError

    validate(req.text)
    for t in (req.original, req.text):
        if hz_core.words(t) > MAX_WORDS:
            raise DetectError("text_too_long", f"The humanizer takes at most {MAX_WORDS} words in one request.", 413, {"max_words": MAX_WORDS})
    if not 1 <= req.round <= hz_core.MAX_ROUNDS:
        raise DetectError("invalid_request", f"round must be 1 to {hz_core.MAX_ROUNDS}.", 400)
    return await run_in_threadpool(hz_core.review_round, req.original, req.text, req.round)


class ScoreRequest(BaseModel):
    model_config = ConfigDict(extra="ignore")
    texts: list[str]


@router.post("/score")
async def score(req: ScoreRequest):
    """Quick scores for the parallel search (the engine calls itself here to score on several copies at once)."""
    from litmus_engine.detect import DetectError

    if not 1 <= len(req.texts) <= 16 or any(hz_core.words(t) > MAX_WORDS for t in req.texts):
        raise DetectError("invalid_request", f"texts: 1 to 16 texts of at most {MAX_WORDS} words.", 400)
    return {"scores": await run_in_threadpool(lambda: [hz_core.quick_score(t) for t in req.texts])}


class StepRequest(BaseModel):
    model_config = ConfigDict(extra="ignore")
    original: str
    text: str
    step: str
    round: int = 1
    # review: the checklist of the original from an earlier review of this run (the same points every round)
    points: list[dict] | None = None
    # review, one Claude call per request: {} at first, then the `review` of the last answer. An answer with
    # `partial: true` is not finished. Without this field the whole review runs in one request.
    review: dict | None = None


@router.post("/step")
async def step(req: StepRequest):
    """One step of the live humanizer (the schedule is in web/lib/scan/humanizer-run.ts): styles, sweep, review (Claude) or scan."""
    from litmus_engine.detect import DetectError

    validate(req.text)
    if req.step not in hz_core.STEPS:
        raise DetectError("invalid_request", f"step must be one of {', '.join(hz_core.STEPS)}.", 400)
    for t in (req.original, req.text):
        if hz_core.words(t) > MAX_WORDS:
            raise DetectError("text_too_long", f"The humanizer takes at most {MAX_WORDS} words in one request.", 413, {"max_words": MAX_WORDS})
    if not 1 <= req.round <= hz_core.MAX_ROUNDS:
        raise DetectError("invalid_request", f"round must be 1 to {hz_core.MAX_ROUNDS}.", 400)
    pts = hz_core.own_points(req.points, req.original)
    return await run_in_threadpool(hz_core.run_step, req.original, req.text, req.step, req.round, pts, req.review)
