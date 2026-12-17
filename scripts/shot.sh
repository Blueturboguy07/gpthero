#!/bin/bash
# Headless screenshot of a local GPTHero page with the gstack browse tool.
#
#   scripts/shot.sh <route> <out.png> [WxH] [full]
#   scripts/shot.sh / /tmp/home.png 1440x900
#   scripts/shot.sh /pricing /tmp/pricing-full.png 390x844 full
#
# Env: LITMUS_WEB_URL (default http://127.0.0.1:3100), SHOT_DIR (browse session
# folder, default ~/.litmus-work/shot), SHOT_WAIT (seconds after load, default 1.5),
# SHOT_JS (JavaScript to run before the screenshot).
# The browse tool writes only inside its folder and /private/tmp, so the image
# goes to /private/tmp first and is then copied to <out.png>.
set -euo pipefail
ROUTE="${1:?route}"; OUT="${2:?out.png}"; SIZE="${3:-1440x900}"; MODE="${4:-viewport}"
BASE="${LITMUS_WEB_URL:-http://127.0.0.1:3100}"
DIR="${SHOT_DIR:-$HOME/.litmus-work/shot}"
B="${BROWSE_BIN:-$HOME/.claude/skills/gstack/browse/dist/browse}"
mkdir -p "$DIR"
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$DIR"
TMP="/private/tmp/litmus-shot-$$-$RANDOM.png"
timeout 90 "$B" viewport "$SIZE" >/dev/null
timeout 90 "$B" goto "$BASE$ROUTE" >/dev/null
timeout 90 "$B" wait --networkidle >/dev/null 2>&1 || true
sleep "${SHOT_WAIT:-1.5}"
if [ -n "${SHOT_JS:-}" ]; then timeout 90 "$B" js "$SHOT_JS" >/dev/null; sleep 0.8; fi
if [ "$MODE" = "full" ]; then
  # Scroll the page one viewport at a time and stitch the slices (needs python3 + Pillow).
  # Fixed elements (header) are hidden after the first slice so they appear once.
  VH="${SIZE#*x}"; VW="${SIZE%x*}"
  H=$(timeout 90 "$B" js "document.documentElement.scrollHeight" | tr -dc 0-9)
  y=0; while [ "$y" -lt "${H:-0}" ]; do timeout 90 "$B" js "window.scrollTo(0,$y)" >/dev/null; sleep 0.2; y=$((y+VH)); done
  timeout 90 "$B" js "window.scrollTo(0,0)" >/dev/null; sleep 0.8
  H=$(timeout 90 "$B" js "document.documentElement.scrollHeight" | tr -dc 0-9)
  specs=(); k=0; y=0
  while :; do
    t=$y; [ $((t+VH)) -gt "$H" ] && t=$((H-VH)); [ "$t" -lt 0 ] && t=0
    timeout 90 "$B" js "window.scrollTo(0,$t)" >/dev/null; sleep "${SEG_WAIT:-0.6}"
    ay=$(timeout 90 "$B" js "Math.round(window.scrollY)" | tr -dc 0-9)
    seg="/private/tmp/litmus-seg-$$-$k.png"
    timeout 90 "$B" screenshot --viewport "$seg" >/dev/null
    specs+=("$seg:$ay")
    if [ "$k" -eq 0 ]; then timeout 90 "$B" js "document.querySelectorAll('body *').forEach(el=>{const cs=getComputedStyle(el); if(cs.position==='fixed'){el.dataset.shotHidden='1'; el.style.visibility='hidden'}})" >/dev/null; fi
    k=$((k+1)); y=$((y+VH))
    [ $((t+VH)) -ge "$H" ] && break
    [ "$k" -gt 80 ] && break
  done
  timeout 90 "$B" js "document.querySelectorAll('[data-shot-hidden]').forEach(el=>{el.style.visibility='';delete el.dataset.shotHidden})" >/dev/null
  timeout 90 "$B" js "window.scrollTo(0,0)" >/dev/null
  python3 "$SCRIPT_DIR/stitch.py" "$TMP" "$VW" "$H" "${specs[@]}"
  rm -f "${specs[@]%:*}"
else
  timeout 90 "$B" screenshot --viewport "$TMP" >/dev/null
fi
mkdir -p "$(dirname "$OUT")"
cp "$TMP" "$OUT" && rm -f "$TMP"
echo "ok $OUT"
