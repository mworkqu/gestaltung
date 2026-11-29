import Foundation

// The shapes /api/mobile/summary answers with. These mirror lib/mobile/summary.ts
// on the website; every field is optional-tolerant where the server may send
// null, so a missing field degrades one row instead of failing the whole load.

enum Signal: String, Codable, Sendable, CaseIterable {
    case committed, healthy, attention, stalled
    case justStarted = "just_started"

    var label: String {
        switch self {
        case .committed: return "Committed"
        case .healthy: return "Looking good"
        case .attention: return "Needs a look"
        case .stalled: return "Stalled"
        case .justStarted: return "Just started"
        }
    }

    var symbol: String {
        switch self {
        case .committed: return "checkmark.seal.fill"
        case .healthy: return "checkmark.circle.fill"
        case .attention: return "exclamationmark.triangle.fill"
        case .stalled: return "moon.zzz.fill"
        case .justStarted: return "sparkles"
        }
    }
}

struct Totals: Codable, Sendable {
    var ideas = 0
    var needAttention = 0
    var committed = 0
    var stalled = 0
    var people = 0
    var inquiries = 0
    var quoted = 0
    var aiRuns = 0
    var aiFailures = 0
    var costUsd30d: Double = 0
}

struct DayPoint: Codable, Sendable, Identifiable, Hashable {
    let day: String
    let count: Int
    var id: String { day }
    var date: Date? {
        let f = DateFormatter()
        f.locale = Locale(identifier: "en_US_POSIX")
        f.dateFormat = "yyyy-MM-dd"
        f.timeZone = TimeZone(identifier: "UTC")
        return f.date(from: day)
    }
}

struct Series: Codable, Sendable {
    var newIdeas: [DayPoint] = []
    var aiCalls: [DayPoint] = []
}

struct IdeaSummary: Codable, Sendable, Identifiable, Hashable {
    let id: String
    let name: String
    let writtenIdea: String?
    let oneLine: String?
    let stage: String?
    let status: String?
    let buildRoute: String?
    let isTest: Bool
    let owner: String?
    let signal: Signal
    let reasons: [String]
    let checksPassed: Int
    let checksFailed: Int
    let aiRuns: Int
    let aiFailures: Int
    let chatTurns: Int
    let createdAt: String?
    let updatedAt: String?

    var updated: Date? { SiteDate.parse(updatedAt) }
    var created: Date? { SiteDate.parse(createdAt) }
    var isArabic: Bool { Lang.isMostlyArabic(writtenIdea ?? name) }
}

struct Problem: Codable, Sendable, Identifiable, Hashable {
    let at: String?
    let source: String
    let summary: String
    let idea: String?
    var id: String { "\(at ?? "")-\(source)-\(summary)" }
    var date: Date? { SiteDate.parse(at) }
}

struct Summary: Codable, Sendable {
    let generatedAt: String
    let totals: Totals
    let series: Series
    let ideas: [IdeaSummary]
    let problems: [Problem]
    let signalRule: String

    var generated: Date? { SiteDate.parse(generatedAt) }

    func count(of signal: Signal) -> Int { ideas.filter { $0.signal == signal }.count }
}

struct IdeaCheck: Codable, Sendable, Identifiable, Hashable {
    let id: String
    let ok: Bool
    let text: String
}

struct IdeaDesign: Codable, Sendable, Identifiable, Hashable {
    let id: String
    let status: String
    let archetype: String
    let whyEn: String?
    let whyAr: String?
}

struct Answer: Codable, Sendable, Identifiable, Hashable {
    let key: String
    let value: String
    var id: String { key }
    var pretty: String {
        key.replacingOccurrences(of: "plugin_", with: "")
           .replacingOccurrences(of: "_", with: " ")
           .replacingOccurrences(of: ":", with: " · ")
           .capitalized
    }
}

struct Produced: Codable, Sendable {
    let spec: Bool
    let wiring: Bool
    let enclosure: Bool
    let firmware: Bool
    let bom: Bool
}

struct TimelineEvent: Codable, Sendable, Identifiable, Hashable {
    let type: String
    let at: String?
    var id: String { "\(type)-\(at ?? UUID().uuidString)" }
    var date: Date? { SiteDate.parse(at) }
    var pretty: String { type.replacingOccurrences(of: "_", with: " ") }
}

