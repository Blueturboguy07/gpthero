"""Build engine/data/examples.json: six short texts for the scanner example chips, taken from the benchmark.

- human: a public-domain passage (Project Gutenberg book) with a low Vanguard score
- three AI texts in different styles from three model families
- mixed: a public-domain US government report paragraph followed by an AI paragraph on the same topic type
- paraphrased: an AI rewrite of a public-domain passage (prompt style "rewrite")
Selection is deterministic (md5 order) and uses the stored benchmark scores; the mixed example is checked with the
live engine when --check is given.
"""
import hashlib, json, os, re, sys
from pathlib import Path

EVAL = Path(os.environ.get("LITMUS_EVAL_DIR", str(Path.home() / "ai-detector-eval")))
OUT = Path(__file__).resolve().parent.parent / "data" / "examples.json"


def load():
    S = {json.loads(l)["id"]: json.loads(l)["score"] for l in (EVAL / "scores" / "vanguard.jsonl").open()}
    human = [json.loads(l) for l in (EVAL / "data" / "human.jsonl").open()]
    ai = []
    for f in sorted((EVAL / "data" / "ai").glob("*.jsonl")):
        ai += [json.loads(l) for l in f.open()]
    for r in human + ai:
        r["n_words"] = int(r["n_words"])
        r["raw"] = S.get(r["id"])
    return human, ai


def order(recs, salt="litmus"):
    return sorted(recs, key=lambda r: hashlib.md5((salt + r["id"]).encode()).hexdigest())


def clean_ok(t):
    return not re.search(r"(?i)(as an ai|i can't|i cannot|here is|here's a|certainly!|sure!|\*\*|#|http|@|category:|^title:)", t)


def first_words(text, n):
    """Leading sentences of text with about n words (never cuts a sentence)."""
    sents = re.split(r"(?<=[.!?])\s+", text.strip())
    out, c = [], 0
    for s in sents:
        if c >= n:
            break
        out.append(s)
        c += len(s.split())
    return " ".join(out)


def pick(recs, **cond):
    for r in order(recs):
        if r["raw"] is None:
            continue
        if all(f(r) for f in cond.values()):
            return r
    raise SystemExit(f"no text for {cond}")


def main():
    human, ai = load()
    words = lambda lo, hi: (lambda r: lo <= r["n_words"] <= hi)
    ex = []

    h = pick([r for r in human if r["domain"] == "books"], w=words(130, 260), s=lambda r: r["raw"] < 0.002,
             c=lambda r: "\n" not in r["text"].strip() and clean_ok(r["text"]))
    ex.append(dict(key="human", label="Human", kind="human", text=h["text"].strip(),
                   source=dict(id=h["id"], dataset=h["source"], domain=h["domain"], raw_score=h["raw"])))

    specs = [("gpt", "GPT", "openai/", "essays_native", "plain"),
             ("claude", "Claude", "anthropic/", "blogs", "casual"),
             ("gemini", "Gemini", "google/gemini", "eli5", "persona")]
    for key, label, mp, dom, style in specs:
        a = pick([r for r in ai if r["model"].startswith(mp) and r["domain"] == dom and r["style"] == style],
                 w=words(130, 260), s=lambda r: r["raw"] > 0.9999, c=lambda r: clean_ok(r["text"]))
        ex.append(dict(key=key, label=label, kind="ai", text=a["text"].strip(),
                       source=dict(id=a["id"], model=a["model"], style=a["style"], domain=a["domain"], raw_score=a["raw"])))

    # mixed: human government report opening + AI paragraph from a gov prompt
    hg = pick([r for r in human if r["domain"] == "gov"], w=words(200, 600), s=lambda r: r["raw"] < 0.001,
              c=lambda r: clean_ok(r["text"]))
    ag = pick([r for r in ai if r["domain"] == "gov" and r["style"] == "plain" and r["model"].startswith("openai/")],
              w=words(150, 400), s=lambda r: r["raw"] > 0.9999, c=lambda r: clean_ok(r["text"]))
    mix = first_words(hg["text"], 110) + "\n\n" + first_words(ag["text"], 110)
    ex.append(dict(key="mixed", label="AI + Human", kind="mixed", text=mix,
                   source=dict(human_id=hg["id"], human_dataset=hg["source"], ai_id=ag["id"], ai_model=ag["model"],
                               note="first paragraph human, second paragraph AI")))

    # a paraphrase that Vanguard does flag; most paraphrases are harder (see docs/ENGINE.md, limits)
    p = pick([r for r in ai if r["style"] == "rewrite" and r["domain"] in ("books", "gov")], w=words(130, 260),
             s=lambda r: r["raw"] > 0.99, c=lambda r: clean_ok(r["text"]))
    ex.append(dict(key="paraphrased", label="Paraphrased", kind="paraphrased", text=p["text"].strip(),
                   source=dict(id=p["id"], model=p["model"], style=p["style"], domain=p["domain"], raw_score=p["raw"],
                               note="an AI model rewrote a public-domain human passage; chosen among the paraphrases that Vanguard flags")))

    for e in ex:
        e["words"] = len(e["text"].split())
    if "--check" in sys.argv:
        sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
        from litmus_engine.detect import detect
        for e in ex:
            r = detect(e["text"], {"stats": False})
            e["engine_result"] = {k: r["document"][k] for k in ("class", "confidence", "ai_probability", "class_probabilities")}
            print(e["key"], e["engine_result"])
    OUT.write_text(json.dumps({"source": "ai-detector-eval benchmark (see source fields)", "examples": ex}, indent=1))
    for e in ex:
        print(e["key"], e["words"], e["source"], "\n   ", e["text"][:160].replace("\n", " / "))


if __name__ == "__main__":
    main()
