import SwiftUI
import Charts

/// Renders one section of the whole-website report, whatever it contains.
///
/// This view knows nothing about stock, revenue or traffic: the site decides
/// which figures a section holds and what to call them. That is deliberate —
/// a new measurement reaches the owner's hand as soon as the website deploys,
/// without a new build going through review.
///
/// There is exactly one exception, and it is named here so it cannot spread:
/// the "store" section offers a link into the catalogue browser. Browsing by
/// category, with a picture and an edit, needs a real screen rather than a
/// table of text, and a generic report cannot describe one.
struct ReportSectionView: View {
    let section: ReportSection
    /// Wider layouts get more tiles per row and a cap on text width.
    var wide = false

    private var columns: [GridItem] {
        Array(repeating: GridItem(.flexible(), spacing: 10), count: wide ? 4 : 2)
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                Text(section.blurb)
                    .font(.callout)
                    .foregroundStyle(Viz.inkSecondary)

                if section.key == "store" {
                    NavigationLink(value: RootView.Destination.products) {
                        HStack(spacing: 8) {
                            Image(systemName: "square.grid.2x2")
                            VStack(alignment: .leading, spacing: 1) {
                                Text("Browse every product").font(.callout.weight(.medium))
                                Text("Pick a category, see pictures, fix a name or a price")
                                    .font(.caption2)
                                    .foregroundStyle(Viz.inkMuted)
                            }
                            Spacer()
                            Image(systemName: "chevron.right").font(.caption).foregroundStyle(Viz.inkMuted)
                        }
                        .foregroundStyle(Viz.inkPrimary)
                        .padding(.horizontal, 12)
                        .padding(.vertical, 11)
                        .background(Viz.surface, in: RoundedRectangle(cornerRadius: 10))
                        .overlay(RoundedRectangle(cornerRadius: 10).stroke(Viz.grid))
                    }
                    .buttonStyle(.plain)
                }

                if !section.notes.isEmpty {
                    Card("What stands out") {
                        VStack(alignment: .leading, spacing: 7) {
                            ForEach(Array(section.notes.enumerated()), id: \.offset) { _, note in
                                HStack(alignment: .top, spacing: 7) {
                                    Circle().fill(Viz.series1).frame(width: 5, height: 5).padding(.top, 6)
                                    Text(note).font(.callout).foregroundStyle(Viz.inkPrimary)
                                }
                            }
                        }
                    }
                }

                if !section.tiles.isEmpty {
                    LazyVGrid(columns: columns, spacing: 10) {
                        ForEach(section.tiles) { tile in
                            // A tile the site gave a detail key becomes a way
                            // in; the rest stay plain numbers. Which tiles open
                            // is the site's decision, so it can change without
                            // a new build.
                            if let key = tile.detail, let detail = section.detail(key) {
                                NavigationLink(value: RootView.Destination.detail(section: section.key, key: detail.key)) {
                                    ReportTileView(tile: tile, opens: true)
                                }
                                .buttonStyle(.plain)
                            } else {
                                ReportTileView(tile: tile)
                            }
                        }
                    }
                }

                ForEach(section.series) { series in
                    Card(series.title, subtitle: subtitle(for: series)) {
                        SeriesChart(series: series)
                    }
                }

                ForEach(section.tables) { table in
                    Card(table.title) {
                        ReportTableView(table: table, sectionKey: section.key, details: section.details)
                    }
                }
            }
            .padding(14)
            .frame(maxWidth: wide ? 1100 : .infinity, alignment: .leading)
            .frame(maxWidth: .infinity)
        }
        .background(Viz.plane)
    }

    private func subtitle(for series: ReportSeries) -> String? {
        guard !series.isEmpty else { return "Nothing in this window." }
        let total = series.total
        let text = total == total.rounded()
            ? String(Int(total))
            : String(format: "%.2f", total)
        return "\(text) \(series.unit ?? "in all") over the window"
    }
}

// MARK: - Tile

struct ReportTileView: View {
    let tile: ReportTile
    /// Draws the chevron that says this number can be opened.
    var opens = false

