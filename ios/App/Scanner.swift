// The scan itself. RoomPlan measures walls, doors, windows and furniture; along the way we keep sharp pictures with the exact
// place of the camera and the distances the LiDAR measured, so that the page can paint the room with them.
import ARKit
import AVFoundation
import CoreImage
import RoomPlan
import SwiftUI

@objc(RieltorScanner)
final class Scanner: NSObject, ObservableObject, RoomCaptureViewDelegate, RoomCaptureSessionDelegate {
    enum Stage: Equatable { case intro, noCamera, walking, finishing, ready, failed(String) }

    @Published var stage: Stage = .intro
    @Published var photos = 0
    @Published var around = [Bool](repeating: false, count: 12)
    @Published var heading: Float = 0 // where the phone looks now, in turns
    @Published var hint: String?
    @Published private(set) var view: RoomCaptureView?

    private let ar = ARSession(), work = DispatchQueue(label: "photos", qos: .userInitiated), draw = CIContext(options: [.cacheIntermediates: false])
    private var timer: DispatchSourceTimer?, walls = 0
    // Only touched on `work`.
    private var frames = Keyframes(), shots: [ScanFile.Shot] = [], anchors: [ARAnchor] = [], folder: ScanFolder?, deaf = 0

    override init() { super.init() }
    required init?(coder: NSCoder) { super.init() } // RoomPlan asks for it, nobody uses it
    func encode(with coder: NSCoder) {}

    // MARK: start and stop

    func start() {
        guard Recorded.folder == nil else { return playRecorded() }
        AVCaptureDevice.requestAccess(for: .video) { ok in DispatchQueue.main.async { ok ? self.begin() : (self.stage = .noCamera) } }
    }
    private func begin() {
        guard RoomCaptureSession.isSupported else { stage = .failed(Words.of("The scan did not work out. Try again, a little slower.")); return }
        photos = 0; walls = 0; around = .init(repeating: false, count: 12); hint = nil
        work.async { [self] in frames = Keyframes(); shots = []; anchors = []; deaf = 0; folder = try? ScanFolder.fresh() }
        let v = view ?? RoomCaptureView(frame: UIScreen.main.bounds, arSession: ar)
        v.delegate = self; v.captureSession.delegate = self; view = v
        var c = RoomCaptureSession.Configuration(); c.isCoachingEnabled = true
        v.captureSession.run(configuration: c)
        UIApplication.shared.isIdleTimerDisabled = true; stage = .walking
        let t = DispatchSource.makeTimerSource(queue: work); t.schedule(deadline: .now() + 1, repeating: 0.1); t.setEventHandler { [weak self] in self?.look() }; t.resume(); timer = t
    }
    /// The room is complete enough to be built. If not, `hint` says what is missing.
    func finish() {
        if walls < 3 { hint = Words.of("The room is not closed yet: show the phone every wall."); return }
        if photos < 8 { hint = Words.of("Not enough photos yet. Walk around the room once."); return }
        stop(); stage = .finishing; view?.captureSession.stop()
    }
    func leave() {
        stop(); guard let v = view else { return }
        v.delegate = nil; v.captureSession.delegate = nil // a scan that was given up must not speak into the next one
        if stage == .walking { v.captureSession.stop() }
        ar.pause(); v.removeFromSuperview(); view = nil
    }
    private func stop() {
        timer?.cancel(); timer = nil; UIApplication.shared.isIdleTimerDisabled = false
        // ARKit corrects its map while you walk. The anchors moved along with it, the first notes did not.
        let now = ar.currentFrame?.anchors ?? []
        work.async { [self] in for (i, a) in anchors.enumerated() { if let b = now.first(where: { $0.identifier == a.identifier }) { shots[i].m = b.transform.list } } }
    }

    // MARK: photos

