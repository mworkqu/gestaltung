import SwiftUI
import AppKit

/// Colour tokens from the validated reference palette. Light and dark are both
/// *selected* values — dark is not an automatic flip of light. The categorical
/// slots were checked with the palette validator (all-pairs, both modes) before
/// being used here; charts stay within the first two or three slots.
enum Viz {
    // Surfaces & ink
    static let surface = dyn("#fcfcfb", "#1a1a19")
    static let plane = dyn("#f9f9f7", "#0d0d0d")
    static let inkPrimary = dyn("#0b0b0b", "#f0efec")
    static let inkSecondary = dyn("#52514e", "#c3c2b7")
    static let inkMuted = dyn("#898781", "#898781")
    static let grid = dyn("#e1e0d9", "#2c2c2a")
    static let baseline = dyn("#c3c2b7", "#383835")
    static let hairline = dyn("#0b0b0b", "#ffffff").opacity(0.10)

    // Categorical slots 1–3 (all-pairs validated in both modes)
    static let series1 = dyn("#2a78d6", "#3987e5")   // blue
    static let series2 = dyn("#eb6834", "#d95926")   // orange
    static let series3 = dyn("#1baf7a", "#199e70")   // aqua — sub-3:1 on light,
                                                     // always shipped with a text label

    // Status — fixed, never themed, always paired with an icon + label
    static let good = Color(hex: "#0ca30c")
    static let warning = Color(hex: "#fab219")
    static let serious = Color(hex: "#ec835a")
    static let critical = Color(hex: "#d03b3b")

    static func dyn(_ light: String, _ dark: String) -> Color {
        Color(nsColor: NSColor(name: nil) { appearance in
            let isDark = appearance.bestMatch(from: [.aqua, .darkAqua]) == .darkAqua
            return NSColor(hex: isDark ? dark : light)
        })
    }

    /// Colour for an idea signal. Each use also carries the signal's icon and
    /// its name, so the colour never has to carry the meaning on its own.
    static func color(for signal: IdeaSignal) -> Color {
        switch signal {
        case .committed: return good
        case .healthy: return series1
        case .attention: return critical
        case .stalled: return warning
        case .justStarted: return inkMuted
        }
    }
}

extension Color {
    init(hex: String) { self = Color(nsColor: NSColor(hex: hex)) }
}

extension NSColor {
    convenience init(hex: String) {
        var s = hex.trimmingCharacters(in: .whitespaces)
        if s.hasPrefix("#") { s.removeFirst() }
        var v: UInt64 = 0
        Scanner(string: s).scanHexInt64(&v)
        let r, g, b: Double
        if s.count == 6 {
            r = Double((v >> 16) & 0xff) / 255
            g = Double((v >> 8) & 0xff) / 255
            b = Double(v & 0xff) / 255
        } else {
            r = 0; g = 0; b = 0
        }
        self.init(srgbRed: r, green: g, blue: b, alpha: 1)
    }
}

// MARK: - Formatting

enum Fmt {
    static func relative(_ date: Date?) -> String {
        guard let date else { return "—" }
        let f = RelativeDateTimeFormatter()
        f.unitsStyle = .abbreviated
        return f.localizedString(for: date, relativeTo: Date())
    }

    static func dateTime(_ date: Date?) -> String {
        guard let date else { return "—" }
        let f = DateFormatter()
        f.dateStyle = .medium
        f.timeStyle = .short
        return f.string(from: date)
    }

    static func day(_ date: Date) -> String {
        let f = DateFormatter()
        f.dateFormat = "d MMM"
        return f.string(from: date)
    }

    static func usd(_ v: Double) -> String {
        v == 0 ? "$0.00" : String(format: v < 1 ? "$%.4f" : "$%.2f", v)
    }

    static func qar(_ v: Double?) -> String {
        guard let v else { return "—" }
        return String(format: "%.0f QAR", v)
    }

    static func bytes(_ n: Int64) -> String {
        let f = ByteCountFormatter()
        f.countStyle = .file
        return f.string(fromByteCount: n)
    }
}
