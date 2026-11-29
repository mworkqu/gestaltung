import SwiftUI
import Charts

// MARK: - Layout pieces

struct Card<Content: View>: View {
    var title: String?
    var subtitle: String?
    var trailing: AnyView?
    @ViewBuilder var content: () -> Content

    init(_ title: String? = nil, subtitle: String? = nil,
         trailing: AnyView? = nil, @ViewBuilder content: @escaping () -> Content) {
        self.title = title
        self.subtitle = subtitle
        self.trailing = trailing
        self.content = content
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            if title != nil || trailing != nil {
                HStack(alignment: .firstTextBaseline) {
                    VStack(alignment: .leading, spacing: 2) {
                        if let title {
                            Text(title).font(.headline).foregroundStyle(Viz.inkPrimary)
                        }
                        if let subtitle {
                            Text(subtitle).font(.caption).foregroundStyle(Viz.inkSecondary)
                        }
                    }
                    Spacer()
                    if let trailing { trailing }
                }
            }
            content()
        }
        .padding(16)
        .background(Viz.surface, in: RoundedRectangle(cornerRadius: 12))
        .overlay(RoundedRectangle(cornerRadius: 12).strokeBorder(Viz.hairline, lineWidth: 1))
    }
}

/// A single headline number. No plot, so no hover layer — by design.
struct StatTile: View {
    let label: String
    let value: String
    var hint: String?
    var accent: Color = Viz.inkPrimary
    var icon: String?

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(spacing: 6) {
                if let icon {
                    Image(systemName: icon).font(.caption).foregroundStyle(accent)
                }
                Text(label)
                    .font(.caption)
                    .foregroundStyle(Viz.inkSecondary)
                    .lineLimit(1)
            }
            Text(value)
                .font(.system(size: 26, weight: .semibold))
                .foregroundStyle(accent)
                .lineLimit(1)
                .minimumScaleFactor(0.6)
            if let hint {
                Text(hint).font(.caption2).foregroundStyle(Viz.inkMuted).lineLimit(2)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(14)
        .background(Viz.surface, in: RoundedRectangle(cornerRadius: 12))
        .overlay(RoundedRectangle(cornerRadius: 12).strokeBorder(Viz.hairline, lineWidth: 1))
    }
}

/// Status chip: icon + name + colour, so identity is never colour alone.
struct SignalBadge: View {
    let signal: IdeaSignal
    var compact = false

    var body: some View {
        HStack(spacing: 5) {
            Image(systemName: signal.symbol).font(.caption2)
            Text(signal.rawValue).font(compact ? .caption2 : .caption).fontWeight(.medium)
        }
        .foregroundStyle(Viz.color(for: signal))
        .padding(.horizontal, 8)
        .padding(.vertical, 3)
        .background(Viz.color(for: signal).opacity(0.12), in: Capsule())
    }
}

struct Pill: View {
    let text: String
    var icon: String?
    var color: Color = Viz.inkSecondary

    var body: some View {
        HStack(spacing: 4) {
            if let icon { Image(systemName: icon).font(.caption2) }
            Text(text).font(.caption2)
        }
        .foregroundStyle(color)
        .padding(.horizontal, 7)
        .padding(.vertical, 2)
        .background(color.opacity(0.10), in: Capsule())
    }
}

/// Text that flips to right-to-left when its content is Arabic — the site is
/// bilingual, and a brief written in Arabic must read correctly here too.
struct BiText: View {
    let text: String
    var font: Font = .body
    var color: Color = Viz.inkPrimary

    var body: some View {
        let rtl = Lang.isMostlyArabic(text)
        Text(text)
            .font(font)
            .foregroundStyle(color)
            .multilineTextAlignment(rtl ? .trailing : .leading)
            .frame(maxWidth: .infinity, alignment: rtl ? .trailing : .leading)
            .environment(\.layoutDirection, rtl ? .rightToLeft : .leftToRight)
            .textSelection(.enabled)
    }
}

struct KeyValue: View {
    let key: String
    let value: String
    var valueColor: Color = Viz.inkPrimary
    var mono = false

    var body: some View {
        HStack(alignment: .top, spacing: 10) {
            Text(key)
                .font(.caption)
                .foregroundStyle(Viz.inkSecondary)
                .frame(width: 132, alignment: .leading)
            Text(value)
                .font(mono ? .system(.caption, design: .monospaced) : .caption)
                .foregroundStyle(valueColor)
                .frame(maxWidth: .infinity, alignment: .leading)
                .textSelection(.enabled)
        }
    }
}

