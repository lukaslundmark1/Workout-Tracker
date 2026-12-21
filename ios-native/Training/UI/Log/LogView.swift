import SwiftUI

/// The exercise screen: one page per exercise of the day; swipe between them, page dots at the bottom.
struct LogView: View {
    @Environment(Store.self) private var store
    @Environment(\.dismiss) private var dismiss
    let day: String
    var finished: (GroupKey?) -> Void        // a workout was finished here: close this, then show its summary (nil: nothing logged)
    @State private var pos: Int?
    @State private var finishFor: GroupKey?
    @State private var popUp: LogPopUp?
    @State private var adding: AddTo?
    @State private var added: String?        // the page to go to once the Add sheet has gone
    @State private var openedAt = Date()     // pages shown right as the screen opens land their rows one by one

    /// The page is known before the screen is drawn (setting it afterwards made the page dots spring in from the top)
    init(day: String, startIndex: Int, finished: @escaping (GroupKey?) -> Void) {
        self.day = day; self.finished = finished
        _pos = State(initialValue: startIndex)
    }

    private var items: [WorkoutItem] { store.dayOf(day).items }
    /// The workout of the exercise on screen (the timer at the top is that workout's)
    private var group: String { let it = items; let p = min(pos ?? 0, it.count - 1); return p >= 0 ? (it[p].w ?? otherGroup) : otherGroup }

    var body: some View {
        let _ = Perf.body("LogView")
        NavigationStack {
            ScrollView(.horizontal) {
                LazyHStack(spacing: 0) {
                    // by place, not by exercise: a swap changes the page's contents, where a new page would fade in over the old one
                    ForEach(items.indices, id: \.self) { i in
                        LogPage(day: day, idx: i, openedAt: openedAt, onFinish: { g in finishFor = GroupKey(k: day, g: g) }, openPopUp: { popUp = $0 }, openAdd: { adding = $0 })
                            .containerRelativeFrame([.horizontal, .vertical])   // (both: with only the width, the pager measured the page's whole content to know its height, ~25 ms in the first frame of a swipe or an open; 2026-12-11)
                            .id(i)
                    }
                }
                .scrollTargetLayout()
            }
            .scrollTargetBehavior(.paging)
            .scrollPosition(id: $pos)
            .scrollIndicators(.hidden)
            .background(Color.bg)
            .overlay(alignment: .bottom) { LogBottom(count: items.count, pos: $pos) }
            .overlay(alignment: .top) { ToastView() }
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .topBarLeading) {
                    Button { dismiss() } label: { Image(systemName: "chevron.down") }
                        .accessibilityLabel("Close")
                }
                ToolbarItem(placement: .topBarTrailing) { TimerButton(day: day, g: group, onFinish: { finishFor = GroupKey(k: day, g: group) }) }
            }
        }
        // drawn by the page, not a sheet: a sheet on top would turn this page grey (see PopUpHost)
        .overlay {
            PopUpHost(item: $finishFor) { r in
                FinishSheet(day: r.k, g: r.g, done: finished)     // (the pop-up goes down with the page)
            }
        }
        .overlay {
            PopUpHost(item: $popUp) { p in
                switch p {
                case .note(let exId): NoteSheet(exId: exId)
                case .video(let exId, let g): LinkVideoSheet(day: day, exId: exId, g: g)
                }
            }
        }
        // Opened from here, not from the page, so it doesn't depend on a page that a swap changes
        .sheet(item: $adding, onDismiss: {
            guard let id = added else { return }
            added = nil
            if let j = items.firstIndex(where: { $0.pageId == id }) { Motion.run(Motion.screen) { pos = j } }
        }) { a in
            AddSheet(day: day, exercisesOnly: true, group: a.group, swapping: a.swapping) { exId in
                if a.swapping == nil { added = exId.map { WorkoutItem.pageId($0, a.group) } }
                adding = nil
            }
        }
        .pageColors()
        .onAppear { store.logDepth += 1 }
        .onChange(of: pos) { old, new in
            if old != nil, new != nil, old != new { Haptics.select(); store.padClose() }
        }
        .onDisappear { store.padClose(); store.logDepth = max(0, store.logDepth - 1) }
        .onChange(of: items.count) { _, n in if n == 0 { dismiss() } else if let p = pos, p >= n { pos = n - 1 } }
        .onReceive(NotificationCenter.default.publisher(for: PerfScript.note)) { n in if case .page(let i) = (n.object as? PerfCmd)?.kind { Motion.run(Motion.screen) { pos = i } } }
    }
}

