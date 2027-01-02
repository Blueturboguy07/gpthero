"""Humanizer core without an LLM and without the model: the text pieces, the content guard and the search loop."""
import json
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "features" / "humanizer"))
import hz_core  # noqa: E402
import pytest  # noqa: E402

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


def test_swedish_and_finnish_quotes():
    # The same mark ” opens and closes a quotation.
    for text, n in (("Han gick hem. ”Jag är trött”, sa han. ”Kom nu!” ropade hon. ”Åh nej”, sa han. Sedan gick de.", 5),
                    ("Hon sa: ”Det är sent.” ”Ja”, sa han. Det var ”bra” i går. Ord som t.ex. ”bra” finns.", 4),
                    ("Hän lähti. ”Olen väsynyt”, hän sanoi. ”Äiti tulee”, sanoi poika.", 3),
                    ("She left. “I am tired,” he said. “Go.” Then he slept. He said “no.” ’Tis so.", 5)):
        parts = hz_core.split_sentences(text)
        assert "".join(parts) == text and len(parts) == n, parts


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


# ---------------------------------------------------------------- no Claude call is paid two times (Dec 31, 2026)
def _review_model(monkeypatch, repairs, fail=()):
    """Claude for run_step("review"): `repairs` are the texts of the repair calls, one after the other. The calls with a
    number in `fail` are refused (publik is busy). Returns the kinds of the calls that were paid."""
    from llm_provider import LLMError
    paid, seen, left = [], [0], list(repairs)
    def fake(messages, **k):
        seen[0] += 1
        if seen[0] in fail:
            raise LLMError("llm_unavailable", "busy", 503)
        kind = {"You list": "points", "You comp": "check"}.get(messages[0]["content"][:8], "repair")
        paid.append(kind)
        if kind == "repair":
            return _J(content=f"<text>\n{left.pop(0) if len(left) > 1 else left[0]}\n</text>")
        return _J({"points": POINTS if kind == "points" else [], "unclear": []})
    monkeypatch.setattr(hz_core, "chat", fake)
    return paid


def _review_like_the_web_app(text, points=None, review=None):
    """One request for each Claude call. A busy answer: the same request again, with the notes of the last answer."""
    review, busy = review or {}, 0
    for _ in range(30):
        try:
            a = hz_core.run_step(TEXT, text, "review", 1, points, json.loads(json.dumps(review)))
        except hz_core.LLMError:
            busy += 1
            continue
        review = a["review"]
        if not a.get("partial"):
            return a, busy
    raise AssertionError("the review does not end")


BROKEN = TEXT.replace("12 buses", "some buses").replace("3 bridges", "bridges")
HALF = TEXT.replace("3 bridges", "bridges")


def test_a_review_in_single_calls_is_the_same_review(monkeypatch):
    paid = _review_model(monkeypatch, [HALF, TEXT])
    whole, n = hz_core.run_step(TEXT, BROKEN, "review"), len(paid)
    paid = _review_model(monkeypatch, [HALF, TEXT])
    single, _ = _review_like_the_web_app(BROKEN)
    assert paid == ["points", "check", "repair", "check", "repair", "check"] and n == 6
    for k in ("text", "changed", "lost", "fixed", "points", "points_total", "points_kept"):
        assert single[k] == whole[k], k
    assert "review" not in whole  # an old page gets the answer that it knows


def test_a_busy_answer_does_not_start_the_review_again(monkeypatch):
    # Busy: the first repair three times, then a check (it tries once more by itself before the app sees the error).
    paid = _review_model(monkeypatch, [HALF, TEXT], fail=(3, 4, 5, 7, 8))
    a, busy = _review_like_the_web_app(BROKEN)
    assert busy == 4 and a["text"] == TEXT
    assert paid == ["points", "check", "repair", "check", "repair", "check"]


def test_the_same_text_is_not_reviewed_again(monkeypatch):
    paid = _review_model(monkeypatch, [HALF, TEXT])
    first, _ = _review_like_the_web_app(BROKEN)
    paid.clear()
    again, _ = _review_like_the_web_app(first["text"], first["points"], first["review"])
    assert paid == [] and again["text"] == TEXT and again["lost"] == [] and again["points_kept"] == 3
    # A repair that did not help is not asked again. (Temperature 0: the answer is the same.)
    paid = _review_model(monkeypatch, [BROKEN.replace("budget", "plan")])
    first, _ = _review_like_the_web_app(BROKEN)
    assert paid == ["points", "check", "repair", "check"] and first["text"] == BROKEN
    again, _ = _review_like_the_web_app(BROKEN, first["points"], first["review"])
    assert len(paid) == 4 and again["lost"] == first["lost"] == ["The number 12 is missing.", "The number 3 is missing."]
    # Another text gets a full review, with the same points.
    paid.clear()
    _review_like_the_web_app(HALF, first["points"], first["review"])
    assert paid[0] == "check"


