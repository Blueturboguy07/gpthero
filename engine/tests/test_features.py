"""Feature router loading, without touching the live service: a temporary features folder and a fresh app."""
import sys

from fastapi import FastAPI
from fastapi.testclient import TestClient


def test_feature_loading(tmp_path, monkeypatch):
    from litmus_engine import config, features
    root = tmp_path / "engine"
    fdir = root / "features"
    (fdir / "good").mkdir(parents=True)
    (fdir / "good" / "router.py").write_text(
        "from fastapi import APIRouter\nrouter = APIRouter()\n\n@router.get('/ping')\ndef ping():\n    return {'pong': 1}\n")
    (fdir / "broken").mkdir()
    (fdir / "broken" / "router.py").write_text("import not_a_real_module_xyz\n")
    (fdir / "norouter").mkdir()
    (fdir / "norouter" / "router.py").write_text("x = 1\n")
    (fdir / "detect").mkdir()
    (fdir / "detect" / "router.py").write_text("from fastapi import APIRouter\nrouter = APIRouter()\n")
    (fdir / "with-dash").mkdir()
    (fdir / "with-dash" / "router.py").write_text(
        "from fastapi import APIRouter\nrouter = APIRouter()\n\n@router.get('/x')\ndef x():\n    return {'ok': True}\n")
    (fdir / "__init__.py").write_text("")
    monkeypatch.setattr(config, "FEATURES_DIR", fdir)
    monkeypatch.setattr(config, "ENGINE_DIR", root)
    # the real engine/features package may already be imported; use the temporary one
    for m in [m for m in sys.modules if m == "features" or m.startswith("features.")]:
        monkeypatch.delitem(sys.modules, m)
    monkeypatch.syspath_prepend(str(root))

    app = FastAPI()
    st = features.include_all(app)
    loaded = {x["key"] for x in st["loaded"]}
    broken = {x["key"]: x["error"] for x in st["broken"]}
    assert loaded == {"good", "with-dash"}
    assert set(broken) == {"broken", "norouter", "detect"}
    assert "ModuleNotFoundError" in broken["broken"]
    assert "reserved" in broken["detect"]
    c = TestClient(app)
    assert c.get("/v1/good/ping").json() == {"pong": 1}
    assert c.get("/v1/with-dash/x").json() == {"ok": True}
