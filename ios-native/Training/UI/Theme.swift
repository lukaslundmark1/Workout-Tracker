import SwiftUI
import UIKit

// Colours, motion and haptics, matching the web app (DECISIONS → Design direction, Motion with weight and haptics).

extension Color {
    static let bg = Color(uiColor: .systemGroupedBackground)               // #f2f2f7 / #000
    static let card = Color(uiColor: .secondarySystemGroupedBackground)    // white / #1c1c1e
    static let card2 = Color(uiColor: .tertiarySystemGroupedBackground)
    static let label2 = Color(uiColor: .secondaryLabel)
    static let label3 = Color(uiColor: .tertiaryLabel)
    static let fill = Color(uiColor: .tertiarySystemFill)
    static let fill2 = Color(uiColor: .secondarySystemFill)
    static let fillFaint = Color(uiColor: .quaternarySystemFill)
    static let sep = Color(uiColor: .separator)
    static let tint = Color(uiColor: .systemBlue)      // actions
    static let red = Color(uiColor: .systemRed)        // destructive, today, badges
    static let green = Color(uiColor: .systemGreen)    // done, active
    static let orange = Color(uiColor: .systemOrange)  // personal records
    /// The number pad: light grey sheet with white keys; dark grey with lighter keys
    static var padBg: Color { popBg }       // the same grey as the pop-ups (#1c1c1e / #f2f2f7)
    static let padKey = Color(uiColor: UIColor { $0.userInterfaceStyle == .dark ? UIColor(red: 0.227, green: 0.227, blue: 0.235, alpha: 1) : .white })
}

extension Font {
    /// SF Pro Rounded for numbers
    static func rounded(_ size: CGFloat, _ weight: Font.Weight = .semibold) -> Font { .system(size: size, weight: weight, design: .rounded) }
}

// MARK: Scoreboard numbers (2026-11-14, Lukas chose "Scoreboard that plays": heavy rounded digits for every number)

extension DynamicTypeSize {
    /// `size` grown with the reader's text size like body text, up to `cap` times (numbers sit in fixed-width boxes)
    func scaled(_ size: CGFloat, cap: CGFloat = 1.5) -> CGFloat {
        let s = UIFontMetrics(forTextStyle: .body).scaledValue(for: size, compatibleWith: UITraitCollection(preferredContentSizeCategory: UIContentSizeCategory(self)))
        return min(s, size * cap)
    }
}

extension Font {
    /// The scoreboard digits: SF Pro Rounded, heavy by default, following Dynamic Type (pass the view's `dynamicTypeSize`)
    static func num(_ size: CGFloat, _ weight: Font.Weight = .heavy, _ dts: DynamicTypeSize = .large, cap: CGFloat = 1.5) -> Font {
        .system(size: dts.scaled(size, cap: cap), weight: weight, design: .rounded)
    }
}

private struct NumFont: ViewModifier {
    @Environment(\.dynamicTypeSize) private var dts
    let size: CGFloat, weight: Font.Weight, cap: CGFloat
    func body(content: Content) -> some View { content.font(.num(size, weight, dts, cap: cap)).monospacedDigit() }
}
extension View {
    /// Scoreboard digits (see `Font.num`) that follow Dynamic Type
    func numFont(_ size: CGFloat, _ weight: Font.Weight = .heavy, cap: CGFloat = 1.5) -> some View { modifier(NumFont(size: size, weight: weight, cap: cap)) }
}

/// The four colours with a little life in them. Same meanings (DECISIONS → Design direction), now gradients.
enum Grad {
    // mint is too faint on white, so in light mode the done gradient runs a deeper green into teal
    private static let doneStart = Color(uiColor: UIColor { $0.userInterfaceStyle == .dark ? .systemGreen : UIColor(red: 0.12, green: 0.6, blue: 0.28, alpha: 1) })
    private static let doneEnd = Color(uiColor: UIColor { $0.userInterfaceStyle == .dark ? .systemMint : UIColor(red: 0, green: 0.53, blue: 0.53, alpha: 1) })
    static let done = LinearGradient(colors: [doneStart, doneEnd], startPoint: .leading, endPoint: .trailing)
    // yellow is unreadable on white, so in light mode the PR gradient runs orange → deep orange
    private static let prTop = Color(uiColor: UIColor { $0.userInterfaceStyle == .dark ? .systemYellow : .systemOrange })
    private static let prEnd = Color(uiColor: UIColor { $0.userInterfaceStyle == .dark ? .systemOrange : UIColor(red: 0.86, green: 0.36, blue: 0, alpha: 1) })
    static let pr = LinearGradient(colors: [prTop, prEnd], startPoint: .top, endPoint: .bottom)
    static let prFlat = LinearGradient(colors: [Color(uiColor: .systemYellow), Color(uiColor: .systemOrange)], startPoint: .leading, endPoint: .trailing)   // chips and stickers (black text on it)
    static let action = LinearGradient(colors: [Color(uiColor: .systemBlue), Color(uiColor: .systemIndigo)], startPoint: .leading, endPoint: .trailing)
}