def test_a_repair_that_was_not_tried_yet_still_runs(monkeypatch):
    monkeypatch.setattr(hz_core, "REPAIR_PASSES", 1)
    paid = _review_model(monkeypatch, [HALF])
    first, _ = _review_like_the_web_app(BROKEN)
    assert first["text"] == HALF and first["lost"]
    paid = _review_model(monkeypatch, [TEXT])
    again, _ = _review_like_the_web_app(HALF, first["points"], first["review"])
    assert paid == ["repair", "check"] and again["text"] == TEXT  # only the check that exists is saved


def test_notes_of_another_text_or_shape_start_a_new_review(monkeypatch):
    key = hz_core._review_key(TEXT, TEXT)
    for sent in ({"key": "x"}, {"key": key}, {"key": key, "points": 3, "passes": "a"}, {"key": key, "points": None, "passes": 0, "stuck": 0, "done": 0, "check": {"issues": 1}}):
        paid = _review_model(monkeypatch, [TEXT])
        a, _ = _review_like_the_web_app(TEXT, POINTS, sent)
        assert paid == ["check"] and a["text"] == TEXT


@pytest.mark.parametrize("code", ["insufficient_credit", "daily_cap_reached"])
def test_no_credit_in_a_sweep_is_an_error_and_not_no_better_sentences(monkeypatch, code):
    from llm_provider import LLMError
    text = " ".join(f"Sentence number {i} is long enough to be rewritten by the model here." for i in range(20))
    monkeypatch.setattr(hz_core, "quick_score", lambda t: {"score": 1.0, "p": 0.9, "logit": 1.0, "key": 1.0 - t.count("better")})
    monkeypatch.setattr(hz_core, "score_many", lambda ts: [hz_core.quick_score(t) for t in ts])
    monkeypatch.setattr(hz_core.backend, "score_logits", lambda ts: [1.0] * len(ts))
    calls = []
    def poor(answers):
        calls.clear()
        def fake(messages, **k):
            calls.append(1)
            if len(calls) > answers:
                raise LLMError(code, "no credit", 402)
            return _J({"items": [{"n": 1, "rewrites": ["This is a better sentence that the model made for us."]}]})
        monkeypatch.setattr(hz_core, "chat", fake)
    poor(0)
    with pytest.raises(LLMError) as e:
        hz_core.run_step(text, text, "sweep")
    assert e.value.code == code
    poor(1)  # the sentence that was paid is kept; the next step says it
    assert hz_core.run_step(text, text, "sweep")["swaps"] == 1


def test_a_sweep_that_publik_refused_is_busy_and_not_no_better_sentences(monkeypatch):
    # Else the run goes on, and the person pays for a Claude review of a text that no sweep improved.
    import pytest
    from llm_provider import LLMError
    text = " ".join(f"Sentence number {i} is long enough to be rewritten by the model here." for i in range(20))
    monkeypatch.setattr(hz_core, "quick_score", lambda t: {"score": 1.0, "p": 0.9, "logit": 1.0, "key": 1.0})
    monkeypatch.setattr(hz_core, "score_many", lambda ts: [hz_core.quick_score(t) for t in ts])
    monkeypatch.setattr(hz_core.backend, "score_logits", lambda ts: [1.0] * len(ts))
    seen = []
    def fake(answers):
        seen.clear()
        def chat(messages, **k):
            seen.append(1)
            if len(seen) > answers:
                raise LLMError("llm_unavailable", "busy", 503)
            return _J({"items": []})
        monkeypatch.setattr(hz_core, "chat", chat)
    fake(0)
    with pytest.raises(LLMError) as e:
        hz_core.run_step(text, text, "sweep")
    assert e.value.code == "llm_unavailable"
    fake(1)  # one call was answered: the sweep ends as before
    assert hz_core.run_step(text, text, "sweep")["changed"] is False


def test_a_text_with_no_usable_point_does_not_start_again(monkeypatch):
    # No quote is in the text, so it has no points: the empty list must stay known.
    text = "The city approved a new budget on Tuesday, and 3 bridges get repairs. " * 700
    calls = []
    monkeypatch.setattr(hz_core, "chat", lambda m, **k: calls.append(1) or _J({"points": [{"point": "x", "quote": "not in the text"}]}))
    review = {}
    for _ in range(4):
        a = hz_core.run_step(text, text, "review", 1, None, json.loads(json.dumps(review)))
        review = a["review"]
    assert len(calls) == 1 and not a.get("partial")