    private func look() {
        guard let f = ar.currentFrame else { return }
        if f.sceneDepth == nil { deaf += 1; if deaf % 15 == 5 { askForDepth() } } else { deaf = 0 }
        guard case .normal = f.camera.trackingState else { return }
        var m = Moment(pose: f.camera.transform, time: f.timestamp)
        let turn = atan2(m.look.x, -m.look.z) / (2 * .pi), focal = f.camera.intrinsics.columns.0.x
        guard let smear = frames.smear(m, exposure: f.camera.exposureDuration, focal: focal) else { return }
        DispatchQueue.main.async { self.heading = turn }
        // In pixels. A sharper look at the same view replaces it later.
        guard smear < 14, f.sceneDepth != nil || deaf > 60 else { return } // a scan without distances is better than none
        m.sharp = f.capturedImage.sharpness; let v = frames.judge(m); guard v != .skip, let folder else { return }
        let at: Int; if case .replace(let i) = v { at = i } else { at = shots.count }
        guard let shot = try? keep(f, sharp: m.sharp, folder, at) else { return }
        let anchor = ARAnchor(name: "photo", transform: f.camera.transform); ar.add(anchor: anchor)
        if at < shots.count { ar.remove(anchor: anchors[at]); shots[at] = shot; anchors[at] = anchor } else { shots.append(shot); anchors.append(anchor) }
        frames.take(m, v); let n = shots.count, a = frames.around
        DispatchQueue.main.async { self.photos = n; self.around = a; if n >= 8 { self.hint = nil } }
    }
    private func keep(_ f: ARFrame, sharp: Float, _ folder: ScanFolder, _ n: Int) throws -> ScanFile.Shot {
        let size = f.camera.imageResolution, small = min(1, 2048 / max(size.width, size.height)), k = f.camera.intrinsics, s = Float(small)
        var picture = CIImage(cvPixelBuffer: f.capturedImage); if small < 1 { picture = picture.transformed(by: .init(scaleX: small, y: small), highQualityDownsample: true) }
        guard let jpeg = draw.jpegRepresentation(of: picture, colorSpace: CGColorSpace(name: CGColorSpace.sRGB)!, options: [kCGImageDestinationLossyCompressionQuality as CIImageRepresentationOption: 0.86]) else { throw CocoaError(.fileWriteUnknown) }
        try jpeg.write(to: folder.path(.photo, n))
        let (mm, dw, dh) = f.sceneDepth.map { millimetres($0.depthMap, $0.confidenceMap) } ?? (Data(), 0, 0)
        try mm.write(to: folder.path(.depth, n))
        return .init(m: f.camera.transform.list, k: [k.columns.0.x * s, k.columns.1.y * s, k.columns.2.x * s, k.columns.2.y * s], w: Int(size.width * small), h: Int(size.height * small), sharp: sharp, dw: dw, dh: dh, exposure: f.camera.exposureDuration)
    }
    /// RoomPlan starts the session its own way and may leave out the distances we need. Then it is asked again, without a restart.
    private func askForDepth() {
        guard ARWorldTrackingConfiguration.supportsFrameSemantics(.sceneDepth), let c = ar.configuration as? ARWorldTrackingConfiguration else { return }
        c.frameSemantics.insert(.sceneDepth); ar.run(c)
    }

    // MARK: what RoomPlan tells

    func captureSession(_ s: RoomCaptureSession, didStartWith c: RoomCaptureSession.Configuration) { work.async { self.askForDepth() } }
    func captureSession(_ s: RoomCaptureSession, didUpdate room: CapturedRoom) { let n = room.walls.count; DispatchQueue.main.async { self.walls = n } }
    func captureView(shouldPresent data: CapturedRoomData, error: (any Error)?) -> Bool {
        if let error { fail(error); return false } // also when RoomPlan ends the walk by itself
        return stage == .finishing
    }
    func captureView(didPresent room: CapturedRoom, error: (any Error)?) {
        if let error { return fail(error) }
        work.async { [self] in
            guard let folder else { return }
            do { try folder.save(ScanFile(room, shots)); DispatchQueue.main.async { self.stage = .ready } } catch { fail(error) }
        }
    }
    private func fail(_ e: any Error) {
        let text: String
        switch e { case RoomCaptureSession.CaptureError.deviceTooHot: text = "The phone is too hot. Let it cool down for a few minutes."
        case RoomCaptureSession.CaptureError.exceedSceneSizeLimit, RoomBuilder.BuildError.exceedSceneSizeLimit: text = "The room is too large for one scan. Scan it in parts."
        default: text = "The scan did not work out. Try again, a little slower." }
        DispatchQueue.main.async { guard self.stage != .intro else { return }; self.stop(); self.stage = .failed(Words.of(text)) }
    }
    func result(_ then: @escaping (ScanFolder?) -> Void) { if let r = Recorded.folder { return then(r) }; work.async { let f = self.folder; DispatchQueue.main.async { then(f) } } }

