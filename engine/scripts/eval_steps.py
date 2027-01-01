"""Run the live-UI step schedule (web/lib/scan/humanizer-run.ts) on test texts and keep every version.
Usage: eval_steps.py <pairs.json> <out.jsonl> <i,j,...>"""
import json, sys, time, traceback, warnings
from pathlib import Path
warnings.filterwarnings("ignore")
HERE = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(HERE)); sys.path.insert(0, str(HERE / "features" / "humanizer"))
import llm_provider, hz_core  # noqa: E402

llm_provider.set_request_key((Path.home() / ".gpthero/tester-a-key").read_text().strip())


def schedule(original: str, max_rounds=5, max_sweeps=6, target=0.2):
    text, steps = original, []
    def go(step, rnd):
        nonlocal text
        r = hz_core.run_step(original, text, step, rnd)
        steps.append({k: v for k, v in r.items()}); text = r["text"]
        return r
    for rnd in range(1, max_rounds + 1):
        if rnd == 1:
            go("styles", rnd)
        for _ in range(max_sweeps):
            r = go("sweep", rnd)
            if not r["changed"] or r["ai_probability"] < target:
                break
        go("review", rnd)
        s = go("scan", rnd)
        if s["class"] == "human":
            break
    return text, steps


pairs = json.load(open(sys.argv[1])); out = open(sys.argv[2], "a")
for i in [int(x) for x in sys.argv[3].split(",")]:
    p = pairs[i]; t0 = time.time(); rec = {"i": i, "model": p["model"], "domain": p["domain"], "words": p["words"], "source": p["source"]}
    try:
        text, steps = schedule(p["source"])
        scans = [s for s in steps if s["step"] == "scan"]
        rec.update(text=text, steps=steps, final=scans[-1] if scans else None, rounds=len(scans), seconds=round(time.time() - t0, 1))
    except Exception as e:
        rec["error"] = f"{type(e).__name__}: {e}"[:300]; traceback.print_exc()
    out.write(json.dumps(rec) + "\n"); out.flush()
    f = rec.get("final") or {}
    print(i, p["model"][:22].ljust(22), "rounds", rec.get("rounds"), "| scans", [(round(s["ai_probability"], 2), s["class"]) for s in rec.get("steps", []) if s["step"] == "scan"],
          "| final", f.get("class"), "| steps", len(rec.get("steps", [])), "|", rec.get("seconds"), "s", rec.get("error", ""), flush=True)
