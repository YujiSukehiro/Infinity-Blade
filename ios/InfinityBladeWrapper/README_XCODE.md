# Optional Native iOS Xcode Wrapper (`ios/InfinityBladeWrapper`)

> **Note**: You do **NOT** need Xcode to play *Infinity Blade* fullscreen and offline on your iPhone! Run `./scripts/play_on_mac_and_iphone.sh --tunnel` from the project root and tap **Share -> Add to Home Screen** in iPhone Safari for a permanent, zero-cost, never-expiring fullscreen app.

If you ever install `Xcode.app` in the future and want to deploy a native `.app` binary over USB using a free Apple ID Personal Team:

1. Open **Xcode** -> **File -> New -> Project... -> iOS -> App** (Interface: **SwiftUI**, Language: **Swift**, Product Name: `InfinityBlade`).
2. Replace the generated `InfinityBladeApp.swift` and `ContentView.swift` with `InfinityBladeApp.swift` and `GameWebView.swift` from this folder, and merge the landscape orientation keys from `Info.plist`.
3. Drag the repository's `public/` folder into the Xcode Project Navigator and select **"Create folder references"** (blue folder icon) so `Bundle.main.resourceURL/public/index.html` is bundled intact.
4. In **Signing & Capabilities**, select your free **Personal Team** Apple ID, connect your iPhone via USB, and press **Cmd + R**!
