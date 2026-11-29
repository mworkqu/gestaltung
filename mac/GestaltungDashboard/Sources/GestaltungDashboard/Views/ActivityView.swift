import SwiftUI
import Charts

/// What is happening on the site, measured from the site's own database.
///
/// Honest limitation, stated in the UI as well: this is **product activity**,
/// not pageviews. Visitor counts live in Google Analytics / Cloudflare, and
/// neither is reachable without their own credentials, so nothing here pretends
/// to be a traffic number.
struct ActivityView: View {
    let store: Store

    private var featureCounts: [(String, Int)] {
        Dictionary(grouping: store.usage.filter { store.includeTestData || $0.is_test != true },
                   by: { $0.feature ?? "—" })
            .map { ($0.key, $0.value.count) }
            .sorted { $0.1 > $1.1 }
    }

    private var stepCounts: [(String, Int)] {
        Dictionary(grouping: store.runs, by: { $0.feature })
            .map { ($0.key, $0.value.count) }
            .sorted { $0.1 > $1.1 }
    }

    private var eventCounts: [(String, Int)] {
        Dictionary(grouping: store.events, by: { $0.type })
            .map { ($0.key, $0.value.count) }
            .sorted { $0.1 > $1.1 }
    }

    private var tokenTotal: Int {
        store.usage.filter { store.includeTestData || $0.is_test != true }
            .compactMap(\.total_tokens).reduce(0, +)
    }

    private var medianLatency: Int? {
        let v = store.usage.compactMap(\.latency_ms).sorted()
        guard !v.isEmpty else { return nil }
        return v[v.count / 2]
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                Card(nil) {
                    HStack(spacing: 8) {
                        Image(systemName: "info.circle").foregroundStyle(Viz.series1)
                        Text("These are counts from the site's own database — ideas, AI calls, events, enquiries. They are not pageviews: visitor traffic sits in Google Analytics and Cloudflare, which need their own credentials to read.")
                            .font(.caption).foregroundStyle(Viz.inkSecondary)
                    }
                }

                LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 12), count: 4), spacing: 12) {
                    StatTile(label: "AI calls logged", value: "\(store.usage.count)",
                             hint: medianLatency.map { "median \($0) ms" }, icon: "waveform")
                    StatTile(label: "Tokens used", value: tokenTotal.formatted(),
                             hint: "across every feature", icon: "number")
                    StatTile(label: "Events recorded", value: "\(store.events.count)",
                             hint: "\(eventCounts.count) kinds", icon: "list.bullet")
                    StatTile(label: "Chat sessions", value: "\(store.sessions.count)",
                             hint: "\(store.sessions.compactMap(\.edit_turns).reduce(0,+)) edit turns", icon: "bubble.left.and.bubble.right")
                }

                HStack(alignment: .top, spacing: 12) {
                    Card("New ideas per day", subtitle: "Last 30 days.") {
                        DailyBars(points: store.newIdeasSeries, color: Viz.series1)
                    }
                    Card("AI calls per day", subtitle: "Last 30 days.") {
                        DailyBars(points: store.aiCallSeries, color: Viz.series2)
                    }
                }

                HStack(alignment: .top, spacing: 12) {
                    Card("Project events per day", subtitle: "Every action taken on an idea.") {
                        DailyBars(points: store.eventSeries, color: Viz.series1)
                    }
                    Card("Enquiries per day", subtitle: "Contact and quote requests.") {
                        DailyBars(points: store.inquirySeries, color: Viz.series2)
                    }
                }

                HStack(alignment: .top, spacing: 12) {
                    Card("Where the AI is used", subtitle: "Calls by feature.") {
                        RankedBars(rows: featureCounts, color: Viz.series1)
                    }
                    Card("AI steps by kind", subtitle: "From the analysis log.") {
                        RankedBars(rows: stepCounts, color: Viz.series2)
                    }
                    Card("What people do", subtitle: "Most common events.") {
                        RankedBars(rows: Array(eventCounts.prefix(12)), color: Viz.series1)
                    }
                }
            }
            .padding(16)
        }
        .background(Viz.plane)
    }
}

/// Horizontal bars with the name and the number always written out, so the bar
/// is a visual aid rather than the only way to read the value.
struct RankedBars: View {
    let rows: [(String, Int)]
    var color: Color = Viz.series1

    private var maxValue: Int { max(1, rows.map(\.1).max() ?? 1) }

    var body: some View {
        if rows.isEmpty {
            EmptyHint(text: "Nothing recorded yet.")
        } else {
            VStack(spacing: 6) {
                ForEach(rows, id: \.0) { name, n in
                    HStack(spacing: 8) {
                        Text(name.replacingOccurrences(of: "_", with: " "))
                            .font(.caption)
                            .foregroundStyle(Viz.inkPrimary)
                            .frame(width: 128, alignment: .leading)
                            .lineLimit(1)
                        GeometryReader { geo in
                            ZStack(alignment: .leading) {
                                RoundedRectangle(cornerRadius: 4).fill(Viz.grid).frame(height: 8)
                                RoundedRectangle(cornerRadius: 4).fill(color)
                                    .frame(width: max(4, geo.size.width * CGFloat(n) / CGFloat(maxValue)),
                                           height: 8)
                            }
                            .frame(maxHeight: .infinity, alignment: .center)
                        }
                        .frame(height: 14)
                        Text("\(n)")
                            .font(.caption.monospacedDigit())
                            .foregroundStyle(Viz.inkSecondary)
                            .frame(width: 42, alignment: .trailing)
                    }
                    .help("\(name): \(n)")
                }
            }
        }
    }
}
