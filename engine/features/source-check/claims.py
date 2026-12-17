"""Claim check: find checkable claims, retrieve evidence, and judge Support / Conflict / No clear answer.

- Claims: the local LLM (qwen2.5:7b, JSON schema) picks sentences with checkable factual claims. Every sentence
  with an in-text citation is also a claim (regex), because a small model misses citations.
- Evidence: the abstract of the cited reference (Crossref, OpenAlex by DOI, arXiv), Wikipedia article passages,
  and (only when nothing else is found, within the keyless daily budget) an OpenAlex search.
- Verdict: the local LLM compares the claim with the evidence passages only. It never says true or false.
"""
from __future__ import annotations

import re
import time

from litmus_engine import segment

from . import refs, search, verify
from .textnorm import content_tokens

VERDICTS = ["Support", "Conflict", "No clear answer"]
CLAIM_TYPES = ["statistic", "research_finding", "historical_fact", "general_fact", "personal_experience", "opinion"]
CHECKABLE = {"statistic", "research_finding", "historical_fact", "general_fact"}
_FACTUAL = re.compile(r"\d|percent|\b(study|studies|research|researchers|scientists|survey|data|report|according to|"
                      r"evidence|found that|showed that|estimated|million|billion)\b", re.IGNORECASE)
_FIRST_PERSON = re.compile(r"\b(I|I'm|I've|me|my|mine|we|we're|we've|us|our|ours)\b")
MAX_CLAIMS = 8

EXTRACT_SCHEMA = {
    "type": "object",
    "properties": {
        "claims": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "sentence": {"type": "integer"},
                    "claim": {"type": "string"},
                    "type": {"type": "string", "enum": CLAIM_TYPES},
                },
                "required": ["sentence", "claim", "type"],
            },
        }
    },
    "required": ["claims"],
}

VERDICT_SCHEMA = {
    # Order matters: the model reads each passage first, then explains, then gives the verdict.
    "type": "object",
    "properties": {
        "evidence": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "passage": {"type": "integer"},
                    "finding": {"type": "string"},
                    "stance": {"type": "string", "enum": ["supports", "contradicts", "unrelated"]},
                },
                "required": ["passage", "finding", "stance"],
            },
        },
        "explanation": {"type": "string"},
        "verdict": {"type": "string", "enum": VERDICTS},
    },
    "required": ["evidence", "explanation", "verdict"],
}


def _llm():
    from llm_provider import LLMError, chat

    return chat, LLMError


def body_sentences(text: str):
    bib = refs.find_bibliography(text)
    sents = [s for s in segment.sentences(text[: bib.body_end]) if len(s.text.split()) >= 5]
    return bib, sents


def extract_claims(text: str, limit: int = MAX_CLAIMS, model: str | None = None, allow_fallback: bool = False) -> list[dict]:
    """Checkable claims with exact sentence offsets.

    Raises LLMError when the LLM is not available, unless allow_fallback is set and the text has cited sentences
    (then those sentences are the claims)."""
    chat, LLMError = _llm()
    bib, sents = body_sentences(text)
    if not sents:
        return []
    for r in bib.refs:
        r.fields = r.fields or refs.parse_fields(r.raw)
    cits = refs.in_text_citations(text, bib.body_end)
    linked = refs.link_citations(cits, bib.refs)
    cited: dict[int, list] = {}
    for c, hit, miss in linked:
        for i, s in enumerate(sents):
            if s.start <= c.start < s.end + 1:
                cited.setdefault(i, []).append({"text": c.text, "refs": hit, "missing": miss})
                break

    shown = sents[:80]
    listing = "\n".join(f"[{i}] (paragraph {s.paragraph + 1}) {s.text}" for i, s in enumerate(shown))
    prompt = (
        "Below are numbered sentences from a document. Pick the sentences that make a checkable factual claim: "
        "a statement about the world that a published source could confirm or contradict (facts, numbers, dates, "
        "research findings, statements about what a study or an author showed). Skip opinions, advice, questions, "
        "plans, sentences about the document itself, and personal experiences or anecdotes of the writer (what "
        "happened to them, their family, their school or their town). For each pick, give the sentence number, rewrite the "
        "claim as one short standalone sentence without citations, and give its type. Return at most "
        f"{limit} claims, the most ""important first.\n\nSentences:\n" + listing
    )
    # paragraphs told in the first person are narrative: their sentences need a number or a study to count
    narrative = {x.paragraph for x in shown if _FIRST_PERSON.search(x.text)}
    picked: dict[int, str] = {}
    llm_claims = []
    try:
        r = chat([{"role": "user", "content": prompt}], model=model, json_schema=EXTRACT_SCHEMA, timeout=90,
                 options={"num_predict": 900, "num_ctx": 8192})
        llm_claims = (r.data or {}).get("claims", [])
    except LLMError:
        if not cited or not allow_fallback:
            raise
    for c in llm_claims:
        i = c.get("sentence")
        if not (isinstance(i, int) and 0 <= i < len(shown) and c.get("claim")):
            continue
        if c.get("type") not in CHECKABLE and i not in cited:
            continue  # personal experience or opinion: nothing to check
        if i not in cited and (_FIRST_PERSON.search(shown[i].text) or (
                shown[i].paragraph in narrative and not _FACTUAL.search(shown[i].text))):
            continue  # the writer's own story, not a claim about the world
        picked.setdefault(i, c["claim"].strip())
    for i in cited:  # every cited sentence is a claim (the regex is more reliable than the model here)
        if i < len(shown) and i not in picked:
            picked[i] = re.sub(r"\s*(\[[^\]]+\]|\([^()]*\d{4}[^()]*\))", "", shown[i].text).strip()
    ordered = sorted(picked.items())
    if len(ordered) > limit:
        keep = set(list(cited.keys())[:limit])
        rest = [i for i, _ in ordered if i not in keep]
        keep |= set(rest[: max(0, limit - len(keep))])
        ordered = [(i, c) for i, c in ordered if i in keep][:limit]
    out = []
    for i, claim in ordered:
        s = shown[i]
        out.append({"start": s.start, "end": s.end, "claim": claim, "sentence": s.text, "cited": bool(cited.get(i)),
                    "citations": cited.get(i, [])})
    return out


