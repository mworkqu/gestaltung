import SwiftUI

/// Every idea anyone submitted, and for each one: what they wrote, what they
/// were asked and answered, what the system produced, and how it turned out.
struct IdeasView: View {
    let store: Store
    @State private var selection: String?
    @State private var search = ""
    @State private var filter: IdeaSignal?

    private var filtered: [IdeaBundle] {
        var out = store.bundles
        if let filter { out = out.filter { $0.verdict.signal == filter } }
        let q = search.trimmingCharacters(in: .whitespaces).lowercased()
        if !q.isEmpty {
            out = out.filter {
                $0.project.title.lowercased().contains(q)
                || ($0.project.writtenIdea ?? "").lowercased().contains(q)
                || ($0.owner?.display ?? "").lowercased().contains(q)
                || ($0.project.stage ?? "").lowercased().contains(q)
            }
        }
        return out
    }

    var body: some View {
        HSplitView {
            list
                .frame(minWidth: 320, idealWidth: 380, maxWidth: 520)
            if let selection, let bundle = store.bundles.first(where: { $0.id == selection }) {
                IdeaDetailView(bundle: bundle, store: store)
            } else {
                VStack(spacing: 8) {
                    Image(systemName: "lightbulb").font(.largeTitle).foregroundStyle(Viz.inkMuted)
                    Text("Pick an idea to see the whole story.")
                        .font(.callout).foregroundStyle(Viz.inkSecondary)
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .background(Viz.plane)
            }
        }
        .onAppear { if selection == nil { selection = filtered.first?.id } }
    }

    private var list: some View {
        VStack(spacing: 0) {
            // Filters in one row above the list.
            VStack(spacing: 8) {
                HStack(spacing: 6) {
                    Image(systemName: "magnifyingglass").font(.caption).foregroundStyle(Viz.inkMuted)
                    TextField("Search idea, person or stage", text: $search)
                        .textFieldStyle(.plain)
                        .font(.callout)
                }
                .padding(.horizontal, 8).padding(.vertical, 6)
                .background(Viz.surface, in: RoundedRectangle(cornerRadius: 8))
                .overlay(RoundedRectangle(cornerRadius: 8).strokeBorder(Viz.hairline, lineWidth: 1))

                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 6) {
                        FilterChip(label: "All", count: store.bundles.count,
                                   active: filter == nil) { filter = nil }
                        ForEach(store.signalCounts(), id: \.0) { signal, n in
                            FilterChip(label: signal.rawValue, count: n,
                                       icon: signal.symbol,
                                       color: Viz.color(for: signal),
                                       active: filter == signal) {
                                filter = (filter == signal) ? nil : signal
                            }
                        }
                    }
                }
            }
            .padding(10)

            Divider().overlay(Viz.hairline)

            if filtered.isEmpty {
                EmptyHint(text: store.loading ? "Loading…" : "Nothing matches.").padding()
                Spacer()
            } else {
                List(filtered, selection: $selection) { bundle in
                    IdeaRow(bundle: bundle).tag(bundle.id)
                }
                .listStyle(.inset)
            }
        }
        .background(Viz.plane)
    }
}

private struct FilterChip: View {
    let label: String
    let count: Int
    var icon: String?
    var color: Color = Viz.inkSecondary
    let active: Bool
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            HStack(spacing: 4) {
                if let icon { Image(systemName: icon).font(.caption2) }
                Text(label).font(.caption)
                Text("\(count)").font(.caption2.monospacedDigit()).opacity(0.7)
            }
            .foregroundStyle(active ? .white : color)
            .padding(.horizontal, 8).padding(.vertical, 4)
            .background(active ? color : color.opacity(0.10), in: Capsule())
        }
        .buttonStyle(.plain)
    }
}

private struct IdeaRow: View {
    let bundle: IdeaBundle

