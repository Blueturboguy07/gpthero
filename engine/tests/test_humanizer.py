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
    monkeypatch.setattr(hz_core, "rewrite", lambda *a, **k: (_ for _ in ()).throw(RuntimeError("no LLM in this test")))
    r = hz_core.sentence_search(TEXT, sweeps=2, target_p=0.0)
    assert "council" not in r["text"]
    assert r["after"]["score"] < r["before"]["score"]
    assert r["swaps"] >= 2
    assert "12 buses" in r["text"] and r["text"].count("\n\n") == 1
