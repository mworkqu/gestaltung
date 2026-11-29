import SwiftUI

/// Put units on our own shelf.
///
/// The catalogue is searched first, because adding a second copy of a part we
/// already sell is the easy mistake. If nothing matches, the item is created in
/// the catalogue — unpublished, so it does not appear in the shop until it is
/// finished on the website — and then counted.
struct AddItemView: View {
    let store: Store
    @Environment(\.dismiss) private var dismiss

    @State private var query = ""
    @State private var hits: [PartHit] = []
    @State private var searching = false
    @State private var searched = false

    @State private var picked: PartHit?
    @State private var creatingNew = false
    @State private var newName = ""
    @State private var newPrice = ""

    @State private var qty = "1"
    @State private var saving = false
    @State private var result: String?
    @State private var failed = false

    private var canSave: Bool {
        guard Int(qty.trimmingCharacters(in: .whitespaces)) != nil else { return false }
        if picked != nil { return true }
        if creatingNew { return newName.trimmingCharacters(in: .whitespaces).count >= 2 }
        return false
    }

    var body: some View {
        NavigationStack {
            Form {
                if let result {
                    Section {
                        Text(result)
                            .font(.system(size: 14))
                            .foregroundStyle(failed ? Viz.critical : Viz.good)
                    }
                }

                searchSection

                if picked != nil || creatingNew {
                    countSection
                }
            }
            .navigationTitle("Add an item")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Close") { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button(saving ? "Saving…" : "Save") { Task { await save() } }
                        .disabled(!canSave || saving)
                }
            }
        }
    }

    // MARK: - Search

    private var searchSection: some View {
        Section {
            HStack {
                Image(systemName: "magnifyingglass").foregroundStyle(Viz.inkMuted)
                TextField("Search the catalogue", text: $query)
                    .autocorrectionDisabled()
                    .textInputAutocapitalization(.never)
                    .onSubmit { Task { await search() } }
                if searching { ProgressView().controlSize(.small) }
            }

            if let p = picked {
                pickedRow(p)
            } else {
                ForEach(hits) { hit in
                    Button {
                        picked = hit
                        creatingNew = false
                        qty = "1"
                    } label: {
                        VStack(alignment: .leading, spacing: 3) {
                            BiText(text: hit.title, font: .system(size: 15, weight: .medium), color: Viz.inkPrimary)
                            HStack(spacing: 6) {
                                if hit.onShelf > 0 {
                                    Text("\(hit.onShelf) already on the shelf")
                                        .font(.caption2).foregroundStyle(Viz.good)
                                } else {
                                    Text("not on the shelf").font(.caption2).foregroundStyle(Viz.inkMuted)
                                }
                                if let sku = hit.sku {
                                    Text("· \(sku)").font(.caption2).foregroundStyle(Viz.inkMuted)
                                }
                            }
                        }
                    }
                }

                if searched && hits.isEmpty && !query.trimmingCharacters(in: .whitespaces).isEmpty {
                    VStack(alignment: .leading, spacing: 6) {
                        Text("Nothing in the catalogue matches “\(query)”.")
                            .font(.system(size: 14)).foregroundStyle(Viz.inkSecondary)
                        Button {
                            newName = query
                            creatingNew = true
                            picked = nil
                            qty = "1"
                        } label: {
                            Label("Add “\(query)” as a new part", systemImage: "plus.circle")
                        }
                    }
                }
            }
        } header: {
            Text("Find it first")
        } footer: {
            Text("Anything on your own shelf is sold before Voltaat, DigiKey or Mouser — next day instead of two.")
        }
    }

    private func pickedRow(_ p: PartHit) -> some View {
        HStack {
            VStack(alignment: .leading, spacing: 3) {
                BiText(text: p.title, font: .system(size: 15, weight: .semibold), color: Viz.inkPrimary)
                Text(p.onShelf > 0 ? "\(p.onShelf) on the shelf now" : "nothing on the shelf yet")
                    .font(.caption2).foregroundStyle(Viz.inkSecondary)
            }
            Spacer()
            Button("Change") {
                picked = nil
                result = nil
            }
            .font(.caption)
        }
    }

    // MARK: - Count

    private var countSection: some View {
        Section {
            if creatingNew {
                TextField("Name", text: $newName)
                TextField("Price each (QAR, optional)", text: $newPrice)
                    .keyboardType(.decimalPad)
            }
            HStack {
                Text("Units on the shelf")
                Spacer()
                TextField("0", text: $qty)
                    .keyboardType(.numberPad)
                    .multilineTextAlignment(.trailing)
                    .frame(width: 90)
            }
        } header: {
            Text(creatingNew ? "New part" : "Count")
        } footer: {
            Text(creatingNew
                 ? "It is created unpublished, so customers will not see it until you finish it on the website."
                 : "This replaces the count — it is what is on the shelf now, not what you are adding.")
        }
    }

    // MARK: - Actions

    private func search() async {
        searching = true
        defer { searching = false }
        hits = await store.searchParts(query)
        searched = true
    }

    private func save() async {
        guard let n = Int(qty.trimmingCharacters(in: .whitespaces)) else { return }
        saving = true
        defer { saving = false }

        let price = Double(newPrice.trimmingCharacters(in: .whitespaces))
        let outcome = await store.addStock(
            partId: picked?.id,
            newName: picked == nil ? newName.trimmingCharacters(in: .whitespaces) : nil,
            unitPrice: picked == nil ? price : nil,
            qty: n
        )

        switch outcome {
        case .done(let out):
            failed = out.shelf.error != nil
            result = out.plainResult
            if !failed {
                // Leave the sheet open just long enough to read what happened.
                try? await Task.sleep(nanoseconds: 1_400_000_000)
                dismiss()
            }
        case .failed(let message):
            failed = true
            result = message
        }
    }
}
