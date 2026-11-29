import SwiftUI

/// Stock: what the catalogue holds, what is counted on the shelf, and the gap
/// between the two.
///
/// This is the one screen that can change the database. Both actions — setting
/// a count and recording a delivery — go through a confirmation sheet that
/// states the exact row and value before anything is sent, and every attempt
/// is written to a log file on this Mac.
struct InventoryView: View {
    @Bindable var store: Store
    @Bindable var company: CompanyStore

    @State private var search = ""
    @State private var filter: Filter = .all
    @State private var editing: PartRow?
    @State private var receiving: PartRow?
    @State private var addingItem = false
    @State private var signingIn = false

    enum Filter: String, CaseIterable, Identifiable {
        case all = "All"
        case counted = "Counted"
        case uncounted = "Stocked, not counted"
        case belowFloor = "Below floor"
        case noCost = "No cost"
        var id: String { rawValue }
    }

    var body: some View {
        VSplitView {
            top
            table
        }
        .background(Viz.plane)
        .sheet(item: $editing) { part in
            SetStockSheet(company: company, part: part,
                          current: company.stockByPart[part.id])
        }
        .sheet(item: $receiving) { part in
            ReceiveSheet(company: company, part: part)
        }
        .sheet(isPresented: $addingItem) { AddItemSheet(company: company) }
        .sheet(isPresented: $signingIn) { SiteSignInSheet(company: company) }
        .toolbar {
            ToolbarItem {
                Button {
                    if company.siteSignedIn { addingItem = true } else { signingIn = true }
                } label: {
                    Label("Add item", systemImage: "plus")
                }
                .disabled(!company.canSignInToSite)
                .help(company.siteSignedIn
                      ? "Search the catalogue and put units on the shelf"
                      : "Sign in to the site first — shelf changes run the site's own rules")
            }
        }
        .task { await company.refreshSiteSignIn() }
    }

    // MARK: - Summary

