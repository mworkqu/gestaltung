import SwiftUI

struct OverviewView: View {
    let store: Store
    @Binding var place: RootView.Destination
    @Binding var ideaFilter: Signal?
    /// How to move to another screen. The iPhone needs to change tab as well
    /// as place, so the owner of the tabs passes this in.
    var onJump: ((RootView.Destination) -> Void)?

    @Environment(\.horizontalSizeClass) private var hSize

    /// Three stat tiles across on iPad, two on a phone.
    private var columns: [GridItem] {
        Array(repeating: GridItem(.flexible(), spacing: 10),
              count: hSize == .regular ? 3 : 2)
    }

    private func go(_ destination: RootView.Destination) {
        if let onJump { onJump(destination) } else { place = destination }
    }

    var body: some View {
        ScrollView {
            VStack(spacing: 12) {
                if let message = store.errorMessage, store.summary == nil {
                    ErrorBanner(message: message) { Task { await store.refresh() } }
                }

                // The whole site first: every section's own headline figures,
                // each card a way into that section.
                if !store.sections.isEmpty {
                    Card("The website", subtitle: "Tap a part to open it.") {
                        VStack(spacing: 0) {
                            ForEach(store.sections) { section in
                                Button { go(.section(section.key)) } label: {
                                    SectionGlance(section: section)
                                }
                                .buttonStyle(.plain)
                                if section.id != store.sections.last?.id {
                                    Divider().overlay(Viz.hairline)
                                }
                            }
                        }
                    }
                } else if let message = store.reportError {
                    Card("The website") {
                        Text(message).font(.caption).foregroundStyle(Viz.critical)
                    }
                }

                Text("Ideas")
                    .font(.footnote.weight(.semibold))
                    .foregroundStyle(Viz.inkSecondary)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(.top, 2)

                LazyVGrid(columns: columns, spacing: 10) {
                    StatTile(label: "Ideas", value: "\(store.totals.ideas)",
                             hint: "submitted in total", icon: "lightbulb")
                    StatTile(label: "Need a look", value: "\(store.totals.needAttention)",
                             hint: "failed check or AI error",
                             accent: store.totals.needAttention > 0 ? Viz.critical : Viz.good,
                             icon: store.totals.needAttention > 0 ? "exclamationmark.triangle.fill" : "checkmark.circle.fill")
                    StatTile(label: "Committed", value: "\(store.totals.committed)",
                             hint: "a build route chosen", accent: Viz.good, icon: "hammer")
                    StatTile(label: "Stalled", value: "\(store.totals.stalled)",
                             hint: "idle 14+ days at idea stage",
                             accent: store.totals.stalled > 0 ? Viz.warning : Viz.good,
                             icon: "moon.zzz")
                    StatTile(label: "People", value: "\(store.totals.people)",
                             hint: "accounts on the site", icon: "person.2")
                    StatTile(label: "AI spend, 30 d", value: Fmt.usd(store.totals.costUsd30d),
                             hint: "\(store.totals.aiFailures) of \(store.totals.aiRuns) steps failed",
                             icon: "dollarsign.circle")
                }

                Card("Where the ideas stand", subtitle: "Tap a row to see those ideas.") {
                    SignalBreakdown(counts: store.signalCounts) { signal in
                        ideaFilter = signal
                        go(.ideas)
                    }
                }

                Card("New ideas per day", subtitle: "Last 30 days.") {
                    DailyBars(points: store.summary?.series.newIdeas ?? [], color: Viz.series1)
                }

                Card("AI calls per day", subtitle: "Last 30 days.") {
                    DailyBars(points: store.summary?.series.aiCalls ?? [], color: Viz.series2)
                }

                Card("Newest ideas", subtitle: "The five most recently touched.") {
                    VStack(spacing: 10) {
                        ForEach(store.ideas.prefix(5)) { idea in
                            NavigationLink(value: idea) {
                                IdeaRow(idea: idea, compact: true)
                            }
                            .buttonStyle(.plain)
                            if idea.id != store.ideas.prefix(5).last?.id {
                                Divider().overlay(Viz.hairline)
                            }
                        }
                        if store.ideas.isEmpty {
                            Text(store.loading ? "Loading…" : "No ideas yet.")
                                .font(.caption).foregroundStyle(Viz.inkMuted)
                        }
                    }
                }

                if let generated = store.summary?.generated {
                    Text("Data from the site at \(Fmt.dateTime(generated))")
                        .font(.caption2).foregroundStyle(Viz.inkMuted)
                }
            }
            .padding(14)
            // Keep the cards readable instead of stretching them across a 13" iPad.
            .frame(maxWidth: hSize == .regular ? 1000 : .infinity)
            .frame(maxWidth: .infinity)
        }
        .background(Viz.plane)
    }
}

/// One line of the Overview's website list: the section's name and the first
/// two figures it reports.
private struct SectionGlance: View {
    let section: ReportSection

    var body: some View {
        HStack(alignment: .center, spacing: 10) {
            Image(systemName: section.symbol)
                .font(.callout)
                .foregroundStyle(Viz.series1)
                .frame(width: 22)

            VStack(alignment: .leading, spacing: 2) {
                Text(section.title).font(.callout.weight(.medium)).foregroundStyle(Viz.inkPrimary)
                if let note = section.notes.first {
                    Text(note).font(.caption2).foregroundStyle(Viz.inkMuted).lineLimit(1)
                }
            }

            Spacer(minLength: 4)

            ForEach(section.tiles.prefix(2)) { tile in
                VStack(alignment: .trailing, spacing: 1) {
                    Text(tile.value)
                        .font(.callout.weight(.semibold).monospacedDigit())
                        .foregroundStyle(tone(tile))
                        .lineLimit(1)
                    Text(tile.label).font(.caption2).foregroundStyle(Viz.inkMuted).lineLimit(1)
                }
                .frame(minWidth: 56, alignment: .trailing)
            }

            Image(systemName: "chevron.right").font(.caption2).foregroundStyle(Viz.inkMuted)
        }
        .padding(.vertical, 9)
        .contentShape(Rectangle())
    }

    private func tone(_ tile: ReportTile) -> Color {
        switch tile.toneValue {
        case .good: return Viz.good
        case .warn: return Viz.warning
        case .bad: return Viz.critical
        case .flat: return Viz.inkPrimary
        }
    }
}
