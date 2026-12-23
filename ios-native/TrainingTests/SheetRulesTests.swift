import XCTest

/// Looks through the UI's source for the ways a sheet can linger, close in two steps, open too early or go blank.
/// The rules and what to do instead: UI/Common/SheetFlow.swift.
final class SheetRulesTests: XCTestCase {
    private func files() throws -> [(name: String, text: String)] {
        let ui = URL(filePath: #filePath).deletingLastPathComponent().deletingLastPathComponent().appending(path: "Training/UI")
        let all = try XCTUnwrap(FileManager.default.enumerator(at: ui, includingPropertiesForKeys: nil)).compactMap { $0 as? URL }.filter { $0.pathExtension == "swift" }
        XCTAssertGreaterThan(all.count, 15, "the UI's source wasn't found")
        return try all.map { ($0.lastPathComponent, try String(contentsOf: $0, encoding: .utf8)) }
    }
    private func matches(_ pattern: String, _ text: String) -> [String] {
        let r = try! NSRegularExpression(pattern: pattern), s = text as NSString
        return r.matches(in: text, range: NSRange(location: 0, length: s.length)).map { s.substring(with: $0.range) }
    }
    /// `var saved: (String) -> Void` and the like: how a view hands something to whoever opened it
    private func callbacks(_ text: String) -> String {
        let names = matches(#"(?:var|let) \w+: \(*\([^)\n]*\) -> Void"#, text).map { $0.split(separator: ":")[0].split(separator: " ")[1] }
        return names.isEmpty ? "-" : Set(names).sorted().joined(separator: "|")
    }

    /// A view that hands something back lets its opener do the closing: closing both is two slides, one after the other.
    static func closesTwice(callbacks: String) -> String { #"\b(?:dismiss|close)\(\)\s*[;\n]\s*(?:if [^{\n]*\{\s*)?(?:"# + callbacks + #")\??\("# }

    func testASheetDoesNotCloseItselfAndItsOpener() throws {
        for f in try files() {
            XCTAssertEqual(matches(Self.closesTwice(callbacks: callbacks(f.text)), f.text), [], "\(f.name): let the opener close it")
        }
    }

    /// What opens after a sheet waits for `onDismiss`. These delays are something else: an animation's timing, or a
    /// button that disarms itself.
    func testNothingOpensAfterAGuessedDelay() throws {
        let known = ["Theme.swift": 2, "DayExerciseList.swift": 3, "Sheets.swift": 1, "SummaryView.swift": 1, "NumberPad.swift": 1]
        for f in try files() {
            XCTAssertLessThanOrEqual(matches("asyncAfter", f.text).count, known[f.name] ?? 0,
                                     "\(f.name): a new delay. If it opens or closes a sheet use onDismiss, otherwise count it here")
        }
    }

    /// A page whose item was deleted keeps showing it while it slides away (`WhileThere`)
    func testNoPageGoesBlankWhileItCloses() throws {
        for f in try files() {
            XCTAssertEqual(matches(#"onAppear \{ dismiss\(\) \}"#, f.text), [], "\(f.name): use WhileThere")
        }
    }

    /// SwiftUI's own lists and stacks would show iOS's greys and blue in the pink theme
    func testListsAndStacksUseTheTheme() throws {
        for f in try files() where f.name != "Theme.swift" {
            XCTAssertEqual(matches(#"(?<![\w.])(?:List|Form|NavigationStack) ?[({]"#, f.text), [], "\(f.name): use ThemedList, ThemedForm, ThemedStack")
        }
    }

    func testTheRulesCatchTheOldCode() {
        let p = Self.closesTwice(callbacks: "deleted|done|onAdded|saved")
        for old in ["dismiss(); onAdded(exId)", "dismiss()\n        if let id = r.id { saved(id) }", "dismiss(); deleted()", "close()\n        done(true)"] {
            XCTAssertFalse(matches(p, old).isEmpty, old)
        }
        XCTAssertTrue(matches(p, "done(start); dismiss()").isEmpty, "handing over a value and closing only itself is fine")
    }
}
