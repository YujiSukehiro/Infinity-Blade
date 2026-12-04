import AVFoundation
import SwiftUI
import UIKit
import WebKit

/// Custom `WKURLSchemeHandler` (`ebbapp://local/...`) that serves the bundled `public/`
/// directory offline inside a native iPhone / iPad `WKWebView` with full `.glb`, `.webp`,
/// `.m4a` MIME types, path-traversal protection, and spec-compliant HTTP `206 Partial Content`
/// byte-range slicing (including suffix ranges `bytes=-N`) for WebKit audio decoders.
final class BundledGameSchemeHandler: NSObject, WKURLSchemeHandler {
    private static let mimeMap: [String: String] = [
        "html": "text/html; charset=utf-8",
        "css": "text/css; charset=utf-8",
        "js": "text/javascript; charset=utf-8",
        "mjs": "text/javascript; charset=utf-8",
        "json": "application/json; charset=utf-8",
        "webmanifest": "application/manifest+json",
        "glb": "model/gltf-binary",
        "webp": "image/webp",
        "png": "image/png",
        "jpg": "image/jpeg",
        "svg": "image/svg+xml",
        "m4a": "audio/mp4",
        "wav": "audio/wav"
    ]

    func webView(_ webView: WKWebView, start urlSchemeTask: WKURLSchemeTask) {
        guard let reqURL = urlSchemeTask.request.url else {
            urlSchemeTask.didFailWithError(URLError(.badURL))
            return
        }

        var relPath = reqURL.path.trimmingCharacters(in: CharacterSet(charactersIn: "/"))
        if relPath.isEmpty {
            relPath = "index.html"
        }

        guard let publicRoot = Bundle.main.resourceURL?.appendingPathComponent("public", isDirectory: true) else {
            urlSchemeTask.didFailWithError(URLError(.fileDoesNotExist))
            return
        }

        let fileURL = publicRoot.appendingPathComponent(relPath).standardizedFileURL
        guard fileURL.path.hasPrefix(publicRoot.standardizedFileURL.path),
              let data = try? Data(contentsOf: fileURL) else {
            urlSchemeTask.didFailWithError(URLError(.fileDoesNotExist))
            return
        }

        let ext = fileURL.pathExtension.lowercased()
        let mime = Self.mimeMap[ext] ?? "application/octet-stream"
        let total = data.count

        if let rangeHeader = urlSchemeTask.request.value(forHTTPHeaderField: "Range"),
           rangeHeader.lowercased().hasPrefix("bytes=") {
            let parts = rangeHeader.dropFirst(6).split(separator: "-", omittingEmptySubsequences: false)
            let startStr = parts.first.map(String.init) ?? ""
            let endStr = parts.count > 1 ? String(parts[1]) : ""

            var start = 0
            var end = max(0, total - 1)
            if startStr.isEmpty && !endStr.isEmpty, let suffixLen = Int(endStr) {
                start = max(0, total - suffixLen)
                end = max(0, total - 1)
            } else {
                start = Int(startStr) ?? 0
                end = !endStr.isEmpty ? min(total - 1, Int(endStr) ?? (total - 1)) : (total - 1)
            }

            if start >= 0 && start <= end && start < total {
                let slice = data.subdata(in: start..<(end + 1))
                let headers: [String: String] = [
                    "Content-Type": mime,
                    "Content-Length": "\(slice.count)",
                    "Content-Range": "bytes \(start)-\(end)/\(total)",
                    "Accept-Ranges": "bytes",
                    "Access-Control-Allow-Origin": "*"
                ]
                if let resp = HTTPURLResponse(url: reqURL, statusCode: 206, httpVersion: "HTTP/1.1", headerFields: headers) {
                    urlSchemeTask.didReceive(resp)
                    urlSchemeTask.didReceive(slice)
                    urlSchemeTask.didFinish()
                    return
                }
            }
        }

        let headers: [String: String] = [
            "Content-Type": mime,
            "Content-Length": "\(total)",
            "Accept-Ranges": "bytes",
            "Access-Control-Allow-Origin": "*"
        ]
        if let resp = HTTPURLResponse(url: reqURL, statusCode: 200, httpVersion: "HTTP/1.1", headerFields: headers) {
            urlSchemeTask.didReceive(resp)
            urlSchemeTask.didReceive(data)
            urlSchemeTask.didFinish()
        } else {
            urlSchemeTask.didFailWithError(URLError(.cannotParseResponse))
        }
    }

    func webView(_ webView: WKWebView, stop urlSchemeTask: WKURLSchemeTask) {}
}

/// Hosting `UIViewController` that defers iOS top/bottom/side system gestures (Home Indicator &
/// Control Center pulls) so rapid upward/downward/lateral sword slashes never minimize the game.
final class FullscreenGameHostViewController: UIViewController {
    private var webView: WKWebView!

    override var prefersStatusBarHidden: Bool { true }
    override var prefersHomeIndicatorAutoHidden: Bool { true }
    override var preferredScreenEdgesDeferringSystemGestures: UIRectEdge { .all }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .black
        configureAudioSession()

        let config = WKWebViewConfiguration()
        config.setURLSchemeHandler(BundledGameSchemeHandler(), forURLScheme: "ebbapp")
        config.allowsInlineMediaPlayback = true
        config.mediaTypesRequiringUserActionForPlayback = []
        config.defaultWebpagePreferences.allowsContentJavaScript = true

        webView = WKWebView(frame: view.bounds, configuration: config)
        webView.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        webView.isOpaque = false
        webView.backgroundColor = .black
        webView.allowsBackForwardNavigationGestures = false
        webView.allowsLinkPreview = false
        webView.scrollView.isScrollEnabled = false
        webView.scrollView.bounces = false
        webView.scrollView.contentInsetAdjustmentBehavior = .never

        view.addSubview(webView)

        if let url = URL(string: "ebbapp://local/index.html?nosw=1") {
            webView.load(URLRequest(url: url))
        }
    }

    private func configureAudioSession() {
        do {
            let session = AVAudioSession.sharedInstance()
            try session.setCategory(.playback, mode: .default, options: [.mixWithOthers])
            try session.setActive(true)
        } catch {
            // Non-fatal fallback if audio hardware is busy
        }
    }
}

struct GameWebViewContainer: UIViewControllerRepresentable {
    func makeUIViewController(context: Context) -> FullscreenGameHostViewController {
        FullscreenGameHostViewController()
    }

    func updateUIViewController(_ uiViewController: FullscreenGameHostViewController, context: Context) {}
}
