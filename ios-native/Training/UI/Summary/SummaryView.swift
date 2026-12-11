import SwiftUI

/// After Finish: a big check, duration / sets / kg lifted / exercises (counting up), personal records,
/// and each exercise's best set compared with last time.
struct SummaryView: View {
    @Environment(Store.self) private var store
    @Environment(\.dismiss) private var dismiss
    let day: String
    var g: String? = nil                   // one workout, or the whole day
    @State private var history: Ident?     // tap an exercise: its History slides up on top; closing it comes back here
    @State private var shown = false       // numbers count up and the check pops when it opens
    @State private var burst = 0           // one green burst as the check lands

    var body: some View {
        let s = store.summary(day, g), u = store.units
        NavigationStack {
            ScrollView {
                VStack(spacing: 0) {
                    // Hero
                    Image(systemName: "checkmark").font(.system(size: 34, weight: .bold)).foregroundStyle(.white)
                        .frame(width: 72, height: 72).background(Grad.done, in: Circle())
                        .shadow(color: Color.green.opacity(shown ? 0.45 : 0), radius: 14)
                        .scaleEffect(shown ? 1 : 0.4).opacity(shown ? 1 : 0)
                        .background { Burst(trigger: burst, colors: [.green, Color(uiColor: .systemMint)], count: 14, from: 44, to: 70, length: 11, duration: 0.65) }
                        .padding(.bottom, 12)
                    Text(day == store.today ? "Workout complete" : "Workout summary").font(.system(size: 34, weight: .bold)).tracking(-0.8)
                    Text("\(s.title) · \(Fmt.long(day))").font(.system(size: 15)).foregroundStyle(Color.label2).multilineTextAlignment(.center)
                        .padding(.top, 2).padding(.bottom, 18)

                    // Stats
                    Grid(horizontalSpacing: 12, verticalSpacing: 12) {
                        GridRow {
                            stat(s.durationMs.map { Fmt.mins($0) } ?? "–", "duration", count: nil)
                            stat("\(s.sets)", "sets", count: Double(s.sets))
                        }
                        GridRow {
                            stat(fmtStat(u.toU(s.volumeKg), .volume), "\(u.u) lifted", count: u.toU(s.volumeKg), volume: true)
                            stat("\(s.exercises.count)", s.exercises.count == 1 ? "exercise" : "exercises", count: Double(s.exercises.count))
                        }
                    }

                    if !s.prs.isEmpty {
                        header("Personal records")
                        VStack(spacing: 0) {
                            ForEach(Array(s.prs.enumerated()), id: \.element.id) { i, p in
                                if i > 0 { Divider().padding(.leading, 60) }
                                Button { go(p.id) } label: {
                                    HStack(spacing: 12) {
                                        // trophy: a best ever; arrow: sets that beat the same set last time
                                        Image(systemName: p.best != nil ? "trophy.fill" : "arrow.up").foregroundStyle(Color.orange)
                                            .font(.system(size: 15, weight: .bold))
                                            .frame(width: 32, height: 32).background(Color.orange.opacity(0.16), in: Circle())
                                        VStack(alignment: .leading, spacing: 2) {
                                            Text(p.name).foregroundStyle(Color.primary)
                                            if let b = p.best {
                                                Text("Est. 1RM \(fmtStat(u.toU(b.now), .e1rm)) \(u.u) · up \(fmtStat(u.toU(b.now - b.prev), .e1rm)) \(u.u)")
                                                    .font(.system(size: 15)).foregroundStyle(Color.label2).monospacedDigit()
                                            }
                                            if !p.ups.isEmpty {
                                                Text(upsText(p))
                                                    .font(.system(size: 15)).foregroundStyle(Color.label2).monospacedDigit()
                                            }
                                        }
                                        Spacer(minLength: 4)
                                        NumText(text: u.setText(p.set), size: 17, weight: .heavy, digits: AnyShapeStyle(Grad.pr))
                                        Image(systemName: "chevron.right").font(.system(size: 14, weight: .semibold)).foregroundStyle(Color.label3)
                                    }
                                    .padding(.horizontal, 16).padding(.vertical, 12).contentShape(Rectangle())
                                }
                                .buttonStyle(CardPressStyle())
                            }
                        }
                        .card().clipShape(RoundedRectangle(cornerRadius: 22, style: .continuous))
                    }

                    if !s.exercises.isEmpty {
                        header("Exercises")
                        VStack(spacing: 0) {
                            ForEach(Array(s.exercises.enumerated()), id: \.element.id) { i, r in
                                if i > 0 { Divider().padding(.leading, 16) }
                                Button { go(r.id) } label: {
                                    HStack(spacing: 10) {
                                        VStack(alignment: .leading, spacing: 2) {
                                            Text(r.name).foregroundStyle(Color.primary)
                                            NumText(text: "\(Fmt.plural(r.sets, "set")) · best \(u.setText(r.best))", size: 15, weight: .bold)
                                        }
                                        Spacer(minLength: 4)
                                        delta(r.delta)
                                        Image(systemName: "chevron.right").font(.system(size: 14, weight: .semibold)).foregroundStyle(Color.label3)
                                    }
                                    .padding(.horizontal, 16).padding(.vertical, 12).contentShape(Rectangle())
                                }
                                .buttonStyle(CardPressStyle())
                            }
                        }
                        .card().clipShape(RoundedRectangle(cornerRadius: 22, style: .continuous))
                        Text("Arrows compare each exercise's best set (estimated 1RM) with the last time you did it.")
                            .font(.system(size: 13)).foregroundStyle(Color.label2)
                            .frame(maxWidth: .infinity, alignment: .leading).padding(.horizontal, 16).padding(.top, 8)
                    }

                    Button("Done") { Haptics.select(); dismiss() }
                        .buttonStyle(PrimaryButton())
                        .padding(.top, 24)
                }
                .padding(.horizontal, 16).padding(.bottom, 30)
            }
            .background(Color(uiColor: .systemGroupedBackground))
            .toolbar {
                ToolbarItem(placement: .topBarLeading) {
                    Button { dismiss() } label: { Image(systemName: "chevron.down") }.accessibilityLabel("Close")
                }
            }
        }
        .pageColors()
        .onAppear {
            if Motion.reduced { shown = true; return }
            withAnimation(.spring(response: 0.5, dampingFraction: 0.55).delay(0.15)) { shown = true }
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) { burst += 1 }   // as the check reaches full size
        }
        .sheet(item: $history) { h in ExerciseDetail(exId: h.id, mode: .history).presentationDragIndicator(.visible) }
    }

    private func go(_ exId: String) { Haptics.select(); history = Ident(id: exId) }

    /// A number tile; whole numbers count up from 0 when the summary opens
    private func stat(_ text: String, _ label: String, count: Double?, volume: Bool = false) -> some View {
        let hero = volume
        return VStack(alignment: .leading, spacing: 2) {
            Group {
                if let count {
                    let v = shown ? count : 0
                    Text(volume ? fmtStat(v, .volume) : "\(Int(v.rounded()))").contentTransition(.numericText(value: v))
                } else {
                    Text(text)
                }
            }
            .numFont(hero ? 30 : 28).lineLimit(1).minimumScaleFactor(0.7)
            .foregroundStyle(hero ? AnyShapeStyle(Grad.done) : AnyShapeStyle(Color.primary))
            .animation(.easeOut(duration: 0.9).delay(0.1), value: shown)
            Text(label).font(.system(size: 13)).foregroundStyle(Color.label2)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, 16).padding(.vertical, 14)
        .card()
    }

    /// "Beat last time: set 2 +1 rep, set 3 +2.5 kg", or under a best ever "Also set 2 +1 rep"
    private func upsText(_ p: WorkoutSummary.PR) -> String {
        (p.best != nil ? "Also " : "Beat last time: ") + p.ups.map { "set \($0.n) \($0.chip)" }.joined(separator: ", ")
    }
    private func header(_ t: String) -> some View {
        Text(t).font(.system(size: 20, weight: .bold)).frame(maxWidth: .infinity, alignment: .leading)
            .padding(.horizontal, 4).padding(.top, 26).padding(.bottom, 8)
    }

    @ViewBuilder private func delta(_ d: WorkoutSummary.Delta) -> some View {
        switch d {
        case .first: Text("First time").foregroundStyle(Color.label2)
        case .same:   // grey, between the green ▲ and the red ▼
            Image(systemName: "equal").font(.system(size: 15, weight: .bold)).foregroundStyle(Color.label2)
                .frame(minWidth: 22).accessibilityLabel("Same as last time")
        case .up(let p): Text(verbatim: "▲ \(p)%").fontWeight(.semibold).foregroundStyle(Color.green).monospacedDigit()
        case .down(let p): Text(verbatim: "▼ \(p)%").fontWeight(.semibold).foregroundStyle(Color.red).monospacedDigit()
        }
    }
}
