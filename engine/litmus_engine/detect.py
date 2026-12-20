"""Document, sentence and paragraph scores for one text.

Pipeline:
1. Split the text into paragraphs and sentences (segment.py).
2. Document logit: one model pass when the text fits in WINDOW_TOKENS; otherwise overlapping windows of whole
   sentences and a token-weighted mean of the window logits.
3. Sentence features (see sentence_features): the logit of a context window around each sentence, the logit of
   its paragraph and the document logit. A small logistic model (data/sentence_model.json) maps them to P(AI).
4. Document classes: calibrated P(AI) from data/calibration.json, P(mixed) from a logistic model on sentence
   statistics, class probabilities = (P(human)(1-m), m, P(AI)(1-m)).
5. Combiner (combiner.py): the document logit + 9 writing-style counts go through boosted trees, and that score
   gives the document P(AI) and confidence. Sentence scores stay with Vanguard. LITMUS_COMBINER=0 turns it off.
"""
import logging
import math
import os
import time
from functools import lru_cache

from . import calibration as cal
from . import combiner, config, segment, stats

log = logging.getLogger("litmus.detect")


class DetectError(Exception):
    def __init__(self, code, message, status=422, details=None):
        super().__init__(message)
        self.code, self.message, self.status, self.details = code, message, status, details or {}


DEFAULT_METHOD = {"name": "ctx", "k": 2, "clip_paragraph": True}

MESSAGES = {
    "result.ai.high": "This text is very likely AI generated.",
    "result.ai.moderate": "This text is likely AI generated.",
    "result.ai.uncertain": "This text may be AI generated, but the signal is weak.",
    "result.mixed": "This text likely mixes AI-generated and human-written parts.",
    "result.human.high": "This text is very likely human written.",
    "result.human.moderate": "This text is likely human written.",
    "result.human.uncertain": "This text may be human written, but the signal is weak.",
}


def validate(text):
    if not isinstance(text, str):
        raise DetectError("invalid_text", "text must be a string", 400)
    stripped = text.strip()
    n_chars = len(stripped)
    n_words = len(segment.words(stripped))
    if n_chars > config.MAX_CHARS:
        raise DetectError("text_too_long", f"Text is longer than {config.MAX_CHARS} characters.", 413,
                          {"chars": n_chars, "max_chars": config.MAX_CHARS})
    if n_chars < config.MIN_CHARS or n_words < config.MIN_WORDS:
        raise DetectError("text_too_short",
                          f"Text needs at least {config.MIN_CHARS} characters and {config.MIN_WORDS} words.", 422,
                          {"chars": n_chars, "words": n_words, "min_chars": config.MIN_CHARS,
                           "min_words": config.MIN_WORDS})


# ---------------------------------------------------------------- windows
def pack_windows(lo, hi, ntok, max_tokens, overlap=0.5):
    """Ranges [a, b) of sentence indexes in [lo, hi) with at most max_tokens tokens, about `overlap` shared."""
    if hi <= lo:
        return []
    if sum(ntok[lo:hi]) + (hi - lo) <= max_tokens:
        return [(lo, hi)]
    out, a = [], lo
    while a < hi:
        b, t = a, 0
        while b < hi and (t + ntok[b] + 1 <= max_tokens or b == a):
            t += ntok[b] + 1
            b += 1
        out.append((a, b))
        if b >= hi:
            break
        # next window starts after about (1 - overlap) of this one
        step, c = 0, a
        while c < b - 1 and step < t * (1 - overlap):
            step += ntok[c] + 1
            c += 1
        a = max(c, a + 1)
    return out


class Scorer:
    """Collects window texts, scores the unique ones in one batch, and returns logits."""

    def __init__(self, score_fn):
        self.score_fn = score_fn
        self.cache = {}

    def run(self, texts):
        todo = [t for t in dict.fromkeys(texts) if t not in self.cache]
        if todo:
            for t, v in zip(todo, self.score_fn(todo)):
                self.cache[t] = v
        return [self.cache[t] for t in texts]


def _span(text, sents, a, b):
    return text[sents[a].start:sents[b - 1].end]


def doc_logit(text, sents, ntok, scorer):
    wins = pack_windows(0, len(sents), ntok, config.WINDOW_TOKENS)
    if len(wins) == 1:
        return scorer.run([text.strip()])[0], 1
    texts = [_span(text, sents, a, b) for a, b in wins]
    logits = scorer.run(texts)
    weights = [sum(ntok[a:b]) for a, b in wins]
    return sum(l * w for l, w in zip(logits, weights)) / max(1, sum(weights)), len(wins)


