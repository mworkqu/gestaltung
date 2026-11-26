import SwiftUI

/// Everything that failed, newest first.
struct ProblemsView: View {
    let store: Store
    @State private var source: String?

    private var sources: [String] { Array(Set(store.problems.map(\.source))).sorted() }

    private var items: [Problem] {
        guard let source else { return store.problems }
        return store.problems.filter { $0.source == source }
    }

    var body: some View {
        ScrollView {
            VStack(spacing: 12) {
                HStack(spacing: 10) {
                    StatTile(label: "AI steps failed", value: "\(store.totals.aiFailures)",
                             hint: "of \(store.totals.aiRuns) run",
                             accent: store.totals.aiFailures > 0 ? Viz.critical : Viz.good,
                             icon: "sparkles")
                    StatTile(label: "Ideas needing a look", value: "\(store.totals.needAttention)",
                             hint: "failed check or AI error",
                             accent: store.totals.needAttention > 0 ? Viz.critical : Viz.good,
                             icon: "exclamationmark.triangle")
                }

                if !sources.isEmpty {
                    ScrollView(.horizontal, showsIndicators: false) {
                        HStack(spacing: 6) {
                            Button { source = nil } label: {
                                Pill(text: "All (\(store.problems.count))",
                                     color: source == nil ? Viz.series1 : Viz.inkSecondary)
                            }
                            .buttonStyle(.plain)
                            ForEach(sources, id: \.self) { s in
                                Button { source = (source == s ? nil : s) } label: {
                                    Pill(text: "\(s) (\(store.problems.filter { $0.source == s }.count))",
                                         color: source == s ? Viz.series1 : Viz.inkSecondary)
                                }
                                .buttonStyle(.plain)
                            }
                        }
                    }
                }

                Card("What went wrong", subtitle: "\(items.count) items.") {
                    VStack(alignment: .leading, spacing: 9) {
                        if items.isEmpty {
                            Text(store.loading ? "Loading…" : "Nothing has failed. Good.")
                                .font(.caption).foregroundStyle(Viz.inkMuted)
                        }
                        ForEach(items.prefix(80)) { p in
                            VStack(alignment: .leading, spacing: 3) {
                                HStack(spacing: 6) {
                                    Image(systemName: "exclamationmark.triangle.fill")
                                        .font(.caption2).foregroundStyle(Viz.critical)
                                    Text(p.source).font(.caption.weight(.medium))
                                    Spacer()
                                    Text(Fmt.relative(p.date)).font(.caption2).foregroundStyle(Viz.inkMuted)
                                }
                                Text(p.summary).font(.caption).foregroundStyle(Viz.inkPrimary)
                                if let idea = p.idea {
                                    BiText(text: "idea: \(idea)", font: .caption2, color: Viz.inkMuted)
                                }
                            }
                            if p.id != items.prefix(80).last?.id {
                                Divider().overlay(Viz.hairline.opacity(0.6))
                            }
                        }
                    }
                }
            }
            .padding(14)
        }
        .background(Viz.plane)
    }
}
