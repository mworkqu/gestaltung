import SwiftUI

/// The catalogue, one category at a time, with a picture, and the one edit the
/// app can make.
///
/// Why a screen of its own rather than another table in the Store section: a
/// report table is a fixed stack of columns with no paging, so it can show the
/// first hundred products of whatever the database returned first and nothing
/// else. Here the owner picks the category, the choice is remembered on the
/// device, and a product can be corrected on the spot.
struct ProductsView: View {
    let store: Store

    @State private var list = ProductList()
    @State private var category: String? = CategoryMemory.load()
    @State private var loading = true
    @State private var error: String?
    @State private var editing: ProductItem?

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                picker

                if let error {
                    ErrorBanner(message: error)
                } else if loading {
                    Card { ProgressView().frame(maxWidth: .infinity).padding(.vertical, 24) }
                } else if list.items.isEmpty {
                    Card {
                        Text(category == nil ? "There are no products yet." : "Nothing in this category.")
                            .font(.callout)
                            .foregroundStyle(Viz.inkSecondary)
                            .frame(maxWidth: .infinity, alignment: .leading)
                    }
                } else {
                    Card {
                        VStack(spacing: 0) {
                            ForEach(Array(list.items.enumerated()), id: \.element.id) { index, item in
                                ProductRow(item: item) { editing = item }
                                if index < list.items.count - 1 {
                                    Divider().overlay(Viz.hairline.opacity(0.5))
                                }
                            }
                        }
                    }

                    if list.total > list.items.count {
                        Text("Showing \(list.items.count) of \(list.total). Pick a narrower category to see the rest.")
                            .font(.caption)
                            .foregroundStyle(Viz.inkMuted)
                    }
                }
            }
            .padding(16)
        }
        .background(Viz.plane)
        .navigationTitle("Products")
        .refreshable { await load() }
        .task { if loading { await load() } }
        .sheet(item: $editing) { item in
            EditProductView(store: store, item: item) { saved in
                // Put the saved product back in the list in place, so the row
                // shows the stored value without refetching the category.
                if let i = list.items.firstIndex(where: { $0.id == saved.id }) { list.items[i] = saved }
            }
        }
    }

    /// The category picker: a menu, because there can be more categories than
    /// a segmented control can show, and the current one is the label.
    private var picker: some View {
        Menu {
            Button {
                choose(nil)
            } label: {
                Label("All categories (\(list.categories.reduce(0) { $0 + $1.count }))", systemImage: category == nil ? "checkmark" : "")
            }
            ForEach(list.categories) { c in
                Button {
                    choose(c.key)
                } label: {
                    Label("\(c.label) (\(c.count))", systemImage: category == c.key ? "checkmark" : "")
                }
            }
        } label: {
            HStack(spacing: 6) {
                Image(systemName: "line.3.horizontal.decrease.circle")
                Text(currentLabel).font(.headline)
                Image(systemName: "chevron.down").font(.caption2)
                Spacer()
            }
            .foregroundStyle(Viz.inkPrimary)
            .padding(.horizontal, 12)
            .padding(.vertical, 10)
            .background(Viz.surface, in: RoundedRectangle(cornerRadius: 10))
            .overlay(RoundedRectangle(cornerRadius: 10).stroke(Viz.grid))
        }
    }

    private var currentLabel: String {
        guard let category else { return "All categories" }
        return list.categories.first(where: { $0.key == category })?.label ?? category
    }

    private func choose(_ key: String?) {
        guard key != category else { return }
        category = key
        CategoryMemory.save(key)
        Task { await load() }
    }

    private func load() async {
        loading = true
        switch await store.products(category: category) {
        case .loaded(let fetched):
            // A remembered category that no longer exists would leave the
            // screen empty with no way to tell why, so fall back to everything.
            if let category, !fetched.categories.contains(where: { $0.key == category }) {
                self.category = nil
                CategoryMemory.save(nil)
                loading = true
                if case .loaded(let all) = await store.products(category: nil) { list = all }
            } else {
                list = fetched
            }
            error = nil
        case .failed(let message):
            error = message
        }
        loading = false
    }
}

/// One product: picture, name, what it costs, what is on the shelf.
private struct ProductRow: View {
    let item: ProductItem
    let edit: () -> Void