/// Text such as "82.5 kg × 8, 7 · 1 to go" with the numbers in scoreboard digits and the words small and grey.
struct NumText: View {
    @Environment(\.dynamicTypeSize) private var dts
    let text: String
    var size: CGFloat = 15
    var weight: Font.Weight = .bold
    var digits: AnyShapeStyle = AnyShapeStyle(Color.primary)

    var body: some View {
        let words = text.split(separator: " ", omittingEmptySubsequences: false)
        var out = Text(verbatim: "")
        for (i, w) in words.enumerated() {
            let s = String(w) + (i < words.count - 1 ? " " : "")
            let hasDigit = w.contains(where: \.isNumber)
            if hasDigit { out = Text("\(out)\(Text(verbatim: s).font(.num(size, weight, dts)).foregroundStyle(digits))") }
            else if w == "×" { out = Text("\(out)\(Text(verbatim: s).font(.num(size, weight, dts)).foregroundStyle(Color.label2))") }
            else { out = Text("\(out)\(Text(verbatim: s).font(.system(size: dts.scaled(size * 0.87), weight: .medium)).foregroundStyle(Color.label2))") }
        }
        return out.monospacedDigit()
    }
}

/// A one-shot ring of short streaks flying out from the middle (a ticked set, a PR, Finish). Small, in one colour family,
/// over in about half a second; it draws nothing at rest and nothing with Reduce Motion (the caller doesn't trigger it).
/// Its own little view, so the animation only redraws itself.
struct Burst: View {
    let trigger: Int
    var colors: [Color] = [.green]
    var count = 8
    var from: CGFloat = 17, to: CGFloat = 27      // where the streaks start and end, from the centre
    var length: CGFloat = 6
    var duration = 0.5

    var body: some View {
        Color.clear
            .keyframeAnimator(initialValue: 0.0, trigger: trigger) { v, p in
                v.overlay {
                    if p > 0 && p < 1 {
                        ZStack {
                            ForEach(0..<count, id: \.self) { i in
                                let a = Double(i) / Double(count) * 2 * .pi - .pi / 2
                                let d = from + (to - from) * p
                                Capsule()
                                    .fill(colors[i % colors.count])
                                    .frame(width: 2.6, height: length * (1 - 0.5 * p))
                                    .rotationEffect(.radians(a + .pi / 2))
                                    .offset(x: cos(a) * d, y: sin(a) * d)
                            }
                        }
                        .opacity(p < 0.6 ? 1 : (1 - p) / 0.4)
                    }
                }
            } keyframes: { _ in
                MoveKeyframe(0.001)
                CubicKeyframe(1.0, duration: duration)
            }
            .allowsHitTesting(false)
            .accessibilityHidden(true)
    }
}

/// An SF Symbol that bounces once when it appears (something just arrived or just happened). One shot, never repeating;
/// nothing with Reduce Motion or when `when` is false.
struct BounceOnce: ViewModifier {
    var when = true
    @State private var n = 0
    func body(content: Content) -> some View {
        content
            .symbolEffect(.bounce.up, options: .nonRepeating, value: n)
            .onAppear {
                guard when, !Motion.reduced else { return }
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.25) { n += 1 }
            }
    }
}

/// Springs with weight (response / damping from the web app's sampled curves).
enum Motion {
    static let screen = Animation.spring(response: 0.52, dampingFraction: 0.86)
    static let sheet = Animation.spring(response: 0.48, dampingFraction: 0.84)
    static let soft = Animation.spring(response: 0.42, dampingFraction: 0.9)
    static let pop = Animation.spring(response: 0.35, dampingFraction: 0.55)

    static var reduced: Bool { UIAccessibility.isReduceMotionEnabled }
    /// A spring, or a plain fade-speed change when Reduce Motion is on
    static func run(_ a: Animation = soft, _ body: () -> Void) {
        withAnimation(reduced ? .easeInOut(duration: 0.2) : a, body)
    }
}

