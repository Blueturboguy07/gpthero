"""Humanizer core without an LLM and without the model: the text pieces, the content guard and the search loop."""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "features" / "humanizer"))
import hz_core  # noqa: E402
import pytest  # noqa: E402


@pytest.fixture(autouse=True)
def cpu_path(monkeypatch):
    """These tests use a fake detector: pin the CPU settings of the search (on_gpu would look at the real model)."""
    monkeypatch.setenv("LITMUS_HZ_GPU", "0")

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
    monkeypatch.setattr(hz_core, "quick_scores", lambda ts: [hz_core.quick_score(t) for t in ts])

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


def test_headings_are_their_own_sentence():
    t = "Before the Box\n\nTo understand it, look. Cargo came in.\nA new line.  End."
    parts = hz_core.split_sentences(t)
    assert "".join(parts) == t
    assert parts[0] == "Before the Box\n"


def test_content_guard_keeps_paragraphs():
    assert not hz_core.keeps_content(TEXT, TEXT.replace("\n\n", " "))


def test_scores_ignore_curly_quotes():
    assert hz_core.norm("it’s “ok”") == "it's \"ok\""


def test_review_parts_get_exactly_their_original_paragraphs(monkeypatch):
    monkeypatch.setattr(hz_core, "REVIEW_PART_WORDS", 40)
    orig = "\n\n".join(f"Paragraph {k} " + "word " * 30 for k in range(5))
    cur = orig.replace("word", "term")
    jobs = hz_core._align(orig, cur)
    assert jobs and len(jobs) == 5
    for k, (o, b, _) in enumerate(jobs):
        assert o.startswith(f"Paragraph {k} ") and o.count("Paragraph") == 1 and b.startswith(f"Paragraph {k} ")
    assert hz_core._align(orig, cur.replace("\n\n", " ", 1)) is None


def test_review_never_doubles_text(monkeypatch):
    """The editor pasting extra paragraphs in (the bug of 2026-12-20) is refused: the part stays as it was."""
    class R:
        model = "m"
        content = "<text>\nOne two three four.\n\nPasted original paragraph here.\n</text>\n<lost>\nnone\n</lost>"
    monkeypatch.setattr(hz_core, "chat", lambda *a, **k: R())
    out = hz_core.claude_edit("One two three four.", "One two three four.")
    assert out["ok"] is False and out["text"] == "One two three four."