# ---------------------------------------------------------------------------- evidence

def _best_passages(text: str, claim: str, n: int = 2, size: int = 650) -> list[str]:
    toks = set(content_tokens(claim))
    if not toks or not text:
        return []
    paras = [p.strip() for p in re.split(r"\n\s*\n|\n", text) if len(p.strip()) > 60]
    scored = []
    for p in paras[:400]:
        pt = content_tokens(p)
        if not pt:
            continue
        hit = sum(1 for t in set(pt) if t in toks)
        if hit:
            scored.append((hit / (len(toks) ** 0.5) + hit / (len(set(pt)) ** 0.5) * 0.3, p))
    scored.sort(reverse=True)
    out = []
    for _, p in scored[:n]:
        if len(p) > size:
            # center the window on the densest part
            words = p.split()
            best, bi = -1, 0
            for k in range(0, max(1, len(words) - 80), 10):
                h = sum(1 for w in words[k:k + 90] if w.lower().strip(".,;:()") in toks)
                if h > best:
                    best, bi = h, k
            p = ("... " if bi else "") + " ".join(words[bi:bi + 95]) + " ..."
        out.append(p)
    return out


def _overlap(claim: str, text: str) -> float:
    a = set(content_tokens(claim))
    return len(a & set(content_tokens(text))) / len(a) if a else 0.0


def evidence_for(claim: dict, ref_results: dict[int, dict] | None = None, use_openalex: bool = True) -> list[dict]:
    """Evidence passages for one claim: [{title, url, snippet, source, kind, csl}]."""
    ev: list[dict] = []
    # 1. the cited references
    for c in claim.get("citations") or []:
        for idx in c.get("refs") or []:
            r = (ref_results or {}).get(idx)
            if not r or r.get("status") not in ("verified", "partial"):
                continue
            bm = r.get("best_match") or {}
            abstract = bm.get("abstract") or ""
            if not abstract and bm.get("doi"):
                st, oa = search.openalex_by_doi(bm["doi"])
                if st == "ok" and oa:
                    abstract = oa.get("abstract") or ""
            if abstract:
                ev.append({"title": bm.get("title"), "url": bm.get("url"), "snippet": abstract[:1500],
                           "source": bm.get("source") or "index", "kind": "cited_reference",
                           "csl": csl_from_record(bm)})
    # 2. Wikipedia
    q = " ".join(content_tokens(claim["claim"])[:10])
    if q:
        st, hits = search.wiki_search(q, limit=2)
        for h in hits[:2]:
            st2, page = search.wiki_extract(h["title"])
            if st2 != "ok" or not page:
                continue
            for p in _best_passages(page["text"], claim["claim"], n=1):
                if _overlap(claim["claim"], p) < 0.3:
                    continue
                ev.append({"title": f"{page['title']} (Wikipedia)", "url": page["url"], "snippet": p,
                           "source": "Wikipedia", "kind": "encyclopedia",
                           "csl": {"type": "entry-encyclopedia", "title": page["title"], "URL": page["url"],
                                   "container-title": "Wikipedia", "publisher": "Wikimedia Foundation",
                                   "accessed": _today()}})
    # 3. scholarly search when nothing else was found (keyless budget)
    if use_openalex and len(ev) < 2:
        st, recs = search.openalex_search(claim["claim"], limit=3)
        for rec in recs:
            if rec.get("abstract"):
                ev.append({"title": rec["title"], "url": rec.get("url"), "snippet": rec["abstract"][:900],
                           "source": "OpenAlex", "kind": "scholarly", "csl": csl_from_record(rec)})
            if len(ev) >= 4:
                break
    return ev[:5]


