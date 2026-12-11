import SwiftUI

/// What one set row shows, worked out by `SetRows` (2026-11-14, performance): the row itself reads nothing from the
/// store, so a key press on the number pad redraws only the row whose numbers or highlight changed (it used to redraw
/// every row on the screen and on the pages next to it).
struct SetRowState: Equatable {
    var k: String, idx: Int, exId: String, g: String
    var i: Int
    var done: LoggedSet?
    var w: String, r: String                       // what the fields show
    var unit: String
    var active: PadField?                          // the field the number pad is typing into
    var fresh: Bool                                // the pad just opened on it (the next key replaces the value)
    var badW: Bool, badR: Bool                     // empty field on a tick: flashes red
    var isPR: Bool
    var prChip: String                             // "+5 kg", "+1 rep" or "PR"
    var prBest: Bool                               // also the best ever: a trophy in the chip
    var animateTick: Bool                          // just ticked: the tick pops and draws its check
}

/// One set: number (PR in orange), weight and reps fields that open the number pad, and the tick.
struct SetRow: View, Equatable {
    @Environment(Store.self) private var store
    @Environment(\.dynamicTypeSize) private var dts
    let r: SetRowState
    @State private var playing: VideoRoute?
    @State private var roll = 0          // just ticked: the numbers roll up into place

    static func == (a: SetRow, b: SetRow) -> Bool { a.r == b.r }

    var body: some View {
        let _ = Perf.body("SetRow")
        let done = r.done
        HStack(spacing: 10) {
            VStack(alignment: .leading, spacing: 2) {
                Text(verbatim: "\(r.i + 1)").numFont(17).foregroundStyle(done != nil ? Color.primary : Color.label3)
                if let done, let first = done.v?.first {
                    // linked video(s): tap to play
                    Button { Haptics.select(); playing = VideoRoute(setId: done.id, start: first) } label: {
                        Image(systemName: "video.fill").font(.system(size: 11, weight: .semibold)).foregroundStyle(Color.tint)
                            .frame(width: 30, height: 18, alignment: .leading).contentShape(Rectangle())
                    }
                    .buttonStyle(PressStyle(scale: 0.8))
                    .accessibilityLabel("Play video of set \(r.i + 1)")
                    .transition(.scale(scale: 0.5).combined(with: .opacity))
                }
            }
            .frame(width: 30, alignment: .leading)
            .animation(Motion.soft, value: done?.v)
            field(.w, r.w, placeholder: r.unit, done: done != nil, bad: r.badW)
                .accessibilityLabel("Set \(r.i + 1) weight in \(r.unit)" + (r.isPR ? ", personal record" : ""))
                .overlay(alignment: .topLeading) {
                    if r.isPR {
                        // what the PR beat, popping up over the weight
                        HStack(spacing: 3) {
                            if r.prBest { Image(systemName: "trophy.fill").font(.system(size: dts.scaled(10), weight: .bold)) }
                            Text(r.prChip).font(.num(12, .heavy, dts))
                        }
                        .foregroundStyle(.black)
                            .padding(.horizontal, 7).padding(.vertical, 2)
                            .background(Grad.prFlat, in: Capsule())
                            .shadow(color: Color.orange.opacity(0.45), radius: 6, y: 2)
                            .offset(x: -6, y: -10)
                            .transition(Motion.reduced ? .opacity : .scale(scale: 0.3, anchor: .bottomLeading).combined(with: .opacity))
                            .accessibilityHidden(true)
                    }
                }
                .animation(Motion.reduced ? .easeInOut(duration: 0.2) : Motion.pop.delay(0.12), value: r.isPR)
            field(.r, r.r, placeholder: "reps", done: done != nil, bad: r.badR)
                .accessibilityLabel("Set \(r.i + 1) reps")
            TickButton(done: done != nil, animate: r.animateTick, pr: r.isPR) {
                Motion.run { store.toggle(r.k, r.idx, r.i) }
            }
            .accessibilityLabel("\(done != nil ? "Undo" : "Complete") set \(r.i + 1)")
        }
        .padding(.leading, 18).padding(.trailing, 10)
        .frame(minHeight: 60)
        .onChange(of: r.done != nil) { _, d in if d && r.animateTick && !Motion.reduced { roll += 1 } }
        .sheet(item: $playing) { VideoPlayerSheet(route: $0) }
    }

