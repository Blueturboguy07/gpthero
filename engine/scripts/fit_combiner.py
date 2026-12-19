"""Fit the document combiner (Vanguard 8-bit logit + 9 style counts -> boosted trees) and write data/combiner.json.

Input: ~/ai-detector-eval, both labeled sets: the first benchmark (data/, scores/vanguard_int8.jsonl) and the
confirmation set (data/v2, scores/v2/vanguard_int8.jsonl). Ids that start with "h" are human texts.
Settings = the evolved recipe of 2026-12-18: depth 5, 400 rounds, learning rate 0.1.
The probability map and the confidence thresholds come from 5-fold out-of-fold scores (each text is scored by
trees that did not see it). The trees that ship are fitted on all texts.
"""
import glob, hashlib, json, os, sys
from datetime import date
from pathlib import Path

import numpy as np
from sklearn.ensemble import HistGradientBoostingClassifier
from sklearn.isotonic import IsotonicRegression

ENGINE = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ENGINE))
from litmus_engine import combiner  # noqa: E402

EVAL = Path(os.environ.get("LITMUS_EVAL_DIR", str(Path.home() / "ai-detector-eval")))
SETTINGS = dict(max_depth=5, max_iter=400, learning_rate=0.1, l2_regularization=0.0)
P_MIN, P_MAX = 0.005, 0.995


def rows():
    out = []
    for data, scores in ((EVAL / "data", EVAL / "scores" / "vanguard_int8.jsonl"), (EVAL / "data" / "v2", EVAL / "scores" / "v2" / "vanguard_int8.jsonl")):
        lg = {}
        for l in scores.open():
            r = json.loads(l)
            lg[r["id"]] = r["logit"]
        recs = [json.loads(l) for l in (data / "human.jsonl").open()]
        for f in sorted(glob.glob(str(data / "ai" / "*.jsonl"))):
            recs += [r for r in (json.loads(l) for l in open(f)) if r["n_words"] >= 40]
        for r in recs:
            if r["id"] in lg:
                out.append((r["id"], 0 if r["id"].startswith("h") else 1, r.get("model", "human") if not r["id"].startswith("h") else "human",
                            [lg[r["id"]]] + combiner.style_features(r["text"])))
    return out


def tpr_at(h, a, fpr=0.01):
    t = np.quantile(h, 1 - fpr, method="higher")
    return float((a > t).mean())


def main():
    R = rows()
    ids = [r[0] for r in R]
    y = np.array([r[1] for r in R]); model = np.array([r[2] for r in R]); X = np.array([r[3] for r in R], float)
    fold = np.array([int(hashlib.md5(("k" + i).encode()).hexdigest(), 16) % 5 for i in ids])
    mk = lambda: HistGradientBoostingClassifier(class_weight="balanced", random_state=0, **SETTINGS)
    oof = np.zeros(len(y))
    for k in range(5):
        oof[fold == k] = mk().fit(X[fold != k], y[fold != k]).decision_function(X[fold == k])
    h, a = oof[y == 0], oof[y == 1]
    van_h, van_a = X[y == 0, 0], X[y == 1, 0]
    models = sorted(set(model[y == 1]))
    per = lambda s: float(np.mean([(s[model == m] > np.quantile(s[y == 0], 0.99, method="higher")).mean() for m in models]))
    n_h, n_a = int((y == 0).sum()), int((y == 1).sum())
    w = np.where(y == 1, 0.5 / n_a, 0.5 / n_h) * len(y)
    iso = IsotonicRegression(out_of_bounds="clip", y_min=0.0, y_max=1.0).fit(oof, y, sample_weight=w)
    xs, ys = iso.X_thresholds_.tolist(), iso.y_thresholds_.tolist()
    pts = [(xs[0], ys[0])]
    for p, q in zip(xs[1:-1], ys[1:-1]):
        if abs(q - pts[-1][1]) > 0.002:
            pts.append((p, q))
    pts.append((xs[-1], ys[-1]))
    pts = [[round(p, 4), round(min(max(q, P_MIN), P_MAX), 4)] for p, q in pts]
    thr = dict(ai_high=float(np.quantile(h, 0.991)), ai_moderate=float(np.quantile(h, 0.95)),
               human_high=float(np.quantile(a, 0.01)), human_moderate=float(np.quantile(a, 0.05)))
    grid = np.linspace(min(xs), max(xs), 4001)
    pg = np.interp(grid, [p[0] for p in pts], [p[1] for p in pts])
    thr["p50"] = float(grid[np.argmax(pg >= 0.5)])
    rate = lambda arr, t, ge=True: round(float(np.mean(arr >= t) if ge else np.mean(arr <= t)), 4)

    final = mk().fit(X, y)
    trees = []
    for (pred,) in final._predictors:
        n = pred.nodes
        trees.append(dict(f=[-1 if leaf else int(fi) for leaf, fi in zip(n["is_leaf"], n["feature_idx"])],
                          t=[float(v) for v in n["num_threshold"]], l=[int(v) for v in n["left"]], r=[int(v) for v in n["right"]],
                          v=[float(v) for v in n["value"]]))
    out = dict(version=1, fitted=str(date.today()), recipe="evolved 2026-12-18: boosted trees, depth 5, 400 rounds, learning rate 0.1",
               features=combiner.FEATURES, settings=SETTINGS,
               source=f"ai-detector-eval, both labeled sets: {n_h} human + {n_a} AI texts, {len(models)} AI models; Vanguard 8-bit logits",
               holdout="probability map and thresholds from 5-fold out-of-fold scores; shipped trees fitted on all texts",
               benchmark=dict(found_at_1pct_false_alarms=dict(vanguard_alone=round(tpr_at(van_h, van_a), 4), combiner=round(tpr_at(h, a), 4)),
                              mean_of_models=dict(vanguard_alone=round(per(X[:, 0]), 4), combiner=round(per(oof), 4)),
                              rates={"ai_high": {"human_flagged": rate(h, thr["ai_high"]), "ai_found": rate(a, thr["ai_high"])},
                                     "ai_moderate_or_high": {"human_flagged": rate(h, thr["ai_moderate"]), "ai_found": rate(a, thr["ai_moderate"])},
                                     "ai_any (p>=0.5)": {"human_flagged": rate(h, thr["p50"]), "ai_found": rate(a, thr["p50"])},
                                     "human_high": {"ai_missed": rate(a, thr["human_high"], False), "human_cleared": rate(h, thr["human_high"], False)}}),
               baseline=float(np.ravel(final._baseline_prediction)[0]), trees=trees, points=pts,
               thresholds={k: round(v, 4) for k, v in thr.items()})
    # the plain-Python walk must give the same score as scikit-learn
    idx = np.random.default_rng(0).choice(len(y), 600, replace=False)
    ref = final.decision_function(X[idx])
    mine = np.array([combiner.tree_score(out, X[i].tolist()) for i in idx])
    assert np.max(np.abs(ref - mine)) < 1e-6, float(np.max(np.abs(ref - mine)))
    combiner.FILE.write_text(json.dumps(out, indent=1) + "\n")  # many short lines: the store scan refuses very long lines
    print(json.dumps({k: v for k, v in out.items() if k not in ("trees", "points")}, indent=1))
    print("texts", len(y), "trees", len(trees), "points", len(pts), "max parity error", float(np.max(np.abs(ref - mine))), "file KB", combiner.FILE.stat().st_size // 1024)


if __name__ == "__main__":
    main()
