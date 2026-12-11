import SwiftUI

struct LogRoute: Hashable, Identifiable {
    var day: String; var exId: String; var g: String = otherGroup
    var id: String { day + "|" + exId + "|" + g }
}
/// A workout group to move (opens the calendar)
typealias MoveRoute = GroupKey

/// The Today tab: month header, week strip, and the day itself, which you swipe left/right.
struct TodayView: View {
    @Environment(Store.self) private var store
    @State private var openLog: LogRoute?
    @State private var base = Day0.today          // day offsets count from here (fixed while the view lives)
    @State private var dayPos: Int? = 0
    @State private var weekPos: Int? = 0
    // Only a window of pages exists around the one on screen (2026-11-12, performance): the scroll views measure every
    // page they hold on each change, and 1,201 days + 181 weeks took ~4 ms per change. The window moves when the
    // scrolling has stopped near its edge (with the page on screen put back in the same pass, so nothing moves), and
    // jumps further than an animated scroll goes (the calendar, Today from far away) get a new window around the
    // target and land at once, as they already did. Animated moves (≤ 14 days, a week or two) stay inside the window.
    @State private var dayWin = -35...35
    @State private var weekWin = -10...10
    static let dayEdge = 15, dayHalf = 35, weekEdge = 4, weekHalf = 10
    @State private var showAdd = false
    @State private var finishFor: GroupKey?
    @State private var moveFor: MoveRoute?
    @State private var showCalendar = false
    @State private var perfEmpty = false          // the benchmark's control: an empty sheet

    private var firstDay: Int { store.data.settings.weekStart }
    private var baseWeek: String { Day0.weekStart(base, firstDay: firstDay) }
    private func dayKey(_ off: Int) -> String { Day0.add(base, off) }
    private func weekKey(_ off: Int) -> String { Day0.add(baseWeek, off * 7) }
    private func weekOff(of k: String) -> Int { Day0.between(baseWeek, Day0.weekStart(k, firstDay: firstDay)) / 7 }
    private var shownWeek: String { weekKey(weekPos ?? 0) }

    var body: some View {
        let _ = Perf.body("TodayView")
        VStack(spacing: 0) {
                header
                WeekStrip(pos: $weekPos, range: $weekWin, weekKey: weekKey, select: { k in
                    guard k != store.selected else { return }
                    Haptics.select()
                    Motion.run { store.selected = k }
                })
                .padding(.bottom, 14)
                dayPager
        }
        .background(Color.bg)
        // The exercise screen slides up from the bottom; swipe it down (or tap ⌄) and it goes back down
        .sheet(item: $openLog) { r in
            LogView(day: r.day, startExId: r.exId, startIndex: store.dayOf(r.day).items.firstIndex { $0.exId == r.exId && $0.w == r.g } ?? 0)
                .presentationDetents([.large])
                .presentationDragIndicator(.visible)
                .presentationCornerRadius(38)
        }
        .onAppear { sync(to: store.selected, animated: false) }
        .onChange(of: dayPos) { _, p in
            guard let p else { return }
            let k = dayKey(p)
            if k != store.selected {
                store.padClose()
                Motion.run { store.selected = k }
            }
            let w = weekOff(of: k)
            if weekPos != w { moveWeek(to: w) }
        }
        // a far jump (the calendar, Today from far away) lands at once instead of scrolling past every day in between
        .onChange(of: store.selected) { old, k in sync(to: k, animated: abs(Day0.between(old, k)) <= 14) }
        .sheet(isPresented: $showAdd) {
            AddSheet(day: store.selected) { exId in
                // a single exercise opens right away, like the web app; a workout stays on the day
                if let exId { DispatchQueue.main.asyncAfter(deadline: .now() + 0.45) { openLog = LogRoute(day: store.selected, exId: exId) } }
            }
        }
        .sheet(item: $finishFor) { r in FinishSheet(day: r.k, g: r.g) { _ in } }
        .sheet(item: Binding(get: { store.summaryFor }, set: { store.summaryFor = $0 })) { r in
            SummaryView(day: r.k, g: r.g)
                .presentationDragIndicator(.visible)
        }
        .sheet(item: $moveFor) { r in MoveSheet(from: r.k, group: r.g) }
        .sheet(isPresented: $perfEmpty) { Color.bg.ignoresSafeArea() }
        .sheet(isPresented: $showCalendar) {
            // opens on the selected day's month, or the shown week's when you've paged to another week
            CalendarSheet(start: (0...6).contains(Day0.between(shownWeek, store.selected)) ? store.selected : shownWeek) { k in
                guard k != store.selected else { return }
                store.padClose()
                Motion.run { store.selected = k }
            }
        }
        // Stored copies of planned days that no longer match the plan are dropped (like every redraw in the web app;
        // after each change the store does it itself: Store.data)
        .onAppear { store.purgeStalePlanDays() }
        .onReceive(NotificationCenter.default.publisher(for: PerfScript.note)) { n in
            switch (n.object as? PerfCmd)?.kind {
            case .open(let r): openLog = r
            case .close: openLog = nil
            case .calendar(let on): showCalendar = on
            case .empty(let on): perfEmpty = on
            default: break
            }
        }
    }

