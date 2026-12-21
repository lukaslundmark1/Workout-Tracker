import XCTest
@testable import Training

/// The ported rules, checked against what app.js does with the same input.
final class LogicTests: XCTestCase {
    private func set(_ ex: String, _ date: String, _ slot: Int, _ w: Double, _ r: Int, ts: Double = 0) -> LoggedSet {
        LoggedSet(id: "\(ex)-\(date)-\(slot)", exId: ex, date: date, slot: slot, weight: w, reps: r, ts: ts)
    }
    private func store(_ sets: [LoggedSet], days: [String: Day] = [:]) -> Store {
        var d = AppData()
        d.exercises = [Exercise(id: "a", name: "Bench press"), Exercise(id: "b", name: "Squat")]
        d.sets = sets
        d.days = days
        return Store(data: d, persist: false)
    }

    func testE1rm() {
        // app.js: e1rm({weight: 100, reps: 5}) = 100*100 / (48.8 + 53.8*exp(-0.375)) = 116.5825 (node)
        XCTAssertEqual(e1rm(set("a", "2026-01-01", 0, 100, 5)), 116.5825, accuracy: 0.0001)
        XCTAssertEqual(e1rm(set("a", "2026-01-01", 0, 100, 1)), 100)
    }

    func testParsing() {
        XCTAssertEqual(parseW("77,5"), 77.5)
        XCTAssertEqual(parseW("80"), 80)
        XCTAssertEqual(parseW("0"), 0)
        XCTAssertNil(parseW(""))
        XCTAssertNil(parseW("abc"))
        XCTAssertEqual(parseR("8"), 8)
        XCTAssertNil(parseR("0"))
        XCTAssertNil(parseR(""))
    }

    func testUnitsAndCompactText() {
        let kg = Units(imperial: false), lb = Units(imperial: true)
        XCTAssertEqual(kg.w(77.5), "77.5")
        XCTAssertEqual(kg.w(80), "80")
        XCTAssertEqual(lb.w(100), "220.5")           // Math.round(100 * 2.20462262 * 10) / 10
        let ss = [set("a", "d", 0, 82.5, 8), set("a", "d", 1, 82.5, 7), set("a", "d", 2, 85, 5)]
        XCTAssertEqual(kg.compact(ss), "82.5 kg × 8, 7 · 85 kg × 5")
        XCTAssertEqual(kg.compact([set("a", "d", 0, 0, 12)]), "12 reps")
    }

    func testDates() {
        XCTAssertEqual(Day0.add("2026-12-31", 1), "2027-01-01")
        XCTAssertEqual(Day0.add("2026-03-01", -1), "2026-02-28")
        XCTAssertEqual(Day0.weekStart("2026-11-11", firstDay: 1), "2026-11-09")   // Wednesday → Monday
        XCTAssertEqual(Day0.weekStart("2026-11-11", firstDay: 0), "2026-11-08")   // → Sunday
        XCTAssertEqual(Fmt.long("2026-11-11"), "Wednesday 11 November")
        XCTAssertEqual(Fmt.short("2026-11-11"), "Wed 11 Nov")
        XCTAssertEqual(Fmt.dur(65_000), "1:05")
        XCTAssertEqual(Fmt.dur(3_725_000), "1:02:05")
        XCTAssertEqual(Fmt.mins(65 * 60000), "1 h 5 min")
    }

    func testPersonalRecords() {
        let s = store([
            set("a", "2026-11-01", 0, 80, 8), set("a", "2026-11-01", 1, 80, 8),
            set("a", "2026-11-04", 0, 82.5, 8), set("a", "2026-11-04", 1, 80, 6),
            set("a", "2026-11-07", 0, 80, 8),
        ])
        XCTAssertNil(s.prFor("a", "2026-11-01"), "the first session doesn't count")
        XCTAssertEqual(s.prFor("a", "2026-11-04")?.set.id, "a-2026-11-04-0")
        XCTAssertNil(s.prFor("a", "2026-11-07"), "doesn't beat 82.5 × 8")
    }

    func testBeatsLastTime() {
        func x(_ w: Double, _ r: Int) -> LoggedSet { LoggedSet(id: "s", exId: "e", date: "2026-11-14", slot: 0, weight: w, reps: r, ts: 0) }
        XCTAssertTrue(Store.beats(x(80, 9), x(80, 8)), "more reps, same weight")
        XCTAssertTrue(Store.beats(x(82.5, 8), x(80, 8)), "heavier, same reps")
        XCTAssertTrue(Store.beats(x(82.5, 9), x(80, 8)))
        XCTAssertTrue(Store.beats(x(85, 6), x(80, 8)), "heavier, fewer reps, higher est. 1RM")
        XCTAssertFalse(Store.beats(x(85, 5), x(80, 8)), "heavier, fewer reps, lower est. 1RM")
        XCTAssertFalse(Store.beats(x(80, 8), x(80, 8)), "the same")
        XCTAssertFalse(Store.beats(x(77.5, 12), x(80, 8)), "lighter doesn't count")
        XCTAssertFalse(Store.beats(x(82.5, 6), x(80, 8)), "heavier, two reps fewer, lower est. 1RM")
    }

