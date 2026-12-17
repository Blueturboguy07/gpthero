"""Auto-include feature routers: engine/features/<key>/router.py that defines `router` (a FastAPI APIRouter).

Each router is mounted under /v1/<key>. A folder whose router fails to import (or has no `router`) is skipped
and listed in /v1/health under features.broken, so one broken feature never stops the service.
"""
import importlib
import importlib.util
import logging
import re
import sys
import traceback

from . import config

log = logging.getLogger("litmus.features")
KEY = re.compile(r"^[a-z0-9][a-z0-9_-]*$")
RESERVED = {"detect", "extract", "health", "examples", "calibration", "docs"}
STATE = {"loaded": [], "broken": []}


def include_all(app):
    STATE["loaded"], STATE["broken"] = [], []
    root = config.FEATURES_DIR
    if not root.is_dir():
        return STATE
    if str(config.ENGINE_DIR) not in sys.path:
        sys.path.insert(0, str(config.ENGINE_DIR))
    for d in sorted(p for p in root.iterdir() if p.is_dir()):
        key = d.name
        if key.startswith((".", "_")) or not (d / "router.py").exists():
            continue
        if not KEY.match(key):
            STATE["broken"].append({"key": key, "error": "folder name must match [a-z0-9][a-z0-9_-]*"})
            continue
        if key in RESERVED:
            STATE["broken"].append({"key": key, "error": f"'{key}' is reserved by the core API"})
            continue
        modname = f"features.{key.replace('-', '_')}.router" if "-" not in key else None
        try:
            if modname:
                mod = importlib.import_module(modname)
            else:  # a folder name with "-" is not a Python identifier: load the file directly
                spec = importlib.util.spec_from_file_location(f"features_{key.replace('-', '_')}_router", d / "router.py")
                mod = importlib.util.module_from_spec(spec)
                spec.loader.exec_module(mod)
            router = getattr(mod, "router", None)
            from fastapi import APIRouter
            if not isinstance(router, APIRouter):
                raise TypeError("router.py does not define `router = APIRouter(...)`")
            app.include_router(router, prefix=f"/v1/{key}")
            STATE["loaded"].append({"key": key, "prefix": f"/v1/{key}", "routes": len(router.routes)})
        except Exception as e:
            tb = traceback.format_exc(limit=3)
            log.error("feature %s failed: %s", key, e)
            STATE["broken"].append({"key": key, "error": f"{type(e).__name__}: {e}", "trace": tb[-1500:]})
    return STATE
