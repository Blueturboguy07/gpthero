"""Document combiner: the Vanguard document logit + 9 writing-style counts -> one score -> P(AI).

The recipe comes from the evolution runs of 2026-12-18 (boosted trees, depth 5, 400 rounds). It was confirmed on
new texts: Vanguard alone found 76.9% of AI texts at 1% false alarms, Vanguard + style found 85%.
The trees live in data/combiner.json (written by scripts/fit_combiner.py). This file has no scikit-learn import:
the hosted engine walks the trees in plain Python.

Text length is NOT a signal on purpose: the benchmark texts have 40 to 450 words, a real document can have 5,000.
LITMUS_COMBINER=0 turns the combiner off (the engine then uses the Vanguard calibration alone).
"""
import json
import math
import os
import re
from functools import lru_cache

import numpy as np

from . import config

FILE = config.DATA_DIR / "combiner.json"
STYLE = ["sent_len_mean", "sent_len_sd", "word_len_mean", "type_token", "comma_rate", "long_word_share",
         "contraction_rate", "first_person_rate", "stopword_share"]
FEATURES = ["vanguard_logit"] + STYLE
_STOP = set("the a an and or but of to in on at for with by from as is are was were be been it this that these those "
            "he she they we you i not no so if then than there here which who what when where how".split())
_WORD = re.compile(r"[A-Za-z']+")
_SENT = re.compile(r"[.!?]+\s+")


def style_features(text):
    """The 9 style counts of one text, in the order of STYLE. The fit script and the engine both use this function."""
    words = _WORD.findall(text)
    n = max(len(words), 1)
    sents = [s for s in _SENT.split(text) if s.strip()]
    sl = np.array([len(s.split()) for s in sents] or [0])
    low = [w.lower() for w in words]
    head = low[:200]
    return [float(sl.mean()), float(sl.std()), float(np.mean([len(w) for w in words] or [0])),
            len(set(head)) / max(len(head), 1), text.count(",") / n, sum(len(w) > 7 for w in words) / n,
            sum("'" in w for w in words) / n, sum(w in ("i", "me", "my", "we", "our") for w in low) / n,
            sum(w in _STOP for w in low) / n]


@lru_cache(maxsize=1)
def load():
    """The fitted combiner, or None when it is off or the file is missing."""
    if os.environ.get("LITMUS_COMBINER", "1") == "0" or not FILE.exists():
        return None
    d = json.loads(FILE.read_text())
    return d if d.get("features") == FEATURES else None


def tree_score(model, x):
    s = model["baseline"]
    for t in model["trees"]:
        f, thr, left, right, i = t["f"], t["t"], t["l"], t["r"], 0
        while f[i] >= 0:
            i = left[i] if x[f[i]] <= thr[i] else right[i]
        s += t["v"][i]
    return s


def score(text, vanguard_logit):
    """Combined score of one document (higher = more likely AI), or None when the combiner is off."""
    m = load()
    if m is None:
        return None
    return float(tree_score(m, [float(vanguard_logit)] + style_features(text)))


def calibrate(s):
    pts = load()["points"]
    return float(np.interp(s, [p[0] for p in pts], [p[1] for p in pts]))


def confidence(s, cls):
    """Same rule as calibration.doc_confidence, with thresholds on the combined score."""
    t = load()["thresholds"]
    if cls == "ai":
        return "high" if s >= t["ai_high"] else "moderate" if s >= t["ai_moderate"] else "uncertain"
    if cls == "human":
        return "high" if s <= t["human_high"] else "moderate" if s <= t["human_moderate"] else "uncertain"
    return None


def version():
    m = load()
    return f"combiner-{m['fitted']}" if m else None
