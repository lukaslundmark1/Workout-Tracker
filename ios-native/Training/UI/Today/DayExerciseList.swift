import SwiftUI

/// One workout on a day: a header (arrow to fold it, the name, Move) above its exercises. Open by default.
struct WorkoutGroupView: View {
    @Environment(Store.self) private var store
    let k: String
    let group: DayGroup
    var onOpen: (LogRoute) -> Void
    var onMove: () -> Void
    var onFinish: () -> Void
    @State private var summaryHop = 0
    @State private var armed = false        // delete tapped once on a workout with logged sets

    var body: some View {
        let _ = Perf.body("WorkoutGroupView")
        let key = k + "|" + group.id
        let folded = store.collapsed.contains(key)
        let finished = store.isFinished(k, group.id)
        let logged = !store.groupSets(k, group.id).isEmpty
        VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 8) {
                Button {
                    Haptics.select()
                    Motion.run { if folded { store.collapsed.remove(key) } else { store.collapsed.insert(key) } }
                } label: {
                    HStack(spacing: 8) {
                        Image(systemName: "chevron.down")
                            .font(.system(size: 13, weight: .bold))
                            .foregroundStyle(Color.label2)
                            .rotationEffect(.degrees(folded ? -90 : 0))
                            .frame(width: 18)
                        VStack(alignment: .leading, spacing: 1) {
                            Text(group.name).font(.system(size: 20, weight: .bold)).tracking(-0.3)
                                .foregroundStyle(Color.primary).lineLimit(1)
                            if let line = statusLine(folded: folded) {
                                Text(line).font(.system(size: 14)).foregroundStyle(finished ? Color.green : Color.label2)
                                    .monospacedDigit().transition(.opacity)
                            }
                        }
                        Spacer(minLength: 0)
                    }
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityLabel("\(group.name), \(folded ? "folded" : "open")")
                .accessibilityHint(folded ? "Shows its exercises" : "Hides its exercises")
                if store.canMove(k, group.id) {
                    Button { Haptics.select(); onMove() } label: {
                        Label("Move", systemImage: "calendar")
                            .font(.system(size: 14, weight: .semibold))
                            .foregroundStyle(Color.tint)
                            .padding(.horizontal, 12).frame(height: 32)
                    }
                    .buttonStyle(PressStyle(scale: 0.92))
                    .glassEffect(.regular.interactive(), in: Capsule())
                    .accessibilityLabel("Move \(group.name) to another day")
                    .transition(.opacity.combined(with: .scale(scale: 0.8)))
                }
                deleteButton(logged: logged)
            }
            .padding(.horizontal, 4)
            if logged || store.sessionOf(k, group.id) != nil {
                let (done, total) = counts
                if total > 0 { WorkoutBar(fraction: finished ? 1 : Double(min(done, total)) / Double(total), done: done, total: total).transition(.opacity) }
            }
            if !folded {
                DayExerciseList(k: k, g: group.id, onOpen: onOpen)
                    .transition(.opacity.combined(with: .scale(scale: 0.98, anchor: .top)))
                // Each workout ends on its own (the timer only starts and pauses)
                if finished && logged {
                    Button { Haptics.select(); store.summaryFor = GroupKey(k: k, g: group.id) } label: {
                        Label { Text("Workout summary") } icon: {
                            // just finished: the chart icon hops once as the summary slides away
                            Image(systemName: "chart.bar.fill").symbolEffect(.bounce.up, options: .nonRepeating, value: summaryHop)
                        }
                            .font(.system(size: 14, weight: .semibold)).foregroundStyle(Color.tint)
                            .padding(.horizontal, 14).frame(height: 36)
                    }
                    .buttonStyle(PressStyle(scale: 0.92))
                    .glassEffect(.regular.interactive(), in: Capsule())
                    .padding(.top, 4)
                    .transition(.opacity.combined(with: .scale(scale: 0.9, anchor: .leading)))
                } else if !finished && (k == store.today || store.isRunning(k, group.id)) {
                    Button { onFinish() } label: { Label(finishTitle, systemImage: "checkmark") }
                        .buttonStyle(PrimaryButton(finish: true))
                        .padding(.top, 6)
                        .transition(.opacity.combined(with: .scale(scale: 0.96)))
                }
            }
        }
        .animation(Motion.soft, value: finished)
        .animation(Motion.soft, value: store.canMove(k, group.id))
        .onChange(of: store.summaryFor) { old, new in
            guard new == nil, old?.k == k, old?.g == group.id, !Motion.reduced,
                  (store.sessionOf(k, group.id)?.end ?? 0) > nowMs() - 600_000 else { return }   // finished in the last 10 minutes
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.4) { summaryHop += 1 }
        }
    }

    /// The whole workout off this day in one tap (2026-12-11, Lukas); like a row's trash, it asks once more
    /// ("Delete") when sets are logged, since they go too.
    private func deleteButton(logged: Bool) -> some View {
        Button {
            if logged && !armed {
                Haptics.warn()
                withAnimation(Motion.pop) { armed = true }
                DispatchQueue.main.asyncAfter(deadline: .now() + 3) { if armed { withAnimation(Motion.pop) { armed = false } } }
                return
            }
            armed = false
            Motion.run { store.removeGroup(group.id, from: k) }
        } label: {
            Group {
                if armed {
                    Text("Delete").font(.system(size: 14, weight: .semibold)).foregroundStyle(.white)
                        .padding(.horizontal, 12).frame(height: 32).background(Color.red, in: Capsule())
                        .transition(.scale(scale: 0.6).combined(with: .opacity))
                } else {
                    Image(systemName: "trash").font(.system(size: 14, weight: .semibold)).foregroundStyle(Color.red)
                        .frame(width: 32, height: 32)
                        .glassEffect(.regular.interactive(), in: Circle())
                        .transition(.scale(scale: 0.6).combined(with: .opacity))
                }
            }
            .contentShape(Rectangle())
        }
        .buttonStyle(PressStyle(scale: 0.88))
        .accessibilityLabel(armed ? "Delete \(group.name) and its logged sets" : "Delete \(group.name) from this day")
    }

    private var finishTitle: String { group.id == otherGroup ? "Finish workout" : "Finish \(group.name)" }

    /// Under the name: finished time, or (folded) "4 exercises · 3 of 12 sets"
    private func statusLine(folded: Bool) -> String? {
        if let s = store.sessionOf(k, group.id), let end = s.end { return "Finished in \(Fmt.mins(end - s.start))" }
        if store.isRunning(k, group.id) && !folded { return "In progress" }
        return folded ? summary : nil
    }

    /// Sets done and planned in this workout
    private var counts: (Int, Int) {
        let d = store.dayOf(k)
        let items = group.rows.compactMap { $0 < d.items.count ? d.items[$0] : nil }
        let done = items.reduce(0) { $0 + store.setsOf($1.exId, k, group.id).count }
        let total = items.reduce(0) { $0 + max($1.sets ?? 0, store.setsOf($1.exId, k, group.id).count) }
        return (done, total)
    }

    /// "4 exercises · 3 of 12 sets" when folded
    private var summary: String {
        let d = store.dayOf(k)
        let n = group.rows.filter { $0 < d.items.count }.count
        let (done, total) = counts
        return Fmt.plural(n, "exercise") + (done > 0 ? " · \(done) of \(total) sets" : "")
    }
}

