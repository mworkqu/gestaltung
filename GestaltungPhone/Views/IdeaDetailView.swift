import SwiftUI

/// One idea in full: what they wrote, what they answered, what came out, and
/// whether it is going well.
struct IdeaDetailView: View {
    let store: Store
    let idea: IdeaSummary
    /// True when shown beside the list on iPad, where the list owns the
    /// navigation bar and this view must not claim its title.
    var embedded = false
    @State private var showRule = false

    private var detail: IdeaDetail? { store.detail(for: idea.id) }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 12) {
                header
                verdict
                written

                if let d = detail {
                    if !d.answers.isEmpty { answers(d) }
                    produced(d)
                    if !d.checks.isEmpty { checks(d) }
                    if !d.designs.isEmpty { designs(d) }
                    if !d.runs.isEmpty { runs(d) }
                    if !d.events.isEmpty { timeline(d) }
                    if let inq = d.inquiry { inquiry(inq) }
                } else if let err = store.detailError {
                    ErrorBanner(message: err) { Task { await store.loadDetail(id: idea.id) } }
                } else {
                    HStack(spacing: 8) {
                        ProgressView().controlSize(.small)
                        Text("Loading the full story…").font(.caption).foregroundStyle(Viz.inkSecondary)
                    }
                    .padding(.vertical, 10)
                }
            }
            .padding(14)
        }
        .background(Viz.plane)
        .navigationTitle(embedded ? "" : "Idea")
        .navigationBarTitleDisplayMode(.inline)
        .task { await store.loadDetail(id: idea.id) }
    }

    private var header: some View {
        VStack(alignment: .leading, spacing: 7) {
            BiText(text: idea.name, font: .title3.weight(.semibold))
            HStack(spacing: 5) {
                SignalBadge(signal: idea.signal)
                if let s = idea.stage { Pill(text: s, icon: "flag") }
                if let s = idea.status { Pill(text: s, icon: "circle.dashed") }
                if let r = idea.buildRoute { Pill(text: r, icon: "hammer", color: Viz.good) }
            }
            VStack(alignment: .leading, spacing: 2) {
                if let owner = idea.owner {
                    Label(owner, systemImage: "person").font(.caption).foregroundStyle(Viz.inkSecondary)
                }
                Label("started \(Fmt.dateTime(idea.created))", systemImage: "calendar")
                    .font(.caption).foregroundStyle(Viz.inkSecondary)
                Label("touched \(Fmt.relative(idea.updated))", systemImage: "clock")
                    .font(.caption).foregroundStyle(Viz.inkSecondary)
            }
        }
    }

    private var verdict: some View {
        Card("Is it good?", subtitle: "Worked out from the numbers below — not something the site stores.") {
            VStack(alignment: .leading, spacing: 8) {
                HStack(spacing: 8) {
                    Image(systemName: idea.signal.symbol)
                        .font(.title3).foregroundStyle(Viz.color(for: idea.signal))
                    Text(idea.signal.label)
                        .font(.headline).foregroundStyle(Viz.color(for: idea.signal))
                }
                ForEach(idea.reasons, id: \.self) { r in
                    HStack(alignment: .top, spacing: 5) {
                        Text("•").foregroundStyle(Viz.inkMuted)
                        Text(r).font(.caption).foregroundStyle(Viz.inkSecondary)
                    }
                }
                Divider().overlay(Viz.hairline)
                HStack(spacing: 16) {
                    MiniStat(label: "passed", value: "\(idea.checksPassed)", color: Viz.good)
                    MiniStat(label: "failed", value: "\(idea.checksFailed)",
                             color: idea.checksFailed > 0 ? Viz.critical : Viz.inkSecondary)
                    MiniStat(label: "AI steps", value: "\(idea.aiRuns)", color: Viz.inkPrimary)
                    MiniStat(label: "AI errors", value: "\(idea.aiFailures)",
                             color: idea.aiFailures > 0 ? Viz.critical : Viz.inkSecondary)
                    MiniStat(label: "turns", value: "\(idea.chatTurns)", color: Viz.inkPrimary)
                }
                Button(showRule ? "Hide how this is decided" : "How is this decided?") {
                    showRule.toggle()
                }
                .font(.caption)
                if showRule, let rule = store.summary?.signalRule {
                    Text(rule)
                        .font(.caption2.monospaced())
                        .foregroundStyle(Viz.inkSecondary)
                        .padding(10)
                        .background(Viz.plane, in: RoundedRectangle(cornerRadius: 8))
                }
            }
        }
    }

    private var written: some View {
        Card("What they wrote", subtitle: "The idea in the customer's own words.") {
            if let wrote = idea.writtenIdea {
                BiText(text: wrote, font: .callout)
            } else {
                Text("They never typed a brief.").font(.caption).foregroundStyle(Viz.inkMuted)
            }
        }
    }

    private func answers(_ d: IdeaDetail) -> some View {
        Card("What they answered", subtitle: "\(d.answers.count) answers from the Studio chat.") {
            VStack(alignment: .leading, spacing: 9) {
                ForEach(d.answers) { a in
                    VStack(alignment: .leading, spacing: 2) {
                        Text(a.pretty).font(.caption.weight(.medium)).foregroundStyle(Viz.series1)
                        BiText(text: a.value, font: .callout)
                    }
                }
            }
        }
    }

    private func produced(_ d: IdeaDetail) -> some View {
        Card("What came out of it", subtitle: "What the system understood and made.") {
            VStack(alignment: .leading, spacing: 9) {
                if let one = d.oneLine {
                    VStack(alignment: .leading, spacing: 2) {
                        Text("In one line").font(.caption).foregroundStyle(Viz.inkSecondary)
                        BiText(text: one, font: .callout.weight(.medium))
                    }
                }
                if let goal = d.goal {
                    VStack(alignment: .leading, spacing: 2) {
                        Text("Goal as understood").font(.caption).foregroundStyle(Viz.inkSecondary)
                        BiText(text: goal, font: .callout)
                    }
                }
                Divider().overlay(Viz.hairline)
                let items: [(String, Bool, String)] = [
                    ("Spec", d.has.spec, "doc.text"),
                    ("Components (\(d.components))", d.components > 0, "cpu"),
                    ("Wiring", d.has.wiring, "bolt"),
                    ("Enclosure", d.has.enclosure, "cube"),
                    ("Firmware", d.has.firmware, "chevron.left.forwardslash.chevron.right"),
                    ("Bill of materials", d.has.bom, "list.bullet.rectangle"),
                ]
                WrapPills(items: items)
            }
        }
    }

    private func checks(_ d: IdeaDetail) -> some View {
        Card("Design checks", subtitle: "The safety and sanity checks, in plain words.") {
            VStack(alignment: .leading, spacing: 8) {
                ForEach(d.checks) { c in
                    HStack(alignment: .top, spacing: 7) {
                        Image(systemName: c.ok ? "checkmark.circle.fill" : "exclamationmark.triangle.fill")
                            .font(.caption).foregroundStyle(c.ok ? Viz.good : Viz.warning)
                        BiText(text: c.text, font: .callout)
                    }
                }
                Text("A failed check is often the system adding a part or warning about wiring — worth reading, not always a problem.")
                    .font(.caption2).foregroundStyle(Viz.inkMuted)
            }
        }
    }

    private func designs(_ d: IdeaDetail) -> some View {
        Card("Designs offered", subtitle: "\(d.designs.count) concepts generated.") {
            VStack(alignment: .leading, spacing: 9) {
                ForEach(d.designs) { design in
                    VStack(alignment: .leading, spacing: 3) {
                        HStack(spacing: 5) {
                            Text(design.archetype.replacingOccurrences(of: "_", with: " "))
                                .font(.callout.weight(.medium))
                            Pill(text: design.status,
                                 icon: design.status == "ready" ? "checkmark" : "clock",
                                 color: design.status == "ready" ? Viz.good : Viz.warning)
                        }
                        if let en = design.whyEn { BiText(text: en, font: .caption, color: Viz.inkSecondary) }
                        if let ar = design.whyAr { BiText(text: ar, font: .caption, color: Viz.inkSecondary) }
                    }
                    .padding(10)
                    .background(Viz.plane, in: RoundedRectangle(cornerRadius: 10))
                }
            }
        }
    }

    private func runs(_ d: IdeaDetail) -> some View {
        Card("AI steps", subtitle: "Newest first.") {
            VStack(alignment: .leading, spacing: 6) {
                ForEach(d.runs.prefix(20)) { r in
                    VStack(alignment: .leading, spacing: 2) {
                        HStack(spacing: 6) {
                            Image(systemName: r.failed ? "xmark.circle.fill" : "checkmark.circle.fill")
                                .font(.caption2).foregroundStyle(r.failed ? Viz.critical : Viz.good)
                            Text(r.feature).font(.caption.weight(.medium))
                            Text(r.outcome).font(.caption)
                                .foregroundStyle(r.failed ? Viz.critical : Viz.inkSecondary)
                            Spacer()
                            Text(Fmt.relative(r.date)).font(.caption2).foregroundStyle(Viz.inkMuted)
                        }
                        if let e = r.error, !e.isEmpty {
                            Text(e).font(.caption2.monospaced()).foregroundStyle(Viz.critical)
                                .padding(.leading, 18)
                        }
                    }
                }
            }
        }
    }

    private func timeline(_ d: IdeaDetail) -> some View {
        Card("What happened", subtitle: "\(d.events.count) events.") {
            VStack(alignment: .leading, spacing: 7) {
                ForEach(d.events.prefix(25)) { e in
                    HStack(spacing: 8) {
                        Circle().fill(Viz.series1).frame(width: 5, height: 5)
                        Text(e.pretty).font(.caption.weight(.medium)).foregroundStyle(Viz.inkPrimary)
                        Spacer()
                        Text(Fmt.relative(e.date)).font(.caption2).foregroundStyle(Viz.inkMuted)
                    }
                }
            }
        }
    }

    private func inquiry(_ i: InquiryInfo) -> some View {
        Card("Enquiry and quote", subtitle: "What came through the form.") {
            VStack(alignment: .leading, spacing: 5) {
                KeyValue(key: "From", value: i.name ?? "—")
                KeyValue(key: "Status", value: i.status ?? "—")
                KeyValue(key: "Quoted", value: Fmt.qar(i.quoteQar),
                         valueColor: i.quoteQar != nil ? Viz.good : Viz.inkSecondary)
            }
        }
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

private struct WrapPills: View {
    let items: [(String, Bool, String)]
    var body: some View {
        FlowLayout(spacing: 5) {
            ForEach(items, id: \.0) { name, present, icon in
                Pill(text: name, icon: present ? icon : "minus",
                     color: present ? Viz.good : Viz.inkMuted)
                    .opacity(present ? 1 : 0.55)
            }
        }
    }
}

/// A small flow layout — enough for a row of pills that wraps.
struct FlowLayout: Layout {
    var spacing: CGFloat = 5

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let maxWidth = proposal.width ?? 360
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
