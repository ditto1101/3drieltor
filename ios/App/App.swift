// 3drieltor for iPhone: the site, and a room scanner that a browser cannot have.
import SwiftUI

@main
struct RieltorApp: App {
    var body: some Scene { WindowGroup { Home() } }
}

struct Home: View {
    @StateObject private var site = Site()

    var body: some View {
        ZStack {
            Color("Night").ignoresSafeArea()
            WebPage(site: site).ignoresSafeArea(.keyboard).opacity(site.ready ? 1 : 0)
            if let trouble = site.trouble {
                VStack(spacing: 18) {
                    Image(systemName: "wifi.slash").font(.system(size: 40, weight: .light))
                    Text(trouble).multilineTextAlignment(.center)
                    Button(Words.of("Try again")) { site.open() }.buttonStyle(.borderedProminent).tint(.white).foregroundStyle(Color("Night"))
                }.foregroundStyle(.white).padding(36)
            } else if !site.ready { ProgressView().tint(.white).controlSize(.large) }
        }
        .animation(.easeOut(duration: 0.25), value: site.ready)
        .preferredColorScheme(.dark)
        .fullScreenCover(item: $site.scan) { request in ScanScreen(finish: request.finish) }
    }
}