/// A workout's exercises on Today. Tap one to open it; press and hold (or drag ≡) to pick it up and move it within the
/// workout, with the iPhone's lift / tick / drop haptics; the red trash removes it (asks first if sets are logged).
struct DayExerciseList: View {
    @Environment(Store.self) private var store
    let k: String
    let g: String
    var onOpen: (LogRoute) -> Void

    @State private var drag = Reorder()
    @State private var dragging: String?
    @State private var settling = false              // let go: the copy is gliding into its place
    @State private var raised = false                // the copy is lifted (grown a little, with its shadow)
    @State private var heights: [String: CGFloat] = [:]
    @State private var armed: String?                // trash tapped once on an exercise with logged sets
    @State private var droppedAt = Date.distantPast  // the tap that ends a drag doesn't open the exercise

    var body: some View {
        let _ = Perf.body("DayExerciseList")
        let items = store.dayOf(k).items.filter { $0.w == g }
        let ids = dragging != nil ? drag.order : items.map(\.exId)
        VStack(spacing: 0) {
            ForEach(Array(ids.enumerated()), id: \.element) { i, id in
                if let it = items.first(where: { $0.exId == id }), let ex = store.exById(id) {
                    let lifted = dragging == id
                    // While dragged, the row stays here invisible (its gesture keeps running) and marks the gap the
                    // others move around; what you see is the copy on top, under your finger.
                    row(ex, it)
                        .overlay(alignment: .top) {
                            if i > 0 && !lifted && ids[i - 1] != dragging { Divider().padding(.leading, 92) }
                        }
                        .onGeometryChange(for: CGFloat.self) { $0.size.height } action: { heights[id] = $0 }
                        .opacity(lifted ? 0 : 1)
                        .transition(AnyTransition.rowInOut)
                }
            }
        }
        .overlay(alignment: .top) { floating(items) }
        .card()
    }

