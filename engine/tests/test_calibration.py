"""Calibration sanity: the fitted map is monotonic, thresholds keep false alarms under 1% on the benchmark,
and known texts get the expected class."""
import json

from conftest import ENGINE

CAL = json.loads((ENGINE / "data" / "calibration.json").read_text())


def test_map_monotonic_and_bounded():
    xs = [p[0] for p in CAL["points"]]
    ys = [p[1] for p in CAL["points"]]
    assert xs == sorted(xs)
    assert all(b >= a for a, b in zip(ys, ys[1:]))
    assert 0 < ys[0] < 0.1 and 0.9 < ys[-1] < 1


def test_ai_high_threshold_under_one_percent():
    assert CAL["benchmark_rates"]["ai_high"]["human_flagged"] < 0.01
    assert CAL["benchmark_rates"]["ai_high"]["ai_found"] > 0.7


def test_known_ai_text_is_ai(client, examples, warm):
    for key in ("gpt", "claude", "gemini"):
        j = client.post("/v1/detect", json={"text": examples[key]["text"]}).json()
        assert j["document"]["class"] == "ai", (key, j["document"])
        assert j["document"]["ai_probability"] > 0.9


def test_known_human_text_is_human(client, examples, warm):
    j = client.post("/v1/detect", json={"text": examples["human"]["text"]}).json()
    assert j["document"]["class"] == "human", j["document"]
    assert j["document"]["ai_probability"] < 0.1
    assert not any(s["highlight"] for s in j["sentences"])
