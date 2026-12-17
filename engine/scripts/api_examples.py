"""Call the live engine and save real request/response pairs (shortened) to logs/api_examples.json for ENGINE.md."""
import io
import json
import sys
from pathlib import Path

import httpx

ENGINE = Path(__file__).resolve().parent.parent
BASE = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8787"


def short(obj, n_list=2):
    """Keep the first n_list items of long lists so the examples stay readable."""
    if isinstance(obj, dict):
        return {k: short(v, n_list) for k, v in obj.items()}
    if isinstance(obj, list):
        out = [short(v, n_list) for v in obj[:n_list]]
        if len(obj) > n_list:
            out.append(f"... {len(obj) - n_list} more")
        return out
    return obj


def main():
    ex = json.loads((ENGINE / "data" / "examples.json").read_text())["examples"]
    ex = {e["key"]: e for e in ex}
    c = httpx.Client(base_url=BASE, timeout=180)
    out = {}
    out["health"] = c.get("/v1/health").json()
    req = {"text": ex["mixed"]["text"], "options": {"sentences": True, "paragraphs": True, "stats": True}}
    out["detect_mixed"] = {"request": {"text": req["text"][:120] + "...", "options": req["options"]},
                           "response": short(c.post("/v1/detect", json=req).json(), 3)}
    out["detect_ai"] = {"response_document": c.post("/v1/detect", json={"text": ex["gpt"]["text"]}).json()["document"]}
    out["detect_human"] = {"response_document": c.post("/v1/detect", json={"text": ex["human"]["text"]}).json()["document"]}
    out["detect_paraphrased"] = {"response_document": c.post("/v1/detect", json={"text": ex["paraphrased"]["text"]}).json()["document"]}
    breq = {"items": [{"id": "essay-1", "text": ex["claude"]["text"]}, {"id": "note-2", "text": "Too short to check."}],
            "options": {"sentences": False, "paragraphs": False, "stats": False}}
    out["batch"] = {"request": {"items": [{"id": "essay-1", "text": "..."}, {"id": "note-2", "text": "Too short to check."}],
                                "options": breq["options"]},
                    "response": short(c.post("/v1/detect/batch", json=breq).json(), 3)}
    out["too_short"] = c.post("/v1/detect", json={"text": "Only a few words."}).json()
    import docx
    d = docx.Document()
    d.add_paragraph("A first paragraph in a Word file.")
    d.add_paragraph("A second paragraph in the same file.")
    buf = io.BytesIO()
    d.save(buf)
    out["extract_docx"] = c.post("/v1/extract", files={"file": ("essay.docx", buf.getvalue())}).json()
    out["unsupported"] = c.post("/v1/extract", files={"file": ("a.png", b"\x89PNG....")}).json()
    out["examples"] = short(c.get("/v1/examples").json(), 6)
    for e in out["examples"]["examples"]:
        if isinstance(e, dict):
            e["text"] = e["text"][:80] + "..."
    (ENGINE / "logs" / "api_examples.json").write_text(json.dumps(out, indent=1))
    print(json.dumps(out, indent=1)[:6000])


if __name__ == "__main__":
    main()