/// Page dots, the rest stopwatch and the number pad, at the bottom of the exercise screen. Its own view so that the
/// number pad and the stopwatch don't redraw the pages (2026-11-14, performance).
private struct LogBottom: View {
    @Environment(Store.self) private var store
    let count: Int
    @Binding var pos: Int?

    var body: some View {
        let _ = Perf.body("LogBottom")
        bottom
    }

    private var bottom: some View {
        ZStack(alignment: .bottom) {
            VStack(spacing: 10) {
                dots
                if let r = store.rest, r.date == store.today, store.pad == nil {
                    RestPill(rest: r).transition(.move(edge: .bottom).combined(with: .opacity))
                }
            }
            .padding(.bottom, 8)
            if store.pad != nil {
                // slides all the way off: its own height only would leave its top row peeking out above the home bar
                NumberPad().transition(Motion.reduced ? .opacity : .offset(y: NumberPad.height + store.screen.safeBottom + 24))
            }
        }
        .animation(Motion.reduced ? .easeInOut(duration: 0.2) : Motion.sheet, value: store.pad == nil)
        .animation(Motion.reduced ? .easeInOut(duration: 0.2) : Motion.sheet, value: store.rest)
    }

    @ViewBuilder private var dots: some View {
        if count >= 2 && store.pad == nil {
            HStack(spacing: 2) {
                ForEach(0..<count, id: \.self) { i in
                    Button {
                        guard i != pos else { return }
                        Haptics.select()
                        Motion.run(Motion.screen) { pos = i }
                    } label: {
                        Capsule().fill(i == (pos ?? 0) ? Color.primary : Color.label3)
                            .frame(width: i == (pos ?? 0) ? 18 : 7, height: 7)
                            .frame(width: i == (pos ?? 0) ? 26 : 16, height: 28)
                            .animation(Motion.soft, value: pos)   // only the dots grow/shrink; the row itself never springs
                    }
                    .accessibilityLabel("Exercise \(i + 1)")
                }
            }
            .padding(.horizontal, 8)
            .glassEffect(.regular, in: Capsule())
            .transition(.opacity)
        }
    }
}

/// Start / running time / finished duration, top right.
struct TimerButton: View {
    @Environment(Store.self) private var store
    let day: String
    let g: String
    var onFinish: () -> Void

    var body: some View {
        let _ = Perf.body("TimerButton")
        let s = store.sessionOf(day, g)
        if s == nil && day != store.today {
            // no timer when filling in another day
        } else if let s, let end = s.end {
            Button { onFinish() } label: {
                HStack(spacing: 5) { Image(systemName: "checkmark"); Text(Fmt.mins(end - s.start)) }.foregroundStyle(Color.green)   // (toolbars drop a Label's text)
            }
            .numFont(16, .heavy)
            .accessibilityLabel("Workout finished, tap to change duration")
        } else if s != nil {
            // Running: tap to pause; paused: tap to carry on. (Finish workout ends it.)
            let paused = store.isPaused(day, g)
            Button { withAnimation(Motion.pop) { store.tapTimer(day, g) } } label: {
                HStack(spacing: 6) {
                    if paused {
                        Image(systemName: "pause.fill").font(.system(size: 11, weight: .bold)).foregroundStyle(Color.orange)
                            .transition(.scale.combined(with: .opacity))
                    } else {
                        PulseDot()
                            .frame(width: 8, height: 8)
                            .transition(.scale.combined(with: .opacity))
                    }
                    // ticks when the shown second changes (counted from the start), not every second from whenever it appeared;
                    // paused, it doesn't tick at all
                    TimelineView(.periodic(from: Date(timeIntervalSince1970: (s?.start ?? 0) / 1000), by: paused ? 86_400 : 1)) { _ in
                        Text(Fmt.dur(store.elapsed(day, g))).numFont(16, .heavy)
                            .foregroundStyle(paused ? Color.label2 : Color.primary)
                    }
                }
            }
            .accessibilityLabel(paused ? "Timer paused, tap to carry on" : "Session time, tap to pause")
        } else {
            Button { store.startTimer(day, g) } label: { HStack(spacing: 5) { Image(systemName: "timer"); Text("Start") } }
                .numFont(16, .bold)
                .accessibilityLabel("Start session timer")
        }
    }
}