def para_logits(text, paras, sents, ntok, scorer):
    """Logit for each paragraph (windows when a paragraph is longer than WINDOW_TOKENS)."""
    if config.MAX_SENT_WINDOWS > 0 and (len(paras) > config.MAX_SENT_WINDOWS or len(sents) > config.MAX_SENT_WINDOWS):
        return [None] * len(paras)
    out = []
    reqs = []
    for p in paras:
        idx = [i for i, s in enumerate(sents) if s.paragraph == p.paragraph]
        if not idx:
            reqs.append([])
            continue
        wins = pack_windows(idx[0], idx[-1] + 1, ntok, config.WINDOW_TOKENS)
        reqs.append([(_span(text, sents, a, b), sum(ntok[a:b])) for a, b in wins])
    flat = scorer.run([t for r in reqs for t, _ in r])
    k = 0
    for r in reqs:
        if not r:
            out.append(None)
            continue
        ls = flat[k:k + len(r)]
        k += len(r)
        w = [max(1, x) for _, x in r]
        out.append(sum(a * b for a, b in zip(ls, w)) / sum(w))
    return out


def ctx_ranges(sents, k, clip_paragraph):
    n = len(sents)
    out = []
    for i in range(n):
        a, b = max(0, i - k), min(n, i + k + 1)
        if clip_paragraph:
            pi = sents[i].paragraph
            while sents[a].paragraph != pi:
                a += 1
            while sents[b - 1].paragraph != pi:
                b -= 1
        out.append((a, b))
    return out