    /// The row being dragged: exactly under the finger (2026-12-11, Lukas), the others make room for it.
    @ViewBuilder private func floating(_ items: [WorkoutItem]) -> some View {
        if let id = dragging, let it = items.first(where: { $0.exId == id }), let ex = store.exById(id) {
            row(ex, it)
                .frame(height: heights[id] ?? 64)          // its own height (the ≡ and trash would fill the whole card)
                .background(Color.card, in: RoundedRectangle(cornerRadius: 18, style: .continuous))
                // like iOS lifting a row: it grows a little and its shadow fades in, and the reverse as it drops
                .scaleEffect(raised && !Motion.reduced ? 1.03 : 1)
                .shadow(color: .black.opacity(raised ? 0.2 : 0), radius: raised ? 16 : 0, y: raised ? 8 : 0)
                .animation(Motion.reduced ? .easeInOut(duration: 0.15) : .smooth(duration: 0.25), value: raised)
                .offset(y: drag.y)
                .allowsHitTesting(false)
                .transaction { if !settling { $0.animation = nil } }   // under the finger; animated only as it settles
                .transition(.identity)
        }
    }

    private func row(_ ex: Exercise, _ it: WorkoutItem) -> some View {
        let s = store.setsOf(it.exId, k, g)
        let total = max(it.sets ?? 0, s.count)
        let u = store.units
        let sub = s.isEmpty ? Fmt.plural(total, "set") : u.compact(s) + (s.count < total ? " · \(total - s.count) to go" : "")
        let isArmed = armed == ex.id
        let hasPR = !store.setPRs(it.exId, k, s).isEmpty
        return HStack(spacing: 0) {
            // ≡ drags straight away
            Image(systemName: "line.3.horizontal")
                .font(.system(size: 15, weight: .semibold)).foregroundStyle(Color.label3)
                .frame(width: 36).frame(maxHeight: .infinity)
                .contentShape(Rectangle())
                .highPriorityGesture(grip(ex.id))
                .accessibilityLabel("Drag to reorder \(ex.name)")
            Button { open(ex.id) } label: {
                HStack(spacing: 14) {
                    ProgressRing(done: s.count, total: total)
                    VStack(alignment: .leading, spacing: 2) {
                        Text(ex.name).font(.system(size: 17)).foregroundStyle(Color.primary)
                        HStack(spacing: 7) {
                            Group {
                                if s.isEmpty { Text(sub).font(.system(size: 15)).foregroundStyle(Color.label2) }
                                else { NumText(text: sub, size: 15, weight: .bold, digits: s.count >= total ? AnyShapeStyle(Grad.done) : AnyShapeStyle(Color.primary)) }
                            }
                            .lineLimit(2)
                            if hasPR { PRSticker().fixedSize().transition(.scale(scale: 0.3).combined(with: .opacity)) }
                        }
                        .animation(Motion.pop, value: hasPR)
                    }
                    Spacer(minLength: 0)
                }
                .padding(.vertical, 12)
                .contentShape(Rectangle())
                // press and hold, then drag (the iPhone's own long press, inside the button so it's asked first;
                // a finger that moves before the hold is up scrolls the page, a quick tap opens the exercise)
                .gesture(LongPressDrag(began: { pickUp(ex.id) }, changed: { move($0) }, ended: { putDown() }))
            }
            .buttonStyle(.plain)
            Button { trash(ex.id, hasSets: !s.isEmpty) } label: {
                Group {
                    if isArmed {
                        Text("Delete").font(.system(size: 15, weight: .semibold)).foregroundStyle(.white)
                            .padding(.horizontal, 12).frame(height: 32).background(Color.red, in: Capsule())
                            .transition(.scale(scale: 0.6).combined(with: .opacity))
                    } else {
                        Image(systemName: "trash").font(.system(size: 17)).foregroundStyle(Color.red)
                            .frame(width: 32, height: 32)
                            .transition(.scale(scale: 0.6).combined(with: .opacity))
                    }
                }
                .padding(.horizontal, 10).frame(maxHeight: .infinity)
                .contentShape(Rectangle())
            }
            .buttonStyle(PressStyle(scale: 0.85))
            .accessibilityLabel(isArmed ? "Delete \(ex.name) and its logged sets" : "Remove \(ex.name)")
        }
        .padding(.leading, 4).padding(.trailing, 2)
        .animation(Motion.pop, value: isArmed)
    }

