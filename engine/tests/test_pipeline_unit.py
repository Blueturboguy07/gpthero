"""Pipeline logic with a fake model (no weights needed): windows for long texts, offsets, segmentation."""
from litmus_engine import detect as D, segment


class FakeBackend:
    """Logit +4 for text that contains the marker word, -4 otherwise; one token per word."""
    calls = 0

    def count_tokens(self, texts):
        return [len(t.split()) for t in texts]

    def score_logits(self, texts):
        FakeBackend.calls += len(texts)
        return [4.0 if "zebra" in t else -4.0 for t in texts]


HUMAN = "The river rose after the long rain and the town watched it climb the stone wall. "
AI = "The zebra project shows how teams can align their goals and deliver measurable results. "


def test_short_doc_one_window():
    text = (HUMAN * 3).strip() + "\n\n" + (AI * 3).strip()
    r = D.detect(text, {}, backend=FakeBackend())
    assert r["document"]["windows"] == 1
    for s in r["sentences"]:
        assert text[s["start"]:s["end"]] == s["text"]
    assert len(r["paragraphs"]) == 2
    hp, ap = r["paragraphs"]
    assert ap["ai_probability"] > hp["ai_probability"]


def test_long_doc_uses_windows():
    text = " ".join([HUMAN * 40, AI * 40])  # about 1200 words, more than one 1000-token window
    r = D.detect(text, {"sentences": True}, backend=FakeBackend())
    assert r["document"]["windows"] >= 2
    first = r["sentences"][0]["ai_probability"]
    last = r["sentences"][-1]["ai_probability"]
    assert last > first


def test_pack_windows_cover_everything():
    ntok = [30] * 100
    wins = D.pack_windows(0, 100, ntok, 300)
    covered = set()
    for a, b in wins:
        assert sum(ntok[a:b]) + (b - a) <= 300 or b - a == 1
        covered.update(range(a, b))
    assert covered == set(range(100))
    assert wins[0][0] == 0 and wins[-1][1] == 100


def test_segment_offsets_and_abbreviations():
    t = "Dr. Smith arrived at 3.15 p.m. on Monday. He said: \"We start now.\" Then he left!\n\nA new paragraph."
    s = segment.sentences(t)
    assert [x.text for x in s] == ["Dr. Smith arrived at 3.15 p.m. on Monday.", "He said: \"We start now.\"",
                                   "Then he left!", "A new paragraph."]
    assert [x.paragraph for x in s] == [0, 0, 0, 1]
    for x in s:
        assert t[x.start:x.end] == x.text


def test_a_text_in_another_script_is_not_called_too_short():
    import pytest
    for text in ("Городской совет утвердил новый бюджет во вторник. " * 40, "市议会周二批准了新的预算。" * 40, "वह कल आया और स्कूल बंद है। " * 40, "Совет."):
        with pytest.raises(D.DetectError) as e:
            D.validate(text)
        assert (e.value.code, e.value.details["other_script"]) == ("text_too_short", True) and "made for English" in e.value.message
    for text in ("Too short, naïve Äußerung.", "Ngôn ngữ tiếng Việt", "12 34", ""):
        with pytest.raises(D.DetectError) as e:
            D.validate(text)
        assert "at least" in e.value.message and "other_script" not in e.value.details
    D.validate("The council said да and nothing else about the plan. " * 10 + "Городской совет. " * 90)  # enough English


def test_validate_limits():
    import pytest
    with pytest.raises(D.DetectError) as e:
        D.validate("short text")
    assert e.value.code == "text_too_short"
