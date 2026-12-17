"""site-interactive engine router, mounted at /v1/site-interactive.

GET /ai-vision/summary   aggregates for the AI Vision page (needs the sampler to have run once)
GET /ai-vision/status    is the sampler running; the sampler is OFF unless LITMUS_AI_VISION=1
"""
import importlib.util
import os
import sys
import time
from pathlib import Path

from fastapi import APIRouter

router = APIRouter(tags=["site-interactive"])

# folder name has a "-", so load the sibling file by path
_spec = importlib.util.spec_from_file_location("ai_vision_sampler", Path(__file__).with_name("sampler.py"))
sampler = importlib.util.module_from_spec(_spec)
sys.modules["ai_vision_sampler"] = sampler
_spec.loader.exec_module(sampler)

ENABLED = os.environ.get("LITMUS_AI_VISION") == "1"
if ENABLED:
    sampler.start_background()


@router.get("/ai-vision/status")
def status():
    return {"enabled": ENABLED, "running": sampler.running(), "sources": list(sampler.SOURCES),
            "seconds_between_scores_per_source": sampler.SECONDS_BETWEEN_SCORES, "min_chars": sampler.MIN_CHARS}


@router.get("/ai-vision/summary")
def summary():
    s = sampler.summary()
    s["enabled"], s["running"] = ENABLED, sampler.running()
    s["age_seconds"] = round(time.time() - s["last_scan"]) if s.get("last_scan") else None
    return s
