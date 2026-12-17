"""Fit the document calibration map (raw Vanguard score -> P(AI)) and the class/confidence thresholds.

Input: the benchmark in ~/ai-detector-eval (scores/vanguard.jsonl, ids h_* = human, a_* = AI).
Output: engine/data/calibration.json

Method: isotonic regression (pool adjacent violators) on logit(raw), class-balanced weights (so the output
probability assumes a 50/50 prior), linear interpolation between the fitted points.
The thresholds come from the SAME benchmark (no separate holdout).
"""
import json, math, os, sys
from datetime import date
from pathlib import Path

import numpy as np
from sklearn.isotonic import IsotonicRegression

EVAL = Path(os.environ.get("LITMUS_EVAL_DIR", str(Path.home() / "ai-detector-eval")))
# The 8-bit ONNX copy of the model has its own scores and its own file:
#   LITMUS_SCORES_FILE=vanguard_int8.jsonl LITMUS_CAL_OUT=calibration-int8.json python engine/scripts/fit_calibration.py
SCORES = os.environ.get("LITMUS_SCORES_FILE", "vanguard.jsonl")
OUT = Path(__file__).resolve().parent.parent / "data" / os.environ.get("LITMUS_CAL_OUT", "calibration.json")
EPS = 1e-6
P_MIN, P_MAX = 0.005, 0.995


def logit(p):
    p = min(max(p, EPS), 1 - EPS)
    return math.log(p / (1 - p))


def main():
    S = {}
    for l in (EVAL / "scores" / SCORES).open():
        r = json.loads(l)
        S[r["id"]] = r["score"]
    ids = sorted(S)
    y = np.array([0 if i.startswith("h_") else 1 for i in ids])
    raw = np.array([S[i] for i in ids])
    x = np.array([logit(v) for v in raw])
    n_h, n_a = int((y == 0).sum()), int((y == 1).sum())
    w = np.where(y == 1, 0.5 / n_a, 0.5 / n_h) * len(y)

    iso = IsotonicRegression(out_of_bounds="clip", y_min=0.0, y_max=1.0).fit(x, y, sample_weight=w)
    xs, ys = iso.X_thresholds_.tolist(), iso.y_thresholds_.tolist()
    # thin the curve: keep a point when the probability moves by more than 0.002 (or at the ends)
    pts = [(xs[0], ys[0])]
    for a, b in zip(xs[1:-1], ys[1:-1]):
        if abs(b - pts[-1][1]) > 0.002:
            pts.append((a, b))
    pts.append((xs[-1], ys[-1]))
    pts = [[round(a, 4), round(min(max(b, P_MIN), P_MAX), 4)] for a, b in pts]

    h, a = raw[y == 0], raw[y == 1]

    def rate(arr, t, ge=True):
        return float(np.mean(arr >= t) if ge else np.mean(arr <= t))

    # thresholds on the raw score, chosen on the benchmark
    t_ai_high = float(np.quantile(h, 0.991))   # "AI, high confidence": flags 0.9% of human texts
    t_ai_mod = float(np.quantile(h, 0.95))     # "AI, moderate": flags 5% of human texts
    t_h_high = float(np.quantile(a, 0.01))     # "human, high confidence": 1% of AI texts fall at or below
    t_h_mod = float(np.quantile(a, 0.05))      # "human, moderate": 5% of AI texts fall at or below

    def cal(r):
        return float(np.interp(logit(r), [p[0] for p in pts], [p[1] for p in pts]))

    # raw score where the calibrated probability first reaches 0.5
    grid = np.linspace(-14, 14, 5601)
    pg = np.interp(grid, [p[0] for p in pts], [p[1] for p in pts])
    x50 = float(grid[np.argmax(pg >= 0.5)])
    t_50 = 1 / (1 + math.exp(-x50))

    bins = [0, 0.01, 0.5, 0.9, 0.99, 0.999, 1.0000001]
    table = []
    for lo, hi in zip(bins[:-1], bins[1:]):
        m = (raw >= lo) & (raw < hi)
        table.append({"raw_from": lo, "raw_to": min(hi, 1.0), "texts": int(m.sum()),
                      "share_ai": round(float(y[m].mean()), 4) if m.sum() else None,
                      "share_ai_balanced": round(float((w * y)[m].sum() / w[m].sum()), 4) if m.sum() else None,
                      "calibrated_mean": round(float(np.mean([cal(v) for v in raw[m]])), 4) if m.sum() else None})

    # in-sample quality of the map
    pc = np.array([cal(v) for v in raw])
    brier = float(np.average((pc - y) ** 2, weights=w))
    brier_raw = float(np.average((raw - y) ** 2, weights=w))

    out = {
        "version": 1,
        "fitted": str(date.today()),
        "model": "ShantanuT01/vanguard-ai-text-detector",
        "source": "ai-detector-eval benchmark: %d human + %d AI texts (20 AI models), raw scores scores/%s" % (n_h, n_a, SCORES),
        "holdout": "none: the map and the thresholds come from the same benchmark",
        "method": "isotonic regression on logit(raw score), class-balanced weights (50/50 prior), linear interpolation, clipped to [%.3f, %.3f]" % (P_MIN, P_MAX),
        "points": pts,
        "thresholds": {
            "raw_p50": round(t_50, 6),
            "ai_high_raw": round(t_ai_high, 6),
            "ai_moderate_raw": round(t_ai_mod, 6),
            "human_high_raw": round(t_h_high, 6),
            "human_moderate_raw": round(t_h_mod, 6),
        },
        "benchmark_rates": {
            "ai_high": {"human_flagged": round(rate(h, t_ai_high), 4), "ai_found": round(rate(a, t_ai_high), 4)},
            "ai_moderate_or_high": {"human_flagged": round(rate(h, t_ai_mod), 4), "ai_found": round(rate(a, t_ai_mod), 4)},
            "ai_any (p>=0.5)": {"human_flagged": round(rate(h, t_50), 4), "ai_found": round(rate(a, t_50), 4)},
            "human_high": {"ai_missed": round(rate(a, t_h_high, False), 4), "human_cleared": round(rate(h, t_h_high, False), 4)},
            "human_moderate_or_high": {"ai_missed": round(rate(a, t_h_mod, False), 4), "human_cleared": round(rate(h, t_h_mod, False), 4)},
        },
        "bins": table,
        "brier_balanced": {"calibrated": round(brier, 4), "raw": round(brier_raw, 4), "note": "in-sample"},
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(out, indent=1))
    print(json.dumps({k: v for k, v in out.items() if k != "points"}, indent=1))
    print("points:", len(pts))


if __name__ == "__main__":
    sys.exit(main())
