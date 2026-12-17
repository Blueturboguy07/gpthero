"""Make small copies of the Vanguard detector and test them against the 32-bit model.

Steps (each one is skipped when its output exists):
  export   32-bit PyTorch model -> ONNX (fp32)
  int8     ONNX fp32 -> ONNX with 8-bit weights (dynamic quantization, runs on a CPU without PyTorch)
  eval     score a fixed, stratified sample of the benchmark with: fp32 (PyTorch), fp16 (PyTorch, GPU),
           int8 (ONNX Runtime, CPU). Results: <out>/eval.json and <out>/scores-<variant>.jsonl

Run (bench venv):
  python engine/scripts/quantize_model.py --out ~/.litmus-work/quant --per-group 60

The benchmark texts are in ~/ai-detector-eval/data (never copied into this repo).
"""
import argparse
import json
import math
import os
import random
import sys
import time
from pathlib import Path

ENGINE = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ENGINE))
from litmus_engine import config  # noqa: E402

BENCH = Path(os.environ.get("LITMUS_BENCH_DIR", Path.home() / "ai-detector-eval"))
MAX_LEN = 1024


def log(*a):
    print(time.strftime("%H:%M:%S"), *a, flush=True)


def load_torch(dtype=None, device="cpu"):
    import torch
    from transformers import AutoModelForSequenceClassification, AutoTokenizer

    tok = AutoTokenizer.from_pretrained(config.MODEL_REPO, cache_dir=str(config.MODEL_CACHE))
    kw = {"cache_dir": str(config.MODEL_CACHE)}
    if dtype is not None:
        kw["torch_dtype"] = dtype
    model = AutoModelForSequenceClassification.from_pretrained(config.MODEL_REPO, **kw).eval().to(device)
    return tok, model, torch


def export_onnx(path: Path):
    import torch
    from transformers import AutoModelForSequenceClassification, AutoTokenizer

    tok = AutoTokenizer.from_pretrained(config.MODEL_REPO, cache_dir=str(config.MODEL_CACHE))
    model = AutoModelForSequenceClassification.from_pretrained(
        config.MODEL_REPO, cache_dir=str(config.MODEL_CACHE), attn_implementation="eager", reference_compile=False
    ).eval()
    enc = tok(["A short sentence to trace the model.", "A second, longer sentence so that padding exists in the batch."],
              return_tensors="pt", padding=True)

    class Wrap(torch.nn.Module):
        def __init__(self, m):
            super().__init__()
            self.m = m

        def forward(self, input_ids, attention_mask):
            return self.m(input_ids=input_ids, attention_mask=attention_mask).logits

    path.parent.mkdir(parents=True, exist_ok=True)
    with torch.inference_mode():
        torch.onnx.export(
            Wrap(model), (enc["input_ids"], enc["attention_mask"]), str(path),
            input_names=["input_ids", "attention_mask"], output_names=["logits"],
            dynamic_axes={"input_ids": {0: "batch", 1: "tokens"}, "attention_mask": {0: "batch", 1: "tokens"},
                          "logits": {0: "batch"}},
            opset_version=17, dynamo=False,
        )
    log("exported", path, round(path.stat().st_size / 1e6), "MB")


def quantize_int8(src: Path, dst: Path):
    from onnxruntime.quantization import QuantType, quantize_dynamic

    # U8 weights: no saturation on x86 CPUs without VNNI, same result on ARM.
    quantize_dynamic(str(src), str(dst), weight_type=QuantType.QUInt8)
    log("quantized", dst, round(dst.stat().st_size / 1e6), "MB")


def sample_ids(per_group: int, seed=7):
    """Stratified: per human domain and per AI model, `per_group` texts each (fixed seed)."""
    rnd = random.Random(seed)
    human = [json.loads(l) for l in open(BENCH / "data" / "human.jsonl")]
    groups = {}
    for r in human:
        groups.setdefault("human:" + r.get("domain", "?"), []).append(r)
    for f in sorted((BENCH / "data" / "ai").glob("*.jsonl")):
        rows = [json.loads(l) for l in open(f)]
        groups["ai:" + f.stem] = [r for r in rows if r.get("text")]
    picked = []
    for g in sorted(groups):
        rows = sorted(groups[g], key=lambda r: r["id"])
        rnd.shuffle(rows)
        for r in rows[:per_group]:
            picked.append({"id": r["id"], "group": g, "label": 0 if g.startswith("human") else 1, "text": r["text"]})
    return picked


