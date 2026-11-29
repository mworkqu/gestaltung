import SwiftUI

/// The front page of the company side: what needs doing, and what the business
/// looks like right now.
///
/// The list of things to act on is computed from the data, not stored — so
/// every entry carries the reason it appeared, the same way the idea verdict
/// does on the website side.
struct CompanyHomeView: View {
    @Bindable var store: Store
    @Bindable var company: CompanyStore
    var goTo: (CompanyTab) -> Void

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                if company.loading && !company.loaded {
                    LoadingStrip(text: "Opening the company books…")
                }
                CompanyLoadErrors(company: company)
                WriteBanner(company: company)

                headline
                todo
                sections
                whatIsMissing
            }
            .padding(16)
        }
        .background(Viz.plane)
    }

    // MARK: - Headline

    private var headline: some View {
        LazyVGrid(columns: [GridItem(.adaptive(minimum: 215), spacing: 10)], spacing: 10) {
            StatTile(label: "Catalogue",
                     value: "\(company.livePartsOnly.count)",
                     hint: "\(company.publishedParts.count) published",
                     accent: Viz.series1, icon: "shippingbox")
            StatTile(label: "Store orders",
                     value: Fmt.qar(company.orderRevenue(store.orders, includeTest: store.includeTestData)),
                     hint: "\(store.orders.filter { store.includeTestData || $0.is_test != true }.count) orders",
                     accent: Viz.series2, icon: "cart")
            StatTile(label: "Stock counted",
                     value: company.countedParts == 0 ? "none" : "\(company.totalUnitsOnHand) units",
                     hint: company.countedParts == 0
                         ? "own_stock is empty"
                         : "across \(company.countedParts) parts",
                     accent: company.countedParts == 0 ? Viz.warning : Viz.series3,
                     icon: "number")
            StatTile(label: "Wanted, not sold",
                     value: "\(company.unservedDemand.count)",
                     hint: "\(company.demandByTerm.filter { $0.count > 1 }.count) asked more than once",
                     accent: company.unservedDemand.isEmpty ? Viz.good : Viz.critical,
                     icon: "magnifyingglass")
        }
    }

    // MARK: - What to do

    private var todo: some View {
        Card("Worth acting on",
             subtitle: "worked out from the numbers — nothing here is a stored to-do list") {
            let reasons: [StockFlag.Reason] = [
                .belowFloor, .noOffer, .noCost, .noStockRecord,
            ]
            VStack(spacing: 0) {
                ForEach(reasons, id: \.rawValue) { reason in
                    let n = company.flagCount(reason)
                    Button {
                        goTo(destination(for: reason))
                    } label: {
                        HStack(spacing: 10) {
                            Image(systemName: icon(for: reason))
                                .foregroundStyle(n == 0 ? Viz.good : tint(for: reason))
                                .frame(width: 18)
                            VStack(alignment: .leading, spacing: 1) {
                                Text(reason.rawValue).font(.callout)
                                    .foregroundStyle(Viz.inkPrimary)
                                Text(explain(reason)).font(.caption2)
                                    .foregroundStyle(Viz.inkMuted)
                            }
                            Spacer()
                            Text(n == 0 ? "clear" : "\(n)")
                                .font(.callout.monospacedDigit())
                                .foregroundStyle(n == 0 ? Viz.good : tint(for: reason))
                            Image(systemName: "chevron.right")
                                .font(.caption2).foregroundStyle(Viz.inkMuted)
                        }
                        .contentShape(Rectangle())
                        .padding(.vertical, 7)
                    }
                    .buttonStyle(.plain)
                    Divider().overlay(Viz.hairline)
                }
            }
        }
    }

    private func destination(for reason: StockFlag.Reason) -> CompanyTab {
        switch reason {
        case .noOffer: return .suppliers
        case .unservedDemand: return .demand
        default: return .inventory
        }
    }

    private func icon(for reason: StockFlag.Reason) -> String {
        switch reason {
        case .belowFloor: return "arrow.down.right.circle"
        case .noOffer: return "link.badge.plus"
        case .noCost: return "questionmark.circle"
        case .noStockRecord: return "number.circle"
        case .unservedDemand: return "magnifyingglass.circle"
        }
    }

    private func tint(for reason: StockFlag.Reason) -> Color {
        switch reason {
        case .belowFloor: return Viz.critical
        case .noOffer: return Viz.critical
        case .noCost: return Viz.warning
        case .noStockRecord: return Viz.warning
        case .unservedDemand: return Viz.series2
        }
    }

    private func explain(_ reason: StockFlag.Reason) -> String {
        switch reason {
        case .belowFloor: return "the site flagged these as priced under the floor margin"
        case .noOffer: return "published for sale with no active supplier offer behind them"
        case .noCost: return "on sale with no landed cost, so the profit is unknown"
        case .noStockRecord: return "the catalogue says stocked, but no count was ever entered"
        case .unservedDemand: return "customers searched and found nothing"
        }
    }

    // MARK: - Sections

    private var sections: some View {
        LazyVGrid(columns: [GridItem(.adaptive(minimum: 250), spacing: 10)], spacing: 10) {
            SectionCard(title: "Money",
                        line: "orders, quotes, credit, pricing",
                        value: Fmt.qar(company.orderRevenue(store.orders, includeTest: store.includeTestData)),
                        icon: "banknote", tint: Viz.series1) { goTo(.money) }
            SectionCard(title: "Inventory",
                        line: "catalogue, shelf counts, deliveries",
                        value: "\(company.livePartsOnly.count) parts",
                        icon: "shippingbox", tint: Viz.series2) { goTo(.inventory) }
            SectionCard(title: "Suppliers",
                        line: "coverage, lead times, stale prices",
                        value: "\(company.suppliers.count)",
                        icon: "building.2", tint: Viz.series3) { goTo(.suppliers) }
            SectionCard(title: "Demand",
                        line: "what customers wanted and did not get",
                        value: "\(company.unservedDemand.count)",
                        icon: "magnifyingglass", tint: Viz.inkPrimary) { goTo(.demand) }
        }
    }

    // MARK: - Honesty about the gaps

    private var whatIsMissing: some View {
        Card("What this dashboard cannot tell you") {
            VStack(alignment: .leading, spacing: 7) {
                MissingLine(ok: !company.payments.isEmpty,
                            text: "Revenue banked — the payments table has \(company.payments.count) rows.")
                MissingLine(ok: company.countedParts > 0,
                            text: "Stock on hand — own_stock has \(company.countedParts) counted part\(company.countedParts == 1 ? "" : "s").")
                MissingLine(ok: !company.receipts.isEmpty,
                            text: "Purchase history — restock_receipts has \(company.receipts.count) row\(company.receipts.count == 1 ? "" : "s").")
                MissingLine(ok: false,
                            text: "Expenses, payroll, tax and a general ledger — the site has no tables for these at all.")
                Divider().overlay(Viz.hairline).padding(.vertical, 2)
                Text("""
                Accounting proper — double-entry, invoices, bills, a chart of accounts — would need \
                new tables in the website's database. This app reads what the site already records; \
                it does not invent figures to fill a gap.
                """)
                .font(.caption).foregroundStyle(Viz.inkMuted)
            }
        }
    }
}

