// The site in a web view, and the bridge over which its room studio asks for a scan.
import SwiftUI
import WebKit
import RoomPlan

/** One scan that the page asked for. `finish` is called once, with what the page gets. */
struct ScanRequest: Identifiable { let id = UUID(); let finish: (ScanOutcome) -> Void }
enum ScanOutcome { case done(ScanFolder), cancelled, failed(String) }

final class Site: NSObject, ObservableObject {
    static let home = URL(string: UserDefaults.standard.string(forKey: "site") ?? "https://ditto1101.github.io/3drieltor/")!
    static var canScan: Bool { RoomCaptureSession.isSupported || Recorded.folder != nil }

    @Published var ready = false
    @Published var trouble: String?
    @Published var scan: ScanRequest?
    private var folder: ScanFolder?

    lazy var web: WKWebView = {
        let c = WKWebViewConfiguration()
        c.allowsInlineMediaPlayback = true
        #if DEBUG
        if UserDefaults.standard.bool(forKey: "fresh") { c.websiteDataStore = .nonPersistent() } // tests start as a new visitor
        #endif
        c.userContentController.addUserScript(WKUserScript(source: "Object.defineProperty(window, 'phoneScanner', { value: Object.freeze({ version: 1, lidar: \(Site.canScan) }) });", injectionTime: .atDocumentStart, forMainFrameOnly: true))
        c.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: "scanner")
        let w = WKWebView(frame: .zero, configuration: c)
        w.navigationDelegate = self; w.uiDelegate = self
        w.isOpaque = false; w.backgroundColor = UIColor(named: "Night"); w.scrollView.backgroundColor = UIColor(named: "Night")
        w.allowsBackForwardNavigationGestures = true
        #if DEBUG
        w.isInspectable = true
        #endif
        return w
    }()

    func open() { trouble = nil; web.load(URLRequest(url: Site.home, timeoutInterval: 30)) }

    /// Only our own pages stay in the app and may use the scanner.
    static func isOurs(_ url: URL?) -> Bool {
        guard let url, url.scheme == home.scheme, url.host == home.host, url.port == home.port else { return false }
        return url.path == home.path || url.path.hasPrefix(home.path.hasSuffix("/") ? home.path : home.path + "/")
    }
}

extension Site: WKNavigationDelegate, WKUIDelegate {
    func webView(_ w: WKWebView, decidePolicyFor action: WKNavigationAction) async -> WKNavigationActionPolicy {
        guard let url = action.request.url, action.targetFrame?.isMainFrame ?? true else { return .allow }
        if Site.isOurs(url) || ["about", "blob", "data"].contains(url.scheme ?? "") { return .allow }
        if ["http", "https", "tel", "mailto"].contains(url.scheme ?? ""), action.navigationType == .linkActivated { await UIApplication.shared.open(url) }
        return .cancel
    }
    func webView(_ w: WKWebView, createWebViewWith c: WKWebViewConfiguration, for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let url = action.request.url { if Site.isOurs(url) { w.load(action.request) } else if ["http", "https", "tel", "mailto"].contains(url.scheme ?? "") { UIApplication.shared.open(url) } }
        return nil
    }
    func webView(_ w: WKWebView, didCommit n: WKNavigation!) { ready = true; trouble = nil }
    func webView(_ w: WKWebView, didFail n: WKNavigation!, withError e: Error) { failed(e) }
    func webView(_ w: WKWebView, didFailProvisionalNavigation n: WKNavigation!, withError e: Error) { failed(e) }
    func webViewWebContentProcessDidTerminate(_ w: WKWebView) { ready = false; w.reload() }
    private func failed(_ e: Error) {
        if (e as NSError).code == NSURLErrorCancelled { return }
        if web.url == nil || !ready { trouble = Words.of("No connection. Check the internet and try again.") }
    }
}

// What the page may ask: a scan, then one picture or one set of distances of it at a time, and to forget it.
extension Site: WKScriptMessageHandlerWithReply {
    func userContentController(_ c: WKUserContentController, didReceive m: WKScriptMessage) async -> (Any?, String?) {
        guard m.frameInfo.isMainFrame, Site.isOurs(m.frameInfo.request.url ?? web.url), let ask = m.body as? [String: Any], let what = ask["do"] as? String else { return (nil, "not allowed") }
        switch what {
        case "scan":
            guard scan == nil else { return (nil, "already scanning") }
            Words.language = (ask["lang"] as? String) ?? Words.language
            let outcome = await withCheckedContinuation { (go: CheckedContinuation<ScanOutcome, Never>) in
                var open = true
                scan = ScanRequest { [weak self] r in guard open else { return }; open = false; self?.scan = nil; go.resume(returning: r) }
            }
            switch outcome {
            case .done(let f): folder = f; do { return (["state": "done", "scan": try f.text()], nil) } catch { return (nil, "the scan could not be read") }
            case .cancelled: return (["state": "cancelled"], nil)
            case .failed(let why): return (["state": "failed", "why": why], nil)
            }
        case "last": // the page was closed or ran out of memory before it had made a room of the scan
            guard let f = folder ?? ScanFolder.last else { return (["state": "none"], nil) }
            folder = f; do { return (["state": "done", "scan": ask["look"] as? Bool == true ? "" : try f.text()], nil) } catch { return (["state": "none"], nil) }
        case "photo", "depth":
            guard let f = folder, let at = ask["at"] as? Int, let data = await f.data(what == "photo" ? .photo : .depth, at) else { return (nil, "no such picture") }
            return (data.base64EncodedString(), nil)
        case "forget": folder?.remove(); folder = nil; return (true, nil)
        default: return (nil, "unknown request")
        }
    }
}

struct WebPage: UIViewRepresentable {
    let site: Site
    func makeUIView(context: Context) -> WKWebView { site.open(); return site.web }
    func updateUIView(_ v: WKWebView, context: Context) {}
}