    private func sync(to k: String, animated: Bool) {
        let p = Day0.between(base, k)
        if dayPos != p {
            if animated && dayWin.contains(p) { Motion.run(Motion.screen) { dayPos = p } }
            else { dayWin = (p - Self.dayHalf)...(p + Self.dayHalf); dayPos = p }   // a new window around it: lands at once
        }
        let w = weekOff(of: k)
        if weekPos != w { moveWeek(to: w, animated: animated) }
    }
    /// Shows week `w`: slides there when it's in the window, otherwise lands at once in a new window around it
    private func moveWeek(to w: Int, animated: Bool = true) {
        if animated && weekWin.contains(w) { Motion.run { weekPos = w } }
        else { weekWin = (w - Self.weekHalf)...(w + Self.weekHalf); weekPos = w }
    }

    /// A new window around `p` when it has come within `edge` pages of the end of `w` (nil: keep `w`)
    static func recentered(_ w: ClosedRange<Int>, at p: Int, edge: Int, half: Int) -> ClosedRange<Int>? {
        p - w.lowerBound >= edge && w.upperBound - p >= edge ? nil : (p - half)...(p + half)
    }

    // Month name, Today (only when looking at another week), previous/next week
    private var header: some View {
        let label = Fmt.weekLabel(shownWeek)
        let otherWeek = (weekPos ?? 0) != weekOff(of: store.today)
        return HStack(spacing: 8) {
            // Tap the month for the calendar (the chevron says it opens something)
            Button { Haptics.select(); showCalendar = true } label: {
                HStack(alignment: .firstTextBaseline, spacing: 6) {
                    Text("\(label.text)\(Text(label.year.map { " " + $0 } ?? "").foregroundStyle(Color.label2))")
                        .font(.system(size: 26, weight: .bold))
                        .tracking(-0.5)
                        .lineLimit(1)
                        .contentTransition(.numericText())
                        .animation(Motion.soft, value: label.text)
                    Image(systemName: "chevron.down")
                        .font(.system(size: 15, weight: .bold))
                        .foregroundStyle(Color.tint)
                }
                .foregroundStyle(.primary)
                .contentShape(Rectangle())
            }
            .buttonStyle(PressStyle(scale: 0.95))
            .accessibilityLabel("\(label.text) \(label.year ?? ""), calendar")
            .accessibilityHint("Opens the calendar")
            Spacer(minLength: 4)
            if otherWeek {
                Button("Today") {
                    Haptics.select()
                    moveWeek(to: weekOff(of: store.today))
                    if store.selected != store.today { Motion.run { store.selected = store.today } }
                }
                .buttonStyle(.glass)
                .transition(.scale(0.8).combined(with: .opacity))
            }
            HStack(spacing: 0) {
                Button { Haptics.select(); moveWeek(to: (weekPos ?? 0) - 1) } label: {
                    Image(systemName: "chevron.left").frame(width: 46, height: 44).contentShape(Rectangle())
                }
                .accessibilityLabel("Previous week")
                Button { Haptics.select(); moveWeek(to: (weekPos ?? 0) + 1) } label: {
                    Image(systemName: "chevron.right").frame(width: 46, height: 44).contentShape(Rectangle())
                }
                .accessibilityLabel("Next week")
            }
            .font(.system(size: 17, weight: .semibold))
            .foregroundStyle(.primary)
            .buttonStyle(PressStyle(scale: 0.85))
            .glassEffect(.regular.interactive(), in: Capsule())
        }
        .animation(Motion.soft, value: otherWeek)
        .padding(.horizontal, 16)
        .frame(height: 56)
    }

    // Days side by side; swipe to go to the previous/next day (quick flicks in a row go further)
    private var dayPager: some View {
        ScrollViewReader { proxy in
            ScrollView(.horizontal) {
                LazyHStack(spacing: 0) {
                    ForEach(dayWin, id: \.self) { off in
                        DayPage(k: dayKey(off), onOpen: { openLog = $0 }, onAdd: { showAdd = true }, onFinish: { finishFor = $0 },
                                onMove: { moveFor = $0 })
                            .containerRelativeFrame([.horizontal, .vertical])   // (both: with only the width, the pager measured the page's whole content to know its height, ~25 ms in the first frame of a swipe or an open; 2026-12-11)
                    }
                }
                .scrollTargetLayout()
            }
            .scrollTargetBehavior(.paging)
            .scrollPosition(id: $dayPos)
            .scrollIndicators(.hidden)
            .scrollDisabled(store.reordering)
            // stopped near the window's edge: a new window, and the same page back in place in the same pass
            .onScrollPhaseChange { _, phase in
                guard phase == .idle, let p = dayPos, let w = Self.recentered(dayWin, at: p, edge: Self.dayEdge, half: Self.dayHalf) else { return }
                var t = Transaction(); t.disablesAnimations = true
                withTransaction(t) { dayWin = w; proxy.scrollTo(p, anchor: .leading) }
            }
        }
    }
}

