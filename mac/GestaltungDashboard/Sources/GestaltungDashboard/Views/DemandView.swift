import SwiftUI

/// What customers asked for and did not get.
///
/// This is the most commercially useful screen in the app and the easiest to
/// overlook: `demand_signals` records searches and bill-of-material lines that
/// found nothing, and `sourcing_gaps` records functions a project needed with
/// no part to fill them. Both are requests to sell something, already counted.
struct DemandView: View {
    @Bindable var company: CompanyStore

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                if company.loading && !company.loaded {
                    LoadingStrip(text: "Reading demand signals…")
                }
                CompanyLoadErrors(company: company)

                LazyVGrid(columns: [GridItem(.adaptive(minimum: 210), spacing: 10)], spacing: 10) {
                    StatTile(label: "Unserved requests",
                             value: "\(company.unservedDemand.count)",
                             hint: "of \(company.demand.count) signals recorded",
                             accent: company.unservedDemand.isEmpty ? Viz.good : Viz.series2,
                             icon: "magnifyingglass")
                    StatTile(label: "Distinct things wanted",
                             value: "\(company.demandByTerm.count)",
                             hint: "after grouping repeats",
                             accent: Viz.series1, icon: "list.bullet")
                    StatTile(label: "Sourcing gaps",
                             value: "\(company.gaps.count)",
                             hint: "project functions with no part",
                             accent: company.gaps.isEmpty ? Viz.good : Viz.warning,
                             icon: "puzzlepiece")
                    StatTile(label: "Asked more than once",
                             value: "\(company.demandByTerm.filter { $0.count > 1 }.count)",
                             hint: "the strongest buy signal",
                             accent: Viz.series3, icon: "arrow.up.right")
                }

                wantedCard
                gapsCard
            }
            .padding(16)
        }
        .background(Viz.plane)
    }

    private var wantedCard: some View {
        Card("Asked for, not sold",
             subtitle: "demand_signals with no served_at — grouped, most-asked first") {
            let rows = company.demandByTerm
            if rows.isEmpty {
                EmptyHint(text: "Every recorded request was served.")
            } else {
                VStack(spacing: 0) {
                    ForEach(rows.prefix(30), id: \.term) { row in
                        HStack(alignment: .firstTextBaseline) {
                            BiText(text: row.term, font: .callout)
                                .frame(maxWidth: .infinity, alignment: .leading)
                            if row.count > 1 {
                                Pill(text: "\(row.count)×", icon: "flame",
                                     color: row.count >= 3 ? Viz.series2 : Viz.inkSecondary)
                            }
                            Text(Fmt.relative(row.lastSeen))
                                .font(.caption2).foregroundStyle(Viz.inkMuted)
                                .frame(width: 70, alignment: .trailing)
                        }
                        .padding(.vertical, 5)
                        Divider().overlay(Viz.hairline)
                    }
                    if rows.count > 30 {
                        Text("and \(rows.count - 30) more")
                            .font(.caption2).foregroundStyle(Viz.inkMuted).padding(.top, 6)
                    }
                }
            }
        }
    }

    private var gapsCard: some View {
        Card("Sourcing gaps",
             subtitle: "a project needed this function and nothing in the catalogue filled it") {
            if company.openGaps.isEmpty {
                EmptyHint(text: "No open sourcing gaps.")
            } else {
                VStack(spacing: 0) {
                    ForEach(company.openGaps.prefix(30)) { gap in
                        HStack(alignment: .firstTextBaseline) {
                            VStack(alignment: .leading, spacing: 2) {
                                BiText(text: gap.label, font: .callout)
                                if let spec = gap.spec, !spec.isEmpty, spec != gap.label {
                                    BiText(text: spec, font: .caption2, color: Viz.inkMuted)
                                }
                            }
                            Spacer()
                            if let k = gap.kind { Pill(text: k) }
                            if let q = gap.quantity, q > 1 {
                                Text("×\(q)").font(.caption.monospacedDigit())
                                    .foregroundStyle(Viz.inkSecondary)
                            }
                            Text(Fmt.relative(gap.last))
                                .font(.caption2).foregroundStyle(Viz.inkMuted)
                                .frame(width: 70, alignment: .trailing)
                        }
                        .padding(.vertical, 5)
                        Divider().overlay(Viz.hairline)
                    }
                }
            }
        }
    }
}