/// The small pop-ups the exercise screen draws over itself
enum LogPopUp: Identifiable {
    case note(String)                 // exId
    case video(String, String)        // exId, workout
    var id: String { switch self { case .note(let e): "n" + e; case .video(let e, let g): "v" + e + g } }
}

/// Adding an exercise from the exercise screen: to which workout, or in place of which exercise
struct AddTo: Identifiable {
    var group: String
    var swapping: String?
    var id: String { group + "|" + (swapping ?? "") }
}

extension WorkoutItem {
    /// Tells pages apart when an exercise is in two workouts on one day
    var pageId: String { Self.pageId(exId, w ?? otherGroup) }
    static func pageId(_ exId: String, _ g: String) -> String { exId + "|" + g }
}

/// Where each set row is on screen (kept out of SwiftUI state so scrolling doesn't redraw anything).
final class RowFrames { var rows: [Int: CGRect] = [:]; var viewport: CGRect = .zero }

/// One exercise: Last time, note, instructions, the set rows, add/remove a set, Finish.
struct LogPage: View {
    @Environment(Store.self) private var store
    let day: String
    let idx: Int
    var openedAt = Date.distantPast
    var onFinish: (String) -> Void          // finish this page's workout
    var openPopUp: (LogPopUp) -> Void       // note / link video, drawn by the exercise screen (see PopUpHost)
    var openAdd: (AddTo) -> Void            // add or swap an exercise
    @State private var frames = RowFrames()
    @State private var history = false

    var body: some View {
        let _ = Perf.body("LogPage")
        if let m = store.logModel(day, idx) {
            ScrollViewReader { proxy in
                ScrollView {
                    content(m)
                        .contentShape(Rectangle())
                        .onTapGesture { store.padClose() }   // tapping outside the pad and the fields puts it away
                        .padding(.horizontal, 16)
                        .modifier(PadRoom(day: day, exId: m.ex.id, g: m.g, frames: frames, proxy: proxy))
                }
                .scrollIndicators(.hidden)
                .onGeometryChange(for: CGRect.self) { $0.frame(in: .global) } action: { frames.viewport = $0 }
            }
            .sheet(isPresented: $history) { ExerciseDetail(exId: m.ex.id, mode: .history).presentationDragIndicator(.visible) }
        } else {
            Color.bg
        }
    }

    /// Swap this exercise for another, on this day only (while nothing is logged for it)
    private func swapButton(_ m: LogModel) -> some View {
        Button { store.padClose(); openAdd(AddTo(group: m.g, swapping: m.ex.id)) } label: { Label("Swap", systemImage: "arrow.left.arrow.right") }
            .font(.system(size: 15, weight: .medium)).foregroundStyle(Color.tint)
            .buttonStyle(PressStyle())
            .disabled(!m.today.isEmpty)
            .opacity(m.today.isEmpty ? 1 : 0.35)
            .animation(Motion.soft, value: m.today.isEmpty)
            .accessibilityLabel("Swap \(m.ex.name) for another exercise")
            .accessibilityHint(m.today.isEmpty ? "" : "Not while sets are logged")
    }

    private func linkVideoButton(_ m: LogModel) -> some View {
        Button { store.padClose(); openPopUp(.video(m.ex.id, m.g)) } label: { Label("Link video", systemImage: "video.badge.plus") }
            .font(.system(size: 15, weight: .medium)).foregroundStyle(Color.tint)
            .buttonStyle(PressStyle())
    }

