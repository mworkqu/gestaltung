import SwiftUI

struct OverviewView: View {
    let store: Store
    /// Opens the business side. Passed in rather than reached for, so this
    /// screen stays a view of the website and nothing else.
    var openCompany: () -> Void = {}

    /// The way into the business side of the app. It is a single obvious
    /// control rather than a buried menu item, because running the company is
    /// a different job from watching the website.
    private var companyButton: some View {
        Button(action: openCompany) {
            HStack(spacing: 12) {
                Image(systemName: "building.columns")
                    .font(.title2)
                    .foregroundStyle(Viz.series1)
                VStack(alignment: .leading, spacing: 2) {
                    Text("Run the company")
                        .font(.headline).foregroundStyle(Viz.inkPrimary)
                    Text("Money, inventory, suppliers and unmet demand — from the same database.")
                        .font(.caption).foregroundStyle(Viz.inkSecondary)
                }
                Spacer()
                Image(systemName: "chevron.right")
                    .font(.caption).foregroundStyle(Viz.inkMuted)
            }
            .padding(14)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(Viz.surface, in: RoundedRectangle(cornerRadius: 10))
            .overlay(RoundedRectangle(cornerRadius: 10).strokeBorder(Viz.series1.opacity(0.35)))
        }
        .buttonStyle(.plain)
    }

    private var liveNow: Int {
        let cutoff = Date().addingTimeInterval(-24 * 3600)
        return store.visibleProjects.filter { ($0.updated ?? .distantPast) >= cutoff }.count
    }