    private var top: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 12) {
                if company.loading && !company.loaded {
                    LoadingStrip(text: "Reading \(company.parts.count) parts…")
                }
                CompanyLoadErrors(company: company)
                WriteBanner(company: company)

                LazyVGrid(columns: [GridItem(.adaptive(minimum: 210), spacing: 10)], spacing: 10) {
                    StatTile(label: "Parts in the catalogue",
                             value: "\(company.livePartsOnly.count)",
                             hint: "\(company.publishedParts.count) published for sale",
                             accent: Viz.series1, icon: "shippingbox")
                    StatTile(label: "Counted on the shelf",
                             value: "\(company.countedParts)",
                             hint: company.countedParts == 0
                                 ? "own_stock is empty"
                                 : "\(company.totalUnitsOnHand) units in total",
                             accent: company.countedParts == 0 ? Viz.warning : Viz.series3,
                             icon: "number")
                    StatTile(label: "Stock value, at cost",
                             value: company.countedParts == 0 ? "—" : Fmt.qar(company.stockValueAtCostQAR),
                             hint: company.stockValueUnknownParts > 0
                                 ? "\(company.stockValueUnknownParts) counted parts have no cost"
                                 : "landed cost × quantity",
                             accent: Viz.inkPrimary, icon: "banknote")
                    StatTile(label: "Says stocked, never counted",
                             value: "\(company.stockedButUncounted.count)",
                             hint: "catalogue claims stock, own_stock has no row",
                             accent: company.stockedButUncounted.isEmpty ? Viz.good : Viz.warning,
                             icon: "exclamationmark.triangle")
                }

                if company.countedParts == 0 {
                    Card("Nothing is counted yet") {
                        VStack(alignment: .leading, spacing: 6) {
                            Text("""
                            `own_stock` has no rows, so this dashboard does not know how many of \
                            anything you hold. The catalogue marks \
                            \(company.partsFlaggedInOwnStock.count) part\
                            \(company.partsFlaggedInOwnStock.count == 1 ? "" : "s") as stocked, but that \
                            is a yes/no flag, not a quantity.
                            """)
                            .font(.caption).foregroundStyle(Viz.inkSecondary)
                            Text("Pick a part below and press Set count to start. That writes the first real stock number.")
                                .font(.caption).foregroundStyle(Viz.inkMuted)
                        }
                    }
                }

                if !company.receipts.isEmpty {
                    Card("Recent deliveries", subtitle: "restock_receipts") {
                        VStack(spacing: 0) {
                            ForEach(company.receipts.prefix(6)) { r in
                                HStack {
                                    Text(company.partByID[r.part_id ?? ""]?.label ?? (r.part_id ?? "—"))
                                        .font(.caption).lineLimit(1)
                                    Spacer()
                                    Text("\(r.quantity ?? 0)").font(.caption.monospacedDigit())
                                    Text(Fmt.relative(r.received)).font(.caption2)
                                        .foregroundStyle(Viz.inkMuted).frame(width: 64, alignment: .trailing)
                                }
                                .padding(.vertical, 4)
                                Divider().overlay(Viz.hairline)
                            }
                        }
                    }
                }
            }
            .padding(16)
        }
        .frame(minHeight: 230)
    }

    // MARK: - Parts table

    private var rows: [PartRow] {
        var out = company.livePartsOnly
        switch filter {
        case .all: break
        case .counted: out = out.filter { company.stockByPart[$0.id] != nil }
        case .uncounted: out = company.stockedButUncounted
        case .belowFloor: out = out.filter { $0.below_floor == true }
        case .noCost: out = out.filter { $0.landed_cost_qar == nil && $0.is_published == true }
        }
        let q = search.trimmingCharacters(in: .whitespaces).lowercased()
        if !q.isEmpty {
            out = out.filter {
                ($0.name ?? "").lowercased().contains(q)
                || ($0.sku ?? "").lowercased().contains(q)
                || ($0.category ?? "").lowercased().contains(q)
                || ($0.name_ar ?? "").contains(q)
            }
        }
        return Array(out.prefix(600))
    }

    private var table: some View {
        VStack(spacing: 0) {
            HStack(spacing: 10) {
                Image(systemName: "magnifyingglass").foregroundStyle(Viz.inkMuted)
                TextField("Search name, SKU or category", text: $search)
                    .textFieldStyle(.plain)
                Picker("", selection: $filter) {
                    ForEach(Filter.allCases) { f in Text(f.rawValue).tag(f) }
                }
                .pickerStyle(.segmented)
                .frame(width: 420)
                Text("\(rows.count)")
                    .font(.caption.monospacedDigit()).foregroundStyle(Viz.inkMuted)
            }
            .padding(10)
            .background(Viz.surface)
            Divider().overlay(Viz.hairline)

            List(rows) { part in
                PartLine(part: part,
                         qty: company.stockByPart[part.id],
                         offers: company.offersByPart[part.id] ?? [],
                         canWrite: company.canWrite,
                         onSetCount: { editing = part },
                         onReceive: { receiving = part })
            }
            .listStyle(.inset)
        }
        .frame(minHeight: 260)
    }
}

// MARK: - One row

private struct PartLine: View {
    let part: PartRow
    let qty: Int?
    let offers: [SupplierOfferRow]
    let canWrite: Bool
    let onSetCount: () -> Void
    let onReceive: () -> Void