# ---------------------------------------------------------------- quotation marks and other scripts (Dec 31, 2026)
@pytest.mark.parametrize("text", [
    "“We need the buses.” |The mayor left. |“Really?” |She nodded.",
    "\"We need the buses.\" |The mayor left. |(It was late.) |\"Go home.\")  |He did.",
    "He said: ‘Stop.’ |‘Why?’ |Nobody knew. |(“Ask her.”) |So he did.",
    "“Well…” |He stopped. |“That is “all.”” |Then he left.",
    "Er rief: „Halt!“ |„Warum?“ |Über uns war Licht. |‚Gut.‘ |Dann ging er.",
    "»Halt!« |»Warum?« |Er ging. |»Gut.« |Dann war Ruhe.",
    "« Bonjour. » |« Ça va ? » |Écoutez-moi. |Il part. |« Oui. » |Elle reste.",
    "«Hola.» |“¿Qué tal?” |Él se fue. |«Bien.» |¿Y ella?",
    "“We need the buses,” the mayor said. |He said “yes”. |The “new” plan (see p. 3) works.",
    "He likes sweets, e.g. “candy” and “cake”. |She does not. |“No.” |“why?” |He left.\n|“so what,” she said.",
    "Il aime les mots, p. ex. « doux » et « amer ». |« Oui. » |Er mag Wörter wie z.B. »süß« und »sauer«.",
])
def test_a_sentence_ends_before_its_closing_quote(text):
    want = text.split("|")
    assert hz_core.split_sentences("".join(want)) == want


def test_an_english_text_has_the_same_pieces_as_before():
    import random
    old, r = re.compile(r"(?<=[.!?])[\"')\]]?\s+(?=[A-Z\"'(\[])"), random.Random(7)
    bits = ["The plan works", "it's late", "Anna", "3 buses", "see e.g. Smith", "J. Smith", "www.a.com", "one, two", "Wait", "ça va"]
    ends = [". ", "! ", "? ", "... ", "… ", ".\n", ".\n\n", ", ", " - ", ": ", ".", "\u00a0! ", "\n1. "]
    for _ in range(50):
        text = "".join(r.choice(bits) + r.choice(ends) for _ in range(40))
        cuts = [0, *(m.end() for m in old.finditer(text)), len(text)]
        assert hz_core.split_sentences(text) == [text[a:b] for a, b in zip(cuts, cuts[1:]) if text[a:b]]


def test_a_rewritten_quotation_keeps_its_marks(monkeypatch):
    sents = ["“We need the buses.” ", "\"We need them now,\" he said. ", "He needs the buses now. "]
    answers = ["\"We want the buses.\"", "\"We want them now,\" he said.", "\"He wants the buses now.\""]
    monkeypatch.setattr(hz_core, "chat", lambda m, **k: _J({"items": [{"n": i + 1, "rewrites": [a]} for i, a in enumerate(answers)]}))
    assert hz_core.alternatives("", sents) == [[answers[0]], [answers[1]], ["He wants the buses now."]]


def test_a_text_that_starts_or_ends_with_a_quotation_keeps_its_marks(monkeypatch):
    text = "\"We need the buses,\" the mayor said. Nobody had a question, so he left with the words: \"We will see.\""
    monkeypatch.setattr(hz_core, "chat", lambda m, **k: _J(content=text))
    assert hz_core.rewrite(text, "plain") == text
    monkeypatch.setattr(hz_core, "chat", lambda m, **k: _J(content=f"<text>\n{text}\n</text>"))
    assert hz_core.repair_meaning(text, text.replace("Nobody", "Somebody"), [{"kind": "number", "line": "x"}]) == text
    monkeypatch.setattr(hz_core, "chat", lambda m, **k: _J(content='"The plan works."'))
    assert hz_core.rewrite("The plan is good.", "plain") == "The plan works."