    private var needsLook: Int {
        store.bundles.filter { $0.verdict.signal == .attention }.count
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                statusStrip
                companyButton

                LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 12), count: 4), spacing: 12) {
                    StatTile(label: "Ideas submitted", value: "\(store.visibleProjects.count)",
                             hint: "\(liveNow) touched in the last 24 h", icon: "lightbulb")
                    StatTile(label: "Need a look", value: "\(needsLook)",
                             hint: "failed check or AI error",
                             accent: needsLook > 0 ? Viz.critical : Viz.good,
                             icon: needsLook > 0 ? "exclamationmark.triangle.fill" : "checkmark.circle.fill")
                    StatTile(label: "Committed to a build", value: "\(store.bundles.filter { $0.verdict.signal == .committed }.count)",
                             hint: "a build route was chosen", accent: Viz.good, icon: "hammer")
                    StatTile(label: "People signed up", value: "\(store.profiles.count)",
                             hint: "profiles in the database", icon: "person.2")
                    StatTile(label: "AI steps run", value: "\(store.runs.count)",
                             hint: "\(store.runs.filter(\.isFailure).count) failed", icon: "sparkles")
                    StatTile(label: "AI spend, 30 days", value: Fmt.usd(store.costLast30USD),
                             hint: "all time \(Fmt.usd(store.totalAICostUSD))", icon: "dollarsign.circle")
                    StatTile(label: "Enquiries", value: "\(store.inquiries.filter { store.includeTestData || $0.is_test != true }.count)",
                             hint: "contact and quote requests", icon: "envelope")
                    StatTile(label: "Parts in catalogue", value: "\(store.partsCount)",
                             hint: "\(store.orders.filter { store.includeTestData || $0.is_test != true }.count) store orders", icon: "shippingbox")
                }

                HStack(alignment: .top, spacing: 12) {
                    Card("New ideas per day",
                         subtitle: "Last 30 days. One bar per day.") {
                        DailyBars(points: store.newIdeasSeries, color: Viz.series1)
                    }
                    Card("Where the ideas stand",
                         subtitle: "How the dashboard reads each one.") {
                        SignalBreakdown(counts: store.signalCounts())
                        Text(IdeaVerdict.ruleText)
                            .font(.caption2)
                            .foregroundStyle(Viz.inkMuted)
                            .padding(.top, 4)
                    }
                    .frame(width: 330)
                }

                Card("Latest activity", subtitle: "The most recent events across every idea.") {
                    let nameByID = Dictionary(store.projects.map { ($0.id, $0.title) },
                                              uniquingKeysWith: { a, _ in a })
                    VStack(alignment: .leading, spacing: 7) {
                        ForEach(store.events.prefix(18)) { e in
                            HStack(spacing: 8) {
                                Circle().fill(Viz.series1).frame(width: 6, height: 6)
                                Text(e.type.replacingOccurrences(of: "_", with: " "))
                                    .font(.caption.weight(.medium))
                                    .frame(width: 160, alignment: .leading)
                                if let pid = e.project_id, let n = nameByID[pid] {
                                    BiText(text: n, font: .caption, color: Viz.inkSecondary)
                                } else {
                                    Text("—").font(.caption).foregroundStyle(Viz.inkMuted)
                                        .frame(maxWidth: .infinity, alignment: .leading)
                                }
                                Text(Fmt.relative(e.at)).font(.caption2).foregroundStyle(Viz.inkMuted)
                            }
                        }
                        if store.events.isEmpty { EmptyHint(text: "No events loaded yet.") }
                    }
                }
            }
            .padding(16)
        }
        .background(Viz.plane)
    }

    private var statusStrip: some View {
        let up = store.healthyNow
        return HStack(spacing: 14) {
            HStack(spacing: 8) {
                Image(systemName: up ? "checkmark.circle.fill" : "exclamationmark.triangle.fill")
                    .foregroundStyle(up ? Viz.good : Viz.critical)
                VStack(alignment: .leading, spacing: 1) {
                    Text(up ? "gestaltung360.com is up" : "The site is not answering normally")
                        .font(.callout.weight(.semibold))
                        .foregroundStyle(Viz.inkPrimary)
                    Text(detailLine).font(.caption).foregroundStyle(Viz.inkSecondary)
                }
            }
            Spacer()
            if let probe = store.ops.publicProbe, let ms = probe.milliseconds {
                MiniFact(label: "public", value: probe.statusCode.map(String.init) ?? "down",
                         sub: String(format: "%.0f ms", ms),
                         color: probe.healthy ? Viz.good : Viz.critical)
            }
            if let probe = store.ops.localProbe {
                MiniFact(label: "local", value: probe.statusCode.map(String.init) ?? "down",
                         sub: probe.milliseconds.map { String(format: "%.0f ms", $0) } ?? "—",
                         color: probe.healthy ? Viz.good : Viz.critical)
            }
            MiniFact(label: "server", value: store.ops.site.running ? "running" : "stopped",
                     sub: store.ops.site.elapsed ?? "—",
                     color: store.ops.site.running ? Viz.good : Viz.critical)
            MiniFact(label: "tunnel", value: store.ops.tunnel.running ? "connected" : "down",
                     sub: store.ops.tunnel.elapsed ?? "—",
                     color: store.ops.tunnel.running ? Viz.good : Viz.critical)
        }
        .padding(14)
        .background(Viz.surface, in: RoundedRectangle(cornerRadius: 12))
        .overlay(RoundedRectangle(cornerRadius: 12).strokeBorder(Viz.hairline, lineWidth: 1))
    }

    private var detailLine: String {
        var bits: [String] = []
        if let f = store.ops.consecutiveFailures { bits.append("\(f) failed checks in a row") }
        if let sha = store.ops.git.shortSHA { bits.append("commit \(sha)") }
        if let built = store.ops.builtAt { bits.append("built \(Fmt.relative(built))") }
        bits.append("served from this Mac")
        return bits.joined(separator: " · ")
    }
}

struct MiniFact: View {
    let label: String
    let value: String
    let sub: String
    let color: Color
    var body: some View {
        VStack(alignment: .leading, spacing: 1) {
            Text(label.uppercased()).font(.system(size: 9, weight: .semibold)).foregroundStyle(Viz.inkMuted)
            Text(value).font(.callout.weight(.semibold)).foregroundStyle(color)
            Text(sub).font(.caption2).foregroundStyle(Viz.inkMuted)
        }
        .frame(minWidth: 72, alignment: .leading)
    }
}
