"""Build assets/vocab.json: words and phrases that AI models use much more often than people.

Run once (it is not part of the server):

    python engine/features/writing-studio/scripts/build_vocab.py \
        --bench ~/ai-detector-eval/data \
        [--external DIR]  # folder with the downloaded open lists (optional)

Method
------
1. Read every AI text (data/ai/*.jsonl, 20 models) and every human text (data/human.jsonl).
   Both sets cover the same 14 domains, so topic words cancel out.
2. Split each text into clauses (at . ! ? ; : and line breaks), lowercase it and take all
   1-, 2- and 3-grams of words. Count each n-gram once per document (document frequency).
3. ratio = (ai_df + 1) / n_ai  /  ((human_df + 1) / n_human)  -> "x times more likely in AI text".
4. Keep an n-gram when ai_df >= MIN_DF, ratio >= MIN_RATIO, it is spread over >= 4 domains,
   >= 5 models and >= 10 prompts (so one prompt topic or one model cannot put it on the list), it is
   not a proper noun (mostly capitalized in mid-sentence), a single word reaches 4x, it has a content word,
   and its ratio is clearly above the ratio of its own parts (so "the tapestry" does not repeat
   "tapestry").
5. Bands: Very high >= 8x, High >= 4x, Moderate >= 2.5x, Low below that.
6. Optional: merge open lists from --external (each keeps its license and attribution):
   - berenslab/llm-excess-vocab results/excess_words.csv (MIT)
   - sam-paech/antislop-sampler slop_words_2025-04-07.json, slop_phrases_2025-04-07.json (Apache-2.0)
   - sam-paech/slop-forensics data/slop_list*.json (MIT)
   A word from a list that our data also measured keeps our ratio. A word that only a list has gets
   the band "Low" (or "Moderate" when two or more lists agree) and ratio null.
"""

from __future__ import annotations

import argparse
import csv
import datetime as dt
import glob
import json
import math
import os
import re
import sys
from collections import Counter, defaultdict

MIN_DF = 12
MIN_RATIO = 2.0
MIN_DOMAINS = 4
MIN_MODELS = 5
MIN_PROMPTS = 10
MIN_WORD_RATIO = 4.0
MAX_ENTRIES = 4000

WORD = re.compile(r"[a-zà-öø-ÿ]+(?:['’][a-zà-öø-ÿ]+)?")
# A capitalized word after a lowercase word or a comma: a proper noun ("Maya", "Chen").
MID_CAP = re.compile(r"(?<=[a-z,] )([A-Z][a-zà-ÿ]+)")
MID_ANY = re.compile(r"(?<=[a-z,] )([A-Za-z][a-zà-ÿ]+)")
CLAUSE = re.compile(r"[.!?;:\n—()\"“”]+")

STOP = set(
    """a an the and or but if then so of to in on at by for with from as is are was were be been being it its this that these
    those there here i you he she we they me him her us them my your his our their not no do does did done have has had
    can could will would shall should may might must also just than too very more most such into over under about up down
    out off what which who whom whose when where why how all any both each few other some own same only s t don't it's
    i'm you're we're they're that's there's let's""".split()
)


def ngrams(text: str):
    seen = set()
    for clause in CLAUSE.split(text.lower()):
        toks = WORD.findall(clause.replace("’", "'"))
        for n in (1, 2, 3):
            for i in range(len(toks) - n + 1):
                seen.add(" ".join(toks[i : i + n]))
    return seen