def judge(claim: str, evidence: list[dict], model: str | None = None) -> dict:
    if not evidence:
        return {"verdict": "No clear answer", "explanation": "No source text was found for this claim.", "stances": []}
    chat, LLMError = _llm()
    # The abstract of a reference that the text cites is the most direct evidence: label it and keep more of it.
    # Passages are numbered from 1, like the evidence list in the web app.
    blocks = "\n\n".join(
        f"[{i + 1}] {'(the source that the text cites) ' if e.get('kind') == 'cited_reference' else ''}"
        f"{e.get('title') or e.get('source')}: {e['snippet'][:1500 if e.get('kind') == 'cited_reference' else 900]}"
        for i, e in enumerate(evidence))
    prompt = (
        "Decide whether the evidence passages support the claim. Use only the passages, not your own knowledge.\n"
        "First, for each passage, write in one short sentence what it says about the subject of the claim, and give "
        "its stance:\n"
        "supports: the passage states the same fact or idea as the claim, also in other words (a paraphrase, or a "
        "technical description of the same method, counts as support). The passage must state the specific point "
        "of the claim; a passage that is only about the same topic is unrelated.\n"
        "contradicts: the passage states something that cannot be true at the same time as the claim. A passage "
        "about another method, study or subject does not contradict the claim: it is unrelated.\n"
        "unrelated: the passage does not address the claim.\n"
        "Then write a one-sentence explanation that names the passage numbers, and the verdict:\n"
        "Support: at least one passage supports the claim. Conflict: a passage contradicts it. "
        "No clear answer: no passage addresses the claim, or the passages are too vague.\n\n"
        f"Claim: {claim}\n\nEvidence passages:\n{blocks}"
    )
    try:
        r = chat([{"role": "user", "content": prompt}], model=model, json_schema=VERDICT_SCHEMA, timeout=90,
                 options={"num_predict": 600, "num_ctx": 8192})
    except LLMError as e:
        return {"verdict": "No clear answer", "stances": [], "llm_error": e.code,
                "explanation": "Not judged: the local language model did not answer."}
    d = r.data or {}
    v = d.get("verdict") if d.get("verdict") in VERDICTS else "No clear answer"
    stances = []
    for e in d.get("evidence") or []:
        k = e.get("passage")
        if isinstance(k, int) and 1 <= k <= len(evidence):
            stances.append((k - 1, e.get("stance", "unrelated")))
    # consistency: a Support or Conflict verdict needs a passage with that stance
    st_set = {s for _, s in stances}
    if v == "No clear answer" and "supports" in st_set and "contradicts" not in st_set:
        v = "Support"  # the per-passage stance is the finer judgment
    if v == "Support" and "supports" not in st_set:
        v = "No clear answer"
    if v == "Conflict" and "contradicts" not in st_set:
        v = "No clear answer"
    expl = re.sub(r"^\s*(support|conflict|no clear answer)\s*[:.-]\s*", "", (d.get("explanation") or "").strip(), flags=re.I)
    return {"verdict": v, "explanation": expl[:1].upper() + expl[1:], "stances": stances}


_REF_WORDS = re.compile(r"\b(passages?|sources?|evidence)\s+((?:\[?\d+\]?(?:\s*(?:,|and|&)\s*)?)+)|\[(\d+)\]", re.I)


def _renumber(expl: str, new_pos: dict[int, int]) -> str:
    """Passage numbers in the explanation follow the prompt order (from 1). The evidence list is sorted after the
    judgment, so map each number to its new place. "passages 2 and 3" -> "Sources 1 and 2"."""
    def num(n: str) -> str:
        return str(new_pos.get(int(n), int(n)))

    def fix(m: re.Match) -> str:
        if m.group(3) is not None:
            return f"[{num(m.group(3))}]"
        word = m.group(1)
        plural = (word.lower().endswith("s") and word.lower() != "evidence") or len(re.findall(r"\d+", m.group(2))) > 1
        body = re.sub(r"\d+", lambda n: num(n.group(0)), m.group(2))
        lead = "Sources " if plural else "Source "
        return (lead if word[0].isupper() else lead.lower()) + body
    return _REF_WORDS.sub(fix, expl)


