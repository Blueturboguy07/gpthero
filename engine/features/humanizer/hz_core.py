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
from concurrent.futures import ThreadPoolExecutor, wait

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


def split_parts(text: str, size: int = PART_WORDS) -> list[tuple[str, str]]:
    """Parts for the live steps: (body, separator) pairs with "".join(b + s) == text.strip(). Short paragraphs are
    grouped to about PART_WORDS words like parts_of; a paragraph longer than PART_WORDS is cut at sentence ends into
    near-equal pieces, so a text with no blank lines is not one huge part (the detector reads only 1024 tokens)."""
    bits = re.split(r"(\n\s*\n)", text.strip())
    units: list[tuple[str, str]] = []
    for k in range(0, len(bits), 2):
        para, sep = bits[k], bits[k + 1] if k + 1 < len(bits) else ""
        w = words(para)
        if w <= size:
            units.append((para, sep)); continue
        sents = split_sentences(para)
        target = w / -(-w // size)
        chunks, cur, n = [], [], 0
        for x in sents:
            cur.append(x); n += words(x)
            if n >= target:
                chunks.append("".join(cur)); cur, n = [], 0
        if cur:
            if chunks and n < MIN_PART_WORDS:
                chunks[-1] += "".join(cur)
            else:
                chunks.append("".join(cur))
        for j, raw in enumerate(chunks):
            body = raw.rstrip()
            units.append((body, raw[len(body):] + (sep if j == len(chunks) - 1 else "")))
    parts: list[tuple[str, str]] = []
    cur_b, cur_s, n = "", "", 0
    for body, sep in units:
        w = words(body)
        if cur_b and n + w > size:
            parts.append((cur_b, cur_s)); cur_b, cur_s, n = "", "", 0
        cur_b = cur_b + cur_s + body if cur_b else body
        cur_s = sep; n += w
    if cur_b:
        parts.append((cur_b, cur_s))
    return parts


def join_parts(parts: list[tuple[str, str]], bodies: list[str]) -> str:
    return "".join(b + sep for b, (_, sep) in zip(bodies, parts))


def _parallel(fns, timeout: float | None = None):
    """Run LLM calls side by side. Each thread gets a copy of the context: the publik key of the request lives there.
    With a timeout, a call that is not done in time counts as failed (TimeoutError) and the others are kept."""
    ex = ThreadPoolExecutor(max_workers=max(1, len(fns)))
    futs = [ex.submit(contextvars.copy_context().run, f) for f in fns]
    done, _ = wait(futs, timeout=None if timeout is None else max(0.0, timeout))
    out = []
    for f in futs:
        if f not in done:
            out.append(TimeoutError("the LLM call did not finish in time")); continue
        try:
            out.append(f.result())
        except Exception as e:  # one failed rewrite must not stop the others
            out.append(e)
    ex.shutdown(wait=timeout is None, cancel_futures=True)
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


SCORE_CHUNK = 2       # texts in one fan-out request
SCORE_WORKERS = 16    # fan-out requests at the same time


def _score_remote(url: str, texts: list[str]) -> list[dict]:
    import json as _json
    import urllib.request
    from litmus_engine import config as _config
    req = urllib.request.Request(url.rstrip("/") + "/v1/humanizer/score", data=_json.dumps({"texts": texts}).encode(),
                                 method="POST", headers={"content-type": "application/json",
                                                         "authorization": "Bearer " + (_config.ENGINE_SECRET or "")})
    with urllib.request.urlopen(req, timeout=60) as r:
        return _json.loads(r.read().decode())["scores"]


def score_many(texts: list[str]) -> list[dict]:
    """Quick scores of many texts. With LITMUS_SCORE_URL set (the hosted engine), the texts go out as parallel requests
    to POST /v1/humanizer/score, so several engine copies score at the same time; a failed request is scored here."""
    # Off unless LITMUS_HZ_FANOUT=1: on Vercel fluid compute the fan-out requests often land on the SAME instance,
    # and dozens of model runs on 2 vCPU made one score take 2 minutes (2026-12-19).
    url = os.environ.get("LITMUS_SCORE_URL", "").strip() if os.environ.get("LITMUS_HZ_FANOUT") == "1" else ""
    if not url or len(texts) <= 1:
        return [quick_score(t) for t in texts]
    chunks = [texts[k:k + SCORE_CHUNK] for k in range(0, len(texts), SCORE_CHUNK)]

    def one(chunk):
        try:
            return _score_remote(url, chunk)
        except Exception:
            return [quick_score(t) for t in chunk]

    with ThreadPoolExecutor(max_workers=min(SCORE_WORKERS, len(chunks))) as ex:
        return [x for part in ex.map(one, chunks) for x in part]


PRESCREEN_KEEP = int(os.environ.get("LITMUS_HZ_PRESCREEN", "1"))  # rewrites of one sentence that get a full check (0 = all)


def prescreen(sents: list[str], cands: list[tuple[int, str]]) -> list[tuple[int, str]]:
    """Cheap first cut: score each rewritten sentence ALONE (a short model pass) and keep, for each sentence, the
    PRESCREEN_KEEP rewrites that read least like AI. Only those get the full-document check."""
    if PRESCREEN_KEEP <= 0 or not cands:
        return cands
    logits = [float(x) for x in backend.score_logits([c.strip() for _, c in cands])]
    best: dict[int, list[tuple[float, str]]] = {}
    for (i, c), lg in zip(cands, logits):
        best.setdefault(i, []).append((lg, c))
    return [(i, c) for i, xs in best.items() for _, c in sorted(xs, key=lambda x: x[0])[:PRESCREEN_KEEP]]


SWEEP_SENTENCES = int(os.environ.get("LITMUS_HZ_SWEEP_SENTENCES", "16"))  # sentences one sweep rewrites, whole text
SWEEP_PART_WORDS = int(os.environ.get("LITMUS_HZ_SWEEP_PART_WORDS", "300"))  # a sweep scores windows of about this size
STEP_SECONDS = float(os.environ.get("LITMUS_HZ_STEP_SECONDS", "150"))  # one sweep request answers within about this


def pick_sentences(sents: list[str], idx: list[int], cap: int) -> list[int]:
    """On a long text, keep the `cap` sentences that read most like AI alone (a short model pass), in text order.
    The next sweep picks again, so the sentences left out now get their turn once the worst ones are fixed."""
    if cap <= 0 or len(idx) <= cap:
        return idx
    logits = [float(x) for x in backend.score_logits([sents[i].strip() for i in idx])]
    top = sorted(range(len(idx)), key=lambda k: -logits[k])[:cap]
    return sorted(idx[k] for k in top)


def sweep_once(text: str, cur: dict | None = None, deadline: float | None = None, cap: int = SWEEP_SENTENCES) -> dict:
    """One parallel sweep: the LLM writes rewrites of the most AI-like sentences (calls side by side), the detector
    checks every single-sentence swap at once (score_many), then the engine keeps the best mix of the swaps that helped.
    With no helpful swap, one whole-text rewrite is tried as a push. With a deadline, slow LLM calls are dropped."""
    t_start = time.time()
    sents = split_sentences(text)
    cur = cur or quick_score(text)
    t_cur = time.time()
    nothing = {"text": text, "changed": False, "swaps": 0, "pushed": False, "after": cur, "passes": 0, "calls": 0}
    if deadline is not None and time.time() > deadline - 30:
        return nothing
    idx = pick_sentences(sents, [i for i, s in enumerate(sents) if words(s) >= 5], cap)
    groups = [idx[k:k + BATCH] for k in range(0, len(idx), BATCH)]
    wait_s = None if deadline is None else deadline - time.time()
    t_pick = time.time()
    got = _parallel([lambda g=g: alternatives(text, [sents[i] for i in g]) for g in groups], timeout=wait_s)
    t_llm = time.time()
    calls, cands = len(groups), []
    for g, res in zip(groups, got):
        if isinstance(res, Exception):
            continue
        for i, alts in zip(g, res):
            tail = re.search(r"\s*$", sents[i]).group(0)
            for alt in alts:
                cands.append((i, alt + tail))
    swap = lambda reps: "".join(reps.get(k, s) for k, s in enumerate(sents))
    if deadline is not None and time.time() > deadline - 10:
        cands = []
    cands = prescreen(sents, cands)
    t_pre = time.time()
    texts_c, scores = [swap({i: c}) for i, c in cands], []
    for k in range(0, len(texts_c), 4):  # in batches, so a slow detector stops at the deadline with what it has
        if deadline is not None and time.time() > deadline:
            break
        scores += score_many(texts_c[k:k + 4])
    cands = cands[:len(scores)]
    print(f"hz sweep words={words(text)} sents={len(sents)} picked={len(idx)} llm_ok={sum(not isinstance(g, Exception) for g in got)}/{len(got)} "
          f"cands={len(cands)} cur={t_cur - t_start:.1f}s pick={t_pick - t_cur:.1f}s llm={t_llm - t_pick:.1f}s "
          f"prescreen={t_pre - t_llm:.1f}s score={time.time() - t_pre:.1f}s", flush=True)
    passes = len(cands)
    best_by: dict[int, tuple[str, dict]] = {}
    for (i, c), sc in zip(cands, scores):
        if better(sc, cur) and (i not in best_by or better(sc, best_by[i][1])):
            best_by[i] = (c, sc)
    if not best_by:
        if deadline is not None and deadline - time.time() < 45:
            return {"text": text, "changed": False, "swaps": 0, "pushed": False, "after": cur, "passes": passes, "calls": calls}
        try:
            push = rewrite(text, "voice", temperature=1.0); calls += 1
        except Exception:
            push = ""
        if push and keeps_content(text, push):
            sc = quick_score(push); passes += 1
            if better(sc, cur):
                return {"text": push, "changed": True, "swaps": 0, "pushed": True, "after": sc, "passes": passes, "calls": calls}
        return {"text": text, "changed": False, "swaps": 0, "pushed": False, "after": cur, "passes": passes, "calls": calls}
    order = sorted(best_by, key=lambda i: best_by[i][1]["key"])          # most helpful swap first
    top = order[0]
    mixes = {"single": {top: best_by[top][0]}}
    if len(order) > 1:
        mixes["all"] = {i: best_by[i][0] for i in order}
    if len(order) > 3:
        mixes["half"] = {i: best_by[i][0] for i in order[: (len(order) + 1) // 2]}
    names = [n for n in mixes if n != "single"]
    texts = {"single": swap(mixes["single"])}
    results = {"single": best_by[top][1]}
    for n, sc in zip(names, score_many([swap(mixes[n]) for n in names])):
        texts[n], results[n] = swap(mixes[n]), sc
    passes += len(names)
    pick = min(results, key=lambda n: results[n]["key"])
    return {"text": texts[pick], "changed": True, "swaps": len(mixes[pick]), "pushed": False, "after": results[pick],
            "passes": passes, "calls": calls}


def sentence_search(text: str, sweeps: int = SWEEPS, target_p: float = TARGET_P, deadline: float | None = None) -> dict:
    """Parallel sweeps (sweep_once) until the AI probability is under target_p, a sweep finds no gain, or the deadline."""
    cur = quick_score(text)
    start, passes, swaps, calls, done, now = cur, 1, 0, 0, 0, text
    for _ in range(sweeps):
        if cur["p"] < target_p or (deadline is not None and time.time() > deadline):
            break
        done += 1
        r = sweep_once(now, cur)
        passes += r["passes"]; calls += r["calls"]; swaps += r["swaps"]
        if not r["changed"]:
            break
        now, cur = r["text"], r["after"]
    return {"text": now, "before": start, "after": cur, "passes": passes, "swaps": swaps, "calls": calls, "sweeps": done}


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


# ---------------------------------------------------------------- review loop (humanize -> Claude edit -> scan)
EDITOR_MODEL = os.environ.get("LITMUS_HUMANIZER_EDITOR", "anthropic/claude-sonnet-4-6")
MAX_ROUNDS = 5
ROUND_SECONDS = float(os.environ.get("LITMUS_HUMANIZER_ROUND_SECONDS", "100"))  # search time in one round
EDITOR_SYSTEM = (
    "You are a careful copy editor. You get an ORIGINAL text and a REWRITE of it. The rewrite was made on purpose to "
    "sound less machine-written, so its plain, uneven, slightly informal style is wanted. Your job is small repairs only:\n"
    "1. Fix every place where the rewrite lost, added or changed a fact, name, number, claim or the meaning of the original.\n"
    "2. Fix a sentence that is broken, confusing or does not connect to the sentences around it, so the text flows in the "
    "same order of ideas as the original.\n"
    "Change as few words as you can. Leave every other sentence exactly as it is, word for word. Do not polish, do not make "
    "the style more formal or more even, do not add transitions, em dashes, summaries or new sentences.\n"
    "Reply in exactly this form and nothing else:\n<text>\nthe repaired rewrite\n</text>\n<lost>\nnone, or one line for each "
    "fact or meaning of the original that is still missing or changed\n</lost>"
)
_TAG = lambda tag: re.compile(rf"<{tag}>\s*(.*?)\s*</{tag}>", re.S)


REVIEW_PART_WORDS = 1200


def _claude_edit_part(original: str, current: str) -> dict:
    r = chat([{"role": "system", "content": EDITOR_SYSTEM},
              {"role": "user", "content": f"ORIGINAL:\n{original}\n\nREWRITE:\n{current}"}],
             model=EDITOR_MODEL, options={"temperature": 0.2, "num_predict": 300 + int(words(current) * 2.5)}, timeout=120)
    m, l = _TAG("text").search(r.content or ""), _TAG("lost").search(r.content or "")
    text = clean(m.group(1)) if m else ""
    if not text or not (0.6 * words(current) <= words(text) <= 1.5 * words(current)):
        return {"text": current, "ok": False, "lost": [], "model": r.model}
    lost = [x.strip("-• ").strip() for x in (l.group(1) if l else "").splitlines()]
    lost = [x for x in lost if x and x.lower().rstrip(".") != "none"]
    return {"text": text, "ok": True, "lost": lost, "model": r.model}


def _align_original_chunks(original: str, n: int) -> list[str]:
    """Split `original` into exactly `n` proportional slices aligned roughly with `n` rewrite parts."""
    if n <= 1:
        return [original]
    sents = split_sentences(original)
    if len(sents) < n:
        return [original] * n
    total = max(1, sum(words(s) for s in sents))
    target = total / n
    chunks: list[str] = []
    cur: list[str] = []
    cur_w = 0
    for i, s in enumerate(sents):
        cur.append(s)
        cur_w += words(s)
        remaining_sents = len(sents) - (i + 1)
        remaining_slots = n - len(chunks) - 1
        if remaining_slots > 0 and (cur_w >= target or remaining_sents == remaining_slots):
            chunks.append("".join(cur).strip())
            cur, cur_w = [], 0
    if cur:
        chunks.append("".join(cur).strip())
    while len(chunks) < n:
        chunks.append("")
    return chunks[:n]


def claude_edit(original: str, current: str) -> dict:
    """The review step: compares the rewrite with the original and makes small repairs for meaning and flow.
    Long texts are reviewed in chunks of REVIEW_PART_WORDS words so output stays within LLM token limits."""
    if words(current) <= REVIEW_PART_WORDS:
        return _claude_edit_part(original, current)
    cur_parts = split_parts(current, size=REVIEW_PART_WORDS)
    orig_slices = _align_original_chunks(original, len(cur_parts))
    todo = [k for k, (b, _) in enumerate(cur_parts) if words(b) >= MIN_PART_WORDS]
    res = _parallel([lambda k=k: _claude_edit_part(orig_slices[k] or cur_parts[k][0], cur_parts[k][0]) for k in todo], timeout=240)
    out = [b for b, _ in cur_parts]
    lost: list[str] = []
    any_ok = False
    model_name = EDITOR_MODEL
    errors = [r for r in res if isinstance(r, Exception)]
    if res and len(errors) == len(res) and not all(isinstance(e, TimeoutError) for e in errors):
        raise errors[0]
    for k, r in zip(todo, res):
        if isinstance(r, Exception):
            continue
        out[k] = r["text"]
        any_ok = any_ok or bool(r.get("ok"))
        lost.extend(r.get("lost") or [])
        if r.get("model"):
            model_name = r["model"]
    return {"text": join_parts(cur_parts, out), "ok": any_ok, "lost": lost, "model": model_name}


def full_scan(text: str) -> dict:
    from litmus_engine.detect import detect
    d = detect(text, {"stats": False, "paragraphs": False})["document"]
    return {"class": d["class"], "confidence": d.get("confidence"), "ai_probability": d["ai_probability"]}


def review_round(original: str, current: str, round_no: int = 1) -> dict:
    """One round: humanize `current` (round 1: style rewrites + search; later: search only), Claude repairs it against
    `original`, then a full scan. The caller repeats rounds until the class is human."""
    t0 = time.time()
    if round_no <= 1:
        global TIME_BUDGET_S
        keep, TIME_BUDGET_S = TIME_BUDGET_S, ROUND_SECONDS
        try:
            h = humanize(current)
        finally:
            TIME_BUDGET_S = keep
        humanized, calls = h["text"], h["llm_calls"]
    else:
        s = sentence_search(current, deadline=t0 + ROUND_SECONDS)
        humanized, calls = s["text"], s["calls"]
    after_humanize = quick_score(humanized)
    e = claude_edit(original, humanized)
    scan = full_scan(e["text"])
    return {"text": e["text"], "round": round_no, "done": scan["class"] == "human", "scan": scan,
            "after_humanize": {"ai_probability": round(after_humanize["p"], 4)},
            "editor": {"model": e["model"], "applied": e["ok"], "lost": e["lost"]},
            "llm_calls": calls + 1, "seconds": round(time.time() - t0, 2)}


def review_loop(text: str, max_rounds: int = MAX_ROUNDS) -> dict:
    """The full loop in one process (tests and scripts; the web app calls review_round once per request)."""
    cur, rounds, best = text, [], None
    for k in range(1, max_rounds + 1):
        r = review_round(text, cur, k)
        rounds.append({x: r[x] for x in ("round", "scan", "after_humanize", "editor", "llm_calls", "seconds")})
        cur = r["text"]
        if best is None or r["scan"]["ai_probability"] < best["scan"]["ai_probability"]:
            best = r
        if r["done"]:
            break
    return {"text": best["text"], "scan": best["scan"], "rounds": rounds}


# ---------------------------------------------------------------- one step per request (the live UI drives the schedule)
STEPS = ("styles", "sweep", "review", "scan")


def _by_parts(text: str, fn, timeout: float | None = None, size: int = PART_WORDS) -> list:
    """Run fn(part, number of parts) on each part of at least MIN_PART_WORDS words, side by side; short parts stay."""
    parts = split_parts(text, size)
    todo = [k for k, (b, _) in enumerate(parts) if words(b) >= MIN_PART_WORDS]
    res = _parallel([lambda k=k: fn(parts[k][0], len(todo)) for k in todo], timeout=timeout)
    out = [b for b, _ in parts]
    errors = [r for r in res if isinstance(r, Exception)]
    if res and len(errors) == len(res) and not all(isinstance(e, TimeoutError) for e in errors):
        raise errors[0]  # a part out of time stays as it is (no change); any other failure of every part is an error
    return out, todo, res, parts


def run_step(original: str, text: str, step: str, round_no: int = 1) -> dict:
    t0 = time.time()
    base = {"step": step, "round": round_no}
    if step == "styles":
        out, todo, res, parts = _by_parts(text, lambda p, n: humanize_part(p, second_pass=False))
        for k, r in zip(todo, res):
            if not isinstance(r, Exception):
                out[k] = r["text"]
        new = join_parts(parts, out)
        changed = new.strip() != text.strip()
        return {**base, "text": new if changed else text, "changed": changed,
                "ai_probability": round(quick_score(new)["p"], 4), "seconds": round(time.time() - t0, 2)}
    if step == "sweep":
        deadline = t0 + STEP_SECONDS
        out, todo, res, parts = _by_parts(
            text, lambda p, n: sweep_once(p, deadline=deadline - 40, cap=max(4, SWEEP_SENTENCES // max(1, n))),
            timeout=STEP_SECONDS, size=SWEEP_PART_WORDS)
        swaps = 0
        for k, r in zip(todo, res):
            if not isinstance(r, Exception) and r["changed"]:
                out[k] = r["text"]; swaps += max(1, r["swaps"])
        new = join_parts(parts, out)
        changed = swaps > 0
        return {**base, "text": new if changed else text, "changed": changed, "swaps": swaps,
                "ai_probability": round(quick_score(new if changed else text)["p"], 4), "seconds": round(time.time() - t0, 2)}
    if step == "review":
        e = claude_edit(original, text)
        return {**base, "text": e["text"], "changed": e["text"] != text, "lost": e["lost"], "seconds": round(time.time() - t0, 2)}
    if step == "scan":
        return {**base, "text": text, **full_scan(text), "seconds": round(time.time() - t0, 2)}
    raise ValueError(f"unknown step {step}")