/// selection ticks for choices; impact for ticking a set / deleting / starting the timer;
/// success for finishing / PR; warning for arming a delete; error for ticking a set without numbers.
enum Haptics {
    private static let sel = UISelectionFeedbackGenerator()
    private static let imp = UIImpactFeedbackGenerator(style: .medium)
    private static let note = UINotificationFeedbackGenerator()
    static func select() { sel.selectionChanged() }
    static func impact() { imp.impactOccurred() }
    private static let lifter = UIImpactFeedbackGenerator(style: .rigid)
    private static let dropper = UIImpactFeedbackGenerator(style: .soft)
    /// Picking a row up to drag it, and putting it down (like reordering on the iPhone's home screen)
    static func lift() { lifter.impactOccurred(intensity: 0.75) }
    static func drop() { dropper.impactOccurred() }
    static func success(after: Double = 0) {
        if after > 0 { DispatchQueue.main.asyncAfter(deadline: .now() + after) { note.notificationOccurred(.success) } }
        else { note.notificationOccurred(.success) }
    }
    static func warn() { note.notificationOccurred(.warning) }
    static func error() { note.notificationOccurred(.error) }
}

/// Buttons that press in fast and spring back.
struct PressStyle: ButtonStyle {
    var scale: CGFloat = 0.94
    func makeBody(configuration: Configuration) -> some View {
        // the press animation is scoped to the press effect only: a button that moves away when tapped
        // (Done on the number pad) must move with its surroundings, not on the press spring
        configuration.label
            .animation(configuration.isPressed ? .easeOut(duration: 0.08) : Motion.pop) {
                $0.scaleEffect(configuration.isPressed ? scale : 1).opacity(configuration.isPressed ? 0.75 : 1)
            }
    }
}

/// A card row that highlights under the finger.
struct CardPressStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .animation(.easeOut(duration: configuration.isPressed ? 0.05 : 0.25)) {
                $0.background(configuration.isPressed ? Color.card2 : Color.clear)
            }
    }
}

extension View {
    func card(_ radius: CGFloat = 22) -> some View {
        background(Color.card, in: RoundedRectangle(cornerRadius: radius, style: .continuous))
    }
    /// A card that also clips what's on it (press highlights, rows) to its rounded corners
    func clippedCard(_ radius: CGFloat = 22) -> some View {
        card(radius).clipShape(RoundedRectangle(cornerRadius: radius, style: .continuous))
    }
}

// MARK: Sheet colours
// Sheets use iOS's own sheet colours in dark mode (#1c1c1e background, #2c2c2e cards), like Apple's apps. A black
// "page" look was tried (2026-11-12) but iOS darkens the edge of a sheet when another opens on top of it (#141415):
// on grey that matches (Calendar, Mail), on black it showed as a lighter strip. Lukas chose consistency (2026-11-13).

extension View {
    /// A sheet that is a full page in the web app (the exercise screen, History, plans, editors…): solid sheet colours.
    func pageColors() -> some View { presentationBackground(Color.bg) }
    /// A small pop-up sheet: solid #1c1c1e in dark mode instead of iOS 26's see-through glass at partial height.
    func sheetColors() -> some View { pageColors() }
}

// MARK: Pop-ups over a page sheet
// In dark mode iOS pushes a sheet back when another sheet opens on top of it and switches it to lighter colours, so the
// black exercise screen turned grey behind the Duration pop-up (Lukas, 2026-11-12). SwiftUI can't turn that off, so a
// pop-up opened from a page sheet is drawn by the page itself with `PopUpHost`: it slides up from the bottom, can be pulled
// down, closes on a tap outside, and darkens the page like the web app's backdrop instead of lightening it.

extension Color {
    /// Pop-up colours that don't depend on the interface level (inside a page sheet the level is `.base`):
    /// #1c1c1e / #2c2c2e in dark mode like the web's --sheet-bg / --sheet-card, #f2f2f7 / white in light mode.
    static let popBg = Color(uiColor: UIColor { $0.userInterfaceStyle == .dark ? UIColor(red: 0.11, green: 0.11, blue: 0.118, alpha: 1) : .systemGroupedBackground })
    static let popCard = Color(uiColor: UIColor { $0.userInterfaceStyle == .dark ? UIColor(red: 0.173, green: 0.173, blue: 0.18, alpha: 1) : .white })
}

extension EnvironmentValues {
    /// Set inside a `PopUpHost`: closes the pop-up (views use it instead of `dismiss`, which would close the page)
    @Entry var popUpClose: PopUpClose? = nil
}

/// Closes a pop-up. Equal for the same pop-up host (a bare closure is never equal to the last one, so every view that
/// read it redrew each time the host did).
struct PopUpClose: Equatable {
    let id: UUID
    let run: () -> Void
    func callAsFunction() { run() }
    static func == (a: PopUpClose, b: PopUpClose) -> Bool { a.id == b.id }
}