def check_claims(text: str, deadline_s: float = 110.0) -> dict:
    t0 = time.monotonic()
    notes = []
    chat, LLMError = _llm()
    try:
        claims = extract_claims(text, allow_fallback=True)
    except LLMError as e:
        if e.code in ("insufficient_credit", "sign_in_required"):
            raise  # hosted version: the person must sign in or get a plan; the web app shows that
        claims = []
        notes.append("The local language model did not answer, so no claims were extracted.")
    bib = refs.find_bibliography(text)
    for r in bib.refs:
        r.fields = r.fields or refs.parse_fields(r.raw)
    needed = sorted({i for c in claims for ci in c["citations"] for i in ci["refs"]})
    ref_results = {}
    for i in needed:
        if i < len(bib.refs):
            ref_results[i] = verify.verify_reference(bib.refs[i])
    out = []
    for c in claims:
        if time.monotonic() - t0 > deadline_s:
            out.append({**_public_claim(c), "verdict": "No clear answer", "evidence": [],
                        "explanation": "Not checked: the claim check ran out of time.", "checked": False})
            continue
        ev = evidence_for(c, ref_results)
        j = judge(c["claim"], ev)
        if j.get("llm_error") and "The local language model did not answer" not in " ".join(notes):
            notes.append("The local language model did not answer, so some claims were not judged.")
        stance = dict(j["stances"])
        for i, e in enumerate(ev):
            e["stance"] = stance.get(i, "unrelated")
        order = sorted(range(len(ev)), key=lambda i: ({"supports": 0, "contradicts": 0}.get(ev[i]["stance"], 1), i))
        new_pos = {old + 1: new + 1 for new, old in enumerate(order)}
        ev = [ev[i] for i in order]
        out.append({**_public_claim(c), "verdict": j["verdict"], "explanation": _renumber(j["explanation"], new_pos),
                    "evidence": ev,
                    "checked": True})
    if any(not c.get("checked") for c in out):
        notes.append("Some claims were not checked because the check ran out of time.")
    counts = {v: sum(1 for c in out if c["verdict"] == v) for v in VERDICTS}
    return {"claims": out, "summary": {"total": len(out), **counts},
            "meta": {"seconds": round(time.monotonic() - t0, 1), "notes": notes}}


def _public_claim(c: dict) -> dict:
    return {"start": c["start"], "end": c["end"], "claim": c["claim"], "sentence": c["sentence"],
            "cited": c["cited"], "citations": [{"text": x["text"], "refs": x["refs"], "missing": x["missing"]}
                                               for x in c.get("citations", [])]}


def _today() -> dict:
    t = time.localtime()
    return {"date-parts": [[t.tm_year, t.tm_mon, t.tm_mday]]}


def csl_from_record(rec: dict) -> dict:
    """CSL-JSON for a scholarly record (used by the browser for Copy citation)."""
    typ = {"journal-article": "article-journal", "article": "article-journal", "book": "book",
           "book-chapter": "chapter", "proceedings-article": "paper-conference", "posted-content": "article",
           "preprint": "article"}.get((rec.get("type") or "").lower(), "article-journal")
    if rec.get("source") == "arXiv":
        typ = "article"
    csl: dict = {"type": typ, "title": rec.get("title") or ""}
    names = rec.get("author_names") or []
    if names:
        csl["author"] = [{"family": n.split()[-1], "given": " ".join(n.split()[:-1])} if len(n.split()) > 1
                         else {"literal": n} for n in names[:20]]
    elif rec.get("authors"):
        given = rec.get("author_given") or []
        csl["author"] = [{"family": f, **({"given": given[i]} if i < len(given) and given[i] else {})}
                         for i, f in enumerate(rec["authors"][:20])]
    if rec.get("year"):
        csl["issued"] = {"date-parts": [[int(rec["year"])]]}
    if rec.get("container"):
        csl["container-title"] = rec["container"]
    if rec.get("publisher"):
        csl["publisher"] = rec["publisher"]
    if rec.get("doi"):
        csl["DOI"] = rec["doi"]
    if rec.get("url"):
        csl["URL"] = rec["url"]
    for k in ("volume", "issue", "page"):
        if rec.get(k):
            csl[k] = rec[k]
    return csl
