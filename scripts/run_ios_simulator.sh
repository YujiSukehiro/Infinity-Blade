#!/usr/bin/env bash
# =============================================================================
# Infinity Blade (v1.0-v1.4) — One-Command Official iOS Simulator Launcher
# =============================================================================
# Boots an ARM64 iPhone inside Apple's official iOS Simulator (Simulator.app),
# compiles the bundled native WKWebView app (`InfinityBlade.xcodeproj`) with
# zero code-signing friction, installs `InfinityBlade.app`, and launches it!
#
# Usage:
#   ./scripts/run_ios_simulator.sh             # Build & launch native InfinityBlade.app
#   ./scripts/run_ios_simulator.sh --safari    # Open http://127.0.0.1:8090/ in MobileSafari
#   ./scripts/run_ios_simulator.sh --bot-zeta  # Open live 1.0x MOSS-Zeta in MobileSafari
# =============================================================================
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
XCODE_PROJECT="$ROOT_DIR/ios/InfinityBladeWrapper/InfinityBlade.xcodeproj"
BUILD_DIR="$ROOT_DIR/build/ios_simulator"
BUNDLE_ID="com.local.infinityblade.ib1"
MODE="${1:---native}"

# 1. Verify full Xcode.app + simctl availability
if ! xcrun --find simctl >/dev/null 2>&1; then
  if [[ -d "/Applications/Xcode.app/Contents/Developer" ]]; then
    echo "-> Found /Applications/Xcode.app, but xcode-select still points to CommandLineTools."
    echo "   Run once to activate Xcode's iOS Simulator:"
    echo "     sudo xcode-select -s /Applications/Xcode.app/Contents/Developer"
    echo "     sudo xcodebuild -runFirstLaunch"
    exit 1
  fi
  cat <<'EOF'
===============================================================================
  Full Xcode.app (with iOS Simulator.app) is not installed yet on this Mac
  (currently active: /Library/Developer/CommandLineTools).
===============================================================================

To install Apple's free official iOS Simulator ($0.00):

  Option A — Mac App Store (Easiest):
    1. Open the Mac App Store -> search "Xcode" -> click Get / Install (~12 GB).
    2. Once installed, run:
         sudo xcode-select -s /Applications/Xcode.app/Contents/Developer
         sudo xcodebuild -runFirstLaunch
         xcodebuild -downloadPlatform iOS
    3. Re-run:
         npm run sim:ios

  Option B — Fast CLI via `xcodes` (Resumable multi-connection download):
    brew install xcodesorg/made/xcodes aria2
    xcodes install --latest --experimental-unxip
    sudo xcode-select -s /Applications/Xcode.app/Contents/Developer
    xcodebuild -downloadPlatform iOS
    npm run sim:ios

  Need instant Apple WebKit + Metal iPhone testing WITHOUT downloading Xcode?
    npm run audit:webkit
===============================================================================
EOF
  exit 1
fi

# 2. Pick best available iPhone Simulator UDID (prefer iPhone 16 Pro / 15 Pro)
UDID="$(xcrun simctl list devices available -j | python3 -c '
import json, sys
data = json.load(sys.stdin).get("devices", {})
candidates = []
for runtime, devs in data.items():
    if "iOS" not in runtime:
        continue
    for d in devs:
        if d.get("isAvailable") and "iPhone" in d.get("name", ""):
            score = 0
            name = d["name"]
            if "16 Pro" in name: score = 100
            elif "15 Pro" in name: score = 90
            elif "Pro" in name: score = 80
            elif "16" in name or "15" in name: score = 70
            if d.get("state") == "Booted": score += 200
            candidates.append((score, runtime, d["udid"], name))
if not candidates:
    sys.exit(0)
candidates.sort(reverse=True)
print(candidates[0][2])
')"

if [[ -z "$UDID" ]]; then
  echo "-> Xcode is installed, but no iOS Simulator runtime was found."
  echo "   Downloading Apple's latest iOS Simulator runtime now..."
  xcodebuild -downloadPlatform iOS
  echo "   Re-run ./scripts/run_ios_simulator.sh once the download completes!"
  exit 1
fi

DEVICE_NAME="$(xcrun simctl list devices available | grep "$UDID" | sed -E 's/^[[:space:]]*([^ (]+( [^ (]+)*).*/\1/' | head -n 1)"
echo "-> Booting iOS Simulator: $DEVICE_NAME ($UDID)..."
xcrun simctl boot "$UDID" >/dev/null 2>&1 || true
open -a Simulator --args -CurrentDeviceUDID "$UDID"
xcrun simctl bootstatus "$UDID" -b

if [[ "$MODE" == "--safari" || "$MODE" == "--bot-zeta" ]]; then
  TARGET_URL="http://127.0.0.1:8090/"
  [[ "$MODE" == "--bot-zeta" ]] && TARGET_URL="http://127.0.0.1:8090/?bot=zeta&fresh=1"
  if ! lsof -iTCP:8090 -sTCP:LISTEN >/dev/null 2>&1; then
    echo "-> Starting local Infinity Blade HTTP 206 server on :8090..."
    nohup python3 "$ROOT_DIR/scripts/serve_https_lan.py" --host 0.0.0.0 --port 8090 >/tmp/ib_sim_server.log 2>&1 &
    sleep 1
  fi
  echo "-> Opening $TARGET_URL in iOS MobileSafari ($DEVICE_NAME)..."
  xcrun simctl openurl "$UDID" "$TARGET_URL"
  echo "-> Live in iOS Simulator! Press Cmd+Left / Cmd+Right in Simulator to rotate to Landscape."
  exit 0
fi

echo "-> Building native InfinityBlade.app for iphonesimulator (zero signing required)..."
xcodebuild \
  -project "$XCODE_PROJECT" \
  -target InfinityBlade \
  -sdk iphonesimulator \
  -configuration Release \
  -derivedDataPath "$BUILD_DIR" \
  CODE_SIGNING_ALLOWED=NO \
  CODE_SIGNING_REQUIRED=NO \
  CODE_SIGN_IDENTITY="" \
  build

APP_PATH="$BUILD_DIR/Build/Products/Release-iphonesimulator/InfinityBlade.app"
echo "-> Installing $APP_PATH onto $DEVICE_NAME..."
xcrun simctl install "$UDID" "$APP_PATH"
echo "-> Launching $BUNDLE_ID in Landscape..."
xcrun simctl launch "$UDID" "$BUNDLE_ID"
echo "-> Infinity Blade is running natively inside iOS Simulator ($DEVICE_NAME)!"
