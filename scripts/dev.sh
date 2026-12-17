#!/bin/bash
# Start the GPTHero engine (if it is not running) and the web app dev server.
#
#   scripts/dev.sh                 # web on http://127.0.0.1:3100
#   PORT=3200 NEXT_DIST_DIR=.next-mykey scripts/dev.sh   # a second dev server
#
# Env: PORT (default 3100), NEXT_DIST_DIR (default .next), LITMUS_ENGINE_URL
# (default http://127.0.0.1:8787), BACKGROUND=1 to detach (log in LOG_FILE).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PORT="${PORT:-3100}"
ENGINE_URL="${LITMUS_ENGINE_URL:-http://127.0.0.1:8787}"
export LITMUS_ENGINE_URL="$ENGINE_URL"
export NEXT_DIST_DIR="${NEXT_DIST_DIR:-.next}"

if curl -fsS -m 3 "$ENGINE_URL/v1/health" >/dev/null 2>&1; then
  echo "engine: running at $ENGINE_URL"
elif [ "$ENGINE_URL" = "http://127.0.0.1:8787" ]; then
  echo "engine: starting (engine/run.sh)"
  "$ROOT/engine/run.sh"
  for _ in $(seq 1 30); do
    curl -fsS -m 2 "$ENGINE_URL/v1/health" >/dev/null 2>&1 && break
    sleep 1
  done
  if curl -fsS -m 2 "$ENGINE_URL/v1/health" >/dev/null 2>&1; then
    echo "engine: up"
  else
    echo "engine: did not answer yet (see engine/logs/engine.log)"
  fi
else
  echo "engine: $ENGINE_URL does not answer (not started: custom URL)"
fi

cd "$ROOT/web"
if [ ! -d node_modules ]; then
  echo "web: node_modules missing; run 'pnpm install' in web/ (check free disk space first)"
  exit 1
fi
if lsof -nP -iTCP:"$PORT" -sTCP:LISTEN >/dev/null 2>&1; then
  echo "web: port $PORT is already in use"
  exit 1
fi
echo "web: http://127.0.0.1:$PORT (distDir $NEXT_DIST_DIR)"
if [ "${BACKGROUND:-0}" = "1" ]; then
  LOG_FILE="${LOG_FILE:-/tmp/litmus-web-$PORT.log}"
  nohup pnpm exec next dev -H 127.0.0.1 -p "$PORT" > "$LOG_FILE" 2>&1 &
  echo "web: pid $! log $LOG_FILE"
else
  exec pnpm exec next dev -H 127.0.0.1 -p "$PORT"
fi
