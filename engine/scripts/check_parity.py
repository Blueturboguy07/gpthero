"""Check that the engine's document score matches the benchmark's stored Vanguard scores.

Runs the shipped detect() on N benchmark texts (default 200, fixed md5 order, human and AI), compares raw
scores with scores/vanguard.jsonl, and reports the document verdicts on those texts.
"""
import hashlib, json, os, statistics, sys, time
from pathlib import Path

ENGINE = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ENGINE))
EVAL = Path(os.environ.get("LITMUS_EVAL_DIR", str(Path.home() / "ai-detector-eval")))
N = int(sys.argv[1]) if len(sys.argv) > 1 else 200


def main():
    from litmus_engine.detect import detect, DetectError
    S = {json.loads(l)["id"]: json.loads(l)["score"] for l in (EVAL / "scores" / "vanguard.jsonl").open()}
    recs = [json.loads(l) for l in (EVAL / "data" / "human.jsonl").open()]
    for f in sorted((EVAL / "data" / "ai").glob("*.jsonl")):
        recs += [json.loads(l) for l in f.open() if int(json.loads(l)["n_words"]) >= 40]
    hum = sorted([r for r in recs if r["id"].startswith("h_")], key=lambda r: hashlib.md5(r["id"].encode()).hexdigest())
    ai = sorted([r for r in recs if r["id"].startswith("a_")], key=lambda r: hashlib.md5(r["id"].encode()).hexdigest())
    pick = hum[: N // 2] + ai[: N // 2]
    diffs, rows, skipped, t0 = [], [], 0, time.time()
    for r in pick:
        try:
            res = detect(r["text"], {"stats": False})
        except DetectError as e:
            skipped += 1
            continue
        d = res["document"]
        diffs.append(abs(d["raw_score"] - S[r["id"]]))
        rows.append((0 if r["id"].startswith("h_") else 1, d["class"], d["confidence"]))
    out = {
        "texts": len(rows), "skipped_too_short": skipped, "seconds": round(time.time() - t0, 1),
        "raw_abs_diff_median": round(statistics.median(diffs), 6), "raw_abs_diff_max": round(max(diffs), 6),
        "raw_abs_diff_gt_0.01": sum(d > 0.01 for d in diffs),
    }
    for lab, name in ((0, "human"), (1, "ai")):
        sub = [x for x in rows if x[0] == lab]
        cnt = {}
        for _, c, conf in sub:
            cnt[f"{c}/{conf}"] = cnt.get(f"{c}/{conf}", 0) + 1
        out[f"{name}_texts_verdicts"] = dict(sorted(cnt.items(), key=lambda kv: -kv[1]))
    (ENGINE / "data" / "parity_check.json").write_text(json.dumps(out, indent=1))
    print(json.dumps(out, indent=1))


if __name__ == "__main__":
    main()
