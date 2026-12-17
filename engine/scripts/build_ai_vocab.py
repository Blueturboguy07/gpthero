"""Build engine/data/ai_vocab.json: words that the benchmark AI texts use much more often than the human texts.

Score = document frequency in AI texts / document frequency in human texts (add-5 smoothing), for words in at
least 1% of the AI texts. To drop names and topic words, a word must occur in AI texts of at least 6 of the 14
text types and be written in lower case at least 70% of the time.
"""
import json, os, re
from collections import Counter
from pathlib import Path

EVAL = Path(os.environ.get("LITMUS_EVAL_DIR", str(Path.home() / "ai-detector-eval")))
OUT = Path(__file__).resolve().parent.parent / "data" / "ai_vocab.json"
TOK = re.compile(r"[A-Za-z][A-Za-z\-]+")


def main():
    human = [json.loads(l)["text"] for l in (EVAL / "data" / "human.jsonl").open()]
    ai, ai_dom = [], []
    for f in sorted((EVAL / "data" / "ai").glob("*.jsonl")):
        for l in f.open():
            r = json.loads(l)
            if int(r["n_words"]) >= 40:
                ai.append(r["text"])
                ai_dom.append(r["domain"])
    dh, da = Counter(), Counter()
    for t in human:
        dh.update(set(w.lower() for w in TOK.findall(t)))
    doms, lowc, allc = {}, Counter(), Counter()
    for t, d in zip(ai, ai_dom):
        toks = TOK.findall(t)
        da.update(set(w.lower() for w in toks))
        for w in toks:
            lw = w.lower()
            allc[lw] += 1
            lowc[lw] += w == lw
            doms.setdefault(lw, set()).add(d)
    nh, na = len(human), len(ai)
    rows = []
    for w, c in da.items():
        if c < 0.01 * na or len(w) < 4 or len(doms.get(w, ())) < 6 or lowc[w] < 0.7 * allc[w]:
            continue
        ratio = ((c + 5) / na) / ((dh.get(w, 0) + 5) / nh)
        if ratio >= 4:
            rows.append((w, round(ratio, 1), c, dh.get(w, 0)))
    rows.sort(key=lambda r: -r[1])
    rows = rows[:200]
    OUT.write_text(json.dumps({
        "source": f"ai-detector-eval benchmark: {nh} human, {na} AI texts; document-frequency ratio >= 4, AI df >= 1%",
        "words": {w: r for w, r, _, _ in rows},
        "detail": [{"word": w, "ratio": r, "ai_docs": a, "human_docs": h} for w, r, a, h in rows],
    }, indent=1))
    print(len(rows), "words")
    for r in rows[:60]:
        print(r)


if __name__ == "__main__":
    main()