SCRIPTS = {
    "Russian": ["Город утвердил новый бюджет во вторник.", "Мэр обещал отремонтировать мосты в г. Туле до зимы.", "Критики говорят, что план слишком дорогой."],
    "Ukrainian": ["Місто затвердило новий бюджет.", "Мер обіцяв полагодити п'ять мостів до зими.", "Критики кажуть, що план дорогий."],
    "Chinese": ["市议会在星期二批准了新的预算。", "市长答应在冬天以前修好旧桥。", "批评者说：“这个计划太贵了。”"],
    "Japanese": ["市議会は火曜日に新しい予算を承認した。", "市長は冬までにiPhoneで橋を直すと約束した。", "批判する人は「高すぎる」と言う。"],
    "Arabic": ["وافق مجلس المدينة على الميزانية الجديدة.", "وعد رئيس البلدية بإصلاح الجسور القديمة.", "يقول النقاد إن الخطة مكلفة جدا."],
    "Hindi": ["नगर परिषद ने मंगलवार को नया बजट मंज़ूर किया।", "महापौर ने पुराने पुल ठीक करने का वादा किया।", "आलोचक कहते हैं कि योजना बहुत महँगी है।"],
    "Greek": ["Το συμβούλιο ενέκρινε τον νέο προϋπολογισμό.", "Ο δήμαρχος υποσχέθηκε να επισκευάσει τις γέφυρες.", "Οι επικριτές λένε ότι το σχέδιο είναι ακριβό."],
}


@pytest.mark.parametrize("name", SCRIPTS)
def test_the_meaning_check_works_in_every_script(monkeypatch, name):
    sents, sep = SCRIPTS[name], "" if name in ("Chinese", "Japanese") else " "
    tail = " The mayor will show the plan to the city in the old hall next week, and everybody can ask him a question there." * 2
    original, rewrite, asked = sep.join(sents) + tail, sep.join([sents[0], sents[2]]) + tail, []

    def fake(messages, **k):
        system, user = messages[0]["content"], messages[1]["content"]
        if system.startswith("You list"):
            quotes = [*(s[1:-2] for s in sents), sents[0][:6] + "x" + sents[0][6:-1]]  # the last quote is not in the text
            return _J({"points": [{"point": "p", "quote": q} for q in quotes]})
        asked.append(user)
        if system.startswith("You comp"):
            assert "English" not in system
            gone = sents[1] not in user.split("REWRITE:")[1]
            return _J({"points": [{"n": 2, "verdict": "missing" if gone else "kept"}], "unclear": []})
        return _J(content=f"<text>\n{original}\n</text>")

    monkeypatch.setattr(hz_core, "chat", fake)
    r = hz_core.review_meaning(original, rewrite)
    assert (r["total"], r["kept"], r["found"], r["text"]) == (3, 3, 1, original)
    points = asked[0].split("\n\nREWRITE:")[0]
    assert [points.count(s[1:-2]) for s in sents] == [1, 1, 1]  # each point carries its own sentence, not the whole text


def test_many_empty_lines_are_cut_fast():
    import time
    t = time.time()
    assert hz_core._context("The plan works", "The plan works. " * 99 + "\n" * 40000 + "1 The end.").startswith("The plan works.")
    assert time.time() - t < 2  # 11 s before


def test_a_greek_letter_does_not_hide_an_accent_of_two_characters():
    assert hz_core._found("le cafe\u0301 est bon", "Le cafe\u0301 est bon, \u03b1 = 0,05.")
    assert hz_core._found("\u0439\u043e\u0434", "\u0438\u0306\u043e\u0434")  # the same Russian word, written in two ways


def test_a_latin_text_is_looked_up_as_before():
    old = lambda t: " ".join(re.findall(r"[a-z0-9']+", t.lower().replace("\u2019", "'").replace("\u2018", "'").replace("\u201c", '"').replace("\u201d", '"')))
    for t in (TEXT, "L’été à Besançon: «Ça coûte 3,50 €»", "Cafe\u0301 u\u0308ber Straße, İzmir, ¿Él? Điều ước", "I ❤️ it, 1️⃣ ﬁrst ² ½ x₂ ™ → “ok”", "𝐁ig ｗide 10 Å ˢᵗ"):
        assert hz_core._norm(t) == old(t)
        assert not hz_core._other_script(t)


