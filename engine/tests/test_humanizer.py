"""Humanizer core without an LLM and without the model: the text pieces, the content guard and the search loop."""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "features" / "humanizer"))
import hz_core  # noqa: E402

TEXT = ("The city council approved the new budget on Tuesday. It adds 12 buses to the fleet and repairs 3 bridges. "
        "Critics said the plan costs too much. \"We need the buses,\" the mayor said. Work starts in March 2025.\n\n"
        "Residents can read the full plan online. The council will vote again next year. Nobody expects a surprise.")


def test_sentences_join_back_to_the_text():
    parts = hz_core.split_sentences(TEXT)
    assert "".join(parts) == TEXT
    assert len(parts) >= 6


def test_parts_keep_whole_paragraphs():
    long = "\n\n".join(["word " * 120] * 12)
    parts = hz_core.parts_of(long)
    assert len(parts) >= 2
    assert all(hz_core.words(p) <= hz_core.PART_WORDS for p in parts)
    assert "\n\n".join(parts) == long.strip()


def test_content_guard():
    assert hz_core.keeps_content(TEXT, TEXT.replace("approved", "passed"))
    assert not hz_core.keeps_content(TEXT, "Too short.")
    assert not hz_core.keeps_content(TEXT, TEXT.replace("12", "many").replace("2025", "soon").replace("3 ", "some "))


def test_search_keeps_only_rewrites_that_lower_the_score(monkeypatch):
    """Fake detector: the score is the number of times the word 'council' appears. Fake LLM: one good and one bad rewrite."""
    monkeypatch.setattr(hz_core, "quick_score", lambda t: {"score": float(t.count("council")), "p": min(0.99, 0.3 * t.count("council")), "key": (float(t.count("council")), 0.0)})

    def fake_alternatives(text, sents, n=3):
        return [[s.strip().replace("council", "board"), s.strip() + " The council council."] for s in sents]

    monkeypatch.setattr(hz_core, "alternatives", fake_alternatives)
    monkeypatch.setattr(hz_core, "PRESCREEN_KEEP", 0)
    monkeypatch.setattr(hz_core, "rewrite", lambda *a, **k: (_ for _ in ()).throw(RuntimeError("no LLM in this test")))
    r = hz_core.sentence_search(TEXT, sweeps=2, target_p=0.0)
    assert "council" not in r["text"]
    assert r["after"]["score"] < r["before"]["score"]
    assert r["swaps"] >= 2
    assert "12 buses" in r["text"] and r["text"].count("\n\n") == 1


class _R:
    def __init__(self, content, model="anthropic/claude-sonnet-4-6"):
        self.content, self.model = content, model


def test_claude_edit_parses_text_and_lost(monkeypatch):
    monkeypatch.setattr(hz_core, "chat", lambda *a, **k: _R("<text>\n" + TEXT + "\n</text>\n<lost>\n- the date of the vote\n</lost>"))
    r = hz_core.claude_edit(TEXT, TEXT.replace("approved", "passed"))
    assert r["ok"] and r["text"] == TEXT and r["lost"] == ["the date of the vote"]
    monkeypatch.setattr(hz_core, "chat", lambda *a, **k: _R("<text>Too short.</text><lost>none</lost>"))
    cur = TEXT.replace("approved", "passed")
    r = hz_core.claude_edit(TEXT, cur)
    assert not r["ok"] and r["text"] == cur  # an answer that drops most of the text is not used


def test_review_loop_stops_when_human(monkeypatch):
    calls = {"n": 0}
    monkeypatch.setattr(hz_core, "humanize", lambda t: {"text": t + " a", "llm_calls": 1})
    monkeypatch.setattr(hz_core, "sentence_search", lambda t, deadline=None: {"text": t + " b", "calls": 1})
    monkeypatch.setattr(hz_core, "quick_score", lambda t: {"p": 0.9, "key": 0.0, "score": 0.0})
    monkeypatch.setattr(hz_core, "claude_edit", lambda o, c: {"text": c, "ok": True, "lost": [], "model": "m"})

    def scan(t):
        calls["n"] += 1
        return {"class": "human" if calls["n"] == 3 else "ai", "ai_probability": 0.9 - 0.3 * calls["n"], "confidence": "high"}

    monkeypatch.setattr(hz_core, "full_scan", scan)
    r = hz_core.review_loop("start")
    assert len(r["rounds"]) == 3 and r["scan"]["class"] == "human" and r["text"] == "start a b b"