/// One day: date, what's planned, progress, the exercises, Finish and Add.
struct DayPage: View {
    @Environment(Store.self) private var store
    let k: String
    var onOpen: (LogRoute) -> Void
    var onAdd: () -> Void
    var onFinish: (GroupKey) -> Void
    var onMove: (MoveRoute) -> Void

    var body: some View {
        let _ = Perf.body("DayPage")
        let day = store.dayOf(k)
        ScrollView {
            VStack(alignment: .leading, spacing: 0) {
                Text(Fmt.long(k))
                    .font(.system(size: 22, weight: .bold)).tracking(-0.4)
                    .padding(.horizontal, 2).padding(.bottom, 2)
                Text(store.dayLabel(k))
                    .font(.system(size: 15)).foregroundStyle(Color.label2)
                    .padding(.horizontal, 2).padding(.bottom, 14)

                if day.items.isEmpty { empty } else {
                    VStack(spacing: 18) {
                        ForEach(store.groups(k)) { g in
                            WorkoutGroupView(k: k, group: g, onOpen: onOpen, onMove: { onMove(GroupKey(k: k, g: g.id)) },
                                             onFinish: { onFinish(GroupKey(k: k, g: g.id)) })
                                .transition(.opacity.combined(with: .scale(scale: 0.97, anchor: .top)))
                        }
                    }
                }

                Button { onAdd() } label: { Label("Add exercise / workout", systemImage: "plus") }
                    .buttonStyle(TintedButton())
                    .padding(.top, 20)
            }
            .padding(.horizontal, 16)
            .padding(.bottom, 120)
            .animation(Motion.soft, value: day)
            .onGeometryChange(for: CGFloat.self) { $0.size.height } action: { shrank(to: $0) }
            // never shorter than where it's scrolled to, so a shrink (folding a workout) can't snap to the top
            .modifier(HoldHeight(min: hold))
        }
        .scrollPosition($pos)
        .onScrollGeometryChange(for: ScrollGeometry.self) { $0 } action: { _, g in
            scroll.geo = g
            if scroll.phase == .idle && !scroll.gliding { keep(g) }
        }
        .onScrollPhaseChange { _, phase, ctx in
            scroll.phase = phase
            if phase == .idle && !scroll.gliding { keep(ctx.geometry) }
        }
        .scrollIndicators(.hidden)
        .scrollDisabled(store.reordering)
    }

    // Folding a workout (or removing one) while scrolled down: the content gets shorter at once, and a scroll view
    // whose offset no longer fits jumps without animating (2026-12-11, Lukas). So the content is held at least as
    // tall as the bottom of what's on screen (`hold`, updated only at rest, so bouncing at the end still works), and
    // a shrink glides the scroll to where it can end up, with the same spring as the fold; at rest the hold lets go.
    @State private var pos = ScrollPosition(edge: .top)
    @State private var hold: CGFloat?
    @State private var scroll = ScrollState()

    private final class ScrollState {     // read during gestures without redrawing the page
        var geo: ScrollGeometry?
        var phase: ScrollPhase = .idle
        var gliding = false               // the scroll is moving after a shrink: the hold waits for it
    }

    private func keep(_ g: ScrollGeometry) {
        let bottom = g.contentOffset.y + g.containerSize.height - g.contentInsets.bottom
        if hold.map({ abs($0 - bottom) > 0.5 }) ?? true { hold = bottom }
    }

    private func shrank(to height: CGFloat) {
        guard let g = scroll.geo else { return }
        // the end of the page once the hold lets go; `scrollTo(y:)` counts the bottom inset itself (adding it
        // here overshot by the tab bar's height, checked frame by frame)
        let fits = max(-g.contentInsets.top, height - g.containerSize.height)
        guard g.contentOffset.y > fits + 0.5 else { return }
        scroll.gliding = true
        withAnimation(Motion.reduced ? .easeInOut(duration: 0.2) : Motion.soft, completionCriteria: .removed) {
            pos.scrollTo(y: fits)
        } completion: {
            scroll.gliding = false
            if scroll.phase == .idle, let g = scroll.geo { keep(g) }
        }
    }