    @ViewBuilder private func content(_ m: LogModel) -> some View {
        let u = store.units
        VStack(alignment: .leading, spacing: 0) {
            let gs = store.groups(day)
            // another day (opened from History or the calendar) says which day it is
            Text((day != store.today ? Fmt.short(day) + " · " : "") + "Exercise \(m.idx + 1) of \(m.total)" + (gs.count > 1 ? " · " + (gs.first { $0.id == m.g }?.name ?? "") : ""))
                .font(.system(size: 13, weight: .semibold)).foregroundStyle(Color.label2)
                .padding(.horizontal, 2).padding(.top, 6)
            Text(m.ex.name)
                .font(.system(size: 34, weight: .bold)).tracking(-0.8)
                .padding(.bottom, 14)

            // Last time → History
            Button { history = true } label: {
                HStack(spacing: 12) {
                    VStack(alignment: .leading, spacing: 3) {
                        Text(m.prevK.map { "Last time · \(Fmt.short($0))" } ?? "Last time")
                            .font(.system(size: 13, weight: .medium)).foregroundStyle(Color.label2)
                        Group {
                            if m.prevK != nil { NumText(text: u.compact(m.prevSets), size: 21, weight: .heavy).modifier(LandIn(openedAt: openedAt, order: 0)) }
                            else { Text("No earlier sessions").font(.system(size: 17, weight: .semibold)) }
                        }
                        .multilineTextAlignment(.leading)
                    }
                    Spacer(minLength: 0)
                    HStack(spacing: 2) { Text("History"); Image(systemName: "chevron.right").font(.system(size: 13, weight: .semibold)) }
                        .font(.system(size: 15, weight: .medium)).foregroundStyle(Color.tint)
                }
                .padding(.vertical, 14).padding(.leading, 18).padding(.trailing, 16)
                .contentShape(Rectangle())
            }
            .buttonStyle(CardPressStyle())
            .clippedCard()
            .padding(.bottom, 14)

            // Note
            if let note = m.ex.note, !note.isEmpty {
                Button { store.padClose(); openPopUp(.note(m.ex.id)) } label: {
                    HStack(alignment: .firstTextBaseline, spacing: 10) {
                        Image(systemName: "pencil").foregroundStyle(Color.label2)
                        Text(note).foregroundStyle(.primary).multilineTextAlignment(.leading)
                        Spacer(minLength: 0)
                    }
                    .padding(.vertical, 13).padding(.horizontal, 18)
                    .contentShape(Rectangle())
                }
                .buttonStyle(CardPressStyle())
                .clippedCard()
                .padding(.top, -4).padding(.bottom, 10)
                .accessibilityLabel("Note: \(note). Tap to edit")
                HStack(spacing: 22) {
                    linkVideoButton(m)
                    swapButton(m)
                }
                .padding(.horizontal, 6).padding(.bottom, 16)
            } else {
                HStack(spacing: 22) {
                    Button { store.padClose(); openPopUp(.note(m.ex.id)) } label: { Label("Add a note", systemImage: "pencil") }
                    linkVideoButton(m)
                    swapButton(m)
                }
                .font(.system(size: 15, weight: .medium)).foregroundStyle(Color.tint)
                .buttonStyle(PressStyle())
                .padding(.horizontal, 6).padding(.top, -4).padding(.bottom, 16)
            }

            if !m.ex.instructions.isEmpty { Instructions(text: m.ex.instructions).padding(.bottom, 14) }

            SetRows(m: m, prs: store.setPRs(m.ex.id, day, m.today), frames: frames, openedAt: openedAt)

            // − N sets +
            HStack(spacing: 0) {
                Button { Motion.run { store.removeRow(day, idx) } } label: { Image(systemName: "minus").frame(width: 52, height: 44) }
                    .disabled(!(m.n > 0 && m.bySlot[m.n - 1] == nil))
                    .accessibilityLabel("Remove a set")
                Text(Fmt.plural(m.n, "set")).font(.system(size: 15, weight: .medium)).foregroundStyle(Color.label2)
                    .frame(minWidth: 70).contentTransition(.numericText()).monospacedDigit()
                Button { Motion.run { store.addRow(day, idx) } } label: { Image(systemName: "plus").frame(width: 52, height: 44) }
                    .accessibilityLabel("Add a set")
            }
            .font(.system(size: 20, weight: .medium))
            .buttonStyle(PressStyle(scale: 0.8))
            .foregroundStyle(.primary)
            .glassEffect(.regular.interactive(), in: Capsule())
            .frame(maxWidth: .infinity)
            .padding(.top, 16)

            let isLast = m.idx == m.total - 1
            let lastOfWorkout = !m.day.items.indices.contains { $0 > m.idx && m.day.items[$0].w == m.g }
            if (store.canFinish(day, m.g) || (day == store.today && !store.isFinished(day, m.g))) && (lastOfWorkout || store.setsLeft(day, m.g) == 0) {
                let name = store.groups(day).count > 1 && m.g != otherGroup ? (store.groups(day).first { $0.id == m.g }?.name ?? "workout") : "workout"
                Button { onFinish(m.g) } label: { Label("Finish \(name)", systemImage: "checkmark") }
                    .buttonStyle(PrimaryButton(finish: true))
                    .padding(.top, 22)
            }
            if isLast {
                // it goes in this page's workout (2026-12-11, Lukas)
                Button { openAdd(AddTo(group: m.g)) } label: { Label("Add exercise", systemImage: "plus") }
                    .buttonStyle(TintedButton())
                    .padding(.top, 14)
            }
        }
        .animation(Motion.soft, value: m.n)
    }
}