def read_jsonl(path):
    with open(path, encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if line:
                yield json.loads(line)


def band_for(ratio: float) -> str:
    if ratio >= 8:
        return "Very high"
    if ratio >= 4:
        return "High"
    if ratio >= 2.5:
        return "Moderate"
    return "Low"


def load_external(ext: str) -> dict[str, set[str]]:
    """phrase -> set of list keys."""
    out: dict[str, set[str]] = defaultdict(set)

    def add(phrase: str, key: str):
        p = " ".join(WORD.findall(str(phrase).lower().replace("’", "'")))
        if p and len(p) >= 3 and len(p.split()) <= 4:
            out[p].add(key)

    p = os.path.join(ext, "excess_words.csv")
    if os.path.exists(p):
        with open(p, encoding="utf-8", newline="") as f:
            rows = list(csv.reader(f))
        # first column is the word; keep the rows that the authors marked as style words when a
        # column says so, else all rows
        head = [h.strip().lower() for h in rows[0]] if rows else []
        for r in rows[1:]:
            if not r:
                continue
            rec = dict(zip(head, r))
            word = rec.get("word") or r[0]
            kind = (rec.get("type") or rec.get("category") or "").lower()
            if kind and kind not in ("style", "s", "1", "true"):
                continue
            add(word, "excess-words")
    for name, key in (("slop_words_2025-04-07.json", "antislop-words"), ("slop_phrases_2025-04-07.json", "antislop-phrases")):
        p = os.path.join(ext, name)
        if os.path.exists(p):
            data = json.load(open(p, encoding="utf-8"))
            for item in data:
                add(item[0] if isinstance(item, list) else item, key)
    for p in sorted(glob.glob(os.path.join(ext, "slop_list*.json"))):
        data = json.load(open(p, encoding="utf-8"))
        for item in data:
            add(item[0] if isinstance(item, list) else item, "slop-forensics")
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--bench", required=True)
    ap.add_argument("--external", default=None)
    ap.add_argument("--out", default=os.path.join(os.path.dirname(__file__), "..", "assets", "vocab.json"))
    a = ap.parse_args()

    ai_files = sorted(glob.glob(os.path.join(a.bench, "ai", "*.jsonl")))
    ai_df: Counter = Counter()
    ai_docs = []
    for path in ai_files:
        for r in read_jsonl(path):
            t = r.get("text") or ""
            if len(t) < 200:
                continue
            g = ngrams(t)
            ai_df.update(g)
            ai_docs.append((r.get("domain"), r.get("model"), r.get("prompt_id"), g, t))
    n_ai = len(ai_docs)
    cand = {g for g, c in ai_df.items() if c >= MIN_DF}
    print(f"ai docs {n_ai}, n-grams {len(ai_df)}, candidates {len(cand)}", file=sys.stderr)

    domains: dict[str, set] = defaultdict(set)
    models: dict[str, set] = defaultdict(set)
    prompts: dict[str, set] = defaultdict(set)
    cap_mid: Counter = Counter()
    any_mid: Counter = Counter()
    for dom, model, pid, g, t in ai_docs:
        for x in g & cand:
            domains[x].add(dom)
            models[x].add(model)
            prompts[x].add(pid)
        for w in MID_CAP.findall(t):
            cap_mid[w.lower()] += 1
        for w in MID_ANY.findall(t):
            any_mid[w.lower()] += 1
    del ai_docs

    def proper(g: str) -> bool:
        return any(any_mid[w] >= 5 and cap_mid[w] / any_mid[w] >= 0.5 for w in g.split())

    hu_df: Counter = Counter()
    n_hu = 0
    for r in read_jsonl(os.path.join(a.bench, "human.jsonl")):
        t = r.get("text") or ""
        if len(t) < 200:
            continue
        n_hu += 1
        hu_df.update(ngrams(t) & cand)
    print(f"human docs {n_hu}", file=sys.stderr)

    def ratio(g: str) -> float:
        return ((ai_df[g] + 1) / n_ai) / ((hu_df[g] + 1) / n_hu)

    measured: dict[str, dict] = {}
    for g in cand:
        r = ratio(g)
        toks = g.split()
        measured[g] = {"ratio": r, "ok": False}
        if r < MIN_RATIO or len(domains[g]) < MIN_DOMAINS or len(models[g]) < MIN_MODELS or len(prompts[g]) < MIN_PROMPTS:
            continue
        if proper(g):
            continue
        if len(toks) == 1 and r < MIN_WORD_RATIO:
            continue  # single words are noisier than phrases
        if all(t in STOP for t in toks):
            continue
        if any(len(t) < 2 and t not in ("a", "i") for t in toks):
            continue
        if len(toks) > 1:
            parts = [" ".join(toks[i : i + k]) for k in range(1, len(toks)) for i in range(len(toks) - k + 1)]
            best = max((ratio(p) for p in parts if p in ai_df and ai_df[p] >= MIN_DF), default=0)
            if r < best * 1.25:
                continue
        measured[g]["ok"] = True

    entries: dict[str, dict] = {}
    for g, m in measured.items():
        if not m["ok"]:
            continue
        entries[g] = {
            "phrase": g,
            "n": len(g.split()),
            "ratio": round(m["ratio"], 2),
            "band": band_for(m["ratio"]),
            "ai_df": ai_df[g],
            "human_df": hu_df[g],
            "sources": ["litmus-bench"],
        }
    # keep the strongest MAX_ENTRIES measured entries
    ranked = sorted(entries.values(), key=lambda e: (-e["ratio"], -e["ai_df"]))[:MAX_ENTRIES]
    entries = {e["phrase"]: e for e in ranked}

    sources = [
        {
            "key": "litmus-bench",
            "name": "GPTHero benchmark",
            "detail": f"{n_ai} AI texts from 20 models and {n_hu} human texts across 14 domains, document frequency of 1-3-grams",
            "license": "own data",
        }
    ]
    if a.external:
        ext = load_external(a.external)
        meta = {
            "excess-words": ("berenslab/llm-excess-vocab (excess_words.csv)", "MIT", "https://github.com/berenslab/llm-excess-vocab"),
            "antislop-words": ("sam-paech/antislop-sampler (slop words 2025-04-07)", "Apache-2.0", "https://github.com/sam-paech/antislop-sampler"),
            "antislop-phrases": ("sam-paech/antislop-sampler (slop phrases 2025-04-07)", "Apache-2.0", "https://github.com/sam-paech/antislop-sampler"),
            "slop-forensics": ("sam-paech/slop-forensics (slop lists)", "MIT", "https://github.com/sam-paech/slop-forensics"),
        }
        # The open lists come partly from fiction (character names such as "elara"). Keep a list-only
        # word only when it is a lower-case dictionary word and not a first name.
        dict_words: set[str] = set()
        names: set[str] = set()
        if os.path.exists("/usr/share/dict/words"):
            dict_words = {w.strip() for w in open("/usr/share/dict/words", encoding="utf-8") if w.strip().islower()}
        if os.path.exists("/usr/share/dict/propernames"):
            names = {w.strip().lower() for w in open("/usr/share/dict/propernames", encoding="utf-8")}

        def plausible(phrase: str) -> bool:
            toks = phrase.split()
            if any(t in names for t in toks) or proper(phrase):
                return False
            if len(toks) == 1 and dict_words:
                w = toks[0]
                base = w[:-1] if w.endswith("s") else w
                return w in dict_words or base in dict_words or (w.endswith("ed") and (w[:-2] in dict_words or w[:-1] in dict_words))
            return True

        used = Counter()
        skipped = 0
        for phrase, keys in ext.items():
            if phrase not in entries and not plausible(phrase):
                skipped += 1
                continue
            for k in keys:
                used[k] += 1
            if phrase in entries:
                entries[phrase]["sources"] = sorted(set(entries[phrase]["sources"]) | keys)
                continue
            m = measured.get(phrase)
            if m is not None and m["ratio"] < 1.2:
                continue  # our data says people use it as often as models: leave it out
            r = round(m["ratio"], 2) if m is not None else None
            entries[phrase] = {
                "phrase": phrase,
                "n": len(phrase.split()),
                "ratio": r,
                "band": band_for(r) if r is not None and r >= MIN_RATIO else ("Moderate" if len(keys) >= 2 else "Low"),
                "ai_df": ai_df.get(phrase, 0),
                "human_df": hu_df.get(phrase, 0),
                "sources": sorted(keys),
            }
        print(f"external: {len(ext)} phrases, {skipped} skipped as names or non-words", file=sys.stderr)
        for k, (name, lic, url) in meta.items():
            if used[k]:
                sources.append({"key": k, "name": name, "license": lic, "url": url, "entries": used[k]})

    out = {
        "version": 1,
        "built_at": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "method": "x = (AI documents with the phrase / AI documents) / (human documents with the phrase / human documents), +1 smoothing",
        "bands": {"Very high": ">= 8x", "High": ">= 4x", "Moderate": ">= 2.5x", "Low": "< 2.5x or list only"},
        "n_ai_docs": n_ai,
        "n_human_docs": n_hu,
        "sources": sources,
        "entries": sorted(entries.values(), key=lambda e: (-(e["ratio"] or 0), e["phrase"])),
    }
    os.makedirs(os.path.dirname(os.path.abspath(a.out)), exist_ok=True)
    with open(a.out, "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, separators=(",", ":"))
    bands = Counter(e["band"] for e in out["entries"])
    print(f"wrote {len(out['entries'])} entries to {a.out}: {dict(bands)}", file=sys.stderr)


if __name__ == "__main__":
    main()
