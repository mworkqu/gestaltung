import SwiftUI

/// Who supplies the catalogue, how much of it they cover, and how fresh their
/// prices are.
///
/// An offer that has not been re-checked in a month is still being quoted to
/// customers at a price nobody has confirmed, so staleness is given the same
/// weight here as coverage.
struct SuppliersView: View {
    @Bindable var company: CompanyStore
    @State private var selected: SupplierStanding?

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                if company.loading && !company.loaded {
                    LoadingStrip(text: "Reading suppliers and offers…")
                }
                CompanyLoadErrors(company: company)

                LazyVGrid(columns: [GridItem(.adaptive(minimum: 210), spacing: 10)], spacing: 10) {
                    StatTile(label: "Suppliers",
                             value: "\(company.suppliers.count)",
                             hint: "\(company.suppliers.filter { $0.active == true }.count) active",
                             accent: Viz.series1, icon: "building.2")
                    StatTile(label: "Offers on file",
                             value: "\(company.offers.count)",
                             hint: "\(company.offers.filter { $0.active == true }.count) active",
                             accent: Viz.series2, icon: "tag")
                    StatTile(label: "Published, no active offer",
                             value: "\(company.partsWithoutActiveOffer.count)",
                             hint: "on sale with nothing behind it",
                             accent: company.partsWithoutActiveOffer.isEmpty ? Viz.good : Viz.critical,
                             icon: "exclamationmark.triangle")
                    StatTile(label: "Stale offers",
                             value: "\(company.standings.map(\.staleOffers).reduce(0, +))",
                             hint: "not re-checked in 30 days",
                             accent: Viz.warning, icon: "clock.badge.exclamationmark")
                }

                supplierTable

                if !company.partsWithoutActiveOffer.isEmpty {
                    Card("Published with no active offer",
                         subtitle: "these are on sale but nothing is currently supplying them") {
                        VStack(spacing: 0) {
                            ForEach(company.partsWithoutActiveOffer.prefix(20)) { p in
                                HStack {
                                    Text(p.label).font(.caption).lineLimit(1)
                                    if let sku = p.sku {
                                        Text(sku).font(.caption2.monospaced())
                                            .foregroundStyle(Viz.inkMuted)
                                    }
                                    Spacer()
                                    Text(Fmt.qar(p.unit_price)).font(.caption.monospacedDigit())
                                }
                                .padding(.vertical, 3)
                                Divider().overlay(Viz.hairline)
                            }
                            if company.partsWithoutActiveOffer.count > 20 {
                                Text("and \(company.partsWithoutActiveOffer.count - 20) more")
                                    .font(.caption2).foregroundStyle(Viz.inkMuted).padding(.top, 6)
                            }
                        }
                    }
                }
            }
            .padding(16)
        }
        .background(Viz.plane)
    }

    private var supplierTable: some View {
        Card("Suppliers", subtitle: "ranked by how much of the catalogue they cover") {
            if company.suppliers.isEmpty {
                EmptyHint(text: "No suppliers on file.")
            } else {
                VStack(spacing: 0) {
                    HStack {
                        Text("Supplier").font(.caption.weight(.semibold))
                        Spacer()
                        Text("Parts").font(.caption.weight(.semibold)).frame(width: 60, alignment: .trailing)
                        Text("Active").font(.caption.weight(.semibold)).frame(width: 60, alignment: .trailing)
                        Text("Stale").font(.caption.weight(.semibold)).frame(width: 60, alignment: .trailing)
                        Text("Lead").font(.caption.weight(.semibold)).frame(width: 70, alignment: .trailing)
                        Text("Min order").font(.caption.weight(.semibold)).frame(width: 90, alignment: .trailing)
                    }
                    .foregroundStyle(Viz.inkSecondary)
                    .padding(.bottom, 5)
                    Divider().overlay(Viz.baseline)

                    ForEach(company.standings) { s in
                        HStack {
                            VStack(alignment: .leading, spacing: 1) {
                                HStack(spacing: 5) {
                                    Text(s.supplier.label).font(.callout)
                                    if s.supplier.active != true {
                                        Pill(text: "inactive", color: Viz.inkMuted)
                                    }
                                }
                                if let cur = s.supplier.default_currency {
                                    Text(cur).font(.caption2).foregroundStyle(Viz.inkMuted)
                                }
                            }
                            Spacer()
                            Text("\(s.partsCovered)").font(.callout.monospacedDigit())
                                .frame(width: 60, alignment: .trailing)
                            Text("\(s.activeOffers)").font(.callout.monospacedDigit())
                                .frame(width: 60, alignment: .trailing)
                            Text("\(s.staleOffers)").font(.callout.monospacedDigit())
                                .foregroundStyle(s.staleOffers > 0 ? Viz.warning : Viz.inkMuted)
                                .frame(width: 60, alignment: .trailing)
                            Text(s.medianLeadDays.map { "\($0) d" } ?? "—")
                                .font(.callout.monospacedDigit())
                                .frame(width: 70, alignment: .trailing)
                            Text(Fmt.qar(s.supplier.min_order_value_qar))
                                .font(.caption.monospacedDigit())
                                .frame(width: 90, alignment: .trailing)
                        }
                        .padding(.vertical, 6)
                        Divider().overlay(Viz.hairline)
                    }
                }
            }
        }
    }
}
