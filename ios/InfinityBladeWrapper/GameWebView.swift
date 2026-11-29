import SwiftUI
import WebKit

/// Custom `WKURLSchemeHandler` (`ibapp://local/...`) that serves the bundled `public/`
/// directory offline inside a native iOS `WKWebView` with full `.glb`, `.webp`, `.m4a`
/// MIME types and HTTP `206 Partial Content` byte-range slicing for WebKit audio.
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
            let start = Int(parts.first ?? "") ?? 0
            let end = (parts.count > 1 && !parts[1].isEmpty) ? min(total - 1, Int(parts[1]) ?? (total - 1)) : (total - 1)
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

struct GameWebViewContainer: UIViewRepresentable {
    func makeUIView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        config.setURLSchemeHandler(BundledGameSchemeHandler(), forURLScheme: "ibapp")
        config.allowsInlineMediaPlayback = true
        config.mediaTypesRequiringUserActionForPlayback = []

        let webView = WKWebView(frame: .zero, configuration: config)
        webView.isOpaque = false
        webView.backgroundColor = .black
        webView.scrollView.isScrollEnabled = false
        webView.scrollView.bounces = false
        webView.scrollView.contentInsetAdjustmentBehavior = .never

        if let url = URL(string: "ibapp://local/index.html?nosw=1") {
            webView.load(URLRequest(url: url))
        }
        return webView
    }

    func updateUIView(_ uiView: WKWebView, context: Context) {}
}
