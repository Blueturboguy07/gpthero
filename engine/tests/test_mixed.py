"""Mixed documents: a human paragraph joined with AI paragraphs."""


def _part_means(j, cut):
    a = [s["ai_probability"] for s in j["sentences"] if s["start"] < cut]
    b = [s["ai_probability"] for s in j["sentences"] if s["start"] >= cut]
    return sum(a) / len(a), sum(b) / len(b)


def test_mixed_example(client, examples, warm):
    text = examples["mixed"]["text"]  # first paragraph human, second AI
    j = client.post("/v1/detect", json={"text": text}).json()
    cut = text.index("\n\n")
    h, a = _part_means(j, cut)
    assert a > h + 0.3, (h, a)
    assert j["document"]["class"] == "mixed", j["document"]
    assert j["paragraphs"][1]["ai_probability"] > j["paragraphs"][0]["ai_probability"]


def test_human_then_ai_built_from_examples(client, examples, warm):
    text = examples["human"]["text"] + "\n\n" + examples["gpt"]["text"]
    j = client.post("/v1/detect", json={"text": text}).json()
    cut = len(examples["human"]["text"])
    h, a = _part_means(j, cut)
    assert a > h + 0.3, (h, a)
    assert j["document"]["class"] in ("mixed", "ai")
    assert j["document"]["class_probabilities"]["mixed"] > 0.2
