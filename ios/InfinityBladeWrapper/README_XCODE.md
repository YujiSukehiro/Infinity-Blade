# Native iOS Xcode Project & iOS Simulator Guide (`ios/InfinityBladeWrapper`)

> **Zero-Xcode Option (Instant Wireless iPhone App)**: You do **NOT** need Xcode to play *Infinity Blade* fullscreen and offline on a physical iPhone! Run `npm start` (or `./scripts/play_on_mac_and_iphone.sh`), scan the built-in QR code in **Options -> Play on iPhone / iPad**, and tap **Share -> Add to Home Screen** in iOS Safari.

This folder now includes a **ready-to-build Xcode project** (`InfinityBlade.xcodeproj`) that bundles `public/` directly into `InfinityBlade.app/public` and serves it offline over `ebbapp://local/index.html?nosw=1` with full `HTTP 206 Partial Content` `.m4a` slicing, landscape orientation lock, and iOS system-edge gesture deferral.

---

## 1. One-Command Official iOS Simulator (`Simulator.app`)

1. Install free **Xcode** (`$0.00`) from the **Mac App Store** (or via `brew install xcodesorg/made/xcodes && xcodes install --latest`), then activate it once:
   ```bash
   sudo xcode-select -s /Applications/Xcode.app/Contents/Developer
   sudo xcodebuild -runFirstLaunch
   xcodebuild -downloadPlatform iOS
   ```
2. From the repository root, run:
   ```bash
   npm run sim:ios
   # Or open MobileSafari inside iOS Simulator directly:
   ./scripts/run_ios_simulator.sh --safari
   ```
   `scripts/run_ios_simulator.sh` automatically boots an iPhone 16 Pro / 15 Pro in `Simulator.app`, compiles `InfinityBlade.xcodeproj` (`CODE_SIGNING_ALLOWED=NO`), installs `InfinityBlade.app`, and launches it!

---

## 2. Deploy Native `.app` to a Physical iPhone / iPad via USB (`$0.00` Personal Team)

1. Double-click `ios/InfinityBladeWrapper/InfinityBlade.xcodeproj` to open it in **Xcode** (`public/` is already wired as a folder reference!).
2. In **Signing & Capabilities**, select your free **Apple ID Personal Team** (and change **Bundle Identifier** if needed, e.g. `com.<yourname>.infinityblade`).
3. Connect your iPhone or iPad via USB and press **Cmd + R**!