    // In the simulator: counts up as if somebody walked, then hands over the recorded scan.
    private func playRecorded() {
        stage = .walking; photos = 0
        Timer.scheduledTimer(withTimeInterval: 0.06, repeats: true) { t in
            self.photos += 1; self.heading = Float(self.photos) / 28; self.around[(self.photos * 12 / 28) % 12] = true
            if self.photos >= 28 { t.invalidate(); self.stage = .ready }
        }
    }
}

extension ScanFile {
    init(_ room: CapturedRoom, _ shots: [Shot]) {
        self.init(); self.shots = shots
        var u = utsname(); uname(&u); device = withUnsafeBytes(of: &u.machine) { String(decoding: $0.prefix { $0 != 0 }, as: UTF8.self) }
        let plate = { (s: CapturedRoom.Surface) in Plate(m: s.transform.list, w: s.dimensions.x, h: s.dimensions.y) }
        walls = room.walls.map(plate); doors = room.doors.map(plate); windows = room.windows.map(plate); openings = room.openings.map(plate)
        floors = room.floors.map { s in
            let half = s.dimensions / 2, own = s.polygonCorners, p = own.count > 2 ? own : [SIMD3(-half.x, -half.y, 0), SIMD3(half.x, -half.y, 0), SIMD3(half.x, half.y, 0), SIMD3(-half.x, half.y, 0)]
            var f = plate(s); f.corners = p.map { let q = s.transform * SIMD4($0, 1); return [q.x, q.y, q.z] }; return f
        }
        objects = room.objects.map { Thing(kind: String(describing: $0.category), m: $0.transform.list, size: [$0.dimensions.x, $0.dimensions.y, $0.dimensions.z]) }
    }
}

extension CVPixelBuffer {
    /// Of the grey part of a camera picture.
    var sharpness: Float {
        CVPixelBufferLockBaseAddress(self, .readOnly); defer { CVPixelBufferUnlockBaseAddress(self, .readOnly) }
        guard let p = CVPixelBufferGetBaseAddressOfPlane(self, 0) else { return 0 }
        return detail(p.assumingMemoryBound(to: UInt8.self), width: CVPixelBufferGetWidthOfPlane(self, 0), height: CVPixelBufferGetHeightOfPlane(self, 0), stride: CVPixelBufferGetBytesPerRowOfPlane(self, 0))
    }
}

/// Metres as floats become whole millimetres; what the LiDAR itself does not trust becomes 0.
func millimetres(_ depth: CVPixelBuffer, _ trust: CVPixelBuffer?) -> (Data, Int, Int) {
    CVPixelBufferLockBaseAddress(depth, .readOnly); defer { CVPixelBufferUnlockBaseAddress(depth, .readOnly) }
    if let trust { CVPixelBufferLockBaseAddress(trust, .readOnly) }; defer { if let trust { CVPixelBufferUnlockBaseAddress(trust, .readOnly) } }
    let w = CVPixelBufferGetWidth(depth), h = CVPixelBufferGetHeight(depth); var out = [UInt16](repeating: 0, count: w * h)
    guard let d = CVPixelBufferGetBaseAddress(depth) else { return (Data(), 0, 0) }
    let row = CVPixelBufferGetBytesPerRow(depth), t = trust.flatMap(CVPixelBufferGetBaseAddress), own = trust.map(CVPixelBufferGetBytesPerRow) ?? 0
    for y in 0..<h {
        let line = (d + y * row).assumingMemoryBound(to: Float32.self), sure = t.map { ($0 + y * own).assumingMemoryBound(to: UInt8.self) }
        for x in 0..<w { let v = line[x]; if v.isFinite, v > 0.1, v < 12, (sure?[x] ?? 2) >= 1 { out[y * w + x] = UInt16((v * 1000).rounded()) } }
    }
    return (out.withUnsafeBytes { Data($0) }, w, h)
}
