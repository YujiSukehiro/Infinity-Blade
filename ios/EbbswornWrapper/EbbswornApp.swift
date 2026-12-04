import SwiftUI

@main
struct EbbswornApp: App {
    var body: some Scene {
        WindowGroup {
            GameWebViewContainer()
                .ignoresSafeArea(.all)
                .statusBar(hidden: true)
                .persistentSystemOverlays(.hidden)
        }
    }
}