    private var accent: Color {
        switch tile.toneValue {
        case .good: return Viz.good
        case .warn: return Viz.warning
        case .bad: return Viz.critical
        case .flat: return Viz.inkPrimary
        }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(tile.label)
                .font(.caption2)
                .foregroundStyle(Viz.inkSecondary)
                .lineLimit(2, reservesSpace: true)

            HStack(alignment: .firstTextBaseline, spacing: 5) {
                Text(tile.value)
                    .font(.system(size: 23, weight: .semibold))
                    .foregroundStyle(accent)
                    .lineLimit(1)
                    .minimumScaleFactor(0.5)
                if let delta = tile.delta {
                    // The arrow repeats the sign the text already carries, so
                    // the direction survives both colour blindness and a glance.
                    HStack(spacing: 1) {
                        if let up = tile.deltaIsUp {
                            Image(systemName: up ? "arrow.up" : "arrow.down").font(.system(size: 8, weight: .bold))
                        }
                        Text(delta).font(.caption2.weight(.medium))
                    }
                    .foregroundStyle(Viz.inkSecondary)
                }
            }

            if let hint = tile.hint {
                Text(hint).font(.caption2).foregroundStyle(Viz.inkMuted).lineLimit(2)
            }

            if opens {
                HStack(spacing: 2) {
                    Text("see the list").font(.caption2.weight(.medium))
                    Image(systemName: "chevron.right").font(.system(size: 8, weight: .bold))
                }
                .foregroundStyle(Viz.series1)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(12)
        .background(Viz.surface, in: RoundedRectangle(cornerRadius: 12))
        .overlay(RoundedRectangle(cornerRadius: 12).strokeBorder(Viz.hairline, lineWidth: 1))
        .accessibilityElement(children: .combine)
        .accessibilityLabel("\(tile.label): \(tile.value)\(tile.delta.map { ", change \($0)" } ?? "")")
        .accessibilityHint(opens ? "Opens the list behind this number." : "")
    }
}

// MARK: - Chart

/// One daily series, bars or a line. Touch and hold reads a day out.
struct SeriesChart: View {
    let series: ReportSeries
    var height: CGFloat = 140

    @State private var selected: ReportPoint?

    private var points: [ReportPoint] { series.points.filter { $0.date != nil } }

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Chart(points) { point in
                if series.isLine {
                    LineMark(x: .value("Day", point.date ?? Date(), unit: .day), y: .value("Value", point.y))
                        .interpolationMethod(.monotone)
                        .foregroundStyle(Viz.series1)
                    AreaMark(x: .value("Day", point.date ?? Date(), unit: .day), y: .value("Value", point.y))
                        .interpolationMethod(.monotone)
                        .foregroundStyle(.linearGradient(colors: [Viz.series1.opacity(0.28), Viz.series1.opacity(0.02)],
                                                         startPoint: .top, endPoint: .bottom))
                } else {
                    BarMark(x: .value("Day", point.date ?? Date(), unit: .day), y: .value("Value", point.y), width: .fixed(5))
                        .clipShape(UnevenRoundedRectangle(topLeadingRadius: 3, topTrailingRadius: 3))
                        .foregroundStyle(selected == nil || selected?.id == point.id ? Viz.series1 : Viz.series1.opacity(0.35))
                }
            }
            .chartYAxis {
                AxisMarks(position: .leading) { _ in
                    AxisGridLine().foregroundStyle(Viz.grid)
                    AxisValueLabel().foregroundStyle(Viz.inkMuted)
                }
            }
            .chartXAxis {
                AxisMarks(values: .stride(by: .day, count: 10)) { _ in
                    AxisGridLine().foregroundStyle(Viz.grid.opacity(0.5))
                    AxisValueLabel(format: .dateTime.day().month(.abbreviated)).foregroundStyle(Viz.inkMuted)
                }
            }
            .chartOverlay { proxy in
                GeometryReader { geo in
                    Rectangle().fill(.clear).contentShape(Rectangle())
                        // A press and hold reads a day out; a plain swipe is
                        // left alone so the page scrolls. A bare DragGesture
                        // here claimed every touch the moment it landed, which
                        // made the page feel stuck wherever a chart was.
                        .gesture(
                            LongPressGesture(minimumDuration: 0.18)
                                .sequenced(before: DragGesture(minimumDistance: 0))
                                .onChanged { phase in
                                    guard case .second(true, let drag?) = phase else { return }
                                    guard let plot = proxy.plotFrame else { return }
                                    let x = drag.location.x - geo[plot].origin.x
                                    guard let day: Date = proxy.value(atX: x) else { return }
                                    selected = points.min {
                                        abs(($0.date ?? .distantPast).timeIntervalSince(day))
                                            < abs(($1.date ?? .distantPast).timeIntervalSince(day))
                                    }
                                }
                                .onEnded { _ in selected = nil }
                        )
                }
            }
            .frame(height: height)

            // A reserved row, so the card does not jump when a day is held.
            HStack(spacing: 5) {
                if let selected, let date = selected.date {
                    Circle().fill(Viz.series1).frame(width: 6, height: 6)
                    Text("\(Fmt.day(date)) · \(readout(selected.y))")
                        .font(.caption2).foregroundStyle(Viz.inkPrimary)
                } else {
                    Text("Touch and hold the chart for a day's number.")
                        .font(.caption2).foregroundStyle(Viz.inkMuted)
                }
            }
            .frame(height: 13)
        }
    }

    private func readout(_ value: Double) -> String {
        let number = value == value.rounded() ? String(Int(value)) : String(format: "%.2f", value)
        guard let unit = series.unit, !unit.isEmpty else { return number }
        return "\(number) \(unit)"
    }
}

