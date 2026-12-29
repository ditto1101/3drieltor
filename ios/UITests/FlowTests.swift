// The whole way in the simulator: sign in, scan (a recorded one), build, keep the room.
// TEST_RUNNER_SITE=http://127.0.0.1:5201/3drieltor/ TEST_RUNNER_SCAN=<folder of scripts/made-up-scan.mjs> xcodebuild test -scheme Flow …
import XCTest

final class FlowTests: XCTestCase {
    func testAScanBecomesARoom() throws {
        let env = ProcessInfo.processInfo.environment
        guard let site = env["SITE"], let scan = env["SCAN"] else { throw XCTSkip("SITE and SCAN are not set") }
        continueAfterFailure = false
        let app = XCUIApplication(); app.launchArguments = ["-site", site + "?lang=en#/propose", "-recorded", scan, "-fresh", "YES"]; app.launch()
        func tap(_ e: XCUIElement, _ s: TimeInterval = 20) { XCTAssertTrue(e.waitForExistence(timeout: s), "\(e)"); e.tap() }
        func keep(_ name: String) { let a = XCTAttachment(screenshot: app.screenshot()); a.name = name; a.lifetime = .keepAlways; add(a) }
        let web = app.webViews.firstMatch
        let owner = web.buttons["Enter as an owner"]; XCTAssertTrue(owner.waitForExistence(timeout: 20)); web.swipeUp(); sleep(1); owner.tap() // away from the edge of the screen
        tap(web.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Build the first room'")).firstMatch)
        let start = web.buttons["Start the scan"]; XCTAssertTrue(start.waitForExistence(timeout: 20)); sleep(1); keep("setup"); start.tap()
        let begin = app.buttons["Start"]; XCTAssertTrue(begin.waitForExistence(timeout: 10)); keep("intro")
        app.buttons["close-scan"].tap(); XCTAssertTrue(start.waitForExistence(timeout: 10), "closing leads back"); start.tap()
        tap(begin); sleep(1); keep("walking"); let use = app.buttons["Use this room"]; XCTAssertTrue(use.waitForExistence(timeout: 20)); keep("ready"); use.tap()
        let name = web.textFields.firstMatch; XCTAssertTrue(web.staticTexts["Walk around and check it"].waitForExistence(timeout: 90), "the room is built"); sleep(3); keep("result")
        for _ in 0..<4 where !name.isHittable { web.swipeUp() }
        XCTAssertTrue(web.images["Cover picture"].waitForExistence(timeout: 30), "the room is open and its cover is taken"); keep("open")
        tap(name); name.typeText("Scanned"); let done = app.toolbars.buttons.element(boundBy: app.toolbars.buttons.count - 1); if done.exists { done.tap() }; sleep(1)
        tap(web.buttons["Keep this room"])
        XCTAssertTrue(web.staticTexts["Scanned"].waitForExistence(timeout: 30), "it is in the proposal"); keep("kept")
    }
}