def ctx_logits(text, sents, k, clip_paragraph, scorer):
    ranges = ctx_ranges(sents, k, clip_paragraph)
    cap = config.MAX_SENT_WINDOWS
    if cap <= 0 or len(sents) <= cap:
        return scorer.run([_span(text, sents, a, b) for a, b in ranges])
    step = math.ceil(len(sents) / cap)
    anchors = list(range(0, len(sents), step))
    anchor_logits = scorer.run([_span(text, sents, ranges[i][0], ranges[i][1]) for i in anchors])
    return [anchor_logits[min(i // step, len(anchor_logits) - 1)] for i in range(len(sents))]


def loo_logits(text, sents, scorer):
    """Leave-one-out: the document without sentence i. Returns the logit of each reduced document."""
    texts = []
    for i in range(len(sents)):
        parts = [s.text for j, s in enumerate(sents) if j != i]
        texts.append(" ".join(parts))
    return scorer.run(texts)


# ---------------------------------------------------------------- main entry
@lru_cache(maxsize=1)
def model_version():
    """Model id + calibration date, e.g. 'ShantanuT01/vanguard-ai-text-detector+cal-2026-12-13'.
    A local model folder (LITMUS_MODEL_REPO=<folder>) shows as 'local:<folder name>'. Stored with each label."""
    repo = config.MODEL_REPO
    name = f"local:{os.path.basename(os.path.normpath(repo))}" if os.path.isdir(repo) else repo
    try:
        fitted = cal.doc_cal().get("fitted") or "unknown"
    except Exception:
        fitted = "unknown"
    comb = combiner.version()
    return f"{name}+cal-{fitted}" + (f"+{comb}" if comb else "")


def _label(p, hi=0.5):
    return "ai" if p >= hi else "human"


def detect(text, options=None, backend=None):
    """backend: an object with score_logits(texts) and count_tokens(texts); default = the Vanguard model."""
    options = options or {}
    validate(text)
    t0 = time.time()
    if backend is None:
        from . import model as backend
    clock = getattr(backend, "compute_seconds", None)
    c0 = clock() if clock else 0.0
    seg_text = text.replace("\r", " ")  # same length, so offsets stay valid for the original text
    paras = segment.paragraphs(seg_text)
    sents = segment.sentences(seg_text, paras)
    ntok = backend.count_tokens([s.text for s in sents])
    scorer = Scorer(backend.score_logits)

    d_logit, n_windows = doc_logit(seg_text, sents, ntok, scorer)
    p_doc = cal.calibrate_doc(d_logit)
    c_score = combiner.score(text, d_logit)  # None when the combiner is off
    if c_score is not None:
        p_doc = combiner.calibrate(c_score)

    want_sent = options.get("sentences", True)
    want_para = options.get("paragraphs", True)
    sm = cal.sent_model()
    method = dict(sm["method"]) if sm else dict(DEFAULT_METHOD)
    if options.get("context") is not None:
        method["k"] = int(options["context"])

    # sentence features
    p_logits = para_logits(seg_text, paras, sents, ntok, scorer)
    c_logits = ctx_logits(seg_text, sents, method["k"], method.get("clip_paragraph", True), scorer)
    sent_out, q = [], []
    para_of = {p.paragraph: i for i, p in enumerate(paras)}
    for i, s in enumerate(sents):
        pl = p_logits[para_of[s.paragraph]]
        feats = {"ctx": c_logits[i], "para": pl if pl is not None else d_logit, "doc": d_logit}
        qi = cal.linear(sm["sentence"], feats) if sm else cal.sigmoid(c_logits[i])
        q.append(qi)
    hl = sm["sentence"]["highlight"] if sm else 0.5

    # mixed probability from sentence statistics
    wc = [max(1, len(segment.words(s.text))) for s in sents]
    tw = sum(wc)
    share_ai = sum(w for w, x in zip(wc, q) if x >= 0.5) / tw
    mean_q = sum(w * x for w, x in zip(wc, q)) / tw
    mix_feats = mixed_features(q, wc, p_doc)
    m = cal.linear(sm["mixed"], mix_feats) if sm else 0.0

    probs = {"human": (1 - p_doc) * (1 - m), "mixed": m, "ai": p_doc * (1 - m)}
    cls = max(probs, key=probs.get)
    doc_conf = combiner.confidence(c_score, cls) if c_score is not None else cal.doc_confidence(d_logit, cls)
    conf = doc_conf if cls != "mixed" else (
        "high" if m >= 0.8 else "moderate" if m >= 0.6 else "uncertain")
    # a class that wins with a small share of the probability cannot have high confidence
    order = ["uncertain", "moderate", "high"]
    cap = "high" if probs[cls] >= 0.7 else "moderate" if probs[cls] >= 0.5 else "uncertain"
    conf = order[min(order.index(conf), order.index(cap))]
    key = f"result.{cls}.{conf}" if cls != "mixed" else "result.mixed"

    doc = {
        "raw_score": round(cal.sigmoid(d_logit), 6),
        "raw_logit": round(d_logit, 4),
        "ai_probability": round(p_doc, 4),
        "combined_score": round(c_score, 4) if c_score is not None else None,
        "detector": "vanguard+style" if c_score is not None else "vanguard",
        "class": cls,
        "class_probabilities": {k: round(v, 4) for k, v in probs.items()},
        "confidence": conf,
        "result_key": key,
        "result_message": MESSAGES.get(key, ""),
        "ai_share": round(share_ai, 4),
        "windows": n_windows,
    }
    # keep the three rounded class probabilities summing to exactly 1
    cp = doc["class_probabilities"]
    cp[cls] = round(1 - sum(v for k, v in cp.items() if k != cls), 4)

    out = {"document": doc}
    if want_sent:
        for i, s in enumerate(sents):
            out.setdefault("sentences", []).append({
                "text": s.text, "start": s.start, "end": s.end, "paragraph": s.paragraph,
                "ai_probability": round(q[i], 4), "label": _label(q[i]), "highlight": q[i] >= hl,
            })
    if want_para:
        out["paragraphs"] = []
        for pi, p in enumerate(paras):
            idx = [i for i, s in enumerate(sents) if s.paragraph == p.paragraph]
            w = sum(wc[i] for i in idx)
            pq = sum(wc[i] * q[i] for i in idx) / w if w else 0.0
            out["paragraphs"].append({
                "text": p.text, "start": p.start, "end": p.end, "sentences": [idx[0], idx[-1] + 1] if idx else [0, 0],
                "ai_probability": round(pq, 4), "label": _label(pq), "highlight": pq >= hl,
            })
    if options.get("stats", True):
        out["stats"] = stats.compute(text, paras, sents)
    elapsed = round(time.time() - t0, 3)
    log.info(
        "detect chars=%d sents=%d paras=%d model_calls=%d seconds=%.3f",
        len(text), len(sents), len(paras), len(scorer.cache), elapsed,
    )
    out["meta"] = {
        "model": config.MODEL_REPO, "model_version": model_version(),
        "sentence_method": method, "seconds": elapsed,
        # model time only (no wait for another scan): the hosted service is billed on this number
        "compute_seconds": round(clock() - c0, 3) if clock else None,
        "backend": config.BACKEND,
        "model_calls": len(scorer.cache), "tokens": sum(ntok), "mean_sentence_probability": round(mean_q, 4),
    }
    return out


def mixed_features(q, wc, p_doc):
    """Document-level statistics of the sentence probabilities, used by the mixed model."""
    tw = sum(wc)
    share_ai = sum(w for w, x in zip(wc, q) if x >= 0.5) / tw
    # longest run (in words) of AI sentences and of human sentences, as a share of the document
    best = {True: 0, False: 0}
    cur, cur_lab = 0, None
    for w, x in zip(wc, q):
        lab = x >= 0.5
        cur = cur + w if lab == cur_lab else w
        cur_lab = lab
        best[lab] = max(best[lab], cur)
    run_ai, run_h = best[True] / tw, best[False] / tw
    qs = sorted(q)
    lo = qs[len(qs) // 10] if qs else 0.0
    hi = qs[-1 - len(qs) // 10] if qs else 0.0
    return {
        "balance": min(share_ai, 1 - share_ai),
        "min_run": min(run_ai, run_h),
        "spread": cal.logit(hi) - cal.logit(lo),
        "p_doc_mid": 1 - abs(2 * p_doc - 1),
    }