# ---------------------------------------------------------------- sentences in other languages (Dec 31, 2026)
LANGS = {
    "Russian": "Город утвердил новый бюджет. |Мэр обещал отремонтировать мосты в г. Туле до зимы! |Это дорого? |А. С. Петров говорит, что да. |«Мы увидим», сказал он.",
    "Ukrainian": "Місто затвердило новий бюджет. |Її мер обіцяв полагодити мости до зими… |Чи це дорого? |Є багато питань.",
    "Greek": "Το συμβούλιο ενέκρινε τον προϋπολογισμό. |Άλλοι λένε ότι είναι ακριβό! |Είναι αλήθεια; |Ο δήμαρχος δεν απάντησε.",
    "Arabic": "وافق المجلس على الميزانية الجديدة. |هل الخطة مكلفة جدا؟ |يقول د. أحمد إنها مكلفة. |سنرى.",
    "Hindi": "परिषद ने नया बजट मंज़ूर किया। |क्या यह बहुत महँगा है? |महापौर ने उत्तर नहीं दिया।",
    "Chinese": "市议会批准了新的预算。|这个计划太贵了吗？！|市长说：“我们会看到。”|他走了。|“这很好。”|大家都同意。",
    "Japanese": "市議会は予算を承認した。|高すぎる？ |市長は答えなかった！",
    "Korean": "시의회는 새 예산을 승인했다. |너무 비싼가? |시장은 대답하지 않았다.",
    "French": "Le conseil a voté le budget. |À la fin, tout le monde est parti. |Écoutez M. Élie Roux. |Où est le maire ? |Étonnant !",
    "Spanish": "El consejo aprobó el plan. |¿Es muy caro? |¡Sí! |Él no respondió.",
    "German": "Der Rat hat den Plan beschlossen. |Über die Kosten spricht niemand. |Ärgerlich ist das für uns.",
    "Polish": "Rada przyjęła budżet. |Świat patrzy. |Łódź czeka na nowe mosty.",
}


@pytest.mark.parametrize("name", LANGS)
def test_a_sentence_ends_in_every_language(name):
    want = LANGS[name].split("|")
    assert hz_core.split_sentences("".join(want)) == want


@pytest.mark.parametrize("name", LANGS)
def test_a_sweep_does_not_lose_sentences(monkeypatch, name):
    """Fake LLM: it writes only the first part of a "sentence" that holds more than one. The detector likes short texts."""
    text = " ".join([LANGS[name].replace("|", "")] * 3)
    score = lambda t: {"score": len(t), "p": 0.9, "logit": 0.0, "key": len(t)}
    monkeypatch.setattr(hz_core, "quick_score", score)
    monkeypatch.setattr(hz_core.backend, "score_logits", lambda ts: [1.0] * len(ts))

    def fake(messages, **k):
        if "SENTENCES:" not in messages[1]["content"]:
            return _J(content=messages[1]["content"][: len(text) // 2])  # the rewrite of the whole text
        items = re.findall(r"(?m)^(\d+)\. (.*)$", messages[1]["content"].split("SENTENCES:\n")[1])
        one = lambda s: sum(x.strip() in s for x in LANGS[name].split("|")) < 2
        return _J({"items": [{"n": int(n), "rewrites": [s if one(s) else s[: len(s) * 6 // 10]]} for n, s in items]})

    monkeypatch.setattr(hz_core, "chat", fake)
    out = hz_core.sweep_once(text)["text"]
    assert [x for x in LANGS[name].split("|") if out.count(x.strip()) < 3] == []


def test_a_rewrite_that_drops_sentences_is_not_used(monkeypatch):
    def first(src, answer):
        monkeypatch.setattr(hz_core, "chat", lambda m, **k: _J({"items": [{"n": 1, "rewrites": [answer]}]}))
        return hz_core.alternatives("", [src])[0]
    # No capital letters and no sentence marks that the code knows: the piece holds more than one sentence.
    low = "the council voted. nobody was glad. the mayor left early. we all went home then. it was late."
    assert first(low, "the council voted and the mayor left early, so we all went home.") == []
    assert first(low, "the council voted. no one was glad. the mayor left. we went home. it was late.") != []
    # A script without spaces: half of the characters are gone.
    chinese = "市议会在星期二批准了新的预算，市长答应在冬天以前修好所有的旧桥和学校"
    assert first(chinese, "市议会批准了预算") == []
    assert first(chinese, "市议会星期二通过了新预算，市长说冬天以前会修好旧桥和学校") != []
    assert not hz_core.keeps_content(chinese, chinese[:12])
    # One English sentence can still become short, and a short form is no sentence end.
    assert first("The U.S. and the U.K. signed the new treaty on trade and travel today.", "The two countries signed it today.") != []


def test_the_page_and_the_engine_know_the_same_number_of_rounds(monkeypatch):
    """The page runs up to MAX_ROUNDS rounds. The engine refuses a higher round."""
    import asyncio
    from features.humanizer import router
    from litmus_engine.detect import DetectError

    page = (Path(__file__).parents[2] / "web/lib/scan/humanizer-run.ts").read_text()
    assert f"export const MAX_ROUNDS = {hz_core.MAX_ROUNDS};" in page
    monkeypatch.setattr(hz_core, "run_step", lambda original, text, step, round_no, *_: {"round": round_no})
    ask = lambda n: asyncio.run(router.step(router.StepRequest(original=TEXT * 9, text=TEXT * 9, step="sweep", round=n)))
    assert ask(10) == {"round": 10}
    with pytest.raises(DetectError, match="1 to 10"):
        ask(11)
