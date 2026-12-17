"""Sentence-level methods on spliced documents: build, score, compare, fit, write data/sentence_model.json.

Spliced documents: contiguous sentence runs from benchmark human texts and AI texts of the same text type, joined
in the patterns HA, AH, HAH, AHA (mixed) or HH, AA, H, A (pure), with a paragraph break ("\n\n") or a space between
parts. Every sentence has a known label. Source texts are split into dev and test halves by an md5 of their id, so
dev and test documents never share a source text. Poetry is left out (line-broken verse, not prose).

Methods (all built on the shipped code in litmus_engine/detect.py):
  doc          every sentence gets the document logit (baseline)
  single       each sentence scored alone (ctx k=0)
  ctx-k        the sentence with k neighbors on each side (k = 1, 2, 3)
  ctx-k-clip   the same, but the window stays inside the paragraph
  para         the logit of the paragraph that holds the sentence
  loo          leave-one-out: logit(document) - logit(document without the sentence) (subset only: slow)
  combo        logistic model on [ctx-k-clip, para, doc] fitted on dev

Extra pure documents (HH, AA, H, A; 160 per split, other seed) are added for the mixed model, which needs more
pure examples; only ctx-2, ctx-3, para and doc are scored for them, and the method table leaves them out.

Usage: eval_sentences.py build | build_extra | score | fit | all   (score is resumable: logits are cached on disk)
"""
import hashlib, json, math, os, random, sys, time
from pathlib import Path

ENGINE = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ENGINE))
EVAL = Path(os.environ.get("LITMUS_EVAL_DIR", str(Path.home() / "ai-detector-eval")))
WORK = Path(os.environ.get("LITMUS_WORK", str(Path.home() / ".litmus-work" / "engine" / "eval")))
WORK.mkdir(parents=True, exist_ok=True)
DOCS = WORK / "spliced_docs.jsonl"
CACHE = WORK / "logit_cache.jsonl"
FEATS = WORK / "features.jsonl"
OUT_MODEL = ENGINE / "data" / "sentence_model.json"
OUT_EVAL = ENGINE / "data" / "sentence_eval.json"

N_MIXED, N_PURE = 160, 80          # per split
N_LOO = 40                         # mixed docs per split that also get the leave-one-out method
KS = [0, 1, 2, 3]


def h(s):
    return hashlib.md5(s.encode()).hexdigest()


