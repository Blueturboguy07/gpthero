"""Run the humanize -> Claude edit -> scan loop on test texts. Usage: eval_review_loop.py <pairs.json> <out.jsonl> <i,j,...>"""
import json, sys, time, traceback, warnings
from pathlib import Path
warnings.filterwarnings("ignore")
HERE = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(HERE)); sys.path.insert(0, str(HERE / "features" / "humanizer"))
import llm_provider, hz_core  # noqa: E402

llm_provider.set_request_key((Path.home() / ".gpthero/tester-a-key").read_text().strip())
pairs = json.load(open(sys.argv[1])); out = open(sys.argv[2], "a")
for i in [int(x) for x in sys.argv[3].split(",")]:
    p = pairs[i]; t0 = time.time(); rec = {"i": i, "model": p["model"], "domain": p["domain"], "words": p["words"], "source": p["source"]}
    try:
        rec["base"] = hz_core.full_scan(p["source"])
        r = hz_core.review_loop(p["source"])
        rec.update(final=r["scan"], text=r["text"], rounds=r["rounds"], seconds=round(time.time() - t0, 1))
    except Exception as e:
        rec["error"] = f"{type(e).__name__}: {e}"[:300]; traceback.print_exc()
    out.write(json.dumps(rec) + "\n"); out.flush()
    rs = rec.get("rounds", [])
    print(i, p["model"][:22].ljust(22), "base", rec.get("base", {}).get("ai_probability"), "| rounds",
          [(x["after_humanize"]["ai_probability"], x["scan"]["ai_probability"], x["scan"]["class"]) for x in rs],
          "| final", rec.get("final", {}).get("class"), rec.get("seconds"), rec.get("error", ""), flush=True)