    var body: some View {
        VStack(alignment: .leading, spacing: 5) {
            HStack(spacing: 6) {
                BiText(text: bundle.project.title, font: .callout.weight(.medium))
                Spacer(minLength: 4)
                if bundle.project.is_test == true { Pill(text: "test", color: Viz.inkMuted) }
            }
            if let idea = bundle.project.writtenIdea {
                BiText(text: idea, font: .caption, color: Viz.inkSecondary)
                    .lineLimit(2)
            } else {
                Text("(nothing written yet)").font(.caption).foregroundStyle(Viz.inkMuted)
            }
            HStack(spacing: 6) {
                SignalBadge(signal: bundle.verdict.signal, compact: true)
                Pill(text: bundle.project.stage ?? "—", icon: "flag")
                Text(Fmt.relative(bundle.project.updated))
                    .font(.caption2).foregroundStyle(Viz.inkMuted)
            }
        }
        .padding(.vertical, 4)
    }
}

// MARK: - Detail

struct IdeaDetailView: View {
    let bundle: IdeaBundle
    let store: Store
    @State private var showRule = false

    private var p: ProjectRow { bundle.project }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                header
                verdictCard
                writtenCard
                if !p.answers.isEmpty { answersCard }
                resultCard
                if !p.checks.isEmpty { checksCard }
                if !p.designs.isEmpty { designsCard }
                if !bundle.runs.isEmpty { runsCard }
                if !bundle.events.isEmpty { timelineCard }
                if let inq = bundle.inquiry { quoteCard(inq) }
                rawCard
            }
            .padding(16)
            .frame(maxWidth: 820, alignment: .leading)
        }
        .frame(maxWidth: .infinity)
        .background(Viz.plane)
    }

    private var header: some View {
        VStack(alignment: .leading, spacing: 6) {
            BiText(text: p.title, font: .title2.weight(.semibold))
            HStack(spacing: 8) {
                SignalBadge(signal: bundle.verdict.signal)
                Pill(text: p.stage ?? "—", icon: "flag")
                Pill(text: p.status ?? "—", icon: "circle.dashed")
                if let r = p.build_route { Pill(text: r, icon: "hammer", color: Viz.good) }
                if let tier = bundle.session?.tier { Pill(text: tier, icon: "person.badge.key") }
            }
            HStack(spacing: 10) {
                Label(bundle.owner?.display ?? "Guest", systemImage: "person")
                if let e = bundle.owner?.email ?? p.contact_email {
                    Label(e, systemImage: "envelope")
                }
                Label("started \(Fmt.dateTime(p.created))", systemImage: "calendar")
                Label("touched \(Fmt.relative(p.updated))", systemImage: "clock")
            }
            .font(.caption)
            .foregroundStyle(Viz.inkSecondary)
        }
    }

    private var verdictCard: some View {
        Card("Is it good?",
             subtitle: "A read the dashboard works out from the data below — not a field the website stores.",
             trailing: AnyView(
                Button { showRule.toggle() } label: {
                    Image(systemName: "info.circle").foregroundStyle(Viz.inkMuted)
                }
                .buttonStyle(.plain)
                .help("How this is decided")
             )) {
            VStack(alignment: .leading, spacing: 10) {
                HStack(spacing: 10) {
                    Image(systemName: bundle.verdict.signal.symbol)
                        .font(.title2)
                        .foregroundStyle(Viz.color(for: bundle.verdict.signal))
                    Text(bundle.verdict.signal.rawValue)
                        .font(.title3.weight(.semibold))
                        .foregroundStyle(Viz.color(for: bundle.verdict.signal))
                }
                ForEach(bundle.verdict.reasons, id: \.self) { r in
                    HStack(alignment: .top, spacing: 6) {
                        Text("•").foregroundStyle(Viz.inkMuted)
                        Text(r).font(.caption).foregroundStyle(Viz.inkSecondary)
                    }
                }
                if bundle.verdict.signal == .attention {
                    HStack(spacing: 10) {
                        Button {
                            Task { await store.markLooked(bundle.id) }
                        } label: {
                            Label("Looked at", systemImage: "checkmark.circle")
                        }
                        .disabled(store.markingLooked == bundle.id)
                        .help("Clears the red label until something new fails on this idea")
                        if store.markingLooked == bundle.id { ProgressView().controlSize(.small) }
                        if let e = store.markLookedError {
                            Text(e).font(.caption2).foregroundStyle(Viz.critical).lineLimit(2)
                        }
                    }
                }
                Divider().overlay(Viz.hairline)
                HStack(spacing: 14) {
                    MiniStat(label: "checks passed", value: "\(bundle.verdict.checksPassed)", color: Viz.good)
                    MiniStat(label: "checks failed", value: "\(bundle.verdict.checksFailed)",
                             color: bundle.verdict.checksFailed > 0 ? Viz.critical : Viz.inkSecondary)
                    MiniStat(label: "AI steps", value: "\(bundle.verdict.aiRuns)", color: Viz.inkPrimary)
                    MiniStat(label: "open AI failures", value: "\(bundle.verdict.aiFailures)",
                             color: bundle.verdict.aiFailures > 0 ? Viz.critical : Viz.inkSecondary)
                    MiniStat(label: "chat turns", value: "\(bundle.verdict.chatTurns)", color: Viz.inkPrimary)
                    MiniStat(label: "AI cost", value: Fmt.usd(bundle.costUSD), color: Viz.inkPrimary)
                }
                if showRule {
                    Text(IdeaVerdict.ruleText)
                        .font(.system(.caption2, design: .monospaced))
                        .foregroundStyle(Viz.inkSecondary)
                        .padding(10)
                        .background(Viz.plane, in: RoundedRectangle(cornerRadius: 8))
                }
            }
        }
    }

    private var writtenCard: some View {
        Card("What they wrote", subtitle: "The idea in the customer's own words.") {
            if let idea = p.writtenIdea {
                BiText(text: idea, font: .body)
            } else {
                EmptyHint(text: "They never typed a brief — the project was created but left blank.")
            }
        }
    }

    private var answersCard: some View {
        Card("What they were asked, and answered", subtitle: "\(p.answers.count) answers captured in the Studio chat.") {
            VStack(alignment: .leading, spacing: 10) {
                ForEach(p.answers, id: \.key) { item in
                    VStack(alignment: .leading, spacing: 3) {
                        Text(prettyKey(item.key))
                            .font(.caption.weight(.medium))
                            .foregroundStyle(Viz.series1)
                        BiText(text: item.value, font: .callout, color: Viz.inkPrimary)
                    }
                    .padding(.bottom, 2)
                }
            }
        }
    }

    private var resultCard: some View {
        Card("What came out of it", subtitle: "What the system understood and produced.") {
            VStack(alignment: .leading, spacing: 10) {
                if let one = p.oneLine {
                    VStack(alignment: .leading, spacing: 3) {
                        Text("In one line").font(.caption).foregroundStyle(Viz.inkSecondary)
                        BiText(text: one, font: .callout.weight(.medium))
                    }
                }
                if let goal = p.goal {
                    VStack(alignment: .leading, spacing: 3) {
                        Text("Goal as understood").font(.caption).foregroundStyle(Viz.inkSecondary)
                        BiText(text: goal, font: .callout)
                    }
                }
                Divider().overlay(Viz.hairline)
                let produced: [(String, Bool, String)] = [
                    ("Spec", p.studio?["spec"] != nil, "doc.text"),
                    ("Components (\(p.componentCount))", p.componentCount > 0, "cpu"),
                    ("Wiring", p.hasNetlist, "point.topleft.down.curvedto.point.bottomright.up"),
                    ("Enclosure", p.hasEnclosure, "cube"),
                    ("Firmware", p.hasFirmware, "chevron.left.forwardslash.chevron.right"),
                    ("Bill of materials", p.hasBOM, "list.bullet.rectangle"),
                    ("CAD runs (\(bundle.cad.count))", !bundle.cad.isEmpty, "scale.3d"),
                ]
                WrapRow(items: produced)
                if let step = p.lastStep {
                    KeyValue(key: "Last step reached", value: step, mono: true)
                }
            }
        }
    }

    private var checksCard: some View {
        Card("Design checks", subtitle: "The safety and sanity checks the system ran, in plain words.") {
            VStack(alignment: .leading, spacing: 8) {
                ForEach(p.checks) { c in
                    HStack(alignment: .top, spacing: 8) {
                        Image(systemName: c.ok ? "checkmark.circle.fill" : "exclamationmark.triangle.fill")
                            .font(.caption)
                            .foregroundStyle(c.ok ? Viz.good : Viz.warning)
                        VStack(alignment: .leading, spacing: 2) {
                            BiText(text: c.text, font: .callout)
                            Text(c.id).font(.caption2.monospaced()).foregroundStyle(Viz.inkMuted)
                        }
                    }
                }
                Text("A failed check is usually the system adding a part or warning about wiring — not always a problem, but worth reading.")
                    .font(.caption2).foregroundStyle(Viz.inkMuted)
            }
        }
    }

    private var designsCard: some View {
        Card("Product designs offered", subtitle: "\(p.designs.count) concepts generated for this idea.") {
            VStack(alignment: .leading, spacing: 10) {
                ForEach(p.designs) { d in
                    VStack(alignment: .leading, spacing: 4) {
                        HStack(spacing: 6) {
                            Text(d.archetype.replacingOccurrences(of: "_", with: " "))
                                .font(.callout.weight(.medium))
                            Pill(text: d.status,
                                 icon: d.status == "ready" ? "checkmark" : "clock",
                                 color: d.status == "ready" ? Viz.good : Viz.warning)
                            if d.previewPath != nil { Pill(text: "preview", icon: "photo") }
                        }
                        if let en = d.whyEN { BiText(text: en, font: .caption, color: Viz.inkSecondary) }
                        if let ar = d.whyAR { BiText(text: ar, font: .caption, color: Viz.inkSecondary) }
                    }
                    .padding(10)
                    .background(Viz.plane, in: RoundedRectangle(cornerRadius: 8))
                }
            }
        }
    }

    private var runsCard: some View {
        Card("AI steps", subtitle: "Every model call for this idea, newest first.") {
            VStack(alignment: .leading, spacing: 6) {
                ForEach(bundle.runs.prefix(25)) { r in
                    HStack(spacing: 8) {
                        Image(systemName: r.isFailure ? "xmark.circle.fill" : "checkmark.circle.fill")
                            .font(.caption2)
                            .foregroundStyle(r.isFailure ? Viz.critical : Viz.good)
                        Text(r.feature).font(.caption.weight(.medium)).frame(width: 90, alignment: .leading)
                        Text(r.outcome).font(.caption).foregroundStyle(r.isFailure ? Viz.critical : Viz.inkSecondary)
                            .frame(width: 70, alignment: .leading)
                        Text(r.model ?? "—").font(.caption2.monospaced()).foregroundStyle(Viz.inkMuted)
                            .frame(maxWidth: .infinity, alignment: .leading)
                        Text(Fmt.relative(r.at)).font(.caption2).foregroundStyle(Viz.inkMuted)
                    }
                    if let e = r.error, !e.isEmpty {
                        Text(e).font(.caption2.monospaced()).foregroundStyle(Viz.critical)
                            .padding(.leading, 20).textSelection(.enabled)
                    }
                }
                if bundle.runs.count > 25 {
                    Text("+ \(bundle.runs.count - 25) more").font(.caption2).foregroundStyle(Viz.inkMuted)
                }
            }
        }
    }

    private var timelineCard: some View {
        Card("What happened", subtitle: "\(bundle.events.count) events on this idea.") {
            VStack(alignment: .leading, spacing: 0) {
                ForEach(Array(bundle.events.prefix(40).enumerated()), id: \.element.id) { i, e in
                    HStack(alignment: .top, spacing: 10) {
                        VStack(spacing: 0) {
                            Circle().fill(Viz.series1).frame(width: 7, height: 7)
                            if i < min(39, bundle.events.count - 1) {
                                Rectangle().fill(Viz.grid).frame(width: 1).frame(maxHeight: .infinity)
                            }
                        }
                        .frame(width: 7)
                        VStack(alignment: .leading, spacing: 2) {
                            Text(e.type.replacingOccurrences(of: "_", with: " "))
                                .font(.caption.weight(.medium))
                                .foregroundStyle(Viz.inkPrimary)
                            if let d = e.detail, !d.objectValue.isEmpty {
                                Text(d.inlineText).font(.caption2).foregroundStyle(Viz.inkSecondary)
                                    .lineLimit(2)
                            }
                            Text(Fmt.dateTime(e.at)).font(.caption2).foregroundStyle(Viz.inkMuted)
                        }
                        .padding(.bottom, 10)
                    }
                }
                if bundle.events.count > 40 {
                    Text("+ \(bundle.events.count - 40) older events")
                        .font(.caption2).foregroundStyle(Viz.inkMuted)
                }
            }
        }
    }

    private func quoteCard(_ inq: InquiryRow) -> some View {
        Card("Enquiry and quote", subtitle: "What the customer sent and what was quoted back.") {
            VStack(alignment: .leading, spacing: 6) {
                KeyValue(key: "From", value: [inq.name, inq.email, inq.phone].compactMap { $0 }.joined(separator: " · "))
                KeyValue(key: "Status", value: inq.status ?? "—")
                KeyValue(key: "Quoted", value: Fmt.qar(inq.final_quote_qar),
                         valueColor: inq.final_quote_qar != nil ? Viz.good : Viz.inkSecondary)
                if let note = inq.quote_note, !note.isEmpty { KeyValue(key: "Note", value: note) }
                if let m = inq.message, !m.isEmpty {
                    Text("Message").font(.caption).foregroundStyle(Viz.inkSecondary)
                    BiText(text: m, font: .callout)
                }
            }
        }
    }

    private var rawCard: some View {
        Card("Everything stored", subtitle: "The raw record, for when the summary above is not enough.") {
            DisclosureGroup("studio / spec / bom (raw)") {
                ScrollView {
                    Text((p.studio ?? .null).prettyText())
                        .font(.system(size: 10, design: .monospaced))
                        .foregroundStyle(Viz.inkSecondary)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .textSelection(.enabled)
                }
                .frame(maxHeight: 320)
                .padding(8)
                .background(Viz.plane, in: RoundedRectangle(cornerRadius: 8))
            }
            .font(.caption)
        }
    }

    private func prettyKey(_ k: String) -> String {
        k.replacingOccurrences(of: "plugin_", with: "")
         .replacingOccurrences(of: "_", with: " ")
         .replacingOccurrences(of: ":", with: " · ")
         .capitalized
    }
}

