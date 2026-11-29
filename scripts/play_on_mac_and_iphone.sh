#!/usr/bin/env bash
set -euo pipefail

WORKSPACE_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$WORKSPACE_ROOT"

PORT="${PORT:-8080}"
HTTPS_PORT="${HTTPS_PORT:-8443}"
USE_TUNNEL=0
ENABLE_HTTPS=1

for arg in "$@"; do
  case "$arg" in
    --tunnel) USE_TUNNEL=1 ;;
    --no-https) ENABLE_HTTPS=0 ;;
    *) ;;
  esac
done

PY_BIN="/opt/homebrew/bin/python3.11"
if [ -x ".venv/bin/python" ]; then
  PY_BIN=".venv/bin/python"
elif ! [ -x "$PY_BIN" ]; then
  PY_BIN="python3"
fi

LAN_IP="$(ipconfig getifaddr en0 2>/dev/null || echo "192.168.4.20")"
LAN_URL="http://${LAN_IP}:${PORT}"
HTTPS_URL="https://${LAN_IP}:${HTTPS_PORT}"

echo "========================================================================"
echo "  INFINITY BLADE (2010, v1.0-v1.4) — MAC & IPHONE FULLSCREEN LAUNCHER"
echo "========================================================================"
echo "  1. Play on this Mac (Chrome / Safari):"
echo "     -> http://localhost:${PORT}"
echo ""
echo "  2. Play immediately on iPhone (Same Wi-Fi Network):"
echo "     -> ${LAN_URL}"
if [ "$ENABLE_HTTPS" -eq 1 ]; then
  echo "     -> ${HTTPS_URL} (Local Wi-Fi HTTPS)"
fi
echo ""
echo "  3. Install Permanent 100% Offline iPhone Home-Screen App ($0, Never Expires):"
echo "     Run with '--tunnel' (or in another terminal: cloudflared tunnel --url http://localhost:${PORT})"
echo "     Open the https://*.trycloudflare.com link in iPhone Safari ->"
echo "     Tap Share [↑] -> 'Add to Home Screen' -> Launch 'Infinity Blade' in Landscape!"
echo "------------------------------------------------------------------------"
echo "  Scan with iPhone Camera (${LAN_URL}):"
"$PY_BIN" scripts/serve_https_lan.py --print-qr "$LAN_URL" || true
echo "========================================================================"

TUNNEL_PID=""
cleanup() {
  if [ -n "$TUNNEL_PID" ] && kill -0 "$TUNNEL_PID" 2>/dev/null; then
    kill "$TUNNEL_PID" 2>/dev/null || true
  fi
}
trap cleanup EXIT INT TERM

if [ "$USE_TUNNEL" -eq 1 ] && command -v cloudflared >/dev/null 2>&1; then
  echo "[launcher] Starting Cloudflare instant HTTPS tunnel for iOS Offline Service Worker..."
  cloudflared tunnel --url "http://localhost:${PORT}" &
  TUNNEL_PID=$!
fi

HTTPS_FLAG=()
if [ "$ENABLE_HTTPS" -eq 1 ]; then
  HTTPS_FLAG=(--https --https-port "$HTTPS_PORT")
fi

exec "$PY_BIN" scripts/serve_https_lan.py --port "$PORT" "${HTTPS_FLAG[@]}"