/// The set rows card. It follows the number pad and what's typed (the page around it doesn't), and hands each row
/// exactly what it shows, so only rows that change redraw.
struct SetRows: View {
    @Environment(Store.self) private var store
    let m: LogModel
    let prs: [String: SetPR]                       // PR sets by id (beat the same set last time, or best ever)
    let frames: RowFrames
    var openedAt = Date.distantPast

    var body: some View {
        let _ = Perf.body("SetRows")
        let unit = store.units.u
        let p = store.pad.flatMap { $0.exId == m.ex.id && $0.g == m.g && $0.day == m.k ? $0 : nil }
        VStack(spacing: 0) {
            HStack(spacing: 10) {
                Text("Set").frame(width: 30, alignment: .leading)
                Text(unit).frame(maxWidth: .infinity)
                Text("Reps").frame(maxWidth: .infinity)
                Color.clear.frame(width: 48, height: 1)
            }
            .font(.system(size: 13, weight: .semibold)).foregroundStyle(Color.label2)
            .padding(.leading, 18).padding(.trailing, 10)
            .frame(height: 40).padding(.top, 6)

            if m.n == 0 {
                Text("No sets planned.").foregroundStyle(Color.label2).frame(maxWidth: .infinity).padding(.vertical, 20)
            }
            ForEach(0..<m.n, id: \.self) { i in
                SetRow(r: state(i, unit: unit, pad: p))
                    .equatable()
                    .modifier(LandIn(openedAt: openedAt, order: i + 1))
                    .id("row\(i)")
                    .onGeometryChange(for: CGRect.self) { $0.frame(in: .global) } action: { frames.rows[i] = $0 }
                    // behind the row, so a PR chip poking up over the line covers it (2026-11-24, Lukas)
                    .background(alignment: .top) { if i > 0 { Divider().padding(.horizontal, 18) } }
                    .transition(.asymmetric(insertion: .opacity.combined(with: .scale(scale: 0.96, anchor: .top)), removal: .opacity))
            }
        }
        .clippedCard()
    }

    private func state(_ i: Int, unit: String, pad p: PadState?) -> SetRowState {
        let done = m.bySlot[i]
        let v = store.rowValues(m, i)
        let here = p?.i == i
        let bad = store.bad
        let pr = done.flatMap { prs[$0.id] }
        return SetRowState(k: m.k, idx: m.idx, exId: m.ex.id, g: m.g, i: i, done: done, w: v.w, r: v.r, unit: unit,
                           active: here ? p?.field : nil, fresh: here && p?.fresh == true,
                           badW: bad.contains(m.dkey + "|\(i)|w"), badR: bad.contains(m.dkey + "|\(i)|r"),
                           isPR: pr != nil, prChip: pr?.chip ?? "PR", prBest: pr?.best == true,
                           animateTick: done != nil && store.justTicked == done?.id)
    }
}

/// Room at the bottom of a page for the number pad while it types into this page, and keeping the field you're typing
/// in visible above it. Its own piece, so the page itself doesn't redraw on every key press.
private struct PadRoom: ViewModifier {
    @Environment(Store.self) private var store
    let day: String, exId: String, g: String
    let frames: RowFrames
    let proxy: ScrollViewProxy