    var body: some View {
        HStack(alignment: .center, spacing: 12) {
            thumbnail

            VStack(alignment: .leading, spacing: 2) {
                // Plain Text rather than BiText: BiText takes the full width
                // to set Arabic right, which would squeeze the price out of
                // this row. An Arabic name still renders correctly here.
                Text(item.name)
                    .font(.callout.weight(.medium))
                    .foregroundStyle(Viz.inkPrimary)
                    .multilineTextAlignment(.leading)
                    .lineLimit(2)
                HStack(spacing: 6) {
                    Text(item.category).font(.caption2).foregroundStyle(Viz.inkMuted)
                    if !item.published {
                        Text("draft")
                            .font(.caption2.weight(.semibold))
                            .foregroundStyle(Viz.warning)
                    }
                }
            }

            Spacer(minLength: 8)

            VStack(alignment: .trailing, spacing: 2) {
                Text(item.price.map { "\(Fmt.money($0)) QAR" } ?? "no price")
                    .font(.caption.monospacedDigit())
                    .foregroundStyle(item.price == nil ? Viz.inkMuted : Viz.inkPrimary)
                if let stock = item.stock {
                    Text("\(stock) on shelf")
                        .font(.caption2.monospacedDigit())
                        .foregroundStyle(stock == 0 ? Viz.warning : Viz.inkMuted)
                }
            }
        }
        .padding(.vertical, 8)
        .contentShape(Rectangle())
        // Both a swipe and a long press, because a swipe is invisible until
        // someone tries it.
        .swipeActions(edge: .trailing, allowsFullSwipe: true) {
            Button { edit() } label: { Label("Edit", systemImage: "pencil") }.tint(Viz.series1)
        }
        .contextMenu {
            Button { edit() } label: { Label("Edit name or price", systemImage: "pencil") }
        }
    }

    @ViewBuilder
    private var thumbnail: some View {
        let side: CGFloat = 48
        if let url = item.photoURL {
            AsyncImage(url: url) { phase in
                switch phase {
                case .success(let image):
                    image.resizable().aspectRatio(contentMode: .fill)
                case .failure:
                    placeholder
                default:
                    ZStack { placeholder; ProgressView().scaleEffect(0.6) }
                }
            }
            .frame(width: side, height: side)
            .clipShape(RoundedRectangle(cornerRadius: 8))
            .overlay(RoundedRectangle(cornerRadius: 8).stroke(Viz.hairline))
        } else {
            placeholder
                .frame(width: side, height: side)
                .clipShape(RoundedRectangle(cornerRadius: 8))
        }
    }

    private var placeholder: some View {
        ZStack {
            Viz.plane
            Image(systemName: "shippingbox")
                .font(.system(size: 18))
                .foregroundStyle(Viz.inkMuted)
        }
    }
}

/// Correct a name or a price. Nothing else is editable from the app on purpose:
/// publishing, categories and stock status decide how the shop behaves and
/// belong on the website, where there is room to explain them.
private struct EditProductView: View {
    let store: Store
    let item: ProductItem
    let saved: (ProductItem) -> Void

    @Environment(\.dismiss) private var dismiss
    @State private var name: String
    @State private var price: String
    @State private var saving = false
    @State private var error: String?

    init(store: Store, item: ProductItem, saved: @escaping (ProductItem) -> Void) {
        self.store = store
        self.item = item
        self.saved = saved
        _name = State(initialValue: item.name)
        _price = State(initialValue: item.price.map { Fmt.plain($0) } ?? "")
    }

    var body: some View {
        NavigationStack {
            Form {
                Section("Name") {
                    TextField("Name", text: $name, axis: .vertical)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                }
                Section("Price") {
                    HStack {
                        TextField("Price", text: $price)
                            .keyboardType(.decimalPad)
                        Text("QAR").foregroundStyle(Viz.inkMuted)
                    }
                    if item.price == nil {
                        Text("This product has no price recorded.")
                            .font(.caption)
                            .foregroundStyle(Viz.inkMuted)
                    }
                }
                if let sku = item.sku {
                    Section("SKU") { Text(sku).font(.callout.monospaced()).foregroundStyle(Viz.inkSecondary) }
                }
                if let error {
                    Section { Text(error).font(.caption).foregroundStyle(Viz.critical) }
                }
            }
            .navigationTitle("Edit product")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button(saving ? "Saving…" : "Save") { Task { await save() } }
                        .disabled(saving || !changed || !valid)
                }
            }
        }
    }

    private var trimmedName: String { name.trimmingCharacters(in: .whitespacesAndNewlines) }

    /// The price box read as a number: nil when it is empty or not a number.
    private var typedPrice: Double? {
        let text = price.trimmingCharacters(in: .whitespacesAndNewlines).replacingOccurrences(of: ",", with: ".")
        guard !text.isEmpty else { return nil }
        return Double(text)
    }

    private var valid: Bool {
        if trimmedName.isEmpty || trimmedName.count > 200 { return false }
        let text = price.trimmingCharacters(in: .whitespacesAndNewlines)
        if text.isEmpty { return true }
        guard let value = typedPrice else { return false }
        return value >= 0 && value <= 1_000_000
    }

    private var changed: Bool {
        if trimmedName != item.name { return true }
        if let typedPrice { return typedPrice != item.price }
        // An emptied price box is not a request to delete the price: there is
        // no way to unset one from here, so it counts as no change.
        return false
    }

    private func save() async {
        saving = true
        error = nil
        let newName = trimmedName == item.name ? nil : trimmedName
        let newPrice = typedPrice == item.price ? nil : typedPrice
        switch await store.editProduct(id: item.id, name: newName, unitPrice: newPrice) {
        case .saved(let item):
            saved(item)
            saving = false
            dismiss()
        case .failed(let message):
            error = message
            saving = false
        }
    }
}
