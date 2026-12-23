import SwiftUI

/// Exercises tab: search, Add exercise, then your exercises (while searching, matches from the database too).
struct ExercisesView: View {
    @Environment(Store.self) private var store
    @State private var query = ""
    @State private var openEx: Ident?
    @State private var browsing = false
    @State private var made: Ident?          // a new exercise, opens once the database sheet has gone

    var body: some View {
        let _ = Perf.body("ExercisesView")
        let q = query.trimmingCharacters(in: .whitespacesAndNewlines)
        let mine = store.data.exercises.filter { q.isEmpty || $0.name.localizedCaseInsensitiveContains(q) }
            .sorted { $0.name.localizedCompare($1.name) == .orderedAscending }
        let fromLib = q.isEmpty ? [] : Array(Library.all.filter { Library.norm($0.name).contains(Library.norm(q)) && store.mineFor($0) == nil }.prefix(5))
        ThemedStack {
            ThemedList {
                // right under the search field, so a long list doesn't mean scrolling to make a new one
                Section {
                    Button { browsing = true } label: { Label("Add exercise", systemImage: "plus") }
                        .buttonStyle(TintedButton())
                        .listRowBackground(Color.clear).listRowInsets(EdgeInsets())
                }
                if !mine.isEmpty || fromLib.isEmpty {
                    Section {
                        if mine.isEmpty {
                            Text(store.data.exercises.isEmpty ? "No exercises yet. Tap Add exercise to pick from the database." : "None of your exercises match.")
                                .foregroundStyle(Color.label2)
                        }
                        ForEach(mine) { e in
                            Button { openEx = Ident(id: e.id) } label: {
                                Row(title: e.name, sub: store.exDates(e.id).last.map { "Last logged \(lastLogged($0))" } ?? "Never logged") { EmptyView() }
                            }
                        }
                    }
                }
                if !fromLib.isEmpty {
                    Section("From the database") {
                        ForEach(fromLib) { x in LibRow(x: x, state: .add) { Motion.run { store.addFromLib(x) } } }
                    }
                }
            }
            .listSectionSpacing(14)
            .animation(Motion.soft, value: mine.map(\.id))
            .searchable(text: $query, placement: .navigationBarDrawer(displayMode: .always), prompt: "Search")
            .modifier(RestRoom())
            .navigationTitle("Exercises")
        }
        .sheet(item: $openEx) { e in ExerciseDetail(exId: e.id, mode: .detail).presentationDragIndicator(.visible) }
        .onReceive(NotificationCenter.default.publisher(for: PerfScript.note)) { n in if case .detail(let id) = (n.object as? PerfCmd)?.kind { openEx = id.map { Ident(id: $0) } } }
        .sheet(isPresented: $browsing, onDismiss: { if let m = made { made = nil; openEx = m } }) {
            LibraryView(mode: .list, query: query) { id in made = Ident(id: id); browsing = false }
        }
    }
}

extension ExercisesView {
    /// "today", "yesterday", else "Tue 10 Nov"
    func lastLogged(_ k: String) -> String {
        k == store.today ? "today" : k == Day0.add(store.today, -1) ? "yesterday" : Fmt.short(k)
    }
}

/// A database row: name and + (or "In your list" / "Added").
struct LibRow: View {
    enum State { case add, inList, added }
    let x: LibEntry
    let state: State
    var tap: () -> Void
    var body: some View {
        Button { if state == .add { tap() } } label: {
            HStack {
                Text(x.name).foregroundStyle(Color.primary)
                Spacer()
                switch state {
                case .add:
                    Image(systemName: "plus").font(.system(size: 14, weight: .bold)).foregroundStyle(Color.tint)
                        .frame(width: 28, height: 28).background(Color.tint.opacity(0.14), in: Circle())
                case .inList: Text("In your list").foregroundStyle(Color.label2)
                case .added: Text("Added").foregroundStyle(Color.label2)
                }
            }
            .frame(minHeight: 28)       // as tall with "In your list" as with the +, so a row doesn't shrink when you add it
            .contentShape(Rectangle())
        }
        .disabled(state != .add)
    }
}

/// The exercise database: search (a body part or equipment finds exercises too), Create your own.
/// mode .list adds to your exercises as you tap them; .day hands back the one you tap. Both hand back one you create.
struct LibraryView: View {
    enum Mode { case list, day(String, String) }   // day: the day and the group an exercise goes in
    @Environment(Store.self) private var store
    @Environment(\.dismiss) private var dismiss
    let mode: Mode
    @State var query: String
    var picked: (String) -> Void                    // closes this
    @State private var creating = false

    var body: some View {
        let list = Library.search(query)
        ThemedStack {
            ThemedList {
                Section {
                    Button { creating = true } label: { Label("Create your own exercise", systemImage: "plus.circle.fill") }
                        .foregroundStyle(Color.tint)
                }
                Section {
                    if list.isEmpty {
                        Text("Nothing matches\(query.trimmingCharacters(in: .whitespaces).isEmpty ? "" : " “\(query.trimmingCharacters(in: .whitespaces))”"). Create your own above.")
                            .foregroundStyle(Color.label2)
                    }
                    ForEach(list) { x in
                        LibRow(x: x, state: rowState(x)) {
                            let id = store.addFromLib(x)
                            if case .day = mode { picked(id) }
                        }
                    }
                } footer: {
                    if !list.isEmpty { Text("\(Fmt.plural(list.count, "exercise")). Tap one to add it to your exercises.") }
                }
            }
            .listSectionSpacing(12)
            .contentMargins(.top, 8, for: .scrollContent)
            .animation(Motion.soft, value: list.map(\.id))
            .searchable(text: $query, placement: .navigationBarDrawer(displayMode: .always), prompt: "Search exercises")
            .navigationTitle("Exercise database")
            .navigationSubtitle({ if case .day(let k, _) = mode { return "Adding to \(Fmt.long(k))" } else { return "" } }())
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(role: .cancel) { dismiss() } label: { Image(systemName: "xmark") }.accessibilityLabel("Close")
                }
            }
        }
        .pageColors()
        .sheet(isPresented: $creating) {
            ExerciseForm(exId: nil, name: query.trimmingCharacters(in: .whitespaces), saved: picked)
        }
    }

    private func rowState(_ x: LibEntry) -> LibRow.State {
        guard let mine = store.mineFor(x) else { return .add }
        if case .day(let k, let g) = mode { return store.dayOf(k).items.contains { $0.exId == mine.id && $0.w == g } ? .added : .add }
        return .inList
    }
}