def test_prescreen_keeps_the_least_ai_rewrite_of_each_sentence(monkeypatch):
    monkeypatch.setattr(hz_core, "PRESCREEN_KEEP", 1)
    monkeypatch.setattr(hz_core.backend, "score_logits", lambda texts: [float(len(t)) for t in texts])
    cands = [(0, "a long rewrite "), (0, "short "), (2, "xx "), (2, "x ")]
    assert sorted(hz_core.prescreen(["s0 ", "s1 ", "s2 "], cands)) == [(0, "short "), (2, "x ")]


# ---------------------------------------------------------------- the meaning check (founder, 2026-12-19)
class _J:
    def __init__(self, data=None, content=""):
        self.data, self.content, self.model = data, content, "anthropic/claude-sonnet-4-6"


POINTS = [{"point": "The council approved the budget on Tuesday", "quote": "approved the new budget on Tuesday"},
          {"point": "The plan adds 12 buses", "quote": "adds 12 buses"},
          {"point": "Critics said it costs too much", "quote": "Critics said the plan costs too much"}]


def test_points_need_a_real_quote_of_the_original(monkeypatch):
    pts = POINTS + [{"point": "Made up", "quote": "words that are not in the text"}]
    monkeypatch.setattr(hz_core, "chat", lambda *a, **k: _J({"points": pts}))
    assert hz_core.meaning_points(TEXT) == POINTS


def test_a_flag_counts_only_with_its_evidence(monkeypatch):
    rewrite = TEXT.replace("approved", "voted down")
    verdicts = {"points": [
        {"n": 1, "verdict": "changed", "quote": "voted down the new budget", "original": "approved the new budget", "why": "reversed"},  # evidence in the rewrite: counts
        {"n": 2, "verdict": "changed", "quote": "adds twelve trams", "why": "?"},  # quote not in the rewrite: dropped
        {"n": 3, "verdict": "missing", "why": "?"}],  # the original words are still there: dropped
        "unclear": [{"quote": "Nobody expects a surprise.", "why": "odd"}, {"quote": "Invented sentence here.", "why": "?"}]}
    monkeypatch.setattr(hz_core, "chat", lambda *a, **k: _J(verdicts))
    c = hz_core.check_meaning(TEXT, rewrite, POINTS)
    assert c["total"] == 3 and c["kept"] == 2
    assert [i["kind"] for i in c["issues"]] == ["changed", "unclear"]


def test_numbers_are_checked_by_code_and_layout_is_not(monkeypatch):
    monkeypatch.setattr(hz_core, "chat", lambda *a, **k: _J({"points": [], "unclear": []}))
    c = hz_core.check_meaning(TEXT, TEXT.replace("12 buses", "some buses").replace("3 bridges", "three bridges"), POINTS)
    assert [i["line"] for i in c["issues"]] == ["The number 12 is missing."]
    listed = "Plan:\n1. Buses for the late-17th-century line.\n2. Bridges."
    assert hz_core.check_meaning(listed, "Plan: buses for the late 1600s line, and bridges.", [])["issues"] == []


def test_review_repairs_only_when_the_check_finds_a_problem(monkeypatch):
    calls = []
    def fake(messages, **k):
        calls.append(messages[0]["content"][:20])
        return _J({"points": [], "unclear": []})
    monkeypatch.setattr(hz_core, "chat", fake)
    r = hz_core.review_meaning(TEXT, TEXT, POINTS)
    assert r["text"] == TEXT and not r["changed"] and r["lost"] == [] and len(calls) == 1  # one check, no repair


def test_review_keeps_the_repair_only_when_it_leaves_fewer_problems(monkeypatch):
    broken = TEXT.replace("12 buses", "some buses")
    def fake(messages, **k):
        if messages[0]["content"].startswith("You get an ORIGINAL"):
            return _J(content="<text>\n" + TEXT + "\n</text>")
        return _J({"points": [], "unclear": []})
    monkeypatch.setattr(hz_core, "chat", fake)
    r = hz_core.review_meaning(TEXT, broken, POINTS)
    assert r["text"] == TEXT and r["fixed"] == ["The number 12 is missing."] and r["lost"] == []
    def worse(messages, **k):
        if messages[0]["content"].startswith("You get an ORIGINAL"):
            return _J(content="<text>\n" + broken.replace("3 bridges", "bridges") + "\n</text>")
        return _J({"points": [], "unclear": []})
    monkeypatch.setattr(hz_core, "chat", worse)
    r = hz_core.review_meaning(TEXT, broken, POINTS)
    assert r["text"] == broken and r["fixed"] == [] and r["lost"] == ["The number 12 is missing."]
