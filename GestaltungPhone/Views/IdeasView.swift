import SwiftUI

struct IdeaRow: View {
    let idea: IdeaSummary
    var compact = false

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack(spacing: 6) {
                BiText(text: idea.name, font: .callout.weight(.medium), lineLimit: 1)
                if idea.isTest { Pill(text: "test", color: Viz.inkMuted) }
            }
            if let wrote = idea.writtenIdea {
                BiText(text: wrote, font: .caption, color: Viz.inkSecondary, lineLimit: compact ? 1 : 2)
            } else {
                Text("(nothing written)").font(.caption).foregroundStyle(Viz.inkMuted)
            }
            HStack(spacing: 5) {
                SignalBadge(signal: idea.signal)
                if let stage = idea.stage { Pill(text: stage, icon: "flag") }
                Spacer(minLength: 2)
                Text(Fmt.relative(idea.updated)).font(.caption2).foregroundStyle(Viz.inkMuted)
            }
        }
        .contentShape(Rectangle())
    }
}

struct IdeasView: View {
    let store: Store
    @Binding var filter: Signal?
    /// On iPad the list keeps its own selection and shows the idea beside it,
    /// instead of pushing a new screen.
    var wide = false
    @State private var search = ""
    @State private var selected: IdeaSummary?

    private var filtered: [IdeaSummary] {
        var out = store.ideas(filter)
        let q = search.trimmingCharacters(in: .whitespaces).lowercased()
        if !q.isEmpty {
            out = out.filter {
                $0.name.lowercased().contains(q)
                || ($0.writtenIdea ?? "").lowercased().contains(q)
                || ($0.owner ?? "").lowercased().contains(q)
                || ($0.stage ?? "").lowercased().contains(q)
            }
        }
        return out
    }

    var body: some View {
        if wide {
            HStack(spacing: 0) {
                listPane
                    .frame(width: 360)
                Divider().overlay(Viz.hairline)
                detailPane
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
            }
            .background(Viz.plane)
        } else {
            listPane
        }
    }

    @ViewBuilder
    private var detailPane: some View {
        if let idea = selected ?? filtered.first {
            // Its own stack, so the detail's title stays in the detail pane
            // instead of taking over the list's navigation bar.
            IdeaDetailView(store: store, idea: idea, embedded: true)
                .id(idea.id)
        } else {
            VStack(spacing: 8) {
                Image(systemName: "sidebar.right").font(.largeTitle).foregroundStyle(Viz.inkMuted)
                Text("Pick an idea to read it.")
                    .font(.callout).foregroundStyle(Viz.inkSecondary)
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .background(Viz.plane)
        }
    }

    private var listPane: some View {
        VStack(spacing: 0) {
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 6) {
                    Button { filter = nil } label: {
                        Pill(text: "All (\(store.ideas.count))",
                             color: filter == nil ? Viz.series1 : Viz.inkSecondary)
                    }
                    .buttonStyle(.plain)
                    ForEach(store.signalCounts, id: \.0) { signal, n in
                        Button { filter = (filter == signal ? nil : signal) } label: {
                            Pill(text: "\(signal.label) (\(n))", icon: signal.symbol,
                                 color: filter == signal ? Viz.color(for: signal) : Viz.inkSecondary)
                        }
                        .buttonStyle(.plain)
                    }
                }
                .padding(.horizontal, 14)
                .padding(.vertical, 8)
            }
            Divider().overlay(Viz.hairline)

            if filtered.isEmpty {
                VStack(spacing: 8) {
                    Spacer()
                    Image(systemName: "lightbulb").font(.largeTitle).foregroundStyle(Viz.inkMuted)
                    Text(store.loading ? "Loading…" : "Nothing matches.")
                        .font(.callout).foregroundStyle(Viz.inkSecondary)
                    Spacer()
                }
                .frame(maxWidth: .infinity)
                .background(Viz.plane)
            } else {
                List {
                    ForEach(filtered) { idea in
                        if wide {
                            Button { selected = idea } label: {
                                IdeaRow(idea: idea, compact: true)
                            }
                            .buttonStyle(.plain)
                            .listRowBackground(
                                (selected ?? filtered.first)?.id == idea.id
                                    ? Viz.series1.opacity(0.12) : Color.clear
                            )
                        } else {
                            NavigationLink(value: idea) {
                                IdeaRow(idea: idea)
                            }
                        }
                    }
                }
                .listStyle(.plain)
            }
        }
        .background(Viz.plane)
        .searchable(text: $search, prompt: "Search idea, person or stage")
    }
}
