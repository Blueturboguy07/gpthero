"""Compare full scan results (verdict, confidence, sentence highlights) between two detector backends.

  python engine/scripts/backend_parity.py run --backend torch --out /tmp/p-torch.json
  python engine/scripts/backend_parity.py run --backend onnx  --out /tmp/p-onnx.json
  python engine/scripts/backend_parity.py compare /tmp/p-torch.json /tmp/p-onnx.json

Texts: the built-in examples plus a fixed sample of benchmark texts (~/ai-detector-eval/data).
"""
import argparse
import json
import os
import random
import sys
import time
from pathlib import Path

ENGINE = Path(__file__).resolve().parents[1]
BENCH = Path(os.environ.get("LITMUS_BENCH_DIR", Path.home() / "ai-detector-eval"))


def texts(n_each):
    rnd = random.Random(11)
    out = []
    for e in json.loads((ENGINE / "data" / "examples.json").read_text())["examples"]:
        out.append({"id": "example:" + e["key"], "label": e.get("kind", "?"), "text": e["text"]})
    human = [json.loads(l) for l in open(BENCH / "data" / "human.jsonl")]
    rnd.shuffle(human)
    ai = []
    for f in sorted((BENCH / "data" / "ai").glob("*.jsonl")):
        ai += [json.loads(l) for l in open(f)]
    ai = [r for r in ai if r.get("text")]
    rnd.shuffle(ai)
    for lab, rows in (("human", human), ("ai", ai)):
        k = 0
        for r in rows:
            if len(r["text"]) >= 400 and len(r["text"].split()) >= 60:
                out.append({"id": r["id"], "label": lab, "text": r["text"][:6000]})
                k += 1
                if k >= n_each:
                    break
    # spliced documents: human half + AI half, to exercise the mixed verdict and sentence highlights
    hs = [t for t in out if t["label"] == "human"][:15]
    as_ = [t for t in out if t["label"] == "ai"][:15]
    for h, a in zip(hs, as_):
        out.append({"id": "mix:" + h["id"] + "+" + a["id"], "label": "mixed",
                    "text": h["text"][:1500].rsplit(". ", 1)[0] + ".\n\n" + a["text"][:1500].rsplit(". ", 1)[0] + "."})
    return out


def run(a):
    os.environ["LITMUS_BACKEND"] = a.backend
    if a.onnx_dir:
        os.environ["LITMUS_ONNX_DIR"] = a.onnx_dir
    sys.path.insert(0, str(ENGINE))
    from litmus_engine import config
    from litmus_engine.detect import DetectError, detect

    rows, t_all = [], []
    for t in texts(a.n):
        t0 = time.time()
        try:
            r = detect(t["text"])
        except DetectError as e:
            rows.append({"id": t["id"], "label": t["label"], "error": e.code})
            continue
        dt = time.time() - t0
        t_all.append(dt)
        d = r["document"]
        rows.append({"id": t["id"], "label": t["label"], "class": d["class"], "confidence": d["confidence"],
                     "ai_probability": d["ai_probability"], "raw": d["raw_score"], "seconds": round(dt, 3),
                     "words": len(t["text"].split()),
                     "sentences": [[s.get("ai_probability"), bool(s.get("highlight") or s.get("flag") or s.get("label") == "ai")]
                                   for s in r.get("sentences", [])]})
    t_all.sort()
    Path(a.out).write_text(json.dumps({"backend": a.backend, "calibration": config.CALIBRATION_FILE.name, "rows": rows,
                                       "seconds_median": t_all[len(t_all) // 2] if t_all else None,
                                       "seconds_p90": t_all[int(len(t_all) * 0.9)] if t_all else None}))
    print(a.backend, "texts", len(rows), "median s", round(t_all[len(t_all) // 2], 3), "p90 s", round(t_all[int(len(t_all) * 0.9)], 3),
          "(first scan includes the model load)")


def compare(a):
    A, B = (json.loads(Path(p).read_text()) for p in (a.a, a.b))
    b = {r["id"]: r for r in B["rows"]}
    n = same_class = same_both = 0
    dprob, sent_n, sent_flip, sent_d = [], 0, 0, []
    changes = []
    for r in A["rows"]:
        o = b.get(r["id"])
        if not o or "error" in r or "error" in o:
            continue
        n += 1
        same_class += r["class"] == o["class"]
        same = r["class"] == o["class"] and r["confidence"] == o["confidence"]
        same_both += same
        if not same:
            changes.append(f'{r["id"][:40]} [{r["label"]}]: {r["class"]}/{r["confidence"]} ({r["ai_probability"]}) -> {o["class"]}/{o["confidence"]} ({o["ai_probability"]})')
        dprob.append(abs(r["ai_probability"] - o["ai_probability"]))
        if len(r["sentences"]) == len(o["sentences"]):
            for x, y in zip(r["sentences"], o["sentences"]):
                if x[0] is None or y[0] is None:
                    continue
                sent_n += 1
                sent_d.append(abs(x[0] - y[0]))
                sent_flip += (x[0] >= 0.5) != (y[0] >= 0.5)
    dprob.sort()
    sent_d.sort()
    res = {"a": A["backend"], "b": B["backend"], "calibration_a": A["calibration"], "calibration_b": B["calibration"], "texts": n,
           "same_class": same_class, "same_class_and_confidence": same_both,
           "doc_ai_probability_abs_diff_median": round(dprob[len(dprob) // 2], 4), "doc_ai_probability_abs_diff_p95": round(dprob[int(0.95 * len(dprob))], 4),
           "sentences": sent_n, "sentence_side_changes_at_0.5": sent_flip,
           "sentence_prob_abs_diff_p95": round(sent_d[int(0.95 * len(sent_d))], 4) if sent_d else None,
           "seconds_median": {A["backend"]: A["seconds_median"], B["backend"]: B["seconds_median"]},
           "seconds_p90": {A["backend"]: A["seconds_p90"], B["backend"]: B["seconds_p90"]}}
    print(json.dumps(res, indent=1))
    print("changed verdicts:")
    for c in changes[:40]:
        print("  ", c)


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest="cmd", required=True)
    r = sub.add_parser("run")
    r.add_argument("--backend", required=True)
    r.add_argument("--out", required=True)
    r.add_argument("--n", type=int, default=60)
    r.add_argument("--onnx-dir", default="")
    c = sub.add_parser("compare")
    c.add_argument("a")
    c.add_argument("b")
    args = ap.parse_args()
    run(args) if args.cmd == "run" else compare(args)