    private func open(_ id: String) {
        guard dragging == nil, Date().timeIntervalSince(droppedAt) > 0.4 else { return }
        armed = nil
        store.selected = k
        onOpen(LogRoute(day: k, exId: id, g: g))
    }

    private func trash(_ id: String, hasSets: Bool) {
        if hasSets && armed != id {
            Haptics.warn()
            armed = id
            DispatchQueue.main.asyncAfter(deadline: .now() + 3) { if armed == id { withAnimation(Motion.pop) { armed = nil } } }
            return
        }
        armed = nil
        Motion.run { store.removeExercise(id, group: g, from: k) }
    }

    // MARK: Dragging

    /// ≡ follows the finger from its very first movement
    private func grip(_ id: String) -> some Gesture {
        DragGesture(minimumDistance: 0, coordinateSpace: .global)
            .onChanged { v in
                if dragging == nil { pickUp(id) }
                move(v.translation.height)
            }
            .onEnded { _ in putDown() }
    }

    private func pickUp(_ id: String) {
        Haptics.lift()
        armed = nil
        settling = false
        drag = Reorder(id: id, order: store.dayOf(k).items.filter { $0.w == g }.map(\.exId), heights: heights)
        store.reordering = true
        raised = false
        var t = Transaction(); t.disablesAnimations = true     // the copy appears exactly over the row…
        withTransaction(t) { dragging = id }
        DispatchQueue.main.async { if dragging == id && !settling { raised = true } }   // …then lifts
    }

    private func move(_ t: CGFloat) {
        var d = drag
        let swaps = d.move(to: t, heights: heights)
        if swaps > 0 {
            // the rows you pass make room (the copy under the finger isn't animated, see `floating`)
            withAnimation(Motion.reduced ? .easeInOut(duration: 0.15) : .spring(response: 0.3, dampingFraction: 0.9)) { drag = d }
            for _ in 0..<swaps { Haptics.select() }   // a tick for each row it passes
        } else {
            drag = d
        }
    }

    private func putDown() {
        guard dragging != nil else { return }
        Haptics.drop()
        droppedAt = Date()
        store.reorderExercises(in: k, group: g, drag.order)
        // the copy settles into its place, then the row itself shows again
        let settle = drag.slotY(heights)
        settling = true
        // glides into place while it lowers; the row takes over only once the copy has fully stopped (a spring's
        // "logically complete" comes while it's still moving, which made the hand-over jump)
        withAnimation(Motion.reduced ? .easeInOut(duration: 0.15) : .smooth(duration: 0.3), completionCriteria: .removed) {
            drag.y = settle; raised = false
        } completion: {
            guard settling else { return }                      // picked up again meanwhile
            var t = Transaction(); t.disablesAnimations = true   // the row takes over from the copy without a fade
            withTransaction(t) { dragging = nil; settling = false; raised = false }
        }
        store.reordering = false
    }
}

/// The maths of dragging a row: where the lifted row is (it follows the finger exactly) and which place in the
/// workout it takes (it passes a neighbour once its top is beyond that neighbour's middle).
struct Reorder: Equatable {
    var id = ""
    var order: [String] = []
    var start: CGFloat = 0       // the row's top when it was picked up (in the workout's card)
    var y: CGFloat = 0           // its top now

    init() {}
    init(id: String, order: [String], heights: [String: CGFloat]) {
        self.id = id; self.order = order
        start = order.prefix { $0 != id }.reduce(0) { $0 + (heights[$1] ?? 64) }
        y = start
    }