    func testSetPRs() {
        // Lukas's case: set 1 the same as last week, set 2 one rep more (a lower est. 1RM than set 1) → set 2 is a PR
        let s = store([
            set("a", "2026-11-01", 0, 100, 5), set("a", "2026-11-01", 1, 80, 8),
            set("a", "2026-11-08", 0, 100, 5), set("a", "2026-11-08", 1, 80, 9), set("a", "2026-11-08", 2, 80, 6),
        ])
        XCTAssertTrue(s.setPRs("a", "2026-11-01", s.setsOf("a", "2026-11-01")).isEmpty, "the first session doesn't count")
        let prs = s.setPRs("a", "2026-11-08", s.setsOf("a", "2026-11-08"))
        XCTAssertEqual(Set(prs.keys), ["a-2026-11-08-1"], "set 3 has no set 3 last time")
        XCTAssertEqual(prs["a-2026-11-08-1"]?.chip, "+1 rep")
        XCTAssertEqual(prs["a-2026-11-08-1"]?.best, false)
        // a best ever gets the trophy; another set beating last time keeps its own chip
        s.data.sets.append(set("a", "2026-11-15", 0, 102.5, 5))
        s.data.sets.append(set("a", "2026-11-15", 1, 82.5, 9))
        let p2 = s.setPRs("a", "2026-11-15", s.setsOf("a", "2026-11-15"))
        XCTAssertEqual(p2["a-2026-11-15-0"], SetPR(chip: "+2.5 kg", best: true, beat: s.setsOf("a", "2026-11-08")[0]))
        XCTAssertEqual(p2["a-2026-11-15-1"]?.chip, "+2.5 kg")
        XCTAssertEqual(p2["a-2026-11-15-1"]?.best, false)
    }

    func testSuggestions() {
        var day = Day(); day.items = [WorkoutItem(exId: "a", sets: 4)]
        let s = store([
            set("a", "2026-11-01", 0, 80, 8), set("a", "2026-11-01", 1, 80, 7), set("a", "2026-11-01", 2, 77.5, 6),
            set("a", "2026-11-04", 0, 82.5, 6),
        ], days: ["2026-11-04": day])
        let m = s.logModel("2026-11-04", 0)!
        XCTAssertEqual(m.n, 4)
        XCTAssertEqual(m.prevK, "2026-11-01")
        // a row with its own set last time keeps it after the set above is ticked (2026-11-20)
        XCTAssertEqual(s.suggest(m, 1), Draft(w: "80", r: "7"))
        // past the end of last time → the closest finished set above it today
        XCTAssertEqual(s.suggest(m, 3), Draft(w: "82.5", r: "6"))
        // nothing ticked above → same set last time; past the end → last set last time
        s.data.sets = s.data.sets.filter { $0.date != "2026-11-04" }
        let m2 = s.logModel("2026-11-04", 0)!
        XCTAssertEqual(s.suggest(m2, 1), Draft(w: "80", r: "7"))
        XCTAssertEqual(s.suggest(m2, 3), Draft(w: "77.5", r: "6"))
        // what you typed wins
        s.drafts[m2.dkey] = [2: Draft(w: "90", r: "3")]
        XCTAssertEqual(s.suggest(m2, 2), Draft(w: "90", r: "3"))
    }

    /// Last time set 2 was skipped (sets 1 and 3 ticked): set 3 is still set 3, not "the second one" (2026-12-21)
    func testASkippedSetLastTimeKeepsItsPlace() {
        var day = Day(); day.items = [WorkoutItem(exId: "a", sets: 3)]
        let s = store([set("a", "2026-11-01", 0, 80, 8), set("a", "2026-11-01", 2, 60, 12)], days: ["2026-11-04": day])
        let m = s.logModel("2026-11-04", 0)!
        XCTAssertEqual(s.suggest(m, 2), Draft(w: "60", r: "12"), "set 3 → set 3")
        let now = [set("a", "2026-11-04", 1, 62.5, 12), set("a", "2026-11-04", 2, 62.5, 12)]
        s.data.sets += now
        let prs = s.setPRs("a", "2026-11-04", now)
        XCTAssertNil(prs["a-2026-11-04-1"], "there was no set 2 to beat")
        XCTAssertEqual(prs["a-2026-11-04-2"]?.chip, "+2.5 kg")
    }