    private var empty: some View {
        let past = k < store.today
        let pd = store.planDayFor(k), restDay = pd != nil && pd!.workout == nil
        return VStack(spacing: 4) {
            Image(systemName: restDay ? "moon.fill" : "dumbbell").font(.system(size: 24)).foregroundStyle(Color.label2)
                .frame(width: 56, height: 56).background(Color.fill, in: Circle())
            Text(restDay ? "Rest day" : past ? "Nothing logged" : "Nothing planned").font(.system(size: 19, weight: .bold)).padding(.top, 10)
            Text(restDay ? "Recovery is part of the plan." : past ? "You can still add what you did." : "Add an exercise or a workout to get going.")
                .font(.system(size: 15)).foregroundStyle(Color.label2).multilineTextAlignment(.center)
        }
        .frame(maxWidth: .infinity)
        .padding(.top, 34).padding(.bottom, 26).padding(.horizontal, 20)
    }
}

/// Reports at least `min` points of height and puts the content at the top. Unlike `.frame(minHeight:)` it doesn't
/// stretch the content, so the page's measured height stays its own (a stretched one fed back into the hold).
private struct HoldHeight: ViewModifier {
    let min: CGFloat?
    func body(content: Content) -> some View { MinHeightLayout(min: min ?? 0) { content } }
}

private struct MinHeightLayout: Layout {
    let min: CGFloat
    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        guard let v = subviews.first else { return .zero }
        let s = v.sizeThatFits(ProposedViewSize(width: proposal.width, height: nil))
        return CGSize(width: s.width, height: max(s.height, min))
    }
    // Placed with the same proposal it was measured with (width, no height), so the page is laid out once per pass:
    // measuring again here and placing with its height as a new proposal laid it out three times (2026-12-11,
    // performance: ⅔ of the app's own time on Today, every frame of a swipe and of a tick behind the exercise screen).
    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        subviews.first?.place(at: bounds.origin, proposal: ProposedViewSize(width: bounds.width, height: nil))
    }
}

/// A small ring showing how much of an exercise is done (a green check when it's all done).
struct ProgressRing: View {
    let done: Int, total: Int
    var body: some View {
        let full = total > 0 && done >= total
        ZStack {
            Circle().stroke(Color.fill2, lineWidth: 3)
            Circle().trim(from: 0, to: total > 0 ? CGFloat(min(done, total)) / CGFloat(total) : 0)
                .stroke(Color.tint, style: StrokeStyle(lineWidth: 3, lineCap: .round))
                .rotationEffect(.degrees(-90))
            Circle().fill(Color.green).scaleEffect(full ? 1.08 : 0.4).opacity(full ? 1 : 0)
            CheckShape().trim(from: 0, to: full ? 1 : 0)
                .stroke(.white, style: StrokeStyle(lineWidth: 2.4, lineCap: .round, lineJoin: .round))
                .frame(width: 10, height: 8)
        }
        .frame(width: 20, height: 20)
        .padding(4)
        .animation(Motion.soft, value: done)
        .animation(Motion.soft, value: total)
    }
}

/// A check mark drawn as a path (so it can draw itself in).
struct CheckShape: Shape {
    func path(in r: CGRect) -> Path {
        var p = Path()
        p.move(to: CGPoint(x: r.minX, y: r.minY + r.height * 0.55))
        p.addLine(to: CGPoint(x: r.minX + r.width * 0.36, y: r.maxY))
        p.addLine(to: CGPoint(x: r.maxX, y: r.minY))
        return p
    }
}

struct PrimaryButton: ButtonStyle {
    @Environment(\.isEnabled) private var enabled
    /// Finish buttons: blue running into indigo (the moment the workout ends)
    var finish = false
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.system(size: 17, weight: .semibold))
            .foregroundStyle(.white)
            .frame(maxWidth: .infinity).frame(height: 52)
            .background(finish ? Grad.action : LinearGradient(colors: [Color.tint.mix(with: .white, by: 0.1), Color.tint], startPoint: .top, endPoint: .bottom), in: Capsule())
            .shadow(color: (finish ? Color(uiColor: .systemIndigo).mix(with: Color.tint, by: 0.5) : Color.tint).opacity(enabled ? 0.35 : 0), radius: 10, y: 6)
            .opacity(enabled ? 1 : 0.45)
            .animation(Motion.soft, value: enabled)
            .scaleEffect(configuration.isPressed ? 0.96 : 1)
            .animation(configuration.isPressed ? .easeOut(duration: 0.12) : Motion.pop, value: configuration.isPressed)
    }
}
struct TintedButton: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.system(size: 17, weight: .semibold))
            .foregroundStyle(Color.tint)
            .frame(maxWidth: .infinity).frame(height: 52)
            .background(Color.tint.opacity(0.14), in: Capsule())
            .scaleEffect(configuration.isPressed ? 0.96 : 1)
            .animation(configuration.isPressed ? .easeOut(duration: 0.12) : Motion.pop, value: configuration.isPressed)
    }
}