extension View {
    /// Inside a `PopUpHost`, makes the pop-up as tall as `contentH` (its measured content) plus the title bar,
    /// up to `max`; in a real sheet it does nothing (the sheet's detents decide).
    func popUpHeight(_ contentH: CGFloat, max: CGFloat = 640) -> some View { modifier(PopUpHeight(contentH: contentH, max: max)) }
}

private struct PopUpHeight: ViewModifier {
    @Environment(\.popUpClose) private var popUpClose
    let contentH: CGFloat, max: CGFloat
    func body(content: Content) -> some View {
        if popUpClose != nil {
            content
                .frame(height: contentH > 0 ? min(contentH + 64 + 20, max) : 380)    // + title bar, + room for the home bar
                .animation(Motion.reduced ? nil : Motion.sheet, value: contentH)
        } else {
            content
        }
    }
}

/// Shows `content` as a pop-up floating at the bottom of the page while `item` is set.
struct PopUpHost<Item: Identifiable, Content: View>: View {
    init(item: Binding<Item?>, @ViewBuilder content: @escaping (Item) -> Content) { _item = item; self.content = content }
    @Binding var item: Item?
    var content: (Item) -> Content
    @State private var drag: CGFloat = 0
    @State private var closeID = UUID()
    @Environment(\.colorScheme) private var scheme

    private var anim: Animation { Motion.reduced ? .easeInOut(duration: 0.2) : Motion.sheet }
    private func close() { withAnimation(anim) { item = nil } }

    var body: some View {
        ZStack(alignment: .bottom) {
            Color.black.opacity(item == nil ? 0 : (scheme == .dark ? 0.5 : 0.2))
                .ignoresSafeArea()
                .allowsHitTesting(item != nil)
                .onTapGesture { close() }
                .accessibilityHidden(true)
            if let it = item {
                content(it)
                    .environment(\.popUpClose, PopUpClose(id: closeID) { close() })
                    .background(Color.popBg)
                    .clipShape(RoundedRectangle(cornerRadius: 36, style: .continuous))
                    .shadow(color: .black.opacity(0.18), radius: 20, y: 4)
                    .padding(.horizontal, 8).padding(.bottom, 8)     // floats just above the bottom edge, like iOS's own sheets
                    .offset(y: max(0, drag))
                    .gesture(
                        DragGesture(minimumDistance: 8)
                            .onChanged { drag = $0.translation.height > 0 ? $0.translation.height : $0.translation.height / 6 }
                            .onEnded { v in
                                if v.translation.height > 110 || v.predictedEndTranslation.height > 260 { close() }
                                withAnimation(anim) { drag = 0 }
                            }
                    )
                    .transition(Motion.reduced ? .opacity : .move(edge: .bottom))
                    .id(it.id)
            }
        }
        .ignoresSafeArea(.container, edges: .bottom)    // not the keyboard: the note pop-up rides up above it
        .animation(anim, value: item == nil)
    }
}

extension PopUpHost where Item == PopUpFlag {
    /// For a pop-up switched by a Bool
    init(isPresented: Binding<Bool>, @ViewBuilder content: @escaping () -> Content) {
        self.init(item: Binding(get: { isPresented.wrappedValue ? PopUpFlag() : nil }, set: { isPresented.wrappedValue = $0 != nil })) { _ in content() }
    }
}
struct PopUpFlag: Identifiable { var id: Int { 0 } }

/// The title bar of a pop-up drawn by a page: ✕ on the left, the title, ✓ on the right (like a sheet's toolbar).
struct PopUpBar: View {
    let title: String
    var cancel: () -> Void
    var confirmLabel: String = "Save"
    var confirm: (() -> Void)? = nil
    var body: some View {
        HStack {
            Button(action: cancel) {
                Image(systemName: "xmark").font(.system(size: 17, weight: .semibold)).frame(width: 30, height: 30)
            }
            .buttonStyle(.glass).buttonBorderShape(.circle)
            .accessibilityLabel("Cancel")
            Spacer()
            if let confirm {
                Button(action: confirm) {
                    Image(systemName: "checkmark").font(.system(size: 17, weight: .semibold)).frame(width: 30, height: 30)
                }
                .buttonStyle(.glassProminent).buttonBorderShape(.circle)
                .accessibilityLabel(confirmLabel)
            }
        }
        .overlay { Text(title).font(.headline).lineLimit(1).padding(.horizontal, 70) }
        .padding(.horizontal, 16).padding(.top, 14).padding(.bottom, 12)
    }
}