    var body: some View {
        HStack(alignment: .center, spacing: 10) {
            VStack(alignment: .leading, spacing: 2) {
                Text(part.label).font(.callout).lineLimit(1)
                HStack(spacing: 6) {
                    if let sku = part.sku {
                        Text(sku).font(.caption2.monospaced()).foregroundStyle(Viz.inkMuted)
                    }
                    if let c = part.category { Pill(text: c) }
                    if part.below_floor == true {
                        Pill(text: "below floor", icon: "arrow.down.right", color: Viz.critical)
                    }
                    if offers.first(where: { $0.active == true }) == nil && part.is_published == true {
                        Pill(text: "no active offer", icon: "link.badge.plus", color: Viz.warning)
                    }
                }
            }
            Spacer(minLength: 8)

            VStack(alignment: .trailing, spacing: 1) {
                Text(Fmt.qar(part.unit_price)).font(.caption.monospacedDigit())
                if let m = part.marginPct {
                    Text(String(format: "%.0f%% margin", m))
                        .font(.caption2).foregroundStyle(m < 0 ? Viz.critical : Viz.inkMuted)
                } else {
                    Text("margin unknown").font(.caption2).foregroundStyle(Viz.inkMuted)
                }
            }
            .frame(width: 110, alignment: .trailing)

            VStack(alignment: .trailing, spacing: 1) {
                if let qty {
                    Text("\(qty)").font(.callout.monospacedDigit())
                    Text("on shelf").font(.caption2).foregroundStyle(Viz.inkMuted)
                } else {
                    Text("—").font(.callout).foregroundStyle(Viz.inkMuted)
                    Text("not counted").font(.caption2).foregroundStyle(Viz.inkMuted)
                }
            }
            .frame(width: 76, alignment: .trailing)

            if canWrite {
                Button("Set count", action: onSetCount).controlSize(.small)
                Button("Received…", action: onReceive).controlSize(.small)
            }
        }
        .padding(.vertical, 3)
    }
}

// MARK: - Write sheets

/// Setting a count replaces the number on record. The sheet shows what is
/// there now and what it will become, and names the table, before the button
/// does anything.
private struct SetStockSheet: View {
    @Bindable var company: CompanyStore
    let part: PartRow
    let current: Int?

    @Environment(\.dismiss) private var dismiss
    @State private var text = ""

    private var parsed: Int? {
        let t = text.trimmingCharacters(in: .whitespaces)
        guard let n = Int(t), n >= 0 else { return nil }
        return n
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            Text("Set the counted stock").font(.title3.weight(.semibold))
            Text(part.label).font(.callout).foregroundStyle(Viz.inkSecondary)
            if let sku = part.sku {
                Text(sku).font(.caption.monospaced()).foregroundStyle(Viz.inkMuted)
            }

            Divider().overlay(Viz.hairline)

            HStack(spacing: 18) {
                VStack(alignment: .leading, spacing: 2) {
                    Text("On record now").font(.caption).foregroundStyle(Viz.inkSecondary)
                    Text(current.map(String.init) ?? "nothing counted")
                        .font(.title3.monospacedDigit())
                }
                Image(systemName: "arrow.right").foregroundStyle(Viz.inkMuted)
                VStack(alignment: .leading, spacing: 2) {
                    Text("Will become").font(.caption).foregroundStyle(Viz.inkSecondary)
                    TextField("0", text: $text)
                        .textFieldStyle(.roundedBorder)
                        .font(.title3.monospacedDigit())
                        .frame(width: 110)
                }
            }

            Text("""
            This writes one row in own_stock for this part. It sets an absolute count, \
            not a change — enter what is actually on the shelf.
            """)
            .font(.caption).foregroundStyle(Viz.inkMuted)

            if let e = company.writeError {
                Text(e).font(.caption).foregroundStyle(Viz.critical).textSelection(.enabled)
            }

            HStack {
                Button("Cancel") { dismiss() }.keyboardShortcut(.cancelAction)
                Spacer()
                if company.writing { ProgressView().controlSize(.small) }
                Button(parsed.map { "Set to \($0)" } ?? "Set count") {
                    guard let n = parsed else { return }
                    Task {
                        await company.setStock(part: part, qty: n)
                        if company.writeError == nil { dismiss() }
                    }
                }
                .keyboardShortcut(.defaultAction)
                .disabled(parsed == nil || company.writing)
            }
        }
        .padding(20)
        .frame(width: 440)
        .onAppear { text = current.map(String.init) ?? "" }
    }
}

/// Recording a delivery writes a receipt only. Stock is a separate, second
/// decision, offered here but never performed silently.
private struct ReceiveSheet: View {
    @Bindable var company: CompanyStore
    let part: PartRow

