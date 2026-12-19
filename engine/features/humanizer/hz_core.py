"""Humanizer core: rewrite a text so that it reads like a person wrote it, with the GPTHero detector as the judge.

Method (detector-guided selection, the idea of the "Adversarial Paraphrasing" line of work, at the level of whole
rewrites because a hosted LLM gives no token scores):
  1. Split the text into parts of whole paragraphs (about 300 words each).
  2. For each part, ask the LLM for several rewrites, each with a different style instruction.
  3. Drop a rewrite that changed the length too much or lost numbers. Score the others with the detector
     (one model pass + the style combiner). Keep the rewrite with the lowest AI score.
  4. If the best rewrite still reads as AI, ask for a second rewrite of that rewrite (another style) and
     keep it when its score is lower.
The LLM is the one from llm_provider (local Ollama, or publik API when hosted). The detector runs in this process.
"""
from __future__ import annotations

import contextvars
import os
import re
import time
from concurrent.futures import ThreadPoolExecutor

from llm_provider import chat, served_model

from litmus_engine import combiner
from litmus_engine import model as backend
from litmus_engine.calibration import calibrate_doc

PART_WORDS = 600           # the detector reads about 750 words in one pass, so most texts are one part
MIN_PART_WORDS = 25          # a shorter part (a heading, one line) stays as it is
BASE = (
    "You rewrite a text so that it reads like a careful person wrote it by hand. "
    "Keep every fact, name, number and the full meaning. Keep about the same length and the same language. "
    "Keep the point of view (I, we, you, they) of the text. Do not add facts. Do not add a title, a note or "
    "quotation marks around the text. Reply with the rewritten text only."
)
STYLES = {
    "plain": "Use plain, direct words. Mix short sentences with longer ones. Do not make each paragraph the same shape.",
    "signs": (
        "Remove the marks of machine writing: no stock openers or closers (In conclusion, Overall, It is important to note), "
        "no 'not only X but also Y', no lists of exactly three things for rhythm, no em dashes, no summary sentence at the "
        "end of a paragraph, no tail clauses that start with an -ing word. Do not use these words: delve, tapestry, landscape, "
        "testament, crucial, pivotal, leverage, foster, underscore, showcase, seamless, robust, vibrant, multifaceted, navigate, "
        "realm, moreover, furthermore. Say the specific thing, not the general one. Let the sentence lengths be uneven."
    ),
    "voice": (
        "Write the way a person drafts fast and then edits once. Some sentences are short. Some run on a little, with a comma "
        "where a period could go. Use contractions (it's, don't, they're) where a person would. Prefer common short words over "
        "formal long ones, and repeat a plain word instead of hunting for a synonym. A sentence can start with And or But. "
        "Do not end with a neat conclusion."
    ),
}
ORDER = ["signs", "voice", "plain"]
_PRE = re.compile(r"^\s*(sure|certainly|of course|okay|ok|here(?:'s| is| are)|rewritten text)\b[^\n]{0,120}\n+", re.I)
_NUM = re.compile(r"\d[\d,.]*")


def clean(t: str) -> str:
    t = (t or "").replace("\r\n", "\n").strip()
    t = re.sub(r"^```[a-z]*\n|\n```\s*$", "", t)
    t = _PRE.sub("", t, count=1)
    t = re.sub(r"\*\*(.+?)\*\*", r"\1", t, flags=re.S)
    return t.strip().strip('"').strip()


def words(t: str) -> int:
    return len(t.split())


def keeps_content(src: str, out: str) -> bool:
    """Cheap guard: the rewrite has a similar length and still holds most of the numbers of the source."""
    a, b = words(src), words(out)
    if b < 0.6 * a or b > 1.5 * a:
        return False
    nums = set(_NUM.findall(src))
    return not nums or sum(1 for n in nums if n in out) >= 0.8 * len(nums)


def quick_score(text: str) -> dict:
    """One model pass (the first 1024 tokens) + the combiner. `p`: P(AI). `score`: higher = more likely AI.
    `key` is what the search compares: the combiner score plus a share of the raw Vanguard logit. The tree score is
    flat for a text that is strongly AI, so without the logit a single better sentence would show no gain."""
    logit = float(backend.score_logits([text])[0])
    c = combiner.score(text, logit)
    if c is None:
        return {"score": logit, "p": calibrate_doc(logit), "logit": logit, "key": logit}
    return {"score": c, "p": combiner.calibrate(c), "logit": logit, "key": c + LOGIT_WEIGHT * logit}


def better(a: dict, b: dict) -> bool:
    """True when score a reads more human than score b."""
    return a["key"] < b["key"]


def rewrite(text: str, style: str, temperature: float = 0.9) -> str:
    r = chat([{"role": "system", "content": BASE + " " + STYLES[style]}, {"role": "user", "content": text}],
             options={"temperature": temperature, "num_predict": max(256, int(words(text) * 2.2))}, timeout=90)
    return clean(r.content)


