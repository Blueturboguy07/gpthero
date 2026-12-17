#!/bin/bash
# Start the GPTHero engine on http://127.0.0.1:8787 (background, auto-reload on code changes).
# Env: LITMUS_PYTHON (interpreter with the packages in requirements.txt), LITMUS_PORT (default 8787),
#      LITMUS_PRELOAD=1 (load the model at start instead of on the first detection call).
set -euo pipefail
ENGINE="$(cd "$(dirname "$0")" && pwd)"
PY="${LITMUS_PYTHON:-$HOME/ai-detector-eval/.venv/bin/python}"
PORT="${LITMUS_PORT:-8787}"
PIDFILE="$ENGINE/logs/engine.pid"
LOG="$ENGINE/logs/engine.log"
mkdir -p "$ENGINE/logs"

if [ -f "$PIDFILE" ] && kill -0 "$(cat "$PIDFILE")" 2>/dev/null; then
  echo "already running (pid $(cat "$PIDFILE")) on port $PORT"
  exit 0
fi
if lsof -nP -iTCP:"$PORT" -sTCP:LISTEN >/dev/null 2>&1; then
  echo "port $PORT is in use by another process; not starting" >&2
  exit 1
fi

cd "$ENGINE"
# A released (retrained) model: a local folder with config.json, tokenizer and weights in models/released.
# config.py reads LITMUS_MODEL_REPO and from_pretrained accepts a folder. meta.model_version then says
# "local:released+cal-<date>". An explicit LITMUS_MODEL_REPO wins.
if [ -z "${LITMUS_MODEL_REPO:-}" ] && [ -f "$ENGINE/models/released/config.json" ]; then
  export LITMUS_MODEL_REPO="$ENGINE/models/released"
fi
# no network calls to the Hugging Face Hub once the weights are in the cache
export HF_HUB_DISABLE_TELEMETRY=1
if ls "$ENGINE"/models/models--ShantanuT01--vanguard-ai-text-detector/snapshots/*/model.safetensors >/dev/null 2>&1; then
  export HF_HUB_OFFLINE=1
fi
# keep a short history of old logs
[ -f "$LOG" ] && mv "$LOG" "$LOG.1"
PYTHONUNBUFFERED=1 PYTORCH_ENABLE_MPS_FALLBACK=1 TOKENIZERS_PARALLELISM=false \
nohup "$PY" -m uvicorn main:app --host 127.0.0.1 --port "$PORT" \
  --app-dir "$ENGINE" --reload --reload-dir "$ENGINE" \
  --reload-exclude models --reload-exclude logs --reload-exclude tests --reload-exclude scripts \
  > "$LOG" 2>&1 &
echo $! > "$PIDFILE"

for i in $(seq 1 60); do
  if curl -fs "http://127.0.0.1:$PORT/v1/health" >/dev/null 2>&1; then
    echo "running (pid $(cat "$PIDFILE")) on http://127.0.0.1:$PORT  log: $LOG"
    exit 0
  fi
  if ! kill -0 "$(cat "$PIDFILE")" 2>/dev/null; then
    echo "engine exited; see $LOG" >&2
    tail -20 "$LOG" >&2
    rm -f "$PIDFILE"
    exit 1
  fi
  sleep 0.5
done
echo "started (pid $(cat "$PIDFILE")) but /v1/health did not answer in 30 s; see $LOG"
