# Feature routers

Add a folder `features/<key>/` (key: lower case letters, digits, `_` or `-`; not `detect`, `extract`, `health`, `examples`, `calibration` or `docs`) with a `router.py`:

```python
from fastapi import APIRouter
router = APIRouter(tags=["<key>"])

@router.get("/ping")
def ping():
    return {"ok": True}
```

The engine mounts it under `/v1/<key>` (here `GET /v1/<key>/ping`). Uvicorn runs with `--reload`, so a new or
changed folder is picked up automatically. A router that fails to import is skipped and listed in
`GET /v1/health` under `features.broken`.

Use the detector from a feature: `from litmus_engine.detect import detect` (returns the same JSON as
`POST /v1/detect`) or `from litmus_engine import model; model.score_logits([...])` for raw logits.
Do not hold the model lock yourself; `score_logits` already runs one inference at a time.
