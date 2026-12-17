#!/bin/bash
# Stop the GPTHero engine started by run.sh (the uvicorn reloader and its worker).
ENGINE="$(cd "$(dirname "$0")" && pwd)"
PIDFILE="$ENGINE/logs/engine.pid"
if [ ! -f "$PIDFILE" ]; then
  echo "not running (no pid file)"
  exit 0
fi
PID="$(cat "$PIDFILE")"
if kill -0 "$PID" 2>/dev/null; then
  pkill -TERM -P "$PID" 2>/dev/null || true   # worker process
  kill -TERM "$PID" 2>/dev/null || true
  for i in $(seq 1 20); do
    kill -0 "$PID" 2>/dev/null || break
    sleep 0.5
  done
  kill -0 "$PID" 2>/dev/null && { pkill -KILL -P "$PID" 2>/dev/null; kill -KILL "$PID" 2>/dev/null; }
  echo "stopped (pid $PID)"
else
  echo "not running (stale pid file)"
fi
rm -f "$PIDFILE"
