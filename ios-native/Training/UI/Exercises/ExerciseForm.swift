import SwiftUI

/// New / Edit Exercise: name, instructions, note, video, Delete.
struct ExerciseForm: View {
    @Environment(Store.self) private var store
    @Environment(\.dismiss) private var dismiss
    let exId: String?
    var name = ""                              // what a new one starts with
    var saved: ((String) -> Void)? = nil       // a new exercise; closes this
    var deleted: (() -> Void)? = nil           // closes this
    @State private var kept = Kept<Exercise>()
    @State private var f = Store.ExerciseFields()
    @State private var loaded = false
    @State private var error = ""
    @State private var confirmDelete = false
    @FocusState private var nameFocused: Bool

    var body: some View {
        let ex = kept(exId.flatMap(store.exById))
        let fromDb = ex?.lib.flatMap { Library.byId($0) } != nil
        ThemedStack {
            ThemedList {
                Section {
                    TextField("Name", text: $f.name)
                        .font(.system(size: 20, weight: .semibold))
                        .focused($nameFocused)
                        .onChange(of: f.name) { error = "" }
                } footer: { if error != Store.badVideo { FormError(text: error) } }
                Section { TextField("Setup, cues, things to remember…", text: $f.instructions, axis: .vertical).lineLimit(3...8) }
                    header: { optional("Instructions", "optional") }
                Section {
                    TextField("E.g. seat on 4", text: $f.note, axis: .vertical).lineLimit(2...4)
                        .onChange(of: f.note) { if f.note.count > Clean.noteMax { f.note = String(f.note.prefix(Clean.noteMax)) } }
                } header: { optional("Note", "shows when you log it") }
                Section {
                    TextField("YouTube link", text: $f.video).keyboardType(.URL).textInputAutocapitalization(.never).autocorrectionDisabled()
                        .onChange(of: f.video) { error = "" }
                } header: { optional("Video", "optional") } footer: { if error == Store.badVideo { FormError(text: error) } }
                Section("Exercise database") {
                    Text(fromDb ? "From the exercise database. Your notes, video and changes stay private to you."
                                : "Sign in to share exercises with the database. This one stays private.")
                        .font(.system(size: 15)).foregroundStyle(Color.label2)
                }
                if ex != nil {
                    Section {
                        Button("Delete Exercise", role: .destructive) { Haptics.warn(); confirmDelete = true }
                            .confirmationDialog(deleteTitle(ex), isPresented: $confirmDelete, titleVisibility: .visible) {
                                Button("Delete Exercise", role: .destructive) {
                                    if let id = exId { Haptics.impact(); Motion.run { store.deleteExercise(id) } }
                                    if let deleted { deleted() } else { dismiss() }
                                }
                            }
                    }
                }
            }
            .navigationTitle(ex == nil ? "New Exercise" : "Edit Exercise")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(role: .cancel) { dismiss() } label: { Image(systemName: "xmark") }.accessibilityLabel("Cancel")
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button(role: .confirm) { save() } label: { Image(systemName: "checkmark").foregroundStyle(Color.onTint) }.accessibilityLabel("Save")
                }
            }
        }
        .interactiveDismissDisabled()
        .onAppear {
            guard !loaded else { return }
            loaded = true
            if let ex {
                f = .init(name: ex.name, instructions: ex.instructions, note: ex.note ?? "", video: ex.video)
            } else {
                f = .init(name: name)
                if name.isEmpty { nameFocused = true }
            }
        }
    }

    private func deleteTitle(_ ex: Exercise?) -> String {
        guard let ex else { return "" }
        let n = store.exSets(ex.id).count
        return "Delete \(ex.name)\(n > 0 ? " and \(Fmt.plural(n, "logged set"))" : "")?"
    }
    private func optional(_ title: String, _ hint: String) -> some View {
        Text("\(title)\(Text(" · \(hint)").foregroundStyle(Color.label3))")
    }
    private func save() {
        let r = store.saveExercise(id: exId, f)
        if let e = r.error { Haptics.error(); Motion.run { error = e }; nameFocused = e != Store.badVideo; return }
        Haptics.success()
        if let saved, let id = r.id { saved(id) } else { dismiss() }
    }
}
