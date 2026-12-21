import SwiftUI

// How sheets close (2026-12-21, after "New exercise" from Swap left the swap sheet standing while the page under it moved on):
//  • One movement. When several sheets should go, only the lowest one is closed and iOS takes the ones on top along. A view
//    that hands something back (`saved`, `picked`, `done`…) doesn't close itself: whoever opened it does, by clearing the
//    state that shows it. Closing both slides them away one after the other.
//  • What comes next opens in `.sheet(…, onDismiss:)`, when the old sheet has really gone. Never after a guessed delay.
//  • A page keeps what it shows while it slides away, also when that was just deleted (`WhileThere`, `Kept`).
//  • A `.confirmationDialog` goes on the button that asks: iOS 26 draws it as a bubble pointing at the view it's on.
// `SheetRulesTests` looks for the patterns that break these.

/// Remembers the last value something had, to keep showing it after it's gone
final class Kept<T> {
    private var last: T?
    func callAsFunction(_ now: T?) -> T? {
        if let now { last = now }
        return last
    }
}

/// A sheet about one item: closes when the item is gone, still showing it as it was while it slides away.
struct WhileThere<Item, Content: View>: View {
    @Environment(\.dismiss) private var dismiss
    @State private var kept = Kept<Item>()
    private let item: Item?
    private let content: (Item) -> Content

    init(_ item: Item?, @ViewBuilder content: @escaping (Item) -> Content) { self.item = item; self.content = content }

    var body: some View {
        Group {
            if let shown = kept(item) { content(shown) } else { Color.clear }
        }
        .onChange(of: item == nil, initial: true) { _, gone in if gone { dismiss() } }
    }
}

extension View {
    /// The exercise screen over this page, and the workout's summary once it has closed when you finished there.
    func logSheet(_ route: Binding<LogRoute?>, summary: Binding<GroupKey?>) -> some View {
        modifier(LogSheet(route: route, summary: summary))
    }
}

private struct LogSheet: ViewModifier {
    @Environment(Store.self) private var store
    @Binding var route: LogRoute?
    @Binding var summary: GroupKey?
    @State private var finished: GroupKey?

    func body(content: Content) -> some View {
        content
            // Slides up from the bottom; swipe it down (or tap ⌄) and it goes back down
            .sheet(item: $route, onDismiss: { if let f = finished { finished = nil; summary = f } }) { r in
                LogView(day: r.day, startIndex: store.page(of: r)) { g in finished = g; route = nil }
                    .presentationDetents([.large])
                    .presentationDragIndicator(.visible)
                    .presentationCornerRadius(38)
            }
            .sheet(item: $summary) { r in SummaryView(day: r.k, g: r.g).presentationDragIndicator(.visible) }
    }
}

/// Why a form can't be saved, under the field it's about (at the end of the form it was behind the keyboard)
struct FormError: View {
    let text: String
    var body: some View {
        if !text.isEmpty { Text(text).font(.system(size: 15)).foregroundStyle(Color.red) }
    }
}
