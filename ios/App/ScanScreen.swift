import SwiftUI
import RoomPlan

struct ScanScreen: View {
    let finish: (ScanOutcome) -> Void
    @StateObject private var scanner = Scanner()

    var body: some View {
        ZStack {
            Color("Night").ignoresSafeArea()
            if let v = scanner.view { Live(view: v).ignoresSafeArea() }
            switch scanner.stage {
            case .intro: Intro(start: scanner.start)
            case .noCamera: Note(icon: "camera.fill", title: Words.of("The camera is needed"), text: Words.of("Allow the camera for 3drieltor in Settings."), button: Words.of("Open Settings")) { UIApplication.shared.open(URL(string: UIApplication.openSettingsURLString)!) }
            case .failed(let why): Note(icon: "arrow.counterclockwise", title: nil, text: why, button: Words.of("Scan again")) { scanner.leave(); scanner.start() }.background(Color("Night").ignoresSafeArea())
            case .finishing: VStack { Spacer(); Label { Text(Words.of("Getting the room ready…")) } icon: { ProgressView().tint(.white) }.padding(.horizontal, 20).padding(.vertical, 14).background(.ultraThinMaterial, in: Capsule()).padding(.bottom, 40) }
            case .ready: VStack { Spacer(); HStack(spacing: 12) {
                Button(Words.of("Scan again")) { scanner.leave(); scanner.start() }.buttonStyle(Pill(quiet: true))
                Button(Words.of("Use this room")) { scanner.result { f in scanner.leave(); finish(f.map { .done($0) } ?? .failed("empty")) } }.buttonStyle(Pill())
            }.padding(.bottom, 24) }
            case .walking: EmptyView()
            }
            VStack(spacing: 12) {
                HStack {
                    Button { scanner.leave(); finish(.cancelled) } label: { Image(systemName: "xmark").font(.system(size: 17, weight: .semibold)).frame(width: 46, height: 46).background(.ultraThinMaterial, in: Circle()) }.accessibilityLabel(Words.of("Close")).accessibilityIdentifier("close-scan")
                    Spacer()
                    if scanner.stage == .walking {
                        HStack(spacing: 10) { Ring(around: scanner.around, heading: scanner.heading).frame(width: 30, height: 30); Text(String(format: Words.of("Photos: %d"), scanner.photos)).monospacedDigit().font(.subheadline.weight(.medium)) }.padding(.leading, 8).padding(.trailing, 16).frame(height: 46).background(.ultraThinMaterial, in: Capsule())
                        Spacer()
                        Button(Words.of("Done")) { scanner.finish() }.buttonStyle(Pill())
                    }
                }
                if let h = scanner.hint { Text(h).font(.subheadline).multilineTextAlignment(.center).padding(.horizontal, 18).padding(.vertical, 12).background(.ultraThinMaterial, in: RoundedRectangle(cornerRadius: 18)).transition(.opacity) }
                Spacer()
            }.padding(.horizontal, 16).padding(.top, 8)
        }
        .foregroundStyle(.white).animation(.easeOut(duration: 0.2), value: scanner.stage).animation(.easeOut(duration: 0.2), value: scanner.hint)
        .statusBarHidden().persistentSystemOverlays(.hidden)
    }
}

private struct Live: UIViewRepresentable {
    let view: RoomCaptureView
    func makeUIView(context: Context) -> RoomCaptureView { view }
    func updateUIView(_ v: RoomCaptureView, context: Context) {}
}

private struct Pill: ButtonStyle {
    var quiet = false
    func makeBody(configuration c: Configuration) -> some View {
        c.label.font(.body.weight(.semibold)).lineLimit(1).minimumScaleFactor(0.8).padding(.horizontal, 20).frame(height: 46)
            .foregroundStyle(quiet ? AnyShapeStyle(.white) : AnyShapeStyle(Color("Night"))).background(quiet ? AnyShapeStyle(.ultraThinMaterial) : AnyShapeStyle(.white), in: Capsule()).opacity(c.isPressed ? 0.7 : 1)
    }
}

/// Twelve directions around you: white where there is a photo already. The yellow dot is where you look now.
private struct Ring: View {
    let around: [Bool], heading: Float
    var body: some View {
        ZStack {
            ForEach(0..<12, id: \.self) { i in Circle().trim(from: 0.008, to: 1.0 / 12 - 0.008).stroke(.white.opacity(around[i] ? 1 : 0.25), style: .init(lineWidth: 4)).rotationEffect(.degrees(Double(i) * 30 - 105)) }
            Circle().fill(Color(red: 1, green: 0.77, blue: 0.24)).frame(width: 7, height: 7).offset(y: -8).rotationEffect(.degrees(Double(heading) * 360))
        }.padding(3).accessibilityHidden(true)
    }
}

private struct Intro: View {
    let start: () -> Void
    private let lines = [("lightbulb", "Turn on the lights and open the inner doors."), ("iphone", "Hold the phone upright and walk slowly."), ("square.on.square.dashed", "Look at every wall, then at the furniture from several sides."), ("camera", "The photos are taken by themselves.")]
    var body: some View {
        VStack(alignment: .leading, spacing: 26) {
            Spacer()
            Text(Words.of("Scan the room")).font(.largeTitle.weight(.semibold))
            ForEach(lines, id: \.1) { icon, text in Label { Text(Words.of(text)).fixedSize(horizontal: false, vertical: true) } icon: { Image(systemName: icon).frame(width: 34).font(.title3) } }
            Spacer()
            Button(action: start) { Text(Words.of("Start")).frame(maxWidth: .infinity) }.buttonStyle(Pill()).frame(maxWidth: .infinity)
        }.frame(maxWidth: 480).padding(.horizontal, 28).padding(.bottom, 24)
    }
}

private struct Note: View {
    let icon: String, title: String?, text: String, button: String, act: () -> Void
    var body: some View {
        VStack(spacing: 18) {
            Image(systemName: icon).font(.system(size: 38, weight: .light))
            if let title { Text(title).font(.title2.weight(.semibold)) }
            Text(text).multilineTextAlignment(.center)
            Button(button, action: act).buttonStyle(Pill())
        }.padding(36)
    }
}
