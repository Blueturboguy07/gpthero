"""Readability and writing statistics (textstat, MIT)."""
from __future__ import annotations

import re
import statistics

import textstat

import ws_text


def _grade_label(grade: float) -> str:
    if grade < 6:
        return "Elementary school"
    if grade < 9:
        return "Middle school"
    if grade < 13:
        return "High school"
    if grade < 17:
        return "College"
    return "Graduate"


def _ease_label(score: float) -> str:
    if score >= 80:
        return "Easy"
    if score >= 60:
        return "Plain English"
    if score >= 50:
        return "Fairly difficult"
    if score >= 30:
        return "Difficult"
    return "Very difficult"


def stats(text: str) -> dict:
    words = re.findall(r"[A-Za-z0-9'’-]+", text)
    n_words = len(words)
    spans = ws_text.sentence_spans(text)
    lens = [len(re.findall(r"[A-Za-z0-9'’-]+", text[s:e])) for s, e in spans]
    lens = [x for x in lens if x > 0]
    n_sent = len(lens) or (1 if n_words else 0)
    paragraphs = [p for p in re.split(r"\n\s*\n", text) if p.strip()]
    if not n_words:
        return {"words": 0, "characters": len(text), "sentences": 0, "paragraphs": 0, "empty": True}
    fre = textstat.flesch_reading_ease(text)
    fk = textstat.flesch_kincaid_grade(text)
    long_sent = [i for i, x in enumerate(lens) if x > 30]
    uniq = {w.lower() for w in words}
    out = {
        "words": n_words,
        "characters": len(text),
        "characters_no_spaces": len(re.sub(r"\s", "", text)),
        "sentences": n_sent,
        "paragraphs": len(paragraphs),
        "syllables": textstat.syllable_count(text),
        "avg_sentence_words": round(n_words / max(1, n_sent), 1),
        "sentence_length_sd": round(statistics.pstdev(lens), 1) if len(lens) > 1 else 0.0,
        "longest_sentence_words": max(lens) if lens else 0,
        "long_sentences": len(long_sent),
        "avg_word_length": round(sum(len(w) for w in words) / n_words, 2),
        "unique_words": len(uniq),
        "lexical_diversity": round(len(uniq) / n_words, 3),
        "difficult_words": textstat.difficult_words(text),
        "flesch_reading_ease": round(fre, 1),
        "flesch_reading_ease_label": _ease_label(fre),
        "flesch_kincaid_grade": round(fk, 1),
        "grade_label": _grade_label(fk),
        "gunning_fog": round(textstat.gunning_fog(text), 1),
        "smog_index": round(textstat.smog_index(text), 1),
        "coleman_liau_index": round(textstat.coleman_liau_index(text), 1),
        "automated_readability_index": round(textstat.automated_readability_index(text), 1),
        "dale_chall": round(textstat.dale_chall_readability_score(text), 1),
        "text_standard": textstat.text_standard(text, float_output=False),
        "reading_time_seconds": int(round(n_words / 238 * 60)),
        "speaking_time_seconds": int(round(n_words / 150 * 60)),
        "library": f"textstat {getattr(textstat, '__version__', '')}".strip(),
    }
    return out
