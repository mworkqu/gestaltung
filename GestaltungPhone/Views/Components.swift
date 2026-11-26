import SwiftUI
import Charts

struct Card<Content: View>: View {
    var title: String?
    var subtitle: String?
    @ViewBuilder var content: () -> Content

    init(_ title: String? = nil, subtitle: String? = nil, @ViewBuilder content: @escaping () -> Content) {
        self.title = title
        self.subtitle = subtitle
        self.content = content
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            if title != nil || subtitle != nil {
                VStack(alignment: .leading, spacing: 2) {
                    if let title { Text(title).font(.headline).foregroundStyle(Viz.inkPrimary) }
                    if let subtitle { Text(subtitle).font(.caption).foregroundStyle(Viz.inkSecondary) }
                }
            }
            content()
        }
        .padding(14)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Viz.surface, in: RoundedRectangle(cornerRadius: 14))
        .overlay(RoundedRectangle(cornerRadius: 14).strokeBorder(Viz.hairline, lineWidth: 1))
    }
}

struct StatTile: View {
    let label: String
    let value: String
    var hint: String?
    var accent: Color = Viz.inkPrimary
    var icon: String?

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack(spacing: 5) {
                if let icon { Image(systemName: icon).font(.caption2).foregroundStyle(accent) }
                Text(label).font(.caption2).foregroundStyle(Viz.inkSecondary).lineLimit(1)
            }
            Text(value)
                .font(.system(size: 24, weight: .semibold))
                .foregroundStyle(accent)
                .lineLimit(1)
                .minimumScaleFactor(0.5)
            if let hint {
                Text(hint).font(.caption2).foregroundStyle(Viz.inkMuted).lineLimit(2)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(12)
        .background(Viz.surface, in: RoundedRectangle(cornerRadius: 12))
        .overlay(RoundedRectangle(cornerRadius: 12).strokeBorder(Viz.hairline, lineWidth: 1))
    }
}

struct SignalBadge: View {
    let signal: Signal
    var body: some View {
        HStack(spacing: 4) {
            Image(systemName: signal.symbol).font(.caption2)
            Text(signal.label).font(.caption2).fontWeight(.medium)
        }
        .foregroundStyle(Viz.color(for: signal))
        .padding(.horizontal, 7)
        .padding(.vertical, 3)
        .background(Viz.color(for: signal).opacity(0.12), in: Capsule())
    }
}

struct Pill: View {
    let text: String
    var icon: String?
    var color: Color = Viz.inkSecondary
    var body: some View {
        HStack(spacing: 3) {
            if let icon { Image(systemName: icon).font(.system(size: 9)) }
            Text(text).font(.caption2)
        }
        .foregroundStyle(color)
        .padding(.horizontal, 6)
        .padding(.vertical, 2)
        .background(color.opacity(0.10), in: Capsule())
    }
}

/// Text that flips to right-to-left when its content is Arabic.
struct BiText: View {
    let text: String
    var font: Font = .body
    var color: Color = Viz.inkPrimary
    var lineLimit: Int?

    var body: some View {
        let rtl = Lang.isMostlyArabic(text)
        Text(text)
            .font(font)
            .foregroundStyle(color)
            .multilineTextAlignment(rtl ? .trailing : .leading)
            .frame(maxWidth: .infinity, alignment: rtl ? .trailing : .leading)
            .environment(\.layoutDirection, rtl ? .rightToLeft : .leftToRight)
            .lineLimit(lineLimit)
            .textSelection(.enabled)
    }
}

struct KeyValue: View {
    let key: String
    let value: String
    var valueColor: Color = Viz.inkPrimary
    var body: some View {
        HStack(alignment: .top, spacing: 8) {
            Text(key).font(.caption).foregroundStyle(Viz.inkSecondary)
                .frame(width: 104, alignment: .leading)
            Text(value).font(.caption).foregroundStyle(valueColor)
                .frame(maxWidth: .infinity, alignment: .leading)
        }
    }
}

/// One series of daily counts. A single series carries no legend — the card
/// title names it. Tapping a bar shows that day's number.
struct DailyBars: View {
    let points: [DayPoint]
    var color: Color = Viz.series1
    var height: CGFloat = 130