// MARK: - Table

struct ReportTableView: View {
    let table: ReportTable
    /// The section these rows belong to, when a row may open one of its lists.
    /// Left nil where there is nothing to push — a detail's own table, or a
    /// preview.
    var sectionKey: String?
    /// The lists a row may open. A link whose key is not in here is ignored, so
    /// a site that sends a key the app cannot resolve leaves a plain row rather
    /// than a button that does nothing.
    var details: [ReportDetail] = []

    /// True when at least one row opens. The header and every row then reserve
    /// the chevron's width, so a table with links keeps its columns in line
    /// with one without.
    private var opens: Bool {
        guard sectionKey != nil, table.links?.contains(where: { $0 != nil }) == true else { return false }
        return true
    }

    var body: some View {
        if table.rows.isEmpty {
            Text(table.empty ?? "Nothing yet.")
                .font(.caption)
                .foregroundStyle(Viz.inkMuted)
                .frame(maxWidth: .infinity, alignment: .leading)
        } else {
            VStack(spacing: 0) {
                if !table.columns.isEmpty {
                    row(table.columns, header: true)
                    Divider().overlay(Viz.hairline)
                }
                ForEach(Array(table.rows.enumerated()), id: \.offset) { index, cells in
                    if let target = destination(at: index) {
                        NavigationLink(value: target) {
                            row(cells, header: false, chevron: true)
                        }
                        .buttonStyle(.plain)
                    } else {
                        row(cells, header: false)
                    }
                    if index < table.rows.count - 1 {
                        Divider().overlay(Viz.hairline.opacity(0.5))
                    }
                }
            }
        }
    }

    private func destination(at index: Int) -> RootView.Destination? {
        guard let sectionKey, let key = table.link(at: index), details.contains(where: { $0.key == key }) else { return nil }
        return .detail(section: sectionKey, key: key)
    }

    /// The first column is the name and takes the room that is left; the rest
    /// are numbers and get a fixed, right-set column so the digits line up.
    @ViewBuilder
    private func row(_ cells: [String], header: Bool, chevron: Bool = false) -> some View {
        HStack(alignment: .top, spacing: 8) {
            ForEach(Array(cells.enumerated()), id: \.offset) { index, cell in
                let numeric = table.isNumeric(index)
                Text(cell)
                    .font(header ? .caption2.weight(.semibold) : (numeric ? .caption.monospacedDigit() : .caption))
                    .foregroundStyle(header ? Viz.inkSecondary : Viz.inkPrimary)
                    .multilineTextAlignment(numeric ? .trailing : .leading)
                    .lineLimit(2)
                    .frame(maxWidth: index == 0 ? .infinity : 86,
                           alignment: index == 0 ? .leading : .trailing)
                    .environment(\.layoutDirection, index == 0 && Lang.isMostlyArabic(cell) ? .rightToLeft : .leftToRight)
            }
            if opens {
                Image(systemName: "chevron.right")
                    .font(.caption2.weight(.semibold))
                    .foregroundStyle(chevron ? Viz.inkMuted : .clear)
                    .frame(width: 10)
            }
        }
        .padding(.vertical, 6)
        .contentShape(Rectangle())
    }
}

// MARK: - What is behind a tile

/// The rows that make one tile's number up: which orders are open, who left a
/// basket. The site decides the columns and the wording, exactly as it does for
/// a section, so a new list needs no new build.
struct ReportDetailView: View {
    let section: ReportSection
    let detail: ReportDetail
    var wide = false

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                if let blurb = detail.blurb, !blurb.isEmpty {
                    Text(blurb)
                        .font(.callout)
                        .foregroundStyle(Viz.inkSecondary)
                }

                Card {
                    ReportTableView(table: detail.table, sectionKey: section.key, details: section.details)
                }

                if detail.rows.count >= 100 {
                    Text("The first 100 are shown.")
                        .font(.caption)
                        .foregroundStyle(Viz.inkMuted)
                }

                Text("From \(section.title).")
                    .font(.caption2)
                    .foregroundStyle(Viz.inkMuted)
            }
            .padding(14)
            .frame(maxWidth: wide ? 1100 : .infinity, alignment: .leading)
        }
        .background(Viz.plane)
        .navigationTitle(detail.title)
        .navigationBarTitleDisplayMode(.inline)
    }
}