def parts_of(text: str) -> list[str]:
    """Whole paragraphs, grouped to about PART_WORDS words."""
    paras = [p for p in re.split(r"\n\s*\n", text.strip()) if p.strip()]
    out, cur, n = [], [], 0
    for p in paras:
        w = words(p)
        if cur and n + w > PART_WORDS:
            out.append("\n\n".join(cur)); cur, n = [], 0
        cur.append(p); n += w
    if cur:
        out.append("\n\n".join(cur))
    return out


def _parallel(fns):
    """Run LLM calls side by side. Each thread gets a copy of the context: the publik key of the request lives there."""
    with ThreadPoolExecutor(max_workers=max(1, len(fns))) as ex:
        futs = [ex.submit(contextvars.copy_context().run, f) for f in fns]
        out = []
        for f in futs:
            try:
                out.append(f.result())
            except Exception as e:  # one failed rewrite must not stop the others
                out.append(e)
        return out


def humanize_part(part: str, styles=ORDER, second_pass: bool = True, target_p: float = 0.5) -> dict:
    base = quick_score(part)
    tries = [{"style": "original", "p": round(base["p"], 4)}]
    cands = _parallel([lambda s=s: rewrite(part, s) for s in styles])
    errors = [c for c in cands if isinstance(c, Exception)]
    if len(errors) == len(cands):
        raise errors[0]
    best_text, best = part, base
    for s, c in zip(styles, cands):
        if isinstance(c, Exception) or not c or not keeps_content(part, c):
            tries.append({"style": s, "p": None})
            continue
        sc = quick_score(c)
        tries.append({"style": s, "p": round(sc["p"], 4)})
        if better(sc, best):
            best_text, best = c, sc
    if second_pass and best_text is not part and best["p"] >= target_p:
        first = next(t["style"] for t in tries if t["p"] == round(best["p"], 4))
        nxt = "voice" if first != "voice" else "plain"
        try:
            c = rewrite(best_text, nxt, temperature=1.0)
            if c and keeps_content(part, c):
                sc = quick_score(c)
                tries.append({"style": f"{first}+{nxt}", "p": round(sc["p"], 4)})
                if better(sc, best):
                    best_text, best = c, sc
        except Exception:
            pass
    return {"text": best_text, "before": base, "after": best, "tries": tries}


def humanize_styles(text: str, styles=ORDER, second_pass: bool = True) -> dict:
    t0 = time.time()
    out, tries, changed = [], [], 0
    for part in parts_of(text):
        if words(part) < MIN_PART_WORDS:
            out.append(part)
            continue
        r = humanize_part(part, styles, second_pass)
        out.append(r["text"]); tries.append(r["tries"]); changed += r["text"] != part
    new = "\n\n".join(out)
    before, after = quick_score(text), quick_score(new)
    return {"text": new, "changed": changed > 0, "parts": len(out),
            "before": {"ai_probability": round(before["p"], 4)}, "after": {"ai_probability": round(after["p"], 4)},
            "tries": tries, "model": served_model(None), "seconds": round(time.time() - t0, 2)}


# ---------------------------------------------------------------- sentence search (the strong step)
SWEEPS = 6            # most passes over the sentences of one part
LOGIT_WEIGHT = 0.3    # share of the raw Vanguard logit in the search objective
TIME_BUDGET_S = float(os.environ.get("LITMUS_HUMANIZER_SECONDS", "150"))  # the search of one request stops after this time
ALTS = 4              # rewrites of one sentence in one sweep
BATCH = 8             # sentences in one LLM call (publik allows 60 calls a minute for one key)
TARGET_P = 0.2        # stop when the AI probability of the part is under this value
ALT_SCHEMA = {"type": "object", "properties": {"items": {"type": "array", "items": {"type": "object", "properties": {
    "n": {"type": "integer"}, "rewrites": {"type": "array", "items": {"type": "string"}}}, "required": ["n", "rewrites"]}}},
    "required": ["items"]}
ALT_SYSTEM = (
    "You get a text and a numbered list of sentences from it. For EACH numbered sentence write {n} different rewrites. "
    "Keep its facts, names, numbers and meaning. Each rewrite must fit in the same place in the text. "
    "Make the rewrites of one sentence differ in structure: one short and blunt, one loose and spoken (a contraction is fine), "
    "one that changes the order of the ideas. Use common words. No em dashes. Do not merge or drop sentences. "
    'Reply with JSON only: {{"items": [{{"n": 1, "rewrites": ["...", "..."]}}, ...]}}'
)
_SENT = re.compile(r"(?<=[.!?])[\"')\]]?\s+(?=[A-Z\"'(\[])")