struct EmptyHint: View {
    let text: String
    var body: some View {
        Text(text)
            .font(.caption)
            .foregroundStyle(Viz.inkMuted)
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.vertical, 8)
    }
}

// MARK: - Charts

/// One series of daily counts. A single series needs no legend — the card title
/// names it. Bars are thin with rounded tops anchored to the baseline, grid and
/// axis recessive, and every bar has a hover tooltip.
struct DailyBars: View {
    let points: [DayPoint]
    var color: Color = Viz.series1
    var height: CGFloat = 150

    @State private var hovered: DayPoint?

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Chart {
                ForEach(points) { p in
                    BarMark(
                        x: .value("Day", p.day, unit: .day),
                        y: .value("Count", p.count),
                        width: .fixed(7)
                    )
                    .clipShape(UnevenRoundedRectangle(topLeadingRadius: 4, topTrailingRadius: 4))
                    .foregroundStyle(hovered == nil || hovered?.id == p.id ? color : color.opacity(0.35))
                }
                if let hovered {
                    RuleMark(x: .value("Day", hovered.day, unit: .day))
                        .foregroundStyle(Viz.baseline.opacity(0.6))
                        .lineStyle(StrokeStyle(lineWidth: 1))
                }
            }
            .chartYAxis {
                AxisMarks(position: .leading) { _ in
                    AxisGridLine().foregroundStyle(Viz.grid)
                    AxisValueLabel().foregroundStyle(Viz.inkMuted)
                }
            }
            .chartXAxis {
                AxisMarks(values: .stride(by: .day, count: 7)) { _ in
                    AxisGridLine().foregroundStyle(Viz.grid.opacity(0.5))
                    AxisValueLabel(format: .dateTime.day().month(.abbreviated))
                        .foregroundStyle(Viz.inkMuted)
                }
            }
            .chartOverlay { proxy in
                GeometryReader { geo in
                    Rectangle().fill(.clear).contentShape(Rectangle())
                        .onContinuousHover { phase in
                            switch phase {
                            case .active(let location):
                                guard let plot = proxy.plotFrame else { hovered = nil; return }
                                let x = location.x - geo[plot].origin.x
                                guard let day: Date = proxy.value(atX: x) else { hovered = nil; return }
                                let cal = Calendar.current
                                hovered = points.min {
                                    abs($0.day.timeIntervalSince(day)) < abs($1.day.timeIntervalSince(day))
                                }.flatMap { cal.isDate($0.day, equalTo: day, toGranularity: .day) || true ? $0 : nil }
                            case .ended:
                                hovered = nil
                            }
                        }
                }
            }
            .frame(height: height)

            // Tooltip line: a reserved row, so the chart does not jump on hover.
            HStack(spacing: 6) {
                if let hovered {
                    Circle().fill(color).frame(width: 7, height: 7)
                    Text("\(Fmt.day(hovered.day)) · \(hovered.count)")
                        .font(.caption).foregroundStyle(Viz.inkPrimary)
                } else {
                    Text("Hover a bar for its day and count.")
                        .font(.caption).foregroundStyle(Viz.inkMuted)
                }
            }
            .frame(height: 14)
        }
    }
}

/// Horizontal breakdown by state. Each row is icon + name + count + bar, so the
/// colour is decoration on top of a label that already says everything.
struct SignalBreakdown: View {
    let counts: [(IdeaSignal, Int)]

    private var total: Int { max(1, counts.reduce(0) { $0 + $1.1 }) }

    var body: some View {
        VStack(spacing: 8) {
            ForEach(counts, id: \.0) { signal, n in
                HStack(spacing: 10) {
                    Image(systemName: signal.symbol)
                        .font(.caption)
                        .foregroundStyle(Viz.color(for: signal))
                        .frame(width: 16)
                    Text(signal.rawValue)
                        .font(.caption)
                        .foregroundStyle(Viz.inkPrimary)
                        .frame(width: 110, alignment: .leading)
                    GeometryReader { geo in
                        ZStack(alignment: .leading) {
                            RoundedRectangle(cornerRadius: 4).fill(Viz.grid).frame(height: 8)
                            RoundedRectangle(cornerRadius: 4)
                                .fill(Viz.color(for: signal))
                                .frame(width: max(n == 0 ? 0 : 6,
                                                  geo.size.width * CGFloat(n) / CGFloat(total)),
                                       height: 8)
                        }
                        .frame(maxHeight: .infinity, alignment: .center)
                    }
                    .frame(height: 14)
                    Text("\(n)")
                        .font(.caption.monospacedDigit())
                        .foregroundStyle(Viz.inkSecondary)
                        .frame(width: 28, alignment: .trailing)
                }
            }
        }
    }
}
