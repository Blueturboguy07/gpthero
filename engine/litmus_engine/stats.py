"""Cheap writing statistics (no model calls)."""
import json
import math
import re
import statistics
from functools import lru_cache

from . import config, segment

_VOWELS = re.compile(r"[aeiouy]+")


def syllables(word):
    w = word.lower()
    if len(w) <= 3:
        return 1
    w = re.sub(r"(?:es|ed|e)$", "", w) or w
    return max(1, len(_VOWELS.findall(w)))


@lru_cache(maxsize=1)
def ai_vocab():
    try:
        return json.loads(config.AI_VOCAB_FILE.read_text())
    except FileNotFoundError:
        return {"words": {}}


def ai_vocab_hits(text, limit=50):
    """Words that the benchmark AI texts use much more often than the human texts, with their offsets."""
    vocab = ai_vocab().get("words", {})
    if not vocab:
        return []
    hits = {}
    for m in re.finditer(r"[A-Za-z][A-Za-z\-]+", text):
        w = m.group(0).lower()
        if w in vocab:
            h = hits.setdefault(w, {"word": w, "count": 0, "ratio": vocab[w], "offsets": []})
            h["count"] += 1
            if len(h["offsets"]) < 20:
                h["offsets"].append([m.start(), m.end()])
    return sorted(hits.values(), key=lambda h: (-h["count"], -h["ratio"]))[:limit]


def compute(text, paras=None, sents=None):
    paras = paras if paras is not None else segment.paragraphs(text)
    sents = sents if sents is not None else segment.sentences(text, paras)
    words = segment.words(text)
    n_words = len(words)
    sent_lens = [len(segment.words(s.text)) for s in sents] or [0]
    n_sents = len(sents)
    syl = sum(syllables(w) for w in words)
    mean_len = statistics.fmean(sent_lens) if sent_lens else 0.0
    sd_len = statistics.pstdev(sent_lens) if len(sent_lens) > 1 else 0.0
    lower = [w.lower() for w in words]
    ttr = len(set(lower)) / n_words if n_words else 0.0
    # moving-average type-token ratio over 50-word windows (less dependent on length than plain TTR)
    win = 50
    if n_words > win:
        mattr = statistics.fmean(len(set(lower[i:i + win])) / win for i in range(0, n_words - win + 1, 5))
    else:
        mattr = ttr
    fre = fkg = None
    if n_words and n_sents:
        fre = 206.835 - 1.015 * (n_words / n_sents) - 84.6 * (syl / n_words)
        fkg = 0.39 * (n_words / n_sents) + 11.8 * (syl / n_words) - 15.59
    vocab_hits = ai_vocab_hits(text)
    return {
        "words": n_words,
        "characters": len(text),
        "characters_no_spaces": len(re.sub(r"\s", "", text)),
        "sentences": n_sents,
        "paragraphs": len(paras),
        "avg_words_per_sentence": round(mean_len, 2),
        "sentence_length_sd": round(sd_len, 2),
        "burstiness": round(sd_len / mean_len, 3) if mean_len else 0.0,
        "longest_sentence_words": max(sent_lens),
        "shortest_sentence_words": min(sent_lens),
        "avg_word_length": round(sum(len(w) for w in words) / n_words, 2) if n_words else 0.0,
        "type_token_ratio": round(ttr, 3),
        "mattr_50": round(mattr, 3),
        "flesch_reading_ease": round(fre, 1) if fre is not None else None,
        "flesch_kincaid_grade": round(fkg, 1) if fkg is not None else None,
        "reading_time_seconds": int(math.ceil(n_words / 238 * 60)),
        "speaking_time_seconds": int(math.ceil(n_words / 150 * 60)),
        "ai_vocab": {"hits": vocab_hits, "total": sum(h["count"] for h in vocab_hits),
                     "per_1000_words": round(1000 * sum(h["count"] for h in vocab_hits) / n_words, 2) if n_words else 0.0},
    }
