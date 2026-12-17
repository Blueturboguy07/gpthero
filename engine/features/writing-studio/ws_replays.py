"""Writing replay logs: validation, a compact digest of the edit log, and the Investigate chat.

An event is {t: ms since started_at, p: offset before the change, d: deleted text, i: inserted text,
v: how (type, paste, drop, cut, undo, redo, suggestion, load, other), s: session index}.
The digest lists the facts that the Investigate chat may cite (sessions, pastes, large deletions,
typing totals), so the answer stays grounded in the log.
"""
from __future__ import annotations

import json

from llm_provider import chat

import ws_store

MAX_EVENTS = 250_000
MAX_TEXT = 200_000
PASTE_KINDS = ("paste", "drop")


def validate(body: dict) -> str | None:
    ev = body.get("events")
    if not isinstance(ev, list):
        return "`events` must be a list."
    if len(ev) > MAX_EVENTS:
        return f"At most {MAX_EVENTS:,} events."
    for e in ev[:5] + ev[-5:]:
        if not isinstance(e, dict) or not isinstance(e.get("t"), (int, float)) or not isinstance(e.get("p"), int):
            return "Each event needs numbers `t` and `p`."
    for k in ("text", "base_text", "title"):
        v = body.get(k)
        if v is not None and not isinstance(v, str):
            return f"`{k}` must be a string."
    if len(body.get("text") or "") > MAX_TEXT or len(body.get("base_text") or "") > MAX_TEXT:
        return f"At most {MAX_TEXT:,} characters of text."
    if not isinstance(body.get("sessions", []), list):
        return "`sessions` must be a list."
    return None


def _mm(ms: float) -> str:
    s = int(ms // 1000)
    return f"{s // 60}:{s % 60:02d}"


def digest(rec: dict) -> dict:
    events = rec.get("events") or []
    typed = pasted = deleted = 0
    pastes = []
    deletes = []
    accepts = 0
    undo = 0
    sessions: dict[int, dict] = {}
    active_ms = 0
    last_t = None
    doc_len = len(rec.get("base_text") or "")
    for idx, e in enumerate(events):
        t = float(e.get("t", 0))
        ins = e.get("i") or ""
        dl = e.get("d") or ""
        v = e.get("v") or "type"
        s = int(e.get("s", 0))
        ss = sessions.setdefault(s, {"session": s + 1, "start": t, "end": t, "events": 0, "typed_chars": 0, "pasted_chars": 0})
        ss["end"] = t
        ss["events"] += 1
        if last_t is not None and 0 <= t - last_t < 5 * 60_000:
            active_ms += t - last_t
        last_t = t
        if v in PASTE_KINDS:
            pasted += len(ins)
            ss["pasted_chars"] += len(ins)
            if len(ins.strip()) >= 20:
                pastes.append({
                    "n": len(pastes) + 1,
                    "event": idx,
                    "at": _mm(t),
                    "minute": round(t / 60000, 1),
                    "chars": len(ins),
                    "words": len(ins.split()),
                    "position": f"{round(100 * e.get('p', 0) / max(1, doc_len))}% into the document",
                    "preview": ins.strip()[:240],
                })
        elif v == "suggestion":
            accepts += 1
        elif v in ("undo", "redo"):
            undo += 1
        elif v != "load":
            typed += len(ins)
            ss["typed_chars"] += len(ins)
        deleted += len(dl)
        if len(dl) >= 150:
            deletes.append({"event": idx, "at": _mm(t), "chars": len(dl), "preview": dl.strip()[:160]})
        doc_len += len(ins) - len(dl)
    text = rec.get("text") or ""
    total_in = typed + pasted
    out = {
        "title": rec.get("title"),
        "final_words": len(text.split()),
        "final_chars": len(text),
        "starting_text_chars": len(rec.get("base_text") or ""),
        "events": len(events),
        "active_minutes": round(active_ms / 60000, 1),
        "span_minutes": round((float(events[-1]["t"]) - float(events[0]["t"])) / 60000, 1) if events else 0,
        "typed_chars": typed,
        "pasted_chars": pasted,
        "paste_share_percent": round(100 * pasted / total_in) if total_in else 0,
        "deleted_chars": deleted,
        "accepted_suggestions": accepts,
        "undo_redo": undo,
        "sessions": [
            {**v, "start": _mm(v["start"]), "end": _mm(v["end"])} for _, v in sorted(sessions.items())
        ],
        "pastes": pastes[:25],
        "large_deletions": deletes[:15],
    }
    return out


INVESTIGATE_SYSTEM = """You help a reader understand how a document was written. You get facts from its writing replay log
(edits, pastes, sessions, timings) and, when present, a typing analysis that GPTHero computed with a heuristic.
Rules:
- Ground every statement in the log facts. Cite them, for example "paste #2 at 21:04 (58 words)" or "session 3".
- Typing patterns and pastes are signals, not proof. Never say that the text is AI-written or that the author cheated.
  Say what the log shows and what an honest explanation could be (for example a paste from the author's own notes).
- When the log has no facts for the question, say so.
- Be brief: at most 8 sentences or a short list."""


def investigate_messages(rec: dict, question: str, history: list, analysis: dict | None) -> list[dict]:
    facts = digest(rec)
    ctx = "Log facts (JSON):\n" + json.dumps(facts, ensure_ascii=False)
    if isinstance(analysis, dict):
        ctx += "\n\nTyping analysis (heuristic, JSON):\n" + json.dumps(analysis, ensure_ascii=False)[:2500]
    text = rec.get("text") or ""
    ctx += "\n\nFinal text (start):\n<<<\n" + text[:3000] + ("\n..." if len(text) > 3000 else "") + "\n>>>"
    msgs = [
        {"role": "system", "content": INVESTIGATE_SYSTEM},
        {"role": "user", "content": ctx},
        {"role": "assistant", "content": "I have the log. What would you like to know?"},
    ]
    for h in (history or [])[-8:]:
        if isinstance(h, dict) and h.get("role") in ("user", "assistant") and isinstance(h.get("content"), str):
            msgs.append({"role": h["role"], "content": h["content"][:3000]})
    msgs.append({"role": "user", "content": question.strip()[:1500]})
    return msgs


def info() -> dict:
    return ws_store.info()
