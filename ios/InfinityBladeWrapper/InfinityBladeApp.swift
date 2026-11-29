import SwiftUI

@main
struct InfinityBladeApp: App {
    var body: some Scene {
        WindowGroup {
            GameWebViewContainer()
                .ignoresSafeArea(.all)
                .statusBar(hidden: true)
                .persistentSystemOverlays(.hidden)
        }
    }
}
