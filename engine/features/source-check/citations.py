"""Bibliography scan: parse every reference, verify it, and flag sentences whose citations look suspicious."""
from __future__ import annotations

import time
from concurrent.futures import ThreadPoolExecutor

from litmus_engine import segment

from . import refs, verify

FLAG_REASON = {
    "not_found": "Cites a reference that GPTHero could not find in any index.",
    "mismatch": "Cites a reference whose identifier belongs to a different work.",
    "partial": "Cites a reference whose details differ from the real record.",
    "retracted": "Cites a retracted work.",
    "missing_in_bibliography": "Cites a source that is not in the bibliography.",
}


def check_citations(text: str, allow_llm: bool = True) -> dict:
    t0 = time.monotonic()
    bib = refs.find_bibliography(text)
    llm_budget = [10]

    def parse(r: refs.Reference):
        use_llm = allow_llm and llm_budget[0] > 0
        f = refs.parse_reference(r, allow_llm=use_llm)
        if f.get("parsed_by") == "llm":
            llm_budget[0] -= 1
        r.fields = f

    for r in bib.refs:
        parse(r)
    with ThreadPoolExecutor(max_workers=4) as pool:
        results = list(pool.map(verify.verify_reference, bib.refs))

    # in-text citations -> sentences to flag
    cits = refs.in_text_citations(text, bib.body_end)
    linked = refs.link_citations(cits, bib.refs)
    sents = segment.sentences(text[: bib.body_end])
    flagged: dict[tuple[int, int], dict] = {}
    citations_out = []
    for c, hit, miss in linked:
        statuses = [results[i]["status"] for i in hit if i < len(results)]
        retracted = any(results[i].get("retracted") for i in hit if i < len(results))
        citations_out.append({"start": c.start, "end": c.end, "text": c.text, "refs": hit, "missing": miss,
                              "statuses": statuses})
        kind = None
        if miss:
            kind = "missing_in_bibliography"
        elif retracted:
            kind = "retracted"
        elif "not_found" in statuses:
            kind = "not_found"
        elif "mismatch" in statuses:
            kind = "mismatch"
        elif "partial" in statuses:
            kind = "partial"
        if not kind:
            continue
        s = next((s for s in sents if s.start <= c.start < s.end + 1), None)
        if not s:
            continue
        prev = flagged.get((s.start, s.end))
        order = ["missing_in_bibliography", "not_found", "mismatch", "retracted", "partial"]
        if prev and order.index(prev["kind"]) <= order.index(kind):
            continue
        flagged[(s.start, s.end)] = {"start": s.start, "end": s.end, "text": s.text, "kind": kind,
                                     "reason": FLAG_REASON[kind], "citation": c.text, "refs": hit}

    # references that no sentence cites
    cited_idx = {i for _, hit, _ in linked for i in hit}
    for i, r in enumerate(results):
        r["cited_in_text"] = i in cited_idx

    return {
        "references": results,
        "flagged_sentences": sorted(flagged.values(), key=lambda x: x["start"]),
        "citations": citations_out,
        "bibliography": {"heading": bib.heading, "start": bib.start, "body_end": bib.body_end, "found": bool(bib.refs)},
        "summary": verify.summarize(results),
        "meta": {"seconds": round(time.monotonic() - t0, 1)},
    }
