// Which moments of the walk are worth a photo: a new view, the phone held still enough, and sharp. No camera in here, only the reasoning.
import Foundation
import simd

struct Moment {
    var pose: simd_float4x4, time: TimeInterval, sharp: Float = 0
    var place: SIMD3<Float> { SIMD3(pose.columns.3.x, pose.columns.3.y, pose.columns.3.z) }
    var look: SIMD3<Float> { -SIMD3(pose.columns.2.x, pose.columns.2.y, pose.columns.2.z) }
}

struct Keyframes {
    static let most = 90
    private(set) var kept: [Moment] = []
    private var last: Moment?

    enum Verdict: Equatable { case skip, add, replace(Int) }

    /// Seconds a pixel is exposed times how fast it moves: the length of the smear in pixels.
    mutating func smear(_ m: Moment, exposure: TimeInterval, focal: Float) -> Float? {
        defer { last = m }
        guard let l = last, m.time > l.time, m.time - l.time < 0.5 else { return nil }
        let dt = Float(m.time - l.time), turn = acos(min(1, max(-1, dot(l.look, m.look)))), step = distance(l.place, m.place)
        return (turn + step / 1.5) / dt * Float(exposure) * focal
    }

    static func angle(_ a: Moment, _ b: Moment) -> Float { acos(min(1, max(-1, dot(a.look, b.look)))) * 180 / .pi }

    /// A view nobody has kept yet is added. A second look at the same view replaces the first if it is clearly sharper.
    func judge(_ m: Moment) -> Verdict {
        var near: (Int, Float)?
        for (i, k) in kept.enumerated() {
            let a = Keyframes.angle(k, m), d = distance(k.place, m.place), far = a / 17 + d / 0.45
            if far < 1, far < (near?.1 ?? .infinity) { near = (i, far) }
        }
        if let (i, _) = near { return m.sharp > kept[i].sharp * 1.3 ? .replace(i) : .skip }
        return kept.count < Keyframes.most ? .add : .skip
    }
    mutating func take(_ m: Moment, _ v: Verdict) { switch v { case .add: kept.append(m); case .replace(let i): kept[i] = m; case .skip: break } }

    /// Which of twelve directions around have been photographed: shown while scanning.
    var around: [Bool] {
        var r = [Bool](repeating: false, count: 12)
        for k in kept { let a = atan2(k.look.x, -k.look.z) / (2 * .pi) + 1; let i = Int((a * 12).rounded()) % 12; r[i] = true }
        return r
    }
}

/// How much fine detail a grey picture has: the mean square of its Laplacian, against its brightness. `step` skips pixels.
func detail(_ p: UnsafePointer<UInt8>, width: Int, height: Int, stride row: Int, step: Int = 4) -> Float {
    var sum = 0.0, light = 0.0, n = 0.0
    var y = step; while y < height - step { let l = p + y * row
        var x = step; while x < width - step {
            let c = Int(l[x]), v = 4 * c - Int(l[x - 1]) - Int(l[x + 1]) - Int(l[x - row]) - Int(l[x + row])
            sum += Double(v * v); light += Double(c); n += 1; x += step }
        y += step }
    guard n > 0 else { return 0 }
    let mean = max(12, light / n); return Float((sum / n).squareRoot() / mean)
}