    @State private var selected: DayPoint?

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Chart(points) { p in
                BarMark(
                    x: .value("Day", p.date ?? Date(), unit: .day),
                    y: .value("Count", p.count),
                    width: .fixed(5)
                )
                .clipShape(UnevenRoundedRectangle(topLeadingRadius: 3, topTrailingRadius: 3))
                .foregroundStyle(selected == nil || selected?.id == p.id ? color : color.opacity(0.35))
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
                    AxisValueLabel(format: .dateTime.day().month(.abbreviated))
                        .foregroundStyle(Viz.inkMuted)
                }
            }
            .chartOverlay { proxy in
                GeometryReader { geo in
                    Rectangle().fill(.clear).contentShape(Rectangle())
                        .gesture(DragGesture(minimumDistance: 0)
                            .onChanged { value in
                                guard let plot = proxy.plotFrame else { return }
                                let x = value.location.x - geo[plot].origin.x
                                guard let day: Date = proxy.value(atX: x) else { return }
                                selected = points.min {
                                    abs(($0.date ?? .distantPast).timeIntervalSince(day))
                                        < abs(($1.date ?? .distantPast).timeIntervalSince(day))
                                }
                            }
                            .onEnded { _ in selected = nil })
                }
            }
            .frame(height: height)

            // Reserved row, so the card does not jump when a bar is held.
            HStack(spacing: 5) {
                if let selected, let d = selected.date {
                    Circle().fill(color).frame(width: 6, height: 6)
                    Text("\(Fmt.day(d)) · \(selected.count)").font(.caption2).foregroundStyle(Viz.inkPrimary)
                } else {
                    Text("Touch and hold the chart for a day's number.")
                        .font(.caption2).foregroundStyle(Viz.inkMuted)
                }
            }
            .frame(height: 13)
        }
    }
}

/// States as rows: icon, name, count, bar. The colour decorates a label that
/// already says everything.
struct SignalBreakdown: View {
    let counts: [(Signal, Int)]
    var onTap: ((Signal) -> Void)?

    private var total: Int { max(1, counts.reduce(0) { $0 + $1.1 }) }

    var body: some View {
        VStack(spacing: 7) {
            ForEach(counts, id: \.0) { signal, n in
                Button {
                    onTap?(signal)
                } label: {
                    HStack(spacing: 8) {
                        Image(systemName: signal.symbol)
                            .font(.caption2)
                            .foregroundStyle(Viz.color(for: signal))
                            .frame(width: 14)
                        Text(signal.label)
                            .font(.caption)
                            .foregroundStyle(Viz.inkPrimary)
                            .frame(width: 92, alignment: .leading)
                        GeometryReader { geo in
                            ZStack(alignment: .leading) {
                                RoundedRectangle(cornerRadius: 3).fill(Viz.grid).frame(height: 7)
                                RoundedRectangle(cornerRadius: 3)
                                    .fill(Viz.color(for: signal))
                                    .frame(width: max(n == 0 ? 0 : 5,
                                                      geo.size.width * CGFloat(n) / CGFloat(total)),
                                           height: 7)
                            }
                            .frame(maxHeight: .infinity, alignment: .center)
                        }
                        .frame(height: 12)
                        Text("\(n)")
                            .font(.caption.monospacedDigit())
                            .foregroundStyle(Viz.inkSecondary)
                            .frame(width: 24, alignment: .trailing)
                    }
                }
                .buttonStyle(.plain)
            }
        }
    }
}

struct ErrorBanner: View {
    let message: String
    var retry: (() -> Void)?

    var body: some View {
        HStack(alignment: .top, spacing: 8) {
            Image(systemName: "exclamationmark.triangle.fill").foregroundStyle(Viz.critical)
            VStack(alignment: .leading, spacing: 4) {
                Text(message).font(.caption).foregroundStyle(Viz.inkPrimary)
                if let retry {
                    Button("Try again", action: retry).font(.caption.weight(.medium))
                }
            }
        }
        .padding(12)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Viz.critical.opacity(0.08), in: RoundedRectangle(cornerRadius: 12))
    }
}