def score_torch(rows, tok, model, torch, device, out: Path):
    done = {json.loads(l)["id"] for l in open(out)} if out.exists() else set()
    t0, n = time.time(), 0
    with open(out, "a") as f, torch.inference_mode():
        for r in rows:
            if r["id"] in done:
                continue
            enc = tok([r["text"]], truncation=True, max_length=MAX_LEN, return_tensors="pt").to(device)
            t1 = time.time()
            logit = float(model(input_ids=enc["input_ids"], attention_mask=enc["attention_mask"]).logits.float().view(-1)[0])
            f.write(json.dumps({"id": r["id"], "logit": round(logit, 5), "tokens": int(enc["input_ids"].shape[1]),
                                "ms": round((time.time() - t1) * 1000)}) + "\n")
            f.flush()
            n += 1
            if n % 200 == 0:
                log(out.name, n, "texts", round(time.time() - t0), "s")


def score_onnx(rows, tok, path: Path, out: Path, threads: int):
    import numpy as np
    import onnxruntime as ort

    so = ort.SessionOptions()
    so.intra_op_num_threads = threads
    sess = ort.InferenceSession(str(path), so, providers=["CPUExecutionProvider"])
    done = {json.loads(l)["id"] for l in open(out)} if out.exists() else set()
    t0, n = time.time(), 0
    with open(out, "a") as f:
        for r in rows:
            if r["id"] in done:
                continue
            enc = tok([r["text"]], truncation=True, max_length=MAX_LEN, return_tensors="np")
            t1 = time.time()
            logits = sess.run(["logits"], {"input_ids": enc["input_ids"].astype(np.int64),
                                           "attention_mask": enc["attention_mask"].astype(np.int64)})[0]
            f.write(json.dumps({"id": r["id"], "logit": round(float(logits.reshape(-1)[0]), 5),
                                "tokens": int(enc["input_ids"].shape[1]), "ms": round((time.time() - t1) * 1000)}) + "\n")
            f.flush()
            n += 1
            if n % 100 == 0:
                log(out.name, n, "texts", round(time.time() - t0), "s")


def sig(x):
    return 1 / (1 + math.exp(-x)) if x > -700 else 0.0


def auroc(pos, neg):
    allv = sorted([(v, 1) for v in pos] + [(v, 0) for v in neg])
    rank_sum, i = 0.0, 0
    while i < len(allv):
        j = i
        while j < len(allv) and allv[j][0] == allv[i][0]:
            j += 1
        avg = (i + j + 1) / 2
        rank_sum += avg * sum(1 for k in range(i, j) if allv[k][1] == 1)
        i = j
    return (rank_sum - len(pos) * (len(pos) + 1) / 2) / (len(pos) * len(neg))


def metrics(rows, scores, thr):
    lab = {r["id"]: r["label"] for r in rows}
    grp = {r["id"]: r["group"] for r in rows}
    pos = [scores[i] for i in scores if lab[i] == 1]
    neg = [scores[i] for i in scores if lab[i] == 0]
    cut = sorted(neg)[int(math.ceil(0.99 * len(neg))) - 1]  # own threshold at 1% false alarms
    hi = math.log(thr["ai_high_raw"] / (1 - thr["ai_high_raw"]))
    by_group = {}
    for i, s in scores.items():
        g = by_group.setdefault(grp[i], [0, 0])
        g[0] += 1
        g[1] += s >= hi
    return {
        "texts": len(scores), "human": len(neg), "ai": len(pos),
        "auroc": round(auroc(pos, neg), 4),
        "ai_found_at_own_1pct_false_alarms": round(sum(s > cut for s in pos) / len(pos), 4),
        "fixed_high_threshold": {"ai_found": round(sum(s >= hi for s in pos) / len(pos), 4),
                                 "human_flagged": round(sum(s >= hi for s in neg) / len(neg), 4)},
        "flag_rate_by_group_at_fixed_high": {g: round(v[1] / v[0], 3) for g, v in sorted(by_group.items())},
    }


