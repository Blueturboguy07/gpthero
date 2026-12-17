"""Runtime use of the fitted maps in engine/data: raw document score -> P(AI), sentence features -> P(AI),
document features -> P(mixed), and the class/confidence thresholds."""
import json
import math
from functools import lru_cache

import numpy as np

from . import config

EPS = 1e-6


def sigmoid(x):
    if x >= 0:
        return 1.0 / (1.0 + math.exp(-x))
    e = math.exp(x)
    return e / (1.0 + e)


def logit(p):
    p = min(max(p, EPS), 1 - EPS)
    return math.log(p / (1 - p))


@lru_cache(maxsize=1)
def doc_cal():
    return json.loads(config.CALIBRATION_FILE.read_text())


@lru_cache(maxsize=1)
def sent_model():
    """Sentence model and mixed model (written by scripts/eval_sentences.py). None when not fitted yet."""
    p = config.DATA_DIR / "sentence_model.json"
    return json.loads(p.read_text()) if p.exists() else None


def calibrate_doc(raw_logit):
    pts = doc_cal()["points"]
    return float(np.interp(raw_logit, [p[0] for p in pts], [p[1] for p in pts]))


def thresholds():
    return doc_cal()["thresholds"]


def doc_confidence(raw_logit, cls):
    """Confidence for the document class, from raw-score thresholds chosen on the benchmark."""
    t = thresholds()
    raw = sigmoid(raw_logit)
    if cls == "ai":
        if raw >= t["ai_high_raw"]:
            return "high"
        if raw >= t["ai_moderate_raw"]:
            return "moderate"
        return "uncertain"
    if cls == "human":
        if raw <= t["human_high_raw"]:
            return "high"
        if raw <= t["human_moderate_raw"]:
            return "moderate"
        return "uncertain"
    return None


def linear(model, feats):
    z = model["intercept"] + sum(model["coef"][k] * feats[k] for k in model["coef"])
    return sigmoid(z)