private struct MissingLine: View {
    let ok: Bool
    let text: String
    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 7) {
            Image(systemName: ok ? "checkmark.circle.fill" : "circle.dashed")
                .foregroundStyle(ok ? Viz.good : Viz.inkMuted)
                .font(.caption)
            Text(text).font(.caption).foregroundStyle(Viz.inkSecondary)
        }
    }
}

private struct SectionCard: View {
    let title: String
    let line: String
    let value: String
    let icon: String
    let tint: Color
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            VStack(alignment: .leading, spacing: 7) {
                HStack(spacing: 7) {
                    Image(systemName: icon).foregroundStyle(tint)
                    Text(title).font(.headline).foregroundStyle(Viz.inkPrimary)
                    Spacer()
                    Image(systemName: "chevron.right").font(.caption2).foregroundStyle(Viz.inkMuted)
                }
                Text(value).font(.title3.monospacedDigit()).foregroundStyle(Viz.inkPrimary)
                Text(line).font(.caption).foregroundStyle(Viz.inkSecondary)
            }
            .padding(13)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(Viz.surface, in: RoundedRectangle(cornerRadius: 9))
            .overlay(RoundedRectangle(cornerRadius: 9).strokeBorder(Viz.hairline))
        }
        .buttonStyle(.plain)
    }
}
