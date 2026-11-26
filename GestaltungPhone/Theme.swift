import SwiftUI

/// The same validated palette the Mac dashboard uses, so the two read as one
/// system. Light and dark are separately chosen values, not a flip of each
/// other; the categorical slots passed the palette validator in both modes.
enum Viz {
    static let surface = dyn("#fcfcfb", "#1a1a19")
    static let plane = dyn("#f9f9f7", "#0d0d0d")
    static let inkPrimary = dyn("#0b0b0b", "#f0efec")
    static let inkSecondary = dyn("#52514e", "#c3c2b7")
    static let inkMuted = dyn("#898781", "#898781")
    static let grid = dyn("#e1e0d9", "#2c2c2a")
    static let hairline = dyn("#0b0b0b", "#ffffff").opacity(0.10)

    static let series1 = dyn("#2a78d6", "#3987e5")   // blue
    static let series2 = dyn("#eb6834", "#d95926")   // orange

    // Status — fixed, never themed, always shown with an icon and a word.
    static let good = Color(hex: "#0ca30c")
    static let warning = Color(hex: "#fab219")
    static let critical = Color(hex: "#d03b3b")

    static func dyn(_ light: String, _ dark: String) -> Color {
        Color(uiColor: UIColor { traits in
            UIColor(hex: traits.userInterfaceStyle == .dark ? dark : light)
        })
    }

    static func color(for signal: Signal) -> Color {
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
    init(hex: String) { self = Color(uiColor: UIColor(hex: hex)) }
}

extension UIColor {
    convenience init(hex: String) {
        var s = hex.trimmingCharacters(in: .whitespaces)
        if s.hasPrefix("#") { s.removeFirst() }
        var v: UInt64 = 0
        Scanner(string: s).scanHexInt64(&v)
        guard s.count == 6 else { self.init(white: 0, alpha: 1); return }
        self.init(red: CGFloat((v >> 16) & 0xff) / 255,
                  green: CGFloat((v >> 8) & 0xff) / 255,
                  blue: CGFloat(v & 0xff) / 255,
                  alpha: 1)
    }
}
