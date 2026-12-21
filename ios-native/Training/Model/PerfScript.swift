import Foundation
import QuartzCore
import Darwin
import os

/// A fixed benchmark (2026-12-11): with `-perfScript <repeats>` (together with `-perfData 104`) the app plays the same
/// steps by itself (swipe days, open an exercise, swipe its pages, tick and untick, type on the pad, the calendar,
/// switch tabs, an exercise's chart), each one `repeats` times, and measures each: CPU time on the main thread and in
/// the whole app, frames shown, frames dropped and the time lost to them. The results go to `perf-results.json` in
/// the app's Documents folder (read it with `simctl get_app_container … data`) and to the "perf" log.
/// Nothing here runs without the launch argument.
nonisolated enum PerfCPU {
    /// CPU time (ms) used so far by one thread
    static func thread(_ t: thread_act_t) -> Double {
        var info = thread_basic_info()
        var count = mach_msg_type_number_t(MemoryLayout<thread_basic_info>.size / MemoryLayout<integer_t>.size)
        let kr = withUnsafeMutablePointer(to: &info) {
            $0.withMemoryRebound(to: integer_t.self, capacity: Int(count)) { thread_info(t, thread_flavor_t(THREAD_BASIC_INFO), $0, &count) }
        }
        guard kr == KERN_SUCCESS else { return 0 }
        return Double(info.user_time.seconds + info.system_time.seconds) * 1000
            + Double(info.user_time.microseconds + info.system_time.microseconds) / 1000
    }
    /// CPU time (ms) used so far by the whole app (every thread)
    static func process() -> Double {
        var ts = timespec()
        clock_gettime(CLOCK_PROCESS_CPUTIME_ID, &ts)
        return Double(ts.tv_sec) * 1000 + Double(ts.tv_nsec) / 1e6
    }
}

/// What the benchmark asks a screen to do (screens that hold their own state, like which sheet is open, follow it)
struct PerfCmd: Equatable {
    enum Kind: Equatable { case open(LogRoute), close, page(Int), calendar(Bool), detail(String?), empty(Bool) }
    var n: Int
    var kind: Kind
}

@MainActor
enum PerfScript {
    static let repeats: Int = ProcessInfo.processInfo.arguments.contains("-perfScript") ? max(1, UserDefaults.standard.integer(forKey: "perfScript")) : 0
    static var enabled: Bool { repeats > 0 && Perf.fixture }
    static var mainThread: thread_act_t = 0
    private static var n = 0
    private static let poster = OSSignposter(subsystem: "perf", category: .pointsOfInterest)

    struct Result: Codable { var step: String; var mainCPU: [Double]; var procCPU: [Double]; var frames: [Int]; var hitches: [Int]; var lostMs: [Double] }

    static func start(_ store: Store) {
        guard enabled else { return }
        mainThread = mach_thread_self()
        Task { await run(store) }
    }

    /// Sent as a notification, not through the store: a store property read by the screens redrew them on every step
    static let note = Notification.Name("perfCmd")
    private static func send(_ store: Store, _ k: PerfCmd.Kind) { n += 1; NotificationCenter.default.post(name: note, object: PerfCmd(n: n, kind: k)) }
    private static func wait(_ s: Double) async { try? await Task.sleep(for: .milliseconds(Int(s * 1000))) }

