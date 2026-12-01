import SwiftUI

/// Supply, inventory and demand on one screen, with "add an item" on top.
///
/// The three words mean what they mean on the site: inventory is what is
/// counted on our own shelf in Lusail, supply is who else can get it, demand is
/// what customers asked for and we could not match.
struct StockView: View {
    let store: Store
    @State private var adding = false
    @State private var section: Section = .inventory

    enum Section: String, CaseIterable, Identifiable {
        case inventory = "Mine"
        case supply = "Supply"
        case demand = "Demand"
        var id: String { rawValue }
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                header
                intakeLink
                employeesLink

                if let message = store.businessError, store.business == nil {
                    ErrorBanner(message: message)
                } else if let b = store.business {
                    tiles(b)

                    Picker("Section", selection: $section) {
                        ForEach(Section.allCases) { s in Text(s.rawValue).tag(s) }
                    }
                    .pickerStyle(.segmented)

                    switch section {
                    case .inventory: inventory(b)
                    case .supply: supply(b)
                    case .demand: demand(b)
                    }
                } else {
                    Card { ProgressView().frame(maxWidth: .infinity).padding(.vertical, 24) }
                }
            }
            .padding(16)
        }
        .background(Viz.plane)
        .sheet(isPresented: $adding) { AddItemView(store: store) }
    }

    private var header: some View {
        HStack(alignment: .firstTextBaseline) {
            Text("Stock")
                .font(.system(size: 32, weight: .bold))
                .foregroundStyle(Viz.inkPrimary)
            Spacer()
            Button {
                adding = true
            } label: {
                Label("Add item", systemImage: "plus.circle.fill")
                    .font(.system(size: 15, weight: .semibold))
            }
        }
    }

    /// Straight to the camera. A new product usually arrives in your hand,
    /// not at a keyboard: photograph it now, let Claude name it later.
    private var intakeLink: some View {
        NavigationLink(value: RootView.Destination.intake) {
            HStack(spacing: 10) {
                Image(systemName: "camera.viewfinder")
                    .font(.system(size: 20))
                    .foregroundStyle(Viz.series1)
                VStack(alignment: .leading, spacing: 2) {
                    Text("Photograph a new product")
                        .font(.system(size: 15, weight: .semibold))
                        .foregroundStyle(Viz.inkPrimary)
                    Text(intakeHint)
                        .font(.caption)
                        .foregroundStyle(Viz.inkSecondary)
                }
                Spacer()
                if (store.intake?.totals.ready ?? 0) > 0 {
                    Pill(text: "\(store.intake!.totals.ready) ready", color: Viz.good)
                }
                Image(systemName: "chevron.right").font(.caption).foregroundStyle(Viz.inkMuted)
            }
            .padding(14)
            .background(Viz.surface, in: RoundedRectangle(cornerRadius: 12))
        }
        .buttonStyle(.plain)
    }

    /// Who sent what. The admin's side of the staff app.
    private var employeesLink: some View {
        NavigationLink(value: RootView.Destination.employees) {
            HStack(spacing: 10) {
                Image(systemName: "person.2")
                    .font(.system(size: 20))
                    .foregroundStyle(Viz.series1)
                VStack(alignment: .leading, spacing: 2) {
                    Text("Employees")
                        .font(.system(size: 15, weight: .semibold))
                        .foregroundStyle(Viz.inkPrimary)
                    Text(employeesHint)
                        .font(.caption)
                        .foregroundStyle(Viz.inkSecondary)
                }
                Spacer()
                if (store.employees?.totals.open ?? 0) > 0 {
                    Pill(text: "\(store.employees!.totals.open) to go through", color: Viz.warning)
                }
                Image(systemName: "chevron.right").font(.caption).foregroundStyle(Viz.inkMuted)
            }
            .padding(14)
            .background(Viz.surface, in: RoundedRectangle(cornerRadius: 12))
        }
        .buttonStyle(.plain)
    }

    private var employeesHint: String {
        guard let t = store.employees?.totals else { return "Who photographed what, and when." }
        return "\(t.people) people, \(t.uploads) uploads, \(t.units) items."
    }

    private var intakeHint: String {
        guard let t = store.intake?.totals else { return "It goes to the inbox, not to the store." }
        if t.ready > 0 { return "\(t.ready) described and waiting for a count." }
        if t.waiting > 0 { return "\(t.waiting) waiting for Claude to describe." }
        return "It goes to the inbox, not to the store."
    }

    private func tiles(_ b: BusinessSummary) -> some View {
        LazyVGrid(columns: [GridItem(.flexible(), spacing: 12), GridItem(.flexible(), spacing: 12)], spacing: 12) {
            StatTile(label: "On my shelf", value: "\(b.inventory.units)", hint: "\(b.inventory.lines) products", icon: "shippingbox")
            StatTile(label: "Shelf value", value: Fmt.qar(b.inventory.value), hint: "at shop prices", icon: "banknote")
            StatTile(
                label: "No supplier",
                value: "\(b.supply.partsWithNoLiveOffer)",
                hint: "of \(b.supply.parts) products",
                accent: b.supply.partsWithNoLiveOffer > 0 ? Viz.warning : Viz.inkPrimary,
                icon: "exclamationmark.triangle"
            )
            StatTile(
                label: "Asked for, not stocked",
                value: "\(b.demand.openGaps)",
                hint: "sourcing gaps",
                accent: b.demand.openGaps > 0 ? Viz.series2 : Viz.inkPrimary,
                icon: "questionmark.circle"
            )
        }
    }

    // MARK: - Mine

    @ViewBuilder
    private func inventory(_ b: BusinessSummary) -> some View {
        if b.inventory.rows.isEmpty {
            Card {
                VStack(alignment: .leading, spacing: 8) {
                    Text("Nothing counted yet")
                        .font(.system(size: 17, weight: .semibold))
                        .foregroundStyle(Viz.inkPrimary)
                    Text("Add an item and it goes on your own shelf. Anything on your shelf is sold before Voltaat, DigiKey or Mouser — next day instead of two.")
                        .font(.system(size: 14))
                        .foregroundStyle(Viz.inkSecondary)
                    if b.inventory.flaggedButEmpty > 0 {
                        Text("\(b.inventory.flaggedButEmpty) product(s) are marked as yours but have no count.")
                            .font(.system(size: 13))
                            .foregroundStyle(Viz.warning)
                    }
                }
            }
        } else {
            Card {
                VStack(alignment: .leading, spacing: 0) {
                    ForEach(b.inventory.rows) { row in
                        VStack(alignment: .leading, spacing: 4) {
                            BiText(text: row.title, font: .system(size: 16, weight: .semibold), color: Viz.inkPrimary)
                            HStack(spacing: 8) {
                                Text("\(row.qty) on the shelf")
                                    .font(.system(size: 13, weight: .medium))
                                    .foregroundStyle(Viz.good)
                                if row.unitPrice > 0 {
                                    Text("· \(Fmt.qar(row.value))")
                                        .font(.system(size: 13))
                                        .foregroundStyle(Viz.inkSecondary)
                                }
                                Spacer()
                                if let sku = row.sku {
                                    Text(sku).font(.system(size: 11)).foregroundStyle(Viz.inkMuted)
                                }
                            }
                        }
                        .padding(.vertical, 10)
                        if row.id != b.inventory.rows.last?.id { Divider().overlay(Viz.hairline) }
                    }
                }
            }
        }
    }

    // MARK: - Supply

    private func supply(_ b: BusinessSummary) -> some View {
        Card {
            VStack(alignment: .leading, spacing: 0) {
                Text("Who can supply, in the order the site uses")
                    .font(.system(size: 13))
                    .foregroundStyle(Viz.inkSecondary)
                    .padding(.bottom, 10)

                ForEach(b.supply.suppliers) { s in
                    HStack(alignment: .firstTextBaseline, spacing: 10) {
                        VStack(alignment: .leading, spacing: 3) {
                            HStack(spacing: 6) {
                                Text(s.title)
                                    .font(.system(size: 16, weight: .semibold))
                                    .foregroundStyle(Viz.inkPrimary)
                                if s.isOwnStock {
                                    Pill(text: "mine, first", icon: "star.fill", color: Viz.good)
                                }
                                if !s.active {
                                    Pill(text: "off", icon: "pause.circle", color: Viz.inkMuted)
                                }
                            }
                            Text("\(s.liveOffers) live of \(s.offers) offers" + (s.soleSource > 0 ? " · only source for \(s.soleSource)" : ""))
                                .font(.system(size: 13))
                                .foregroundStyle(s.soleSource > 0 ? Viz.warning : Viz.inkSecondary)
                        }
                        Spacer()
                    }
                    .padding(.vertical, 9)
                    if s.id != b.supply.suppliers.last?.id { Divider().overlay(Viz.hairline) }
                }

                Divider().overlay(Viz.hairline).padding(.vertical, 8)
                Text("\(b.supply.liveOffers) live offers across \(b.supply.parts) products. \(b.supply.partsWithNoLiveOffer) have no live source at all.")
                    .font(.system(size: 13))
                    .foregroundStyle(Viz.inkSecondary)
            }
        }
    }

    // MARK: - Demand

    @ViewBuilder
    private func demand(_ b: BusinessSummary) -> some View {
        Card {
            VStack(alignment: .leading, spacing: 6) {
                Text("What customers asked for and we could not match")
                    .font(.system(size: 13))
                    .foregroundStyle(Viz.inkSecondary)
                Text("\(b.demand.cartUnits) unit(s) sitting in carts · \(b.demand.orders) part order(s)")
                    .font(.system(size: 13))
                    .foregroundStyle(Viz.inkMuted)
            }
        }

        if b.demand.gaps.isEmpty {
            Card { Text("No open gaps.").font(.system(size: 14)).foregroundStyle(Viz.inkSecondary) }
        } else {
            Card {
                VStack(alignment: .leading, spacing: 0) {
                    ForEach(b.demand.gaps) { g in
                        VStack(alignment: .leading, spacing: 4) {
                            BiText(text: g.title, font: .system(size: 16, weight: .semibold), color: Viz.inkPrimary)
                            if let spec = g.spec, !spec.isEmpty {
                                BiText(text: spec, font: .system(size: 13), color: Viz.inkSecondary)
                            }
                            HStack(spacing: 8) {
                                if g.quantity > 0 {
                                    Text("needs \(g.quantity)").font(.system(size: 12, weight: .medium)).foregroundStyle(Viz.series2)
                                }
                                if g.ageDays > 0 {
                                    Text("asked over \(g.ageDays) day(s)").font(.system(size: 12)).foregroundStyle(Viz.inkMuted)
                                }
                            }
                        }
                        .padding(.vertical, 10)
                        if g.id != b.demand.gaps.last?.id { Divider().overlay(Viz.hairline) }
                    }
                }
            }
        }
    }
}