private struct MiniStat: View {
    let label: String
    let value: String
    let color: Color
    var body: some View {
        VStack(alignment: .leading, spacing: 1) {
            Text(value).font(.callout.weight(.semibold).monospacedDigit()).foregroundStyle(color)
            Text(label).font(.caption2).foregroundStyle(Viz.inkMuted)
        }
    }
}

/// Flow of yes/no capability pills.
private struct WrapRow: View {
    let items: [(String, Bool, String)]
    var body: some View {
        FlexibleHStack(spacing: 6) {
            ForEach(items, id: \.0) { name, present, icon in
                Pill(text: name, icon: present ? icon : "minus", color: present ? Viz.good : Viz.inkMuted)
                    .opacity(present ? 1 : 0.55)
            }
        }
    }
}

/// A very small flow layout — enough for pills.
struct FlexibleHStack: Layout {
    var spacing: CGFloat = 6

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let maxWidth = proposal.width ?? 600
        var x: CGFloat = 0, y: CGFloat = 0, rowHeight: CGFloat = 0
        for s in subviews {
            let size = s.sizeThatFits(.unspecified)
            if x + size.width > maxWidth, x > 0 {
                x = 0; y += rowHeight + spacing; rowHeight = 0
            }
            x += size.width + spacing
            rowHeight = max(rowHeight, size.height)
        }
        return CGSize(width: maxWidth, height: y + rowHeight)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        var x = bounds.minX, y = bounds.minY, rowHeight: CGFloat = 0
        for s in subviews {
            let size = s.sizeThatFits(.unspecified)
            if x + size.width > bounds.maxX, x > bounds.minX {
                x = bounds.minX; y += rowHeight + spacing; rowHeight = 0
            }
            s.place(at: CGPoint(x: x, y: y), proposal: ProposedViewSize(size))
            x += size.width + spacing
            rowHeight = max(rowHeight, size.height)
        }
    }
}