    /// Bodyweight exercises are logged at 0 kg, so their estimated 1RM is 0: no dividing by it (it closed the app when the
    /// summary opened, found 2026-12-21). The change is then in reps.
    func testSummaryOfABodyweightExercise() {
        func delta(_ w: Double, _ r: Int, after w0: Double, _ r0: Int) -> WorkoutSummary.Delta {
            store([set("a", "2026-11-01", 0, w0, r0), set("a", "2026-11-04", 0, w, r)]).summary("2026-11-04").exercises[0].delta
        }
        XCTAssertEqual(delta(0, 12, after: 0, 10), .up(20))
        XCTAssertEqual(delta(0, 10, after: 0, 10), .same)
        XCTAssertEqual(delta(0, 8, after: 0, 10), .down(20))
        XCTAssertEqual(delta(10, 5, after: 0, 10), .up(100), "with weight for the first time")
        XCTAssertEqual(delta(0, 10, after: 10, 5), .down(100))
    }

    func testBackupRoundTrip() throws {
        // A backup in the web app's shape (numbers as JS writes them, optional fields missing) loads and saves back the same way
        let json = """
        {"exercises":[{"id":"b:benchpress","name":"Bench press","track":["weight","reps"],"instructions":"","video":"","lib":"b:benchpress"}],
         "workouts":[{"id":"w1","name":"Push","items":[{"exId":"b:benchpress","sets":3}]}],
         "days":{"2026-11-11":{"items":[{"exId":"b:benchpress","sets":null}],"workouts":[{"id":"w1","name":"Push"}],"session":{"start":1762880000000}}},
         "sets":[{"id":"s1","exId":"b:benchpress","date":"2026-11-11","slot":0,"weight":82.5,"reps":8,"ts":1762880100000}],
         "plans":[],"activePlan":null,"settings":{"units":"metric","theme":"system","weekStart":1,"defaultSets":3,"name":""},"version":3}
        """
        let d = try JSONDecoder().decode(AppData.self, from: Data(json.utf8))
        XCTAssertEqual(d.sets.first?.weight, 82.5)
        XCTAssertNil(d.days["2026-11-11"]?.items.first?.sets)
        XCTAssertEqual(d.days["2026-11-11"]?.session?.start, 1762880000000)
        let again = try JSONDecoder().decode(AppData.self, from: JSONEncoder().encode(d))
        XCTAssertEqual(again, d)
    }

    func testNumberPadTyping() {
        var day = Day(); day.items = [WorkoutItem(exId: "a", sets: 2)]
        let s = store([], days: ["2026-11-11": day])
        s.padOpen("2026-11-11", "a", 0, .w)
        s.padKey("7"); s.padKey("7"); s.padKey("."); s.padKey("5")
        XCTAssertEqual(s.padValue, "77.5")
        s.padKey("5")                                  // two decimals at most → ignored after "77.5"? (one more allowed)
        XCTAssertEqual(s.padValue, "77.55")
        s.padKey("1")
        XCTAssertEqual(s.padValue, "77.55")
        s.padKey("back"); s.padKey("back")
        XCTAssertEqual(s.padValue, "77.")
        s.padKey("plus")
        XCTAssertEqual(s.padValue, "79.5")
        s.padKey("next")
        XCTAssertEqual(s.pad?.field, .r)
        s.padKey("1"); s.padKey("0")
        XCTAssertEqual(s.padValue, "10")
        s.padKey("next")
        XCTAssertEqual(s.pad?.i, 1)
        XCTAssertEqual(s.pad?.field, .w)
        XCTAssertEqual(s.padValue, "")                 // nothing above it ticked and no history
    }
}

final class PRChipTests: XCTestCase {
    private func set(_ w: Double, _ r: Int) -> LoggedSet { LoggedSet(id: "s", exId: "e", date: "2026-11-14", slot: 0, weight: w, reps: r, ts: 0) }
    func testChipText() {
        let kg = Units(imperial: false), lb = Units(imperial: true)
        XCTAssertEqual(Store.chipText(set(60, 9), beat: set(55, 10), kg), "+5 kg")
        XCTAssertEqual(Store.chipText(set(62.5, 5), beat: set(60, 5), kg), "+2.5 kg")
        XCTAssertEqual(Store.chipText(set(60, 9), beat: set(60, 8), kg), "+1 rep")
        XCTAssertEqual(Store.chipText(set(60, 11), beat: set(60, 8), kg), "+3 reps")
        XCTAssertEqual(Store.chipText(set(50, 15), beat: set(60, 6), kg), "PR")
        XCTAssertEqual(Store.chipText(set(60, 5), beat: set(55, 5), lb), "+11 lb")
    }
}
