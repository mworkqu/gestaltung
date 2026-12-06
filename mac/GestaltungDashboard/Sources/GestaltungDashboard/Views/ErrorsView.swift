import SwiftUI

/// Everything that failed, in one list: AI steps, CAD runs, and error lines
/// from the site and tunnel logs on this Mac.
struct ErrorsView: View {
    let store: Store
    @State private var source: String?
    @State private var showDetails: Set<String> = []

    private var sources: [String] {
        Array(Set(store.errorFeed.map(\.source))).sorted()
    }

    private var items: [Problem] {
        guard let source else { return store.errorFeed }
        return store.errorFeed.filter { $0.source == source }
    }

    private var openIdeas: Int { store.errorFeed.filter { $0.source == "Idea" }.count }
    private var openLines: Int { store.errorFeed.filter { $0.source == "Website" }.count }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 12), count: 4), spacing: 12) {
                    // Open items only. What a later try made good, or what has
                    // been marked as OK, is counted in the hint as history.
                    StatTile(label: "Ideas with a failed AI step", value: "\(openIdeas)",
                             hint: "\(store.openRunFailures.count) steps open · \(store.runs.filter(\.isFailure).count) ever, of \(store.runs.count)",
                             accent: openIdeas == 0 ? Viz.good : Viz.critical,
                             icon: "sparkles")
                    StatTile(label: "Website log lines", value: "\(openLines)",
                             hint: "open, last 24 hours",
                             accent: openLines == 0 ? Viz.good : Viz.warning,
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

                Card("Things to look at",
                     subtitle: "\(items.count) open, newest first. Press Mark as OK when you have dealt with one. Fixed ones clear by themselves.") {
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
                        if let e = store.markLookedError {
                            Text("Could not save: \(e)").font(.caption).foregroundStyle(Viz.critical)
                        }
                        Divider().overlay(Viz.hairline)
                        if items.isEmpty {
                            EmptyHint(text: "Nothing is open. Good.")
                        } else {
                            ForEach(items.prefix(120)) { item in
                                row(item)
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

    /// One problem: what happened, why, what to do, and a way to close it.
    @ViewBuilder
    private func row(_ item: Problem) -> some View {
        let saving = item.projectID != nil && store.markingLooked == item.projectID
        VStack(alignment: .leading, spacing: 5) {
            HStack(alignment: .firstTextBaseline, spacing: 8) {
                Image(systemName: item.serious ? "exclamationmark.triangle.fill" : "info.circle.fill")
                    .font(.caption).foregroundStyle(item.serious ? Viz.critical : Viz.inkMuted)
                if let subject = item.subject {
                    BiText(text: subject, font: .callout.weight(.semibold))
                    Text("·").font(.callout).foregroundStyle(Viz.inkMuted)
                }
                Text(item.title).font(.callout.weight(.semibold)).foregroundStyle(Viz.inkPrimary)
                Spacer(minLength: 8)
                Text(Fmt.relative(item.when)).font(.caption2).foregroundStyle(Viz.inkMuted)
            }
            Text("What happened: \(item.why)").font(.caption).foregroundStyle(Viz.inkSecondary)
                .fixedSize(horizontal: false, vertical: true)
            Text("What to do: \(item.todo)").font(.caption).foregroundStyle(Viz.inkPrimary)
                .fixedSize(horizontal: false, vertical: true)
            HStack(spacing: 10) {
                Button {
                    if let pid = item.projectID {
                        Task { await store.markLooked(pid) }
                    } else {
                        store.markLogOK(item.id)
                    }
                } label: {
                    Label("Mark as OK", systemImage: "checkmark.circle")
                }
                .controlSize(.small)
                .disabled(saving)
                if saving { ProgressView().controlSize(.small) }
                Button(showDetails.contains(item.id) ? "Hide technical details" : "Technical details") {
                    if showDetails.contains(item.id) { showDetails.remove(item.id) } else { showDetails.insert(item.id) }
                }
                .buttonStyle(.link).font(.caption)
            }
            .padding(.top, 2)
            if showDetails.contains(item.id) {
                Text(item.details.joined(separator: "\n\n").prefix(2500))
                    .font(.system(size: 10, design: .monospaced))
                    .foregroundStyle(Viz.inkSecondary)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(7)
                    .background(Viz.plane, in: RoundedRectangle(cornerRadius: 6))
                    .textSelection(.enabled)
            }
        }
        .padding(.vertical, 5)
    }
}