struct RunRow: Codable, Sendable, Identifiable, Hashable {
    let feature: String
    let outcome: String
    let model: String?
    let error: String?
    let at: String?
    var id: String { "\(feature)-\(at ?? UUID().uuidString)" }
    var date: Date? { SiteDate.parse(at) }
    var failed: Bool { outcome != "ok" }
}

struct InquiryInfo: Codable, Sendable {
    let name: String?
    let status: String?
    let quoteQar: Double?
}

struct IdeaDetail: Codable, Sendable, Identifiable {
    let id: String
    let name: String
    let writtenIdea: String?
    let oneLine: String?
    let goal: String?
    let stage: String?
    let status: String?
    let buildRoute: String?
    let isTest: Bool
    let owner: String?
    let signal: Signal
    let reasons: [String]
    let checksPassed: Int
    let checksFailed: Int
    let aiRuns: Int
    let aiFailures: Int
    let chatTurns: Int
    let createdAt: String?
    let updatedAt: String?
    let answers: [Answer]
    let checks: [IdeaCheck]
    let designs: [IdeaDesign]
    let components: Int
    let has: Produced
    let events: [TimelineEvent]
    let runs: [RunRow]
    let inquiry: InquiryInfo?

    var updated: Date? { SiteDate.parse(updatedAt) }
    var created: Date? { SiteDate.parse(createdAt) }
}

// MARK: - Helpers

enum SiteDate {
    static func parse(_ s: String?) -> Date? {
        guard let s, !s.isEmpty else { return nil }
        let frac = ISO8601DateFormatter()
        frac.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        if let d = frac.date(from: s) { return d }
        let plain = ISO8601DateFormatter()
        plain.formatOptions = [.withInternetDateTime]
        return plain.date(from: s)
    }
}

enum Lang {
    /// True when the text is mostly Arabic, so a view can flip to right-to-left.
    static func isMostlyArabic(_ s: String) -> Bool {
        var arabic = 0, latin = 0
        for scalar in s.unicodeScalars {
            switch scalar.value {
            case 0x0600...0x06FF, 0x0750...0x077F, 0xFB50...0xFDFF, 0xFE70...0xFEFF: arabic += 1
            case 0x41...0x5A, 0x61...0x7A: latin += 1
            default: break
            }
        }
        return arabic > latin
    }
}

enum Fmt {
    static func relative(_ d: Date?) -> String {
        guard let d else { return "—" }
        let f = RelativeDateTimeFormatter()
        f.unitsStyle = .abbreviated
        return f.localizedString(for: d, relativeTo: Date())
    }

    static func dateTime(_ d: Date?) -> String {
        guard let d else { return "—" }
        let f = DateFormatter()
        f.dateStyle = .medium
        f.timeStyle = .short
        return f.string(from: d)
    }

    static func day(_ d: Date) -> String {
        let f = DateFormatter()
        f.dateFormat = "d MMM"
        return f.string(from: d)
    }

    static func usd(_ v: Double) -> String {
        v == 0 ? "$0.00" : String(format: v < 1 ? "$%.4f" : "$%.2f", v)
    }

    static func qar(_ v: Double?) -> String {
        guard let v else { return "—" }
        return String(format: "%.0f QAR", v)
    }

    /// A price for reading: thousands separated, and decimals only when the
    /// number has them. `qar` above rounds to whole riyals, which is right for
    /// a total and wrong for a product that costs 2.50.
    static func money(_ v: Double) -> String {
        let f = NumberFormatter()
        f.locale = Locale(identifier: "en_US_POSIX")
        f.numberStyle = .decimal
        f.minimumFractionDigits = v == v.rounded() ? 0 : 2
        f.maximumFractionDigits = 2
        return f.string(from: NSNumber(value: v)) ?? String(v)
    }

    /// The same number for typing back into a text field: no separators, so
    /// what the field shows can be read straight back as a Double.
    static func plain(_ v: Double) -> String {
        v == v.rounded() ? String(Int(v)) : String(format: "%.2f", v)
    }
}