def compare(base, other, thr):
    hi = math.log(thr["ai_high_raw"] / (1 - thr["ai_high_raw"]))
    mod = math.log(thr["ai_moderate_raw"] / (1 - thr["ai_moderate_raw"]))
    hh = math.log(thr["human_high_raw"] / (1 - thr["human_high_raw"]))
    ids = [i for i in base if i in other]
    d = sorted(abs(base[i] - other[i]) for i in ids)
    dp = sorted(abs(sig(base[i]) - sig(other[i])) for i in ids)

    def band(x):
        return "ai_high" if x >= hi else "ai_moderate" if x >= mod else "human_high" if x <= hh else "middle"

    flips = sum(band(base[i]) != band(other[i]) for i in ids)
    flips_hi = sum((base[i] >= hi) != (other[i] >= hi) for i in ids)
    return {"texts": len(ids), "logit_abs_diff_median": round(d[len(d) // 2], 4), "logit_abs_diff_p95": round(d[int(0.95 * len(d))], 4),
            "logit_abs_diff_max": round(d[-1], 4), "prob_abs_diff_p95": round(dp[int(0.95 * len(dp))], 5),
            "prob_abs_diff_gt_0.05": sum(x > 0.05 for x in dp), "band_changes": flips, "high_confidence_ai_changes": flips_hi}


def read_scores(p: Path):
    return {json.loads(l)["id"]: json.loads(l)["logit"] for l in open(p)} if p.exists() else {}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default=str(Path.home() / ".litmus-work" / "quant"))
    ap.add_argument("--per-group", type=int, default=60)
    ap.add_argument("--threads", type=int, default=4)
    ap.add_argument("--variants", default="fp32,fp16,int8")
    ap.add_argument("--keep-fp32-onnx", action="store_true")
    a = ap.parse_args()
    out = Path(a.out).expanduser()
    out.mkdir(parents=True, exist_ok=True)
    variants = a.variants.split(",")
    fp32_onnx, int8_onnx = out / "vanguard-fp32.onnx", out / "vanguard-int8.onnx"

    if "int8" in variants and not int8_onnx.exists():
        if not fp32_onnx.exists():
            export_onnx(fp32_onnx)
        quantize_int8(fp32_onnx, int8_onnx)
        if not a.keep_fp32_onnx:
            fp32_onnx.unlink()

    rows = sample_ids(a.per_group)
    log("sample:", len(rows), "texts;", sum(r["label"] for r in rows), "AI")
    thr = json.loads(config.CALIBRATION_FILE.read_text())["thresholds"]

    if "fp32" in variants:
        tok, model, torch = load_torch(device="mps")
        score_torch(rows, tok, model, torch, "mps", out / "scores-fp32.jsonl")
        del model
    if "fp16" in variants:
        import torch as _t
        tok, model, torch = load_torch(dtype=_t.float16, device="mps")
        score_torch(rows, tok, model, torch, "mps", out / "scores-fp16.jsonl")
        del model
    if "int8" in variants:
        from transformers import AutoTokenizer
        tok = AutoTokenizer.from_pretrained(config.MODEL_REPO, cache_dir=str(config.MODEL_CACHE))
        score_onnx(rows, tok, int8_onnx, out / "scores-int8.jsonl", a.threads)

    res = {"sample": {"texts": len(rows), "per_group": a.per_group, "groups": len({r["group"] for r in rows})},
           "thresholds": thr, "variants": {}, "vs_fp32": {}, "sizes_mb": {}, "speed_ms_median": {}}
    base = read_scores(out / "scores-fp32.jsonl")
    for v in ("fp32", "fp16", "int8"):
        s = read_scores(out / f"scores-{v}.jsonl")
        if not s:
            continue
        res["variants"][v] = metrics(rows, s, thr)
        ms = sorted(json.loads(l)["ms"] for l in open(out / f"scores-{v}.jsonl"))
        res["speed_ms_median"][v] = ms[len(ms) // 2]
        if v != "fp32" and base:
            res["vs_fp32"][v] = compare(base, s, thr)
    if int8_onnx.exists():
        res["sizes_mb"]["int8_onnx"] = round(int8_onnx.stat().st_size / 1e6)
    (out / "eval.json").write_text(json.dumps(res, indent=1))
    log("wrote", out / "eval.json")
    print(json.dumps({k: res[k] for k in ("sample", "sizes_mb", "speed_ms_median", "vs_fp32")}, indent=1))
    for v, m in res["variants"].items():
        print(v, {k: m[k] for k in ("auroc", "ai_found_at_own_1pct_false_alarms", "fixed_high_threshold")})


if __name__ == "__main__":
    main()