    func body(content: Content) -> some View {
        let _ = Perf.body("PadRoom")
        content
            .padding(.bottom, store.pad?.exId == exId && store.pad?.g == g ? 430 : 140)
            .onChange(of: store.pad) { _, p in reveal(p) }
    }

    private func reveal(_ p: PadState?) {
        guard let p, p.exId == exId, p.g == g, p.day == day, let row = frames.rows[p.i] else { return }
        let vp = frames.viewport
        let padTop = store.screen.height - NumberPad.height - store.screen.safeBottom - 8 - 14
        let topLimit = vp.minY + 10
        guard row.maxY > padTop || row.minY < topLimit else { return }
        let target = (row.maxY > padTop ? padTop : topLimit + row.height) - vp.minY   // where the row's bottom should be
        let a = max(0, min(1, (target - row.height) / max(1, vp.height - row.height)))
        Motion.run(Motion.sheet) { proxy.scrollTo("row\(p.i)", anchor: UnitPoint(x: 0.5, y: a)) }
    }
}

struct Instructions: View {
    let text: String
    @State private var open = false
    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Button { Haptics.select(); Motion.run { open.toggle() } } label: {
                HStack {
                    Text("Instructions").fontWeight(.medium)
                    Spacer()
                    Image(systemName: "chevron.down").font(.system(size: 13, weight: .semibold)).rotationEffect(.degrees(open ? 180 : 0))
                }
                .foregroundStyle(Color.tint)
                .padding(.vertical, 15)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            if open {
                Divider()
                Text(text).lineSpacing(3).padding(.vertical, 14)
                    .transition(.opacity.combined(with: .move(edge: .top)))
            }
        }
        .padding(.horizontal, 18)
        .clippedCard()
    }
}

/// The running timer's red dot, blinking (1 → 0.35 → 1, 0.8 s each way). The blink is a Core Animation animation, so the
/// system runs it on its own at a low frame rate: done in SwiftUI (phaseAnimator, or a symbol's pulse) the app redrew
/// every frame for as long as the exercise screen was open (~2–3% CPU, and the screen never dropped to a low refresh
/// rate). (2026-11-12, battery.)
struct PulseDot: UIViewRepresentable {
    final class Dot: UIView {
        override init(frame: CGRect) {
            super.init(frame: frame)
            backgroundColor = .systemRed
            isUserInteractionEnabled = false
        }
        required init?(coder: NSCoder) { fatalError() }
        override func layoutSubviews() { super.layoutSubviews(); layer.cornerRadius = bounds.height / 2 }
        override func didMoveToWindow() {
            super.didMoveToWindow()
            layer.removeAnimation(forKey: "blink")
            guard window != nil, !UIAccessibility.isReduceMotionEnabled else { return }
            let a = CABasicAnimation(keyPath: "opacity")
            a.fromValue = 1; a.toValue = 0.35
            a.duration = 0.8; a.autoreverses = true; a.repeatCount = .infinity
            a.timingFunction = CAMediaTimingFunction(name: .easeInEaseOut)
            a.preferredFrameRateRange = CAFrameRateRange(minimum: 10, maximum: 30, preferred: 20)
            layer.add(a, forKey: "blink")
        }
    }
    func makeUIView(context: Context) -> Dot { Dot() }
    func updateUIView(_ v: Dot, context: Context) {}
}

/// Opening an exercise: Last time and the set rows land one after another (rising a little and fading in) as the sheet
/// settles. Only for what's on screen in the first moment after opening; swiping to another page shows it as it is.
private struct LandIn: ViewModifier {
    let openedAt: Date
    let order: Int
    @State private var landed = true

    func body(content: Content) -> some View {
        content
            .offset(y: landed ? 0 : 14)
            .opacity(landed ? 1 : 0)
            .onAppear {
                guard !Motion.reduced, Date().timeIntervalSince(openedAt) < 0.3 else { return }
                landed = false
                withAnimation(.spring(response: 0.42, dampingFraction: 0.8).delay(0.12 + Double(order) * 0.05)) { landed = true }
            }
    }
}