def split_sentences(text: str) -> list[str]:
    """Sentences with their trailing space or line break kept, so "".join(parts) == text."""
    out, last = [], 0
    for m in _SENT.finditer(text):
        out.append(text[last:m.end()]); last = m.end()
    out.append(text[last:])
    return [x for x in out if x]


def alternatives(text: str, sents: list[str], n: int = ALTS) -> list[list[str]]:
    """Rewrites for each sentence of `sents` in one LLM call. A sentence with no usable rewrite gets []."""
    listing = "\n".join(f"{k + 1}. {s.strip()}" for k, s in enumerate(sents))
    r = chat([{"role": "system", "content": ALT_SYSTEM.format(n=n)},
              {"role": "user", "content": f"TEXT:\n{text[:2400]}\n\nSENTENCES:\n{listing}"}],
             json_schema=ALT_SCHEMA, options={"temperature": 1.0, "num_predict": 200 + 5 * n * sum(words(s) for s in sents)}, timeout=90)
    out: list[list[str]] = [[] for _ in sents]
    for it in (r.data or {}).get("items", []):
        k = it.get("n") if isinstance(it, dict) else None
        if isinstance(k, int) and 1 <= k <= len(sents):
            src = sents[k - 1]
            alts = [clean(a) for a in it.get("rewrites", []) if isinstance(a, str)]
            out[k - 1] = [a for a in alts if a and a != src.strip() and 0.4 * words(src) <= words(a) <= 2.2 * words(src)][:n]
    return out


def sentence_search(text: str, sweeps: int = SWEEPS, target_p: float = TARGET_P, deadline: float | None = None) -> dict:
    """Greedy search: for each sentence, try its rewrites in place and keep the one that lowers the AI score most.
    A sweep with no gain gets one whole-text rewrite as a push; the search stops when that does not help either."""
    late = lambda: deadline is not None and time.time() > deadline
    sents = split_sentences(text)
    cur = quick_score(text)
    start, passes, swaps, calls, done = cur, 1, 0, 0, 0
    for _ in range(sweeps):
        if cur["p"] < target_p or late():
            break
        done += 1
        idx = [i for i, s in enumerate(sents) if words(s) >= 5]
        groups = [idx[k:k + BATCH] for k in range(0, len(idx), BATCH)]
        now = "".join(sents)
        got = _parallel([lambda g=g: alternatives(now, [sents[i] for i in g]) for g in groups])
        calls += len(groups)
        moved = 0
        for g, res in zip(groups, got):
            if isinstance(res, Exception):
                continue
            for i, alts in zip(g, res):
                if cur["p"] < target_p or late():
                    break
                tail = re.search(r"\s*$", sents[i]).group(0)
                best_s, best = None, cur
                for cand in alts:
                    sc = quick_score("".join(sents[:i]) + cand + tail + "".join(sents[i + 1:])); passes += 1
                    if better(sc, best):
                        best_s, best = cand + tail, sc
                if best_s is not None:
                    sents[i], cur, swaps, moved = best_s, best, swaps + 1, moved + 1
        if not moved and not late():
            try:
                push = rewrite("".join(sents), "voice", temperature=1.0); calls += 1
            except Exception:
                break
            sc = quick_score(push) if push and keeps_content(text, push) else None
            passes += 1 if sc else 0
            if sc is None or not better(sc, cur):
                break
            sents, cur = split_sentences(push), sc
    return {"text": "".join(sents), "before": start, "after": cur, "passes": passes, "swaps": swaps, "calls": calls, "sweeps": done}


def humanize(text: str) -> dict:
    """Full method for one request: best of the style rewrites, then the sentence search, part by part."""
    t0 = time.time()
    out, changed, passes, calls, stage1 = [], 0, 0, 0, []
    todo = [p for p in parts_of(text) if words(p) >= MIN_PART_WORDS]
    for part in parts_of(text):
        if words(part) < MIN_PART_WORDS:
            out.append(part)
            continue
        first = humanize_part(part, second_pass=False)
        calls += len(ORDER)
        stage1.append(round(first["after"]["p"], 4))
        best_text, best = first["text"], first["after"]
        if best["p"] >= TARGET_P:
            s = sentence_search(best_text, deadline=t0 + TIME_BUDGET_S * (len(out) + 1) / max(1, len(todo)))
            passes += s["passes"]; calls += s["calls"]
            if better(s["after"], best) and keeps_content(part, s["text"]):
                best_text, best = s["text"], s["after"]
        out.append(best_text); changed += best_text != part
    new = "\n\n".join(out)
    before, after = quick_score(text), quick_score(new)
    return {"text": new, "changed": changed > 0, "parts": len(out),
            "before": {"ai_probability": round(before["p"], 4)}, "after": {"ai_probability": round(after["p"], 4)},
            "after_style_rewrites": stage1, "detector_passes": passes, "llm_calls": calls, "model": served_model(None), "seconds": round(time.time() - t0, 2)}