    /// The top of the row's place in the current order
    func slotY(_ heights: [String: CGFloat]) -> CGFloat {
        order.prefix { $0 != id }.reduce(0) { $0 + (heights[$1] ?? 64) }
    }

    /// The finger has moved `t` since pick-up. Returns how many rows it passed.
    mutating func move(to t: CGFloat, heights: [String: CGFloat]) -> Int {
        guard let old = order.firstIndex(of: id) else { return 0 }
        let h = heights[id] ?? 64
        let total = order.reduce(0) { $0 + (heights[$1] ?? 64) }
        // under the finger, but not past the workout's first and last place
        y = min(max(start + t, 0), max(0, total - h))
        let others = order.filter { $0 != id }
        var top: CGFloat = 0, k = 0
        for o in others {
            let oh = heights[o] ?? 64
            if top + oh / 2 < y { k += 1 }
            top += oh
        }
        var next = others
        next.insert(id, at: k)
        order = next
        return abs(k - old)
    }
}

/// A row being removed fades and shrinks, and can't be tapped while it does (so quick taps reach the row sliding up).
private struct Leave: ViewModifier {
    var gone: Bool
    func body(content: Content) -> some View {
        content.opacity(gone ? 0 : 1).scaleEffect(gone ? 0.95 : 1).allowsHitTesting(!gone)
    }
}

extension AnyTransition {
    /// Rows fade in; leaving rows fade and shrink and ignore taps
    static var rowInOut: AnyTransition {
        .asymmetric(insertion: .opacity, removal: .modifier(active: Leave(gone: true), identity: Leave(gone: false)))
    }
}

/// Press and hold, then drag: a UIKit long press, so a finger that starts moving before the hold is up scrolls the page
/// instead (SwiftUI's long-press-then-drag kept the page from scrolling when the finger started on a row). Reports how
/// far the finger has moved up or down since it was picked up.
struct LongPressDrag: UIGestureRecognizerRepresentable {
    var hold: Double = 0.3
    var began: () -> Void
    var changed: (CGFloat) -> Void
    var ended: () -> Void

    final class Coordinator { var startY: CGFloat = 0 }
    func makeCoordinator(converter: CoordinateSpaceConverter) -> Coordinator { Coordinator() }

    func makeUIGestureRecognizer(context: Context) -> UILongPressGestureRecognizer {
        let g = UILongPressGestureRecognizer()
        g.minimumPressDuration = hold
        g.allowableMovement = 10
        return g
    }
    func handleUIGestureRecognizerAction(_ g: UILongPressGestureRecognizer, context: Context) {
        let y = g.location(in: nil).y
        switch g.state {
        case .began: context.coordinator.startY = y; began()
        case .changed: changed(y - context.coordinator.startY)
        case .ended, .cancelled, .failed: ended()
        default: break
        }
    }
}

/// The orange "PR" sticker on an exercise's row on Today, slapped on slightly crooked
struct PRSticker: View {
    @Environment(\.dynamicTypeSize) private var dts
    var body: some View {
        HStack(spacing: 2) {
            Image(systemName: "flame.fill").font(.system(size: dts.scaled(9), weight: .bold))
            Text("PR").font(.num(11, .heavy, dts))
        }
        .foregroundStyle(.black)
        .padding(.horizontal, 6).padding(.vertical, 2)
        .background(Grad.prFlat, in: Capsule())
        .shadow(color: Color.orange.opacity(0.4), radius: 4, y: 1)
        .rotationEffect(.degrees(-6))
        .accessibilityLabel("Personal record")
    }
}

/// A workout's progress under its name on Today: green running into mint, filling as sets are ticked
struct WorkoutBar: View {
    let fraction: Double
    let done: Int, total: Int
    var body: some View {
        GeometryReader { g in
            ZStack(alignment: .leading) {
                Capsule().fill(Color.fill)
                Capsule().fill(Grad.done)
                    .frame(width: max(fraction > 0 ? 6 : 0, g.size.width * fraction))
                    .shadow(color: Color.green.opacity(0.45), radius: 5)
            }
        }
        .frame(height: 6)
        .padding(.horizontal, 4).padding(.bottom, 4)
        .animation(Motion.reduced ? .easeInOut(duration: 0.2) : Motion.screen, value: fraction)
        .accessibilityElement().accessibilityLabel("Sets done").accessibilityValue("\(done) of \(total)")
    }
}
