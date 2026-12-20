#!/bin/sh
set -eu

if [ "${LITMUS_BACKEND:-onnx}" = "onnx" ]; then
  ONNX_DIR="${LITMUS_ONNX_DIR:-/app/models/onnx}"
  if [ ! -f "$ONNX_DIR/vanguard-int8.onnx" ] || [ ! -f "$ONNX_DIR/tokenizer.json" ]; then
    echo "gpthero-engine: 8-bit ONNX model not found in $ONNX_DIR; downloading and quantizing Vanguard (one-time)..."
    mkdir -p "$ONNX_DIR"
    python - <<'PY'
import os, shutil, sys
from pathlib import Path

sys.path.insert(0, "/app/scripts")
import quantize_model as qm

out = Path(os.environ.get("LITMUS_ONNX_DIR", "/app/models/onnx"))
fp32 = out / "vanguard-fp32.onnx"
int8 = out / "vanguard-int8.onnx"
if not int8.exists():
    qm.export_onnx(fp32)
    qm.quantize_int8(fp32, int8)
    fp32.unlink(missing_ok=True)
cache = Path(os.environ.get("LITMUS_MODEL_CACHE", "/app/models"))
tok_src = next(cache.rglob("tokenizer.json"))
shutil.copy2(tok_src, out / "tokenizer.json")
print("gpthero-engine: ONNX model ready:", int8, int8.stat().st_size, "bytes")
PY
  fi
fi

exec uvicorn main:app --host 0.0.0.0 --port "${LITMUS_PORT:-8787}" --app-dir /app