# ---------------------------------------------------------------- build
def build(seed=13, n_mixed=N_MIXED, n_pure=N_PURE, prefix="", extra=False, mode="w"):
    from litmus_engine import segment
    human = [json.loads(l) for l in (EVAL / "data" / "human.jsonl").open()]
    ai = []
    for f in sorted((EVAL / "data" / "ai").glob("*.jsonl")):
        ai += [json.loads(l) for l in f.open()]
    pool = {}
    for r in human + ai:
        r["n_words"] = int(r["n_words"])
        if r["domain"] == "poetry" or r["n_words"] < 80:
            continue
        lab = 0 if r["id"].startswith("h_") else 1
        split = "dev" if int(h("split" + r["id"]), 16) % 2 == 0 else "test"
        pool.setdefault((split, r["domain"], lab), []).append(r)
    domains = sorted({k[1] for k in pool})
    rng = random.Random(seed)
    docs = []

    def chunk(src, n_words):
        sents = segment.sentences(src["text"])
        if not sents:
            return None
        total = sum(len(segment.words(s.text)) for s in sents)
        start = 0
        if total > n_words * 1.3 and len(sents) > 4:
            start = rng.randrange(0, max(1, len(sents) // 2))
        out, c = [], 0
        for s in sents[start:]:
            out.append(s)
            c += len(segment.words(s.text))
            if c >= n_words:
                break
        return src["text"][out[0].start:out[-1].end]

    for split in ("dev", "test"):
        made = {"mixed": 0, "pure": 0}
        while made["mixed"] < n_mixed or made["pure"] < n_pure:
            kind = "mixed" if made["mixed"] < n_mixed and (made["pure"] >= n_pure or rng.random() < 0.67) else "pure"
            dom = rng.choice(domains)
            if kind == "mixed":
                pattern = rng.choice(["HA", "AH", "HAH", "AHA"])
            else:
                pattern = rng.choice(["HH", "AA", "H", "A"])
            if any(not pool.get((split, dom, 0 if c == "H" else 1)) for c in set(pattern)):
                continue
            total = rng.randint(220, 520)
            if kind == "mixed":
                ai_frac = rng.uniform(0.3, 0.7)
                n_ai, n_h = pattern.count("A"), pattern.count("H")
                sizes = [total * ai_frac / n_ai if c == "A" else total * (1 - ai_frac) / n_h for c in pattern]
            else:
                sizes = [total / len(pattern)] * len(pattern)
            joiner = "\n\n" if rng.random() < 0.5 else " "
            used, parts = set(), []
            ok = True
            for c, n in zip(pattern, sizes):
                cands = [r for r in pool[(split, dom, 0 if c == "H" else 1)] if r["id"] not in used]
                if not cands:
                    ok = False
                    break
                src = rng.choice(cands)
                used.add(src["id"])
                t = chunk(src, max(30, int(n)))
                if not t:
                    ok = False
                    break
                parts.append((c, t.strip(), src["id"]))
            if not ok:
                continue
            text, labels, pos = "", [], 0
            for i, (c, t, sid) in enumerate(parts):
                if i:
                    text += joiner
                labels.append([len(text), len(text) + len(t), 1 if c == "A" else 0, sid])
                text += t
            if len(segment.words(text)) < 120:
                continue
            docs.append({"id": f"{split}_{prefix}{len(docs):04d}", "split": split, "kind": kind, "pattern": pattern,
                         "domain": dom, "joiner": "para" if joiner == "\n\n" else "space", "text": text,
                         "parts": labels, "extra": extra})
            made[kind] += 1
    with DOCS.open(mode) as f:
        for d in docs:
            f.write(json.dumps(d) + "\n")
    print("built", len(docs), "docs ->", DOCS)


N_PURE_EXTRA = 160  # extra pure documents per split, for the mixed model (fewer methods scored)


def build_extra():
    have = {d["id"] for d in load_docs()}
    if any(i.split("_", 1)[1].startswith("x") for i in have):
        print("extra docs already built")
        return
    build(seed=29, n_mixed=0, n_pure=N_PURE_EXTRA, prefix="x", extra=True, mode="a")


def load_docs():
    return [json.loads(l) for l in DOCS.open()]


def sentence_labels(doc, sents):
    out = []
    for s in sents:
        best, lab = 0, None
        for a, b, l, _ in doc["parts"]:
            ov = min(b, s.end) - max(a, s.start)
            if ov > best:
                best, lab = ov, l
        out.append(lab if lab is not None else 0)
    return out


# ---------------------------------------------------------------- scoring backend with a disk cache
class CachedBackend:
    def __init__(self):
        from litmus_engine import model
        self.model = model
        self.cache = {}
        if CACHE.exists():
            for l in CACHE.open():
                try:
                    r = json.loads(l)
                    self.cache[r["k"]] = r["v"]
                except Exception:
                    pass
        self.fh = CACHE.open("a")
        self.new = 0

    def count_tokens(self, texts):
        return self.model.count_tokens(texts)

    def score_logits(self, texts):
        keys = [h(t) for t in texts]
        todo = [t for t, k in dict(zip(texts, keys)).items() if k not in self.cache]
        if todo:
            vals = self.model.score_logits(todo)
            for t, v in zip(todo, vals):
                k = h(t)
                self.cache[k] = v
                self.fh.write(json.dumps({"k": k, "v": round(v, 5)}) + "\n")
            self.fh.flush()
            self.new += len(todo)
        return [self.cache[k] for k in keys]


def score():
    from litmus_engine import detect as D, segment
    be = CachedBackend()
    docs = load_docs()
    done = set()
    if FEATS.exists():
        done = {json.loads(l)["id"] for l in FEATS.open()}
    loo_quota = {"dev": N_LOO, "test": N_LOO}
    for d in docs:
        if d["kind"] == "mixed" and loo_quota[d["split"]] > 0:
            d["do_loo"] = True
            loo_quota[d["split"]] -= 1
    t0 = time.time()
    fh = FEATS.open("a")
    for n, d in enumerate(docs):
        if d["id"] in done:
            continue
        text = d["text"]
        paras = segment.paragraphs(text)
        sents = segment.sentences(text, paras)
        ntok = be.count_tokens([s.text for s in sents])
        sc = D.Scorer(be.score_logits)
        dl, nw = D.doc_logit(text, sents, ntok, sc)
        pl = D.para_logits(text, paras, sents, ntok, sc)
        para_of = {p.paragraph: i for i, p in enumerate(paras)}
        rec = {"id": d["id"], "split": d["split"], "kind": d["kind"], "pattern": d["pattern"], "joiner": d["joiner"],
               "domain": d["domain"], "doc": dl, "n_tokens": sum(ntok),
               "labels": sentence_labels(d, sents), "words": [len(segment.words(s.text)) for s in sents],
               "para": [pl[para_of[s.paragraph]] for s in sents], "paragraph": [s.paragraph for s in sents]}
        rec["extra"] = bool(d.get("extra"))
        for k in (KS if not d.get("extra") else [2, 3]):  # extra pure docs: only the two best windows
            rec[f"ctx{k}"] = D.ctx_logits(text, sents, k, False, sc)
            if k and not d.get("extra"):
                rec[f"ctx{k}clip"] = D.ctx_logits(text, sents, k, True, sc)
        if d.get("do_loo"):
            full = sc.run([" ".join(s.text for s in sents)])[0]
            rec["loo"] = [full - v for v in D.loo_logits(text, sents, sc)]
        fh.write(json.dumps(rec) + "\n")
        fh.flush()
        if n % 10 == 0:
            el = time.time() - t0
            print(f"{n + 1}/{len(docs)} docs, {be.new} new windows, {el:.0f} s", flush=True)
    print("score END", round(time.time() - t0), "s", flush=True)


# ---------------------------------------------------------------- metrics + fit
def auroc(y, s):
    from sklearn.metrics import roc_auc_score
    if len(set(y)) < 2:
        return None
    return float(roc_auc_score(y, s))


def fit():
    import numpy as np
    from sklearn.linear_model import LogisticRegression
    from litmus_engine import calibration as cal
    from litmus_engine.detect import mixed_features

    recs = [json.loads(l) for l in FEATS.open()]
    # main documents: method comparison and sentence model; main + extra pure documents: mixed model, end to end
    dev_all = [r for r in recs if r["split"] == "dev"]
    test_all = [r for r in recs if r["split"] == "test"]
    dev = [r for r in dev_all if not r.get("extra")]
    test = [r for r in test_all if not r.get("extra")]
    methods = ["doc", "para"] + [f"ctx{k}" for k in KS] + [f"ctx{k}clip" for k in KS if k]

    def feat(r, m):
        return [r["doc"]] * len(r["labels"]) if m == "doc" else r[m]

    def pooled(rs, m, kinds=("mixed",)):
        y, s, w = [], [], []
        for r in rs:
            if r["kind"] in kinds and (m in r or m == "doc"):
                y += r["labels"]
                s += feat(r, m)
        return auroc(y, s)

    def within(rs, m):
        vals = [auroc(r["labels"], feat(r, m)) for r in rs if r["kind"] == "mixed" and (m in r or m == "doc")]
        vals = [v for v in vals if v is not None]
        return float(np.mean(vals)) if vals else None

    table = {}
    for m in methods + ["loo"]:
        table[m] = {
            "dev_auroc_mixed_docs": pooled(dev, m), "test_auroc_mixed_docs": pooled(test, m),
            "test_auroc_all_docs": pooled(test, m, ("mixed", "pure")),
            "test_within_doc_auroc": within(test, m),
            "test_auroc_para_joined": pooled([r for r in test if r["joiner"] == "para"], m),
            "test_auroc_space_joined": pooled([r for r in test if r["joiner"] == "space"], m),
        }
    n_loo = sum(1 for r in test if "loo" in r)
    table["loo"]["docs"] = n_loo
    # LOO compared on the same subset
    sub = [r for r in test if "loo" in r]
    table["loo"]["subset_compare"] = {m: pooled(sub, m) for m in ["loo", "ctx2clip", "ctx1clip", "para"]}

    # logistic combos on dev (all docs, so the probabilities also fit pure documents)
    def xy(rs, cols):
        X, y, w = [], [], []
        for r in rs:
            for i, lab in enumerate(r["labels"]):
                row = []
                for c in cols:
                    row.append(r["doc"] if c == "doc" else r[c][i])
                X.append(row)
                y.append(lab)
                w.append(r["words"][i])
        return np.array(X), np.array(y), np.array(w, dtype=float)

    combos = {}
    for k in [1, 2, 3]:
        for cols in ([f"ctx{k}clip", "para", "doc"], [f"ctx{k}clip", "doc"], [f"ctx{k}", "para", "doc"]):
            name = "+".join(cols)
            X, y, w = xy(dev, cols)
            lr = LogisticRegression(C=1.0, max_iter=1000).fit(X, y, sample_weight=w)
            Xt, yt, wt = xy([r for r in test if r["kind"] == "mixed"], cols)
            Xa, ya, wa = xy(test, cols)
            combos[name] = {"cols": cols, "coef": lr.coef_[0].tolist(), "intercept": float(lr.intercept_[0]),
                            "test_auroc_mixed_docs": auroc(yt, lr.decision_function(Xt)),
                            "test_auroc_all_docs": auroc(ya, lr.decision_function(Xa))}
    for n in combos:  # choose on dev, never on test
        combos[n]["dev_auroc_mixed_docs"] = _dev_auroc(dev, combos[n], xy)
    # rule fixed before looking at test: best dev AUROC; within 0.005 of the best, the smallest window wins
    top = max(c["dev_auroc_mixed_docs"] for c in combos.values())
    near = [n for n in combos if combos[n]["dev_auroc_mixed_docs"] >= top - 0.005]
    best = min(near, key=lambda n: (int(combos[n]["cols"][0][3]), -combos[n]["dev_auroc_mixed_docs"]))
    print("chosen combo (dev AUROC, ties within 0.005 -> smaller window):", best, "near:", near)
    chosen = combos[best]
    ctx_col = chosen["cols"][0]
    k = int(ctx_col[3])
    clip = ctx_col.endswith("clip")
    names = {ctx_col: "ctx", "para": "para", "doc": "doc"}
    sent_model = {"coef": {names[c]: round(v, 5) for c, v in zip(chosen["cols"], chosen["coef"])},
                  "intercept": round(chosen["intercept"], 5)}

    def q_of(r):
        out = []
        for i in range(len(r["labels"])):
            f = {"ctx": r[ctx_col][i], "para": r["para"][i], "doc": r["doc"]}
            out.append(cal.linear(sent_model, f))
        return out

    # highlight threshold: at most 3% of sentences in pure human dev documents highlighted
    hum_q = [x for r in dev_all if r["kind"] == "pure" and set(r["labels"]) == {0} for x in q_of(r)]
    hl = float(np.quantile(hum_q, 0.97)) if hum_q else 0.5
    hl = max(0.5, round(hl, 4))
    sent_model["highlight"] = hl

    # mixed model: mixed (1) vs pure (0) documents on dev, features from mixed_features()
    def mix_rows(rs):
        X, y = [], []
        for r in rs:
            q = q_of(r)
            f = mixed_features(q, r["words"], cal.calibrate_doc(r["doc"]))
            X.append([f[c] for c in sorted(f)])
            y.append(1 if r["kind"] == "mixed" else 0)
        return np.array(X), np.array(y)

    Xd, yd = mix_rows(dev_all)
    pd_dev = np.array([cal.calibrate_doc(r["doc"]) for r in dev_all])
    fcols = sorted(mixed_features([0.5], [1], 0.5))
    # prior weight of the mixed class: the largest value whose dev false-mixed rate on pure docs is <= 10%
    prior_curve, chosen_prior, mlr = [], None, None
    for prior in (1 / 3, 0.3, 0.25, 0.2, 0.15, 0.1, 0.05):
        wd = np.where(yd == 1, prior / yd.mean(), (1 - prior) / (1 - yd.mean()))
        lr_ = LogisticRegression(C=1.0, max_iter=2000).fit(Xd, yd, sample_weight=wd)
        m = lr_.predict_proba(Xd)[:, 1]
        is_mixed = (m >= pd_dev * (1 - m)) & (m >= (1 - pd_dev) * (1 - m))
        fp = float(is_mixed[yd == 0].mean())
        rec_ = float(is_mixed[yd == 1].mean())
        prior_curve.append({"prior": round(prior, 3), "dev_pure_flagged_mixed": round(fp, 4),
                            "dev_mixed_recall": round(rec_, 4)})
        if chosen_prior is None and fp <= 0.10:
            chosen_prior, mlr = prior, lr_
    if mlr is None:
        chosen_prior, mlr = prior, lr_
    print("mixed prior curve:", prior_curve, "chosen", chosen_prior)
    mixed_model = {"coef": {c: round(float(v), 5) for c, v in zip(fcols, mlr.coef_[0])},
                   "intercept": round(float(mlr.intercept_[0]), 5), "prior": round(chosen_prior, 3)}

    model_json = {
        "version": 1,
        "method": {"name": "ctx", "k": k, "clip_paragraph": clip},
        "sentence": sent_model,
        "mixed": mixed_model,
        "fitted_on": "dev half of the spliced documents: sentence model on %d docs, mixed model on %d docs" % (
            len(dev), len(dev_all)),
    }
    OUT_MODEL.write_text(json.dumps(model_json, indent=1))
    cal.sent_model.cache_clear()

    # end-to-end on test through the shipped detect() code path (cached logits, same windows)
    e2e = end_to_end(test_all)
    ev = {"docs": {"dev_main": len(dev), "test_main": len(test), "dev_all": len(dev_all), "test_all": len(test_all)},
          "single_methods": table, "combos": combos, "chosen": best, "highlight_threshold": hl,
          "mixed_prior_curve_dev": prior_curve, "mixed_prior": chosen_prior, "end_to_end_test": e2e}
    OUT_EVAL.write_text(json.dumps(ev, indent=1))
    print(json.dumps({"single": table, "chosen": best, "hl": hl, "e2e": e2e}, indent=1))


def _dev_auroc(dev, combo, xy):
    import numpy as np
    X, y, _ = xy([r for r in dev if r["kind"] == "mixed"], combo["cols"])
    z = X @ np.array(combo["coef"]) + combo["intercept"]
    return auroc(y, z)


def end_to_end(test):
    """Run litmus_engine.detect.detect on the test documents (cached logits) and count the outcomes."""
    from litmus_engine import detect as D, segment
    be = CachedBackend()
    docs = {d["id"]: d for d in load_docs()}
    conf, by_join = {}, {}
    sent_y, sent_q, sent_hl, sent_truth = [], [], [], []
    hum_hl, hum_n = 0, 0
    for r in test:
        d = docs[r["id"]]
        res = D.detect(d["text"], {"stats": False}, backend=be)
        truth = "mixed" if d["kind"] == "mixed" else ("ai" if d["pattern"][0] == "A" else "human")
        got = res["document"]["class"]
        conf.setdefault(truth, {}).setdefault(got, 0)
        conf[truth][got] += 1
        if truth == "mixed":
            j = by_join.setdefault(d["joiner"], [0, 0])
            j[0] += got == "mixed"
            j[1] += 1
        sents = segment.sentences(d["text"])
        labs = sentence_labels(d, sents)
        for s, lab in zip(res["sentences"], labs):
            sent_truth.append(truth)
            sent_y.append(lab)
            sent_q.append(s["ai_probability"])
            sent_hl.append(s["highlight"])
            if truth == "human":
                hum_n += 1
                hum_hl += s["highlight"]
    import numpy as np
    y, hl = np.array(sent_y), np.array(sent_hl)
    acc = sum(conf[t].get(t, 0) for t in conf) / sum(sum(v.values()) for v in conf.values())
    return {
        "confusion (truth -> predicted class)": conf,
        "doc_accuracy_3class": round(acc, 4),
        "mixed_detected_as_mixed": round(conf.get("mixed", {}).get("mixed", 0) / max(1, sum(conf.get("mixed", {}).values())), 4),
        "pure_flagged_mixed": round((conf.get("human", {}).get("mixed", 0) + conf.get("ai", {}).get("mixed", 0)) /
                                    max(1, sum(conf.get("human", {}).values()) + sum(conf.get("ai", {}).values())), 4),
        "mixed_detected_by_joiner": {k: round(a / b, 4) for k, (a, b) in by_join.items()},
        "pure_human_flagged_mixed": round(conf.get("human", {}).get("mixed", 0) / max(1, sum(conf.get("human", {}).values())), 4),
        "pure_ai_flagged_mixed": round(conf.get("ai", {}).get("mixed", 0) / max(1, sum(conf.get("ai", {}).values())), 4),
        "pure_human_flagged_ai": round(conf.get("human", {}).get("ai", 0) / max(1, sum(conf.get("human", {}).values())), 4),
        "sentence_auroc": auroc(sent_y, sent_q),
        "sentence_auroc_mixed_docs": auroc([y for y, t in zip(sent_y, sent_truth) if t == "mixed"],
                                           [q for q, t in zip(sent_q, sent_truth) if t == "mixed"]),
        "highlight_precision": round(float(y[hl].mean()), 4) if hl.any() else None,
        "highlight_recall": round(float(hl[y == 1].mean()), 4),
        "human_doc_sentences_highlighted": round(hum_hl / max(1, hum_n), 4),
    }


if __name__ == "__main__":
    cmd = sys.argv[1] if len(sys.argv) > 1 else "all"
    if cmd in ("build", "all"):
        build()
    if cmd in ("build_extra", "all"):
        build_extra()
    if cmd in ("score", "all"):
        score()
    if cmd in ("fit", "all"):
        fit()
