import CoreVideo
import simd
import XCTest
@testable import Rieltor3D

final class ScanTests: XCTestCase {
    private func moment(_ degrees: Float, _ x: Float = 0, sharp: Float = 1, time: Double = 0) -> Moment {
        var m = simd_float4x4(simd_quatf(angle: -degrees * .pi / 180, axis: [0, 1, 0])); m.columns.3 = [x, 1.5, 0, 1]; return Moment(pose: m, time: time, sharp: sharp)
    }
    func testANewViewIsKeptAndTheSameOneIsNot() {
        var k = Keyframes(); XCTAssertEqual(k.judge(moment(0)), .add); k.take(moment(0), .add)
        XCTAssertEqual(k.judge(moment(5, 0.1)), .skip); XCTAssertEqual(k.judge(moment(20)), .add); XCTAssertEqual(k.judge(moment(0, 0.6)), .add)
    }
    func testASharperLookReplacesABlurredOne() {
        var k = Keyframes(); k.take(moment(0, sharp: 0.2), .add); k.take(moment(40, sharp: 1), .add)
        XCTAssertEqual(k.judge(moment(3, sharp: 0.4)), .replace(0)); XCTAssertEqual(k.judge(moment(3, sharp: 0.22)), .skip); XCTAssertEqual(k.judge(moment(42, sharp: 1.1)), .skip)
    }
    func testAFullTurnFillsTheRingAndNeverTakesTooMany() {
        var k = Keyframes(); for i in 0..<360 { let m = moment(Float(i)), v = k.judge(m); k.take(m, v) }
        XCTAssertTrue(k.around.allSatisfy { $0 }); XCTAssertTrue((20...24).contains(k.kept.count), "\(k.kept.count)")
        for i in 0..<9000 { let m = moment(Float(i * 20), Float(i / 18)); k.take(m, k.judge(m)) }; XCTAssertEqual(k.kept.count, Keyframes.most)
    }
    func testTheRingKnowsRightFromLeft() { // world: -z ahead, +x right
        var k = Keyframes(); k.take(moment(90), .add); XCTAssertEqual(k.around.firstIndex(of: true), 3)
    }
    func testASwingingPhoneSmears() {
        var k = Keyframes(); XCTAssertNil(k.smear(moment(0, time: 1), exposure: 0.016, focal: 1440))
        let slow = k.smear(moment(1, time: 1.1), exposure: 0.016, focal: 1440)!, fast = k.smear(moment(11, time: 1.2), exposure: 0.016, focal: 1440)!
        XCTAssertEqual(slow, 4, accuracy: 0.3); XCTAssertEqual(fast, 40, accuracy: 3); XCTAssertNil(k.smear(moment(11, time: 5), exposure: 0.016, focal: 1440), "a long pause says nothing about speed")
    }
    func testDetailIsHigherInASharpPicture() {
        let w = 640, h = 480; var sharp = [UInt8](repeating: 0, count: w * h), soft = sharp
        for y in 0..<h { for x in 0..<w { sharp[y * w + x] = (x / 5 + y / 5) % 2 == 0 ? 60 : 180; soft[y * w + x] = UInt8(120 + 60 * sin(Double(x + y) / 5)) } }
        XCTAssertGreaterThan(detail(sharp, width: w, height: h, stride: w), 1.5 * detail(soft, width: w, height: h, stride: w))
    }
    func testDistancesBecomeMillimetresAndDoubtsBecomeNothing() {
        let d = buffer(4, 2, kCVPixelFormatType_DepthFloat32) { (p: UnsafeMutablePointer<Float32>, i) in p.pointee = [1.2345, 0, .nan, 4, 0.5, 20, 2, 3][i] }
        let t = buffer(4, 2, kCVPixelFormatType_OneComponent8) { (p: UnsafeMutablePointer<UInt8>, i) in p.pointee = [2, 2, 2, 0, 1, 2, 2, 2][i] }
        let (data, w, h) = millimetres(d, t); XCTAssertEqual([w, h], [4, 2]); XCTAssertEqual(data.withUnsafeBytes { Array($0.bindMemory(to: UInt16.self)) }, [1235, 0, 0, 0, 500, 0, 2000, 3000].map { UInt16($0) })
    }
    private func buffer<T>(_ w: Int, _ h: Int, _ type: OSType, _ fill: (UnsafeMutablePointer<T>, Int) -> Void) -> CVPixelBuffer {
        var b: CVPixelBuffer?; CVPixelBufferCreate(nil, w, h, type, nil, &b); CVPixelBufferLockBaseAddress(b!, []); let row = CVPixelBufferGetBytesPerRow(b!)
        for y in 0..<h { let l = (CVPixelBufferGetBaseAddress(b!)! + y * row).assumingMemoryBound(to: T.self); for x in 0..<w { fill(l + x, y * w + x) } }
        CVPixelBufferUnlockBaseAddress(b!, []); return b!
    }
    func testAScanSurvivesTheDisk() async throws {
        let f = try ScanFolder.fresh(); var s = ScanFile(); s.shots = [.init(m: matrix_identity_float4x4.list, k: [1, 2, 3, 4], w: 4, h: 3, sharp: 1, dw: 1, dh: 1, exposure: 0.01)]
        XCTAssertNil(ScanFolder.last, "an unfinished scan is no scan"); try f.save(s); XCTAssertNotNil(ScanFolder.last); try Data([7]).write(to: f.path(.photo, 0)); let photo = await f.data(.photo, 0), none = await f.data(.photo, 1)
        XCTAssertEqual(photo, Data([7])); XCTAssertNil(none); let j = try JSONSerialization.jsonObject(with: Data(f.text().utf8)) as! [String: Any]
        XCTAssertEqual((j["shots"] as! [[String: Any]])[0]["m"] as! [Double], [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]); f.remove(); XCTAssertThrowsError(try f.text()); XCTAssertNil(ScanFolder.last)
    }
    @MainActor func testOnlyOurOwnPagesStayInTheApp() {
        for (u, ours) in [("https://ditto1101.github.io/3drieltor/", true), ("https://ditto1101.github.io/3drieltor/#/propose", true), ("https://ditto1101.github.io/testcafe/", false), ("https://ditto1101.github.io/3drieltor-other/", false), ("http://ditto1101.github.io/3drieltor/", false), ("https://example.com/3drieltor/", false)] { XCTAssertEqual(Site.isOurs(URL(string: u)), ours, u) }
    }
    func testEveryTextIsTranslated() {
        XCTAssertEqual(Set(Words.uz.keys), Set(Words.ru.keys)); for (k, v) in Words.uz { XCTAssertEqual(k.contains("%d"), v.contains("%d"), k) }
    }
}
