import SwiftUI

/// Everything that failed, in one list: AI steps, CAD runs, and error lines
/// from the site and tunnel logs on this Mac.
struct ErrorsView: View {
    let store: Store
    @State private var source: String?
    @State private var selected: ErrorItem.ID?

    private var sources: [String] {
        Array(Set(store.errorFeed.map(\.source))).sorted()
    }

    private var items: [ErrorItem] {
        guard let source else { return store.errorFeed }
        return store.errorFeed.filter { $0.source == source }
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 12), count: 4), spacing: 12) {
                    // Open items only. What a later try made good, or what has
                    // been looked at, is counted in the hint as history.
                    StatTile(label: "Failed AI steps", value: "\(store.openRunFailures.count)",
                             hint: "open · \(store.runs.filter(\.isFailure).count) ever, of \(store.runs.count)",
                             accent: store.openRunFailures.isEmpty ? Viz.good : Viz.critical,
                             icon: "sparkles")
                    StatTile(label: "Failed AI calls", value: "\(store.openUsageFailures.count)",
                             hint: "open · \(store.usage.filter(\.isFailure).count) ever",
                             accent: store.openUsageFailures.isEmpty ? Viz.good : Viz.critical,
                             icon: "waveform")
                    StatTile(label: "Failed CAD runs", value: "\(store.openCadFailures.count)",
                             hint: "open · \(store.cad.filter(\.isFailure).count) ever, of \(store.cad.count)",
                             accent: store.openCadFailures.isEmpty ? Viz.good : Viz.critical,
                             icon: "scale.3d")
                    StatTile(label: "Health check failures", value: "\(store.ops.consecutiveFailures ?? 0)",
                             hint: "consecutive, right now",
                             accent: (store.ops.consecutiveFailures ?? 0) > 0 ? Viz.critical : Viz.good,
                             icon: "heart.text.square")
                }

                Card("Everything that went wrong",
                     subtitle: "\(items.count) open items, newest first. Fixed ones clear by themselves.") {
                    VStack(alignment: .leading, spacing: 8) {
                        ScrollView(.horizontal, showsIndicators: false) {
                            HStack(spacing: 6) {
                                Button { source = nil } label: {
                                    Pill(text: "All (\(store.errorFeed.count))",
                                         color: source == nil ? Viz.series1 : Viz.inkSecondary)
                                }.buttonStyle(.plain)
                                ForEach(sources, id: \.self) { s in
                                    Button { source = (source == s ? nil : s) } label: {
                                        Pill(text: "\(s) (\(store.errorFeed.filter { $0.source == s }.count))",
                                             color: source == s ? Viz.series1 : Viz.inkSecondary)
                                    }.buttonStyle(.plain)
                                }
                            }
                        }
                        Divider().overlay(Viz.hairline)
                        if items.isEmpty {
                            EmptyHint(text: "Nothing is open. Good.")
                        } else {
                            ForEach(items.prefix(120)) { item in
                                VStack(alignment: .leading, spacing: 3) {
                                    HStack(spacing: 8) {
                                        Image(systemName: "exclamationmark.triangle.fill")
                                            .font(.caption2).foregroundStyle(Viz.critical)
                                        Text(item.source).font(.caption.weight(.medium))
                                            .frame(width: 110, alignment: .leading)
                                        Text(item.summary).font(.caption).foregroundStyle(Viz.inkPrimary)
                                            .frame(maxWidth: .infinity, alignment: .leading)
                                            .lineLimit(2)
                                        Text(Fmt.relative(item.when)).font(.caption2)
                                            .foregroundStyle(Viz.inkMuted)
                                    }
                                    if let name = item.projectName {
                                        BiText(text: "idea: \(name)", font: .caption2, color: Viz.inkMuted)
                                    }
                                    if let d = item.detail, !d.isEmpty {
                                        Text(d.prefix(600))
                                            .font(.system(size: 10, design: .monospaced))
                                            .foregroundStyle(Viz.inkSecondary)
                                            .padding(7)
                                            .background(Viz.plane, in: RoundedRectangle(cornerRadius: 6))
                                            .textSelection(.enabled)
                                    }
                                }
                                .padding(.vertical, 3)
                                Divider().overlay(Viz.hairline.opacity(0.5))
                            }
                        }
                    }
                }

                Card("Log files on this Mac", subtitle: "Tails straight from \(store.config?.logsDir.path ?? "the logs folder").") {
                    VStack(alignment: .leading, spacing: 10) {
                        ForEach(store.ops.logs) { log in
                            DisclosureGroup {
                                ScrollView {
                                    Text(log.lines.suffix(120).joined(separator: "\n"))
                                        .font(.system(size: 10, design: .monospaced))
                                        .foregroundStyle(Viz.inkSecondary)
                                        .frame(maxWidth: .infinity, alignment: .leading)
                                        .textSelection(.enabled)
                                }
                                .frame(maxHeight: 280)
                                .padding(8)
                                .background(Viz.plane, in: RoundedRectangle(cornerRadius: 8))
                            } label: {
                                HStack(spacing: 8) {
                                    Text(log.name).font(.caption.weight(.medium))
                                    Pill(text: "\(log.errorLines.count) warnings/errors",
                                         color: log.errorLines.isEmpty ? Viz.good : Viz.warning)
                                    Spacer()
                                    Text("\(Fmt.bytes(log.sizeBytes)) · \(Fmt.relative(log.modified))")
                                        .font(.caption2).foregroundStyle(Viz.inkMuted)
                                }
                            }
                        }
                        if store.ops.logs.isEmpty { EmptyHint(text: "No log files found.") }
                    }
                }
            }
            .padding(16)
        }
        .background(Viz.plane)
    }
}