    @Environment(\.dismiss) private var dismiss
    @State private var text = ""
    @State private var supplierID: String = ""
    @State private var alsoAddToStock = true

    private var parsed: Int? {
        let t = text.trimmingCharacters(in: .whitespaces)
        guard let n = Int(t), n > 0 else { return nil }
        return n
    }

    private var supplier: SupplierRow? {
        company.suppliers.first { $0.id == supplierID }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            Text("Record a delivery").font(.title3.weight(.semibold))
            Text(part.label).font(.callout).foregroundStyle(Viz.inkSecondary)

            Divider().overlay(Viz.hairline)

            HStack(spacing: 12) {
                VStack(alignment: .leading, spacing: 3) {
                    Text("Quantity received").font(.caption).foregroundStyle(Viz.inkSecondary)
                    TextField("0", text: $text)
                        .textFieldStyle(.roundedBorder).frame(width: 100)
                }
                VStack(alignment: .leading, spacing: 3) {
                    Text("Supplier").font(.caption).foregroundStyle(Viz.inkSecondary)
                    Picker("", selection: $supplierID) {
                        Text("Not recorded").tag("")
                        ForEach(company.suppliers) { s in Text(s.label).tag(s.id) }
                    }
                    .labelsHidden()
                    .frame(width: 220)
                }
            }

            Toggle(isOn: $alsoAddToStock) {
                VStack(alignment: .leading, spacing: 1) {
                    Text("Also add it to the shelf count")
                    Text(currentCountText).font(.caption2).foregroundStyle(Viz.inkMuted)
                }
            }

            Text("""
            The receipt goes into restock_receipts. The shelf count is a separate row in \
            own_stock — tick the box only if these units are now physically on the shelf.
            """)
            .font(.caption).foregroundStyle(Viz.inkMuted)

            if let e = company.writeError {
                Text(e).font(.caption).foregroundStyle(Viz.critical).textSelection(.enabled)
            }

            HStack {
                Button("Cancel") { dismiss() }.keyboardShortcut(.cancelAction)
                Spacer()
                if company.writing { ProgressView().controlSize(.small) }
                Button("Record") {
                    guard let n = parsed else { return }
                    Task {
                        await company.recordReceipt(part: part, supplier: supplier, quantity: n)
                        if company.writeError == nil && alsoAddToStock {
                            let now = company.stockByPart[part.id] ?? 0
                            await company.setStock(part: part, qty: now + n)
                        }
                        if company.writeError == nil { dismiss() }
                    }
                }
                .keyboardShortcut(.defaultAction)
                .disabled(parsed == nil || company.writing)
            }
        }
        .padding(20)
        .frame(width: 470)
    }

    private var currentCountText: String {
        let now = company.stockByPart[part.id]
        guard let n = parsed else {
            return now.map { "on the shelf now: \($0)" } ?? "nothing counted yet"
        }
        let base = now ?? 0
        return "\(base) → \(base + n)"
    }
}

// MARK: - Write feedback

struct WriteBanner: View {
    let company: CompanyStore

    var body: some View {
        if let note = company.writeNote {
            HStack(spacing: 7) {
                Image(systemName: "checkmark.circle.fill").foregroundStyle(Viz.good)
                Text(note).font(.caption).foregroundStyle(Viz.inkPrimary)
                Spacer()
            }
            .padding(8)
            .background(Viz.good.opacity(0.10), in: RoundedRectangle(cornerRadius: 7))
        }
        if let err = company.writeError {
            HStack(spacing: 7) {
                Image(systemName: "exclamationmark.triangle.fill").foregroundStyle(Viz.critical)
                Text(err).font(.caption).foregroundStyle(Viz.inkPrimary).textSelection(.enabled)
                Spacer()
            }
            .padding(8)
            .background(Viz.critical.opacity(0.10), in: RoundedRectangle(cornerRadius: 7))
        }
    }
}
