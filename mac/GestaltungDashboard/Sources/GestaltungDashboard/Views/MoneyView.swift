import SwiftUI

/// Money, as the database actually records it.
///
/// The hard part of this screen is honesty. The site has a `payments` table and
/// it is empty — no payment has ever been written to it. A finance screen that
/// quietly showed "0 QAR earned" would be reporting a measurement where there
/// is none, so every figure here says which table it came from, and an empty
/// table is labelled empty rather than zero.
struct MoneyView: View {
    @Bindable var store: Store
    @Bindable var company: CompanyStore

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                if company.loading && !company.loaded {
                    LoadingStrip(text: "Reading the catalogue, supply and ledger…")
                }
                CompanyLoadErrors(company: company)

                headline
                ordersCard
                quotesCard
                creditsCard
                pricingCard
                paymentsCard
            }
            .padding(16)
        }
        .background(Viz.plane)
    }

    // MARK: - Figures

    private var orderRevenue: Double {
        company.orderRevenue(store.orders, includeTest: store.includeTestData)
    }

    private var quoted: Double {
        company.quotedTotal(store.inquiries, includeTest: store.includeTestData)
    }

    private var paidOrders: [PartOrderRow] {
        store.orders.filter { store.includeTestData || $0.is_test != true }
    }

    private var headline: some View {
        LazyVGrid(columns: [GridItem(.adaptive(minimum: 220), spacing: 10)], spacing: 10) {
            StatTile(label: "Store orders",
                     value: Fmt.qar(orderRevenue),
                     hint: "\(paidOrders.count) orders in part_orders",
                     accent: Viz.series1, icon: "cart")
            StatTile(label: "Quoted to customers",
                     value: Fmt.qar(quoted),
                     hint: "\(store.inquiries.filter { $0.final_quote_qar != nil }.count) priced inquiries",
                     accent: Viz.series2, icon: "doc.text")
            StatTile(label: "Credit outstanding",
                     value: Fmt.qar(company.creditsOutstanding),
                     hint: "granted \(Fmt.qar(company.creditsGranted)) · used \(Fmt.qar(company.creditsRedeemed))",
                     accent: Viz.series3, icon: "ticket")
            StatTile(label: "AI cost, 30 days",
                     value: Fmt.usd(store.totalAICostUSD),
                     hint: "the one cost the site meters itself",
                     accent: Viz.inkPrimary, icon: "cpu")
        }
    }

    // MARK: - Orders

    private var ordersByStatus: [(String, Int, Double)] {
        Dictionary(grouping: paidOrders, by: { $0.status ?? "—" })
            .map { status, rows in
                (status, rows.count, rows.compactMap(\.total_qar).reduce(0, +))
            }
            .sorted { $0.2 > $1.2 }
    }

    private var ordersCard: some View {
        Card("Orders", subtitle: "part_orders — what customers ordered through the store") {
            if paidOrders.isEmpty {
                EmptyHint(text: "No orders yet.")
            } else {
                VStack(spacing: 0) {
                    ForEach(ordersByStatus, id: \.0) { status, count, total in
                        HStack {
                            Pill(text: status, icon: icon(forOrderStatus: status),
                                 color: color(forOrderStatus: status))
                            Text("\(count) order\(count == 1 ? "" : "s")")
                                .font(.caption).foregroundStyle(Viz.inkSecondary)
                            Spacer()
                            Text(Fmt.qar(total)).font(.callout.monospacedDigit())
                        }
                        .padding(.vertical, 6)
                        Divider().overlay(Viz.hairline)
                    }
                    HStack {
                        Text("Total").font(.caption.weight(.semibold))
                        Spacer()
                        Text(Fmt.qar(orderRevenue)).font(.callout.monospacedDigit().weight(.semibold))
                    }
                    .padding(.top, 8)
                }
            }
        }
    }

    // MARK: - Quotes

    private var quotesCard: some View {
        Card("Quotes", subtitle: "inquiries — a quote is an offer, not money received") {
            let priced = store.inquiries
                .filter { store.includeTestData || $0.is_test != true }
                .filter { $0.final_quote_qar != nil }
                .sorted { ($0.at ?? .distantPast) > ($1.at ?? .distantPast) }

            if priced.isEmpty {
                EmptyHint(text: "No inquiry has been given a final quote yet.")
            } else {
                VStack(spacing: 0) {
                    ForEach(priced.prefix(12)) { q in
                        HStack(alignment: .firstTextBaseline) {
                            VStack(alignment: .leading, spacing: 2) {
                                Text(q.name ?? "—").font(.callout)
                                if let note = q.quote_note, !note.isEmpty {
                                    Text(note).font(.caption2).foregroundStyle(Viz.inkMuted).lineLimit(1)
                                }
                            }
                            Spacer()
                            if let s = q.status { Pill(text: s) }
                            Text(Fmt.qar(q.final_quote_qar)).font(.callout.monospacedDigit())
                                .frame(width: 110, alignment: .trailing)
                            Text(Fmt.relative(q.at)).font(.caption2)
                                .foregroundStyle(Viz.inkMuted).frame(width: 64, alignment: .trailing)
                        }
                        .padding(.vertical, 5)
                        Divider().overlay(Viz.hairline)
                    }
                }
            }
        }
    }

    // MARK: - Credits

    private var creditsCard: some View {
        Card("Credits", subtitle: "credits_ledger — issued credit is value the business still owes") {
            let byKind = Dictionary(grouping: company.credits, by: { $0.kind ?? "—" })
                .map { (kind: $0.key, total: $0.value.compactMap(\.delta).reduce(0, +), n: $0.value.count) }
                .sorted { abs($0.total) > abs($1.total) }

            if byKind.isEmpty {
                EmptyHint(text: "No credit has been granted or spent.")
            } else {
                VStack(spacing: 0) {
                    ForEach(byKind, id: \.kind) { row in
                        HStack {
                            Text(row.kind).font(.callout)
                            Text("\(row.n)").font(.caption2).foregroundStyle(Viz.inkMuted)
                            Spacer()
                            Text(Fmt.qar(row.total))
                                .font(.callout.monospacedDigit())
                                .foregroundStyle(row.total < 0 ? Viz.series2 : Viz.inkPrimary)
                        }
                        .padding(.vertical, 5)
                        Divider().overlay(Viz.hairline)
                    }
                }
            }
        }
    }

    // MARK: - Pricing health

    private var pricingCard: some View {
        Card("How the catalogue is priced",
             subtitle: "unit_price against landed_cost_qar, per part") {
            VStack(alignment: .leading, spacing: 10) {
                LazyVGrid(columns: [GridItem(.adaptive(minimum: 200), spacing: 10)], spacing: 10) {
                    StatTile(label: "Median margin",
                             value: company.medianMarginPct.map { String(format: "%.0f%%", $0) } ?? "unknown",
                             hint: "across \(company.partsWithKnownMargin) priced parts",
                             accent: Viz.series1)
                    StatTile(label: "Margin unknown",
                             value: "\(company.partsWithUnknownMargin)",
                             hint: "no landed cost recorded",
                             accent: company.partsWithUnknownMargin > 0 ? Viz.warning : Viz.inkMuted,
                             icon: "questionmark.circle")
                    StatTile(label: "Below the floor",
                             value: "\(company.partsBelowFloor.count)",
                             hint: "the site flagged these itself",
                             accent: company.partsBelowFloor.isEmpty ? Viz.good : Viz.critical,
                             icon: "arrow.down.right")
                }

                if !company.partsBelowFloor.isEmpty {
                    Divider().overlay(Viz.hairline)
                    Text("Selling below the floor")
                        .font(.caption.weight(.semibold)).foregroundStyle(Viz.inkSecondary)
                    ForEach(company.partsBelowFloor.prefix(8)) { p in
                        HStack {
                            Text(p.label).font(.caption).lineLimit(1)
                            Spacer()
                            Text(Fmt.qar(p.unit_price)).font(.caption.monospacedDigit())
                                .foregroundStyle(Viz.inkSecondary)
                            Text("cost \(Fmt.qar(p.landed_cost_qar))").font(.caption2)
                                .foregroundStyle(Viz.inkMuted)
                        }
                    }
                }
            }
        }
    }

    // MARK: - Payments

    private var paymentsCard: some View {
        Card("Payments", subtitle: "payments — the table the site writes when money is taken") {
            if company.payments.isEmpty {
                VStack(alignment: .leading, spacing: 8) {
                    HStack(spacing: 6) {
                        Image(systemName: "tray").foregroundStyle(Viz.inkMuted)
                        Text("This table is empty — not zero.")
                            .font(.callout).foregroundStyle(Viz.inkPrimary)
                    }
                    Text("""
                    No payment row has ever been written. The order and quote figures above are \
                    what customers were charged or offered, not what has been banked. Until the \
                    site records payments, this dashboard cannot tell you revenue, and will not \
                    pretend to.
                    """)
                    .font(.caption).foregroundStyle(Viz.inkSecondary)
                }
                .padding(.vertical, 4)
            } else {
                VStack(spacing: 0) {
                    ForEach(company.payments.prefix(12)) { p in
                        HStack {
                            Text(p.product ?? p.kind ?? "—").font(.callout)
                            if let s = p.status { Pill(text: s) }
                            Spacer()
                            Text(Fmt.qar(p.amount_qar)).font(.callout.monospacedDigit())
                            Text(Fmt.relative(p.at)).font(.caption2)
                                .foregroundStyle(Viz.inkMuted).frame(width: 64, alignment: .trailing)
                        }
                        .padding(.vertical, 5)
                        Divider().overlay(Viz.hairline)
                    }
                }
            }
        }
    }

    // MARK: - Status styling

    private func color(forOrderStatus s: String) -> Color {
        switch s.lowercased() {
        case "delivered", "completed", "fulfilled": return Viz.good
        case "cancelled", "canceled", "refunded", "failed": return Viz.critical
        case "pending", "new", "awaiting_payment": return Viz.warning
        default: return Viz.series1
        }
    }

    private func icon(forOrderStatus s: String) -> String {
        switch s.lowercased() {
        case "delivered", "completed", "fulfilled": return "checkmark.circle"
        case "cancelled", "canceled", "refunded", "failed": return "xmark.circle"
        case "pending", "new", "awaiting_payment": return "clock"
        default: return "shippingbox"
        }
    }
}

// MARK: - Shared small pieces

struct LoadingStrip: View {
    let text: String
    var body: some View {
        HStack(spacing: 8) {
            ProgressView().controlSize(.small)
            Text(text).font(.caption).foregroundStyle(Viz.inkSecondary)
        }
        .padding(.vertical, 4)
    }
}

struct CompanyLoadErrors: View {
    let company: CompanyStore

    var body: some View {
        if !company.loadErrors.isEmpty {
            Card("Some tables did not load") {
                VStack(alignment: .leading, spacing: 4) {
                    ForEach(company.loadErrors, id: \.self) { e in
                        Text(e).font(.caption.monospaced()).foregroundStyle(Viz.critical)
                            .textSelection(.enabled)
                    }
                    Text("Everything else on this screen is still accurate.")
                        .font(.caption2).foregroundStyle(Viz.inkMuted)
                }
            }
        }
    }
}
