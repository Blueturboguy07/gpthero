"""Measure humanizer methods on the GPTHero engine. Input: AI texts of the confirmation set that the engine calls AI.
Usage: eval_humanizer.py <n texts> <out.jsonl>   (LLM = the publik chat line with the test account key; about 45 calls a minute)"""
import json, os, random, sys, threading, time
from pathlib import Path
os.environ.setdefault("LITMUS_BACKEND", "onnx"); os.environ.setdefault("LITMUS_LLM_BACKEND", "publik")
ENGINE = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ENGINE)); sys.path.insert(0, str(ENGINE / "features" / "humanizer"))
import llm_provider, hz_core  # noqa: E402

KEY = (Path.home() / ".gpthero" / "tester-a-key").read_text().strip()
llm_provider.set_request_key(KEY)
# stay under the 60 requests a minute of one publik key
_lock, _times, _orig = threading.Lock(), [], llm_provider.chat
CALLS = [0]
def paced(*a, **k):
    while True:
        with _lock:
            now = time.time(); _times[:] = [t for t in _times if now - t < 60]
            if len(_times) < 45:
                _times.append(now); CALLS[0] += 1; break
        time.sleep(0.5)
    return _orig(*a, **k)
hz_core.chat = paced

N, OUT = int(sys.argv[1]), Path(sys.argv[2])
EVAL = Path.home() / "ai-detector-eval" / "data" / "v2" / "ai"
rows = []
for f in sorted(EVAL.glob("*.jsonl")):
    rows += [json.loads(l) for l in f.open()]
random.seed(5); random.shuffle(rows)
rows = [r for r in rows if 120 <= r["n_words"] <= 420 and r["style"] != "rewrite" and r["domain"] != "poetry"]
done = {json.loads(l)["id"] for l in OUT.open()} if OUT.exists() else set()
picked = 0
with OUT.open("a") as fh:
    for r in rows:
        if picked >= N:
            break
        if r["id"] in done:
            picked += 1; continue
        base = hz_core.quick_score(r["text"])
        if base["p"] < 0.5:
            continue                      # only texts that the engine calls AI
        picked += 1
        rec = dict(id=r["id"], model=r["model"], domain=r["domain"], words=r["n_words"], base=base)
        try:
            a = hz_core.humanize(r["text"])
            from litmus_engine.detect import detect
            full = detect(a["text"], {"stats": False, "paragraphs": False})["document"]
            rec.update(final=dict(p=a["after"]["ai_probability"], cls=full["class"], conf=full["confidence"], p_full=full["ai_probability"]),
                       styles_p=a["after_style_rewrites"], calls=a["llm_calls"], passes=a["detector_passes"], seconds=a["seconds"],
                       words_out=len(a["text"].split()), text=a["text"], source=r["text"])
        except Exception as e:
            rec["error"] = f"{type(e).__name__}: {str(e)[:160]}"
        fh.write(json.dumps(rec, ensure_ascii=False) + "\n"); fh.flush()
        f = rec.get("final", {})
        print(f"{picked:3d} {r['model'][:24]:24s} {r['domain']:10s} base {base['p']:.3f} | styles {rec.get('styles_p')} | final {f.get('p_full')} {f.get('cls')} {f.get('conf')} | calls {rec.get('calls')} passes {rec.get('passes')} {rec.get('seconds')}s {rec.get('error','')}", flush=True)