    private func field(_ f: PadField, _ value: String, placeholder: String, done: Bool, bad isBad: Bool) -> some View {
        let active = r.active == f
        let pr = r.isPR && !active
        let fresh = active && r.fresh && !value.isEmpty
        return Button {
            store.padOpen(r.k, r.exId, r.i, f, group: r.g)
        } label: {
            Text(value.isEmpty ? placeholder : value)
                .font(value.isEmpty ? .system(size: dts.scaled(16), weight: .medium) : .num(24, .heavy, dts))
                .monospacedDigit()
                .foregroundStyle(value.isEmpty ? AnyShapeStyle(Color.label3) : pr ? AnyShapeStyle(Grad.pr) : AnyShapeStyle(done || active ? Color.primary : Color.label3))
                .lineLimit(1).minimumScaleFactor(0.6)
                .contentTransition(.numericText())
                // A new colour is a new text fading in over the old (2026-12-11, performance): a colour change on a
                // rolling-number text redrew it, blur and all, on the CPU every frame of the tick (~⅓ of a tick's work).
                // Opacity is the GPU's; the numbers still roll when they change.
                .id(value.isEmpty ? 0 : pr ? 2 : done || active ? 1 : 0)
                .transition(.opacity)
                // ticked: the digits roll up into place, reps a beat after the weight
                .keyframeAnimator(initialValue: 0.0, trigger: roll) { v, y in v.offset(y: y).opacity(1 - Double(y) / 16) } keyframes: { _ in
                    MoveKeyframe(0)
                    LinearKeyframe(0, duration: f == .r ? 0.05 : 0.001)
                    MoveKeyframe(10)
                    SpringKeyframe(0, duration: 0.42, spring: .init(response: 0.32, dampingRatio: 0.72))
                }
                .clipped()
                .frame(maxWidth: .infinity).frame(height: 46)
                // filled boxes take a light tint of their state: green once the set is done
                .background(fresh ? Color.tint.opacity(0.16) : active ? Color.card : pr ? Color.orange.opacity(0.15) : done ? Color.green.opacity(0.13) : Color.fillFaint,
                            in: RoundedRectangle(cornerRadius: 14, style: .continuous))
                // empty field on a tick: flashes red quickly, fades back slowly
                .animation(isBad ? .easeOut(duration: 0.12) : .easeOut(duration: 0.5)) { v in
                    v.background(Color.red.opacity(isBad ? 0.18 : 0), in: RoundedRectangle(cornerRadius: 14, style: .continuous))
                        .overlay {
                            RoundedRectangle(cornerRadius: 14, style: .continuous)
                                .strokeBorder(isBad ? Color.red : active ? Color.tint : .clear, lineWidth: 2)
                        }
                }
                .animation(.easeOut(duration: 0.2), value: active)
                .animation(.easeOut(duration: 0.35), value: done)
                .animation(.easeOut(duration: 0.35), value: pr)
        }
        .buttonStyle(PressStyle(scale: 0.96))
    }
}

/// The tick: a ring that pops, fills green and draws its check.
struct TickButton: View {
    let done: Bool
    let animate: Bool
    var pr = false                     // a new PR: a bigger, orange burst
    let action: () -> Void
    @State private var draw: CGFloat = 1
    @State private var bump = 0
    @State private var burst = 0

    var body: some View {
        let _ = Perf.body("TickButton")
        Button(action: action) {
            ZStack {
                Circle().strokeBorder(done ? Color.green : Color.label3, lineWidth: 2)
                Circle().fill(Color.green).scaleEffect(done ? 1 : 0.3).opacity(done ? 1 : 0)
                CheckShape().trim(from: 0, to: done ? draw : 0)
                    .stroke(.white, style: StrokeStyle(lineWidth: 3, lineCap: .round, lineJoin: .round))
                    .frame(width: 13, height: 10)
            }
            .frame(width: 30, height: 30)
            .keyframeAnimator(initialValue: 1.0, trigger: bump) { v, s in v.scaleEffect(s) } keyframes: { _ in
                SpringKeyframe(0.78, duration: 0.1)
                SpringKeyframe(1.18, duration: 0.18, spring: .snappy)
                SpringKeyframe(1.05, duration: 0.3, spring: .bouncy)
            }
            .background {
                Burst(trigger: burst, colors: pr ? [.orange, .yellow] : [.green, Color(uiColor: .systemMint)],
                      count: pr ? 10 : 8, from: pr ? 18 : 17, to: pr ? 32 : 27, length: pr ? 8 : 6, duration: pr ? 0.6 : 0.5)
            }
            .frame(width: 48, height: 48)
            .contentShape(Rectangle())
        }
        .buttonStyle(PressStyle(scale: 0.82))
        .onChange(of: done) { _, d in
            if d && animate && !Motion.reduced {
                draw = 0
                bump += 1
                burst += 1
                withAnimation(.easeOut(duration: 0.32).delay(0.1)) { draw = 1 }
            } else { draw = 1 }
        }
        .animation(Motion.soft, value: done)
    }
}