    private static func run(_ store: Store) async {
        await wait(4)                                   // launch settles (first sheet caches, fonts)
        // the same day every run (whatever the date): the last trained day with a few exercises up to 11 Dec 2026
        // (the made-up training is saved on the first launch, so its days stay put). Its sets are done, so "tick"
        // takes the last set off and "untick" puts it back.
        guard let k = (0...30).map({ Day0.add("2026-12-11", -$0) }).first(where: { store.dayOf($0).items.count >= 3 }) else {
            Perf.log.log("perfScript: no day with exercises near today"); return
        }
        let items = store.dayOf(k).items
        let route = LogRoute(day: k, exId: items[0].exId, g: items[0].w ?? otherGroup)
        let other = store.data.exercises.max { store.exSets($0.id).count < store.exSets($1.id).count }!.id
        var results: [String: Result] = [:]
        var order: [String] = []

        func measure(_ name: String, settle: Double, _ act: () -> Void) async {
            let hm = HitchMonitor.shared
            let m0 = PerfCPU.thread(mainThread), p0 = PerfCPU.process()
            let f0 = hm.totalFrames, h0 = hm.totalHitches, l0 = hm.totalLost
            let sp = poster.beginInterval("step", "\(name, privacy: .public)")
            act()
            await wait(settle)
            poster.endInterval("step", sp)
            var r = results[name] ?? Result(step: name, mainCPU: [], procCPU: [], frames: [], hitches: [], lostMs: [])
            r.mainCPU.append(PerfCPU.thread(mainThread) - m0); r.procCPU.append(PerfCPU.process() - p0)
            r.frames.append(hm.totalFrames - f0); r.hitches.append(hm.totalHitches - h0); r.lostMs.append(hm.totalLost - l0)
            if results[name] == nil { order.append(name) }
            results[name] = r
            await wait(0.3)
        }

        for _ in 0..<repeats {
            store.tab = .today
            store.selected = k
            await wait(1)
            await measure("idle 1 s", settle: 1) {}
            await measure("day: next", settle: 1) { Motion.run { store.selected = Day0.add(k, 1) } }
            await measure("day: back", settle: 1) { Motion.run { store.selected = k } }
            await measure("exercise: open", settle: 1.4) { send(store, .open(route)) }
            await measure("exercise: idle 1 s", settle: 1) {}
            await measure("exercise: next page", settle: 1) { send(store, .page(1)) }
            await measure("exercise: page back", settle: 1) { send(store, .page(0)) }
            let slot = (store.logModel(k, 0)?.n ?? 1) - 1
            await measure("set: tick", settle: 1) { store.toggle(k, 0, slot) }
            await measure("set: untick", settle: 1) { store.toggle(k, 0, slot) }
            await measure("pad: open", settle: 1) { store.padOpen(k, items[0].exId, 0, .w, group: route.g ?? otherGroup) }
            await measure("pad: 3 keys", settle: 0.6) { store.padKey("1"); store.padKey("0"); store.padKey("0") }
            await measure("pad: close", settle: 1) { store.padClose() }
            store.drafts = [:]
            await measure("exercise: close", settle: 1.2) { send(store, .close) }
            // control: a sheet with nothing in it (what presenting any sheet costs, whatever is in it)
            await measure("control: empty sheet open", settle: 1.4) { send(store, .empty(true)) }
            await measure("control: empty sheet close", settle: 1.2) { send(store, .empty(false)) }
            await measure("calendar: open", settle: 1.4) { send(store, .calendar(true)) }
            await measure("calendar: close", settle: 1.2) { send(store, .calendar(false)) }
            await measure("tab: Exercises", settle: 1) { store.tab = .exercises }
            await measure("chart: open", settle: 1.6) { send(store, .detail(other)) }
            await measure("chart: close", settle: 1.2) { send(store, .detail(nil)) }
            await measure("tab: Today", settle: 1) { store.tab = .today }
        }

        let out = order.compactMap { results[$0] }
        let dir = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
        if let d = try? JSONEncoder().encode(out) { try? d.write(to: dir.appendingPathComponent("perf-results.json")) }
        for r in out {
            func med(_ a: [Double]) -> Double { let s = a.sorted(); return s[s.count / 2] }
            Perf.log.log("RESULT \(r.step, privacy: .public): main \(String(format: "%.1f", med(r.mainCPU)), privacy: .public) ms · app \(String(format: "%.1f", med(r.procCPU)), privacy: .public) ms · dropped \(r.hitches.sorted()[r.hitches.count / 2], privacy: .public) · lost \(String(format: "%.0f", med(r.lostMs)), privacy: .public) ms")
        }
        Perf.log.log("perfScript done")
    }
}
