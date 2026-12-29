// One scan on disk: scan.json with all measurements, and for every kept view n.jpg (as the camera saw it) and n.depth
// (whole millimetres, 16 bit, row by row, 0 = not measured). The page does all the thinking, see src/scan/lidar.js.
import Foundation
import simd

struct ScanFile: Codable {
    struct Plate: Codable { var m: [Float]; var w: Float; var h: Float; var corners: [[Float]]? }
    struct Thing: Codable { var kind: String; var m: [Float]; var size: [Float] }
    struct Shot: Codable { var m: [Float]; var k: [Float]; var w: Int; var h: Int; var sharp: Float; var dw: Int; var dh: Int; var exposure: Double }
    var version = 1
    var device = ""
    var walls: [Plate] = [], floors: [Plate] = [], doors: [Plate] = [], windows: [Plate] = [], openings: [Plate] = []
    var objects: [Thing] = []
    var shots: [Shot] = []
}

extension simd_float4x4 { var list: [Float] { [columns.0, columns.1, columns.2, columns.3].flatMap { [$0.x, $0.y, $0.z, $0.w] } } }

final class ScanFolder {
    enum Kind: String { case photo = "jpg", depth = "depth" }
    let url: URL, borrowed: Bool // borrowed: a recorded scan that is not ours to delete

    init(url: URL, borrowed: Bool = false) { self.url = url; self.borrowed = borrowed }

    private static var place: URL { FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0].appendingPathComponent("scan", isDirectory: true) }
    /// A new empty folder. Only the last scan is kept, and it is never part of a backup.
    static func fresh() throws -> ScanFolder {
        try? FileManager.default.removeItem(at: place)
        try FileManager.default.createDirectory(at: place, withIntermediateDirectories: true)
        return ScanFolder(url: place)
    }
    /// The last finished scan, if no room was made of it yet: the page may have been closed in between.
    static var last: ScanFolder? { FileManager.default.fileExists(atPath: place.appendingPathComponent("scan.json").path) ? ScanFolder(url: place) : nil }
    func path(_ kind: Kind, _ n: Int) -> URL { url.appendingPathComponent("\(n).\(kind.rawValue)") }
    func data(_ kind: Kind, _ n: Int) async -> Data? { try? Data(contentsOf: path(kind, n)) }
    func save(_ file: ScanFile) throws { let e = JSONEncoder(); try e.encode(file).write(to: url.appendingPathComponent("scan.json"), options: .atomic) }
    func text() throws -> String { try String(contentsOf: url.appendingPathComponent("scan.json"), encoding: .utf8) }
    func remove() {
        guard !borrowed else { return }
        #if DEBUG
        let kept = url.deletingLastPathComponent().appendingPathComponent("used-scan", isDirectory: true) // for tuning the builder on a Mac
        try? FileManager.default.removeItem(at: kept); try? FileManager.default.moveItem(at: url, to: kept)
        #else
        try? FileManager.default.removeItem(at: url)
        #endif
    }
}

/// The simulator has no camera and no LiDAR: there, a scan recorded before stands in for one (launch argument -recorded <folder>).
enum Recorded {
    static var folder: ScanFolder? {
        #if DEBUG
        guard let p = UserDefaults.standard.string(forKey: "recorded") else { return nil }
        return ScanFolder(url: URL(fileURLWithPath: p, isDirectory: true), borrowed: true)
        #else
        return nil
        #endif
    }
}
