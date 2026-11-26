import Foundation

/// The whole-website report from /api/mobile/report.
///
/// WHY IT IS SHAPED LIKE THIS. Every section is tiles, charts, tables and
/// notes, and this app renders any section it is handed without knowing what
/// the numbers mean. The site decides what to measure and how to word it, so a
/// new figure is a deploy of the website — not a new build, a new review and a
/// wait for TestFlight. Values arrive already formatted; nothing here does
/// arithmetic on them.
struct Report: Codable, Sendable {
    var generatedAt: String?
    var windowDays: Int = 30
    var sections: [ReportSection] = []
    /// Keys of sections the site could not read at all (missing table, failed query).
    var unavailable: [String] = []

    var generated: Date? { ReportDate.instant(generatedAt) }
}

struct ReportSection: Codable, Sendable, Identifiable, Hashable {
    var key: String
    var title: String
    /// An SF Symbol name chosen by the site.
    var symbol: String
    var blurb: String
    var tiles: [ReportTile] = []
    var series: [ReportSeries] = []
    var tables: [ReportTable] = []
    var notes: [String] = []
    /// The lists behind this section's tiles. A tile names one by key.
    var details: [ReportDetail] = []

    var id: String { key }

    func detail(_ key: String) -> ReportDetail? { details.first { $0.key == key } }

    /// Decoded by hand, because Swift's synthesised Codable does NOT fall back
    /// to a property's default when a key is missing — it throws, and one
    /// absent key takes the whole report with it. That happened once already:
    /// the site added `details` to some sections and not others, and every
    /// screen went blank with "Could not read the site's reply". The site is
    /// meant to be able to add and drop fields freely, so missing means empty
    /// here, and only the four fields that identify a section are required.
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        key = try c.decode(String.self, forKey: .key)
        title = try c.decode(String.self, forKey: .title)
        symbol = try c.decodeIfPresent(String.self, forKey: .symbol) ?? "square.grid.2x2"
        blurb = try c.decodeIfPresent(String.self, forKey: .blurb) ?? ""
        tiles = try c.decodeIfPresent([ReportTile].self, forKey: .tiles) ?? []
        series = try c.decodeIfPresent([ReportSeries].self, forKey: .series) ?? []
        tables = try c.decodeIfPresent([ReportTable].self, forKey: .tables) ?? []
        notes = try c.decodeIfPresent([String].self, forKey: .notes) ?? []
        details = try c.decodeIfPresent([ReportDetail].self, forKey: .details) ?? []
    }
}

/// What is behind a tile: the rows that make the number up. Same shape as a
/// table, so the view that draws tables draws these too.
struct ReportDetail: Codable, Sendable, Identifiable, Hashable {
    var key: String
    var title: String
    var blurb: String?
    var columns: [String] = []
    var rows: [[String]] = []
    var align: [String]?
    var empty: String?
    /// Per row, the key of another detail in this section, or nil. See
    /// `ReportTable.links`.
    var links: [String?]?

    var id: String { key }

    var table: ReportTable {
        ReportTable(title: title, columns: columns, rows: rows, align: align, empty: empty, links: links)
    }
}

struct ReportTile: Codable, Sendable, Identifiable, Hashable {
    var label: String
    var value: String
    var delta: String?
    var tone: String?
    var hint: String?
    /// The key of a `ReportDetail` in the same section, when this tile opens up.
    var detail: String?

    var id: String { "\(label)|\(value)" }

    enum Tone: String { case good, warn, bad, flat }
    var toneValue: Tone { Tone(rawValue: tone ?? "") ?? .flat }

    /// True when the change is a rise, so the arrow points the right way.
    var deltaIsUp: Bool? {
        guard let delta, let first = delta.first else { return nil }
        if first == "+" { return true }
        if first == "-" { return false }
        return nil
    }
}

struct ReportSeries: Codable, Sendable, Identifiable, Hashable {
    var title: String
    /// "line" or "bar"; anything else is drawn as bars.
    var kind: String = "bar"
    var unit: String?
    var points: [ReportPoint] = []

    var id: String { title }
    var isLine: Bool { kind == "line" }
    var total: Double { points.reduce(0) { $0 + $1.y } }
    var isEmpty: Bool { points.allSatisfy { $0.y == 0 } }
}

struct ReportPoint: Codable, Sendable, Identifiable, Hashable {
    /// A day, as `yyyy-MM-dd`.
    var x: String
    var y: Double

    var id: String { x }
    var date: Date? { ReportDate.day(x) }
}

struct ReportTable: Codable, Sendable, Identifiable, Hashable {
    var title: String
    var columns: [String] = []
    var rows: [[String]] = []
    var align: [String]?
    var empty: String?
    /// Per row, the key of a `ReportDetail` in the same section, or nil for a
    /// row that leads nowhere. The site decides which rows open, so a new
    /// drill-down arrives with a refresh and not with a new build.
    ///
    /// Optional, and shorter than `rows` is allowed: `link(at:)` answers nil
    /// for anything it does not cover, so an older site and a newer app agree.
    var links: [String?]?

    var id: String { title }

    /// The detail key for one row, if it has one.
    func link(at index: Int) -> String? {
        guard let links, index < links.count else { return nil }
        return links[index]
    }

    /// True for a column of numbers, which is set right so the digits line up.
    func isNumeric(_ index: Int) -> Bool {
        guard let align, index < align.count else { return false }
        return align[index] == "r"
    }
}

/// Date parsing for the report. Kept in one place so the day grid and the
/// "generated" stamp cannot drift apart.
enum ReportDate {
    private static let dayFormatter: DateFormatter = {
        let f = DateFormatter()
        f.locale = Locale(identifier: "en_US_POSIX")
        f.dateFormat = "yyyy-MM-dd"
        // The site buckets days in Asia/Qatar and sends the key as text; read
        // it back in the same zone so a bar sits under its own label.
        f.timeZone = TimeZone(identifier: "Asia/Qatar")
        return f
    }()

    static func day(_ text: String) -> Date? { dayFormatter.date(from: text) }

    static func instant(_ text: String?) -> Date? {
        guard let text else { return nil }
        return ISO8601DateFormatter().date(from: text)
            ?? ISO8601DateFormatter.withFractionalSeconds.date(from: text)
    }
}

private extension ISO8601DateFormatter {
    static let withFractionalSeconds: ISO8601DateFormatter = {
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return f
    }()
}
