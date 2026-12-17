"""Tests run against the live service (engine/run.sh) at LITMUS_URL (default http://127.0.0.1:8787).
Unit tests that need no service import litmus_engine directly."""
import json
import os
import sys
from pathlib import Path

import httpx
import pytest

ENGINE = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ENGINE))
BASE = os.environ.get("LITMUS_URL", "http://127.0.0.1:8787")


@pytest.fixture(scope="session")
def client():
    with httpx.Client(base_url=BASE, timeout=180) as c:
        try:
            c.get("/v1/health").raise_for_status()
        except Exception as e:  # pragma: no cover
            pytest.skip(f"engine not running at {BASE}: {e}")
        yield c


@pytest.fixture(scope="session")
def examples():
    data = json.loads((ENGINE / "data" / "examples.json").read_text())
    return {e["key"]: e for e in data["examples"]}


@pytest.fixture(scope="session")
def warm(client, examples):
    """One detection call so that the model is loaded before timing tests."""
    r = client.post("/v1/detect", json={"text": examples["human"]["text"]})
    assert r.status_code == 200, r.text
    return True
