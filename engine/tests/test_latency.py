"""Latency after warm-up. Budget: a 500-word text in about 3 s on this Mac. Numbers go to logs/latency.json."""
import json
import re
import statistics
import time

from conftest import ENGINE


def text_of(examples, n_words):
    pool = " ".join(examples[k]["text"] for k in ("gpt", "claude", "gemini", "human", "paraphrased"))
    sents = re.split(r"(?<=[.!?])\s+", pool)
    out, c, i = [], 0, 0
    while c < n_words:
        s = sents[i % len(sents)]
        cycle = i // len(sents)
        if cycle:  # make repeated sentences unique, so the engine cannot reuse cached windows
            s = f"In part {cycle + 1}, {s[0].lower()}{s[1:]}"
        out.append(s)
        c += len(s.split())
        i += 1
    # paragraphs of about five sentences
    return "\n\n".join(" ".join(out[j:j + 5]) for j in range(0, len(out), 5))


def timed(client, text, runs):
    ts = []
    for _ in range(runs):
        t0 = time.time()
        r = client.post("/v1/detect", json={"text": text})
        ts.append(time.time() - t0)
        assert r.status_code == 200, r.text
    return ts, r.json()


def test_latency(client, examples, warm):
    res = {}
    for n, runs in ((500, 3), (1000, 2), (2500, 1)):
        text = text_of(examples, n)
        ts, j = timed(client, text, runs)
        res[f"{n}_words"] = {"words": len(text.split()), "runs_s": [round(t, 2) for t in ts],
                             "median_s": round(statistics.median(ts), 2), "server_s": j["meta"]["seconds"],
                             "model_calls": j["meta"]["model_calls"], "windows": j["document"]["windows"]}
    print(json.dumps(res, indent=1))
    (ENGINE / "logs").mkdir(exist_ok=True)
    (ENGINE / "logs" / "latency.json").write_text(json.dumps(res, indent=1))
    assert res["500_words"]["median_s"] < 6.0  # hard limit at twice the budget; the budget itself is 3 s
