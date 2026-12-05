import Foundation

// MARK: - Dates

enum SiteDate {
    /// Postgres/PostgREST timestamps arrive as ISO-8601, sometimes with
    /// fractional seconds, sometimes with `+00:00`, sometimes with `Z`.
    // Built once: making a formatter costs far more than using one, and this
    // runs for every row of every table. (ISO8601DateFormatter is thread-safe.)
    private static let withFrac: ISO8601DateFormatter = {
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return f
    }()
    private static let plain: ISO8601DateFormatter = {
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime]
        return f
    }()

    static func parse(_ s: String?) -> Date? {
        guard let s, !s.isEmpty else { return nil }
        if let d = withFrac.date(from: s) { return d }
        if let d = plain.date(from: s) { return d }
        // `2026-11-22 01:41:02+00` style, just in case.
        let fallback = DateFormatter()
        fallback.locale = Locale(identifier: "en_US_POSIX")
        for fmt in ["yyyy-MM-dd'T'HH:mm:ss.SSSSSSZZZZZ", "yyyy-MM-dd HH:mm:ssZZZZZ", "yyyy-MM-dd HH:mm:ss"] {
            fallback.dateFormat = fmt
            if let d = fallback.date(from: s) { return d }
        }
        return nil
    }
}

// MARK: - Rows (one struct per table the dashboard reads)

struct ProjectRow: Decodable, Identifiable, Sendable, Hashable {
    let id: String
    let user_id: String?
    let name: String?
    let notes: String?
    let brief: JSONValue?
    let stage: String?
    let status: String?
    let build_route: String?
    let is_test: Bool?
    let contact_email: String?
    let created_at: String?
    let updated_at: String?
    let studio: JSONValue?
    let spec: JSONValue?
    let bom: JSONValue?
    let netlist: JSONValue?
    let firmware: JSONValue?
    let disciplines: JSONValue?
    let cad_tier: String?

    var created: Date? { SiteDate.parse(created_at) }
    var updated: Date? { SiteDate.parse(updated_at) }
    var title: String { (name?.isEmpty == false ? name! : nil) ?? "Untitled idea" }

    /// What the person actually typed. `brief` is the newer field and is
    /// sometimes a plain string, sometimes an object; `notes` is the original
    /// free-text field; `studio.answers.idea` is what the Studio chat captured.
    var writtenIdea: String? {
        if let b = brief {
            if let s = b.stringValue, !s.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { return s }
            if case .object = b {
                for k in ["text", "idea", "description", "en", "ar"] {
                    if let s = b[k]?.stringValue, !s.isEmpty { return s }
                }
            }
        }
        if let n = notes, !n.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { return n }
        if let s = studio?.path("answers.idea")?.stringValue, !s.isEmpty { return s }
        return nil
    }

    /// A test idea: flagged as one, or its text starts with the word TEST in
    /// capitals, which is how the owner labels his own trial runs. Same rule
    /// as the site's `isTestIdea` (lib/mobile/summary.ts).
    var isTest: Bool {
        if is_test == true { return true }
        func startsWithTest(_ s: String?) -> Bool {
            (s ?? "").range(of: #"^\s*TEST\b"#, options: .regularExpression) != nil
        }
        return startsWithTest(name) || startsWithTest(writtenIdea)
    }

    /// The one-line summary the model wrote back.
    var oneLine: String? {
        studio?.path("spec.oneLine")?.stringValue ?? spec?["oneLine"]?.stringValue
    }

    var goal: String? { studio?.path("spec.understanding.goal")?.stringValue }

    /// The Q&A the person answered in the Studio chat, excluding bookkeeping keys.
    var answers: [(key: String, value: String)] {
        let skip: Set<String> = ["idea"]
        return studio?["answers"]?.objectValue
            .filter { !skip.contains($0.key) }
            .map { (key: $0.key, value: $0.value.inlineText) }
            .sorted { $0.key < $1.key } ?? []
    }

    var checks: [IdeaCheck] {
        (studio?["checks"]?.arrayValue ?? []).map {
            IdeaCheck(
                id: $0["id"]?.stringValue ?? UUID().uuidString,
                ok: $0["ok"]?.boolValue ?? false,
                text: $0["plain"]?.inlineText ?? $0.inlineText
            )
        }
    }

    /// Candidate product designs the Studio generated.
    var designs: [IdeaDesign] {
        (studio?.path("product.designs")?.arrayValue ?? []).map {
            IdeaDesign(
                id: $0["id"]?.stringValue ?? UUID().uuidString,
                status: $0["status"]?.stringValue ?? "—",
                archetype: $0["archetype"]?.stringValue ?? "—",
                whyEN: $0["why"]?["en"]?.stringValue,
                whyAR: $0["why"]?["ar"]?.stringValue,
                previewPath: $0["previewPath"]?.stringValue
            )
        }
    }

    var componentCount: Int { studio?["components"]?.arrayValue.count ?? 0 }
    var hasNetlist: Bool { !(studio?["netlist"]?.isNull ?? true) || !(netlist?.isNull ?? true) }
    var hasEnclosure: Bool { !(studio?["enclosure"]?.isNull ?? true) }
    var hasFirmware: Bool { !(studio?["firmware"]?.isNull ?? true) || !(firmware?.isNull ?? true) }
    var hasBOM: Bool { !(bom?.isNull ?? true) }
    var lastStep: String? { studio?["lastStep"]?.stringValue }

    /// True when the text is mostly Arabic, so views can flip to RTL.
    var isArabic: Bool { Lang.isMostlyArabic(writtenIdea ?? title) }
}

struct IdeaCheck: Identifiable, Sendable, Hashable {
    let id: String
    let ok: Bool
    let text: String
}

struct IdeaDesign: Identifiable, Sendable, Hashable {
    let id: String
    let status: String
    let archetype: String
    let whyEN: String?
    let whyAR: String?
    let previewPath: String?
}

/// Something that was tried and either worked or failed: an AI step, an AI
/// call, a CAD run. `Open.failures` uses it to tell an old failure that a
/// later try made good from one that still needs someone.
protocol Attempt {
    var attemptKind: String { get }
    var at: Date? { get }
    var isFailure: Bool { get }
}

enum Open {
    /// The event the dashboard writes when the owner presses "Looked at".
    static let lookedAtEvent = "staff_looked_at"

    /// The failures that are still open. A failure is closed by itself when a
    /// later try of the same kind worked, and by the owner when "Looked at"
    /// was pressed after it. `rows` must all belong to one idea (or to none).
    /// Same rule as the site's `openFailures` (lib/mobile/summary.ts).
    static func failures<T: Attempt>(_ rows: [T], lookedAt: Date? = nil) -> [T] {
        var lastOK: [String: Date] = [:]
        for r in rows where !r.isFailure {
            guard let at = r.at else { continue }
            if at > (lastOK[r.attemptKind] ?? .distantPast) { lastOK[r.attemptKind] = at }
        }
        return rows.filter { r in
            guard r.isFailure else { return false }
            let when = r.at ?? .distantPast
            if when <= (lastOK[r.attemptKind] ?? .distantPast), lastOK[r.attemptKind] != nil { return false }
            if let lookedAt, when <= lookedAt { return false }
            return true
        }
    }

    /// Open failures across many ideas. A later success only closes a failure
    /// of its own idea, so the rows are grouped by idea first.
    static func failures<T: Attempt>(_ rows: [T], project: (T) -> String?, lookedBy: [String: Date]) -> [T] {
        Dictionary(grouping: rows, by: { project($0) ?? "" })
            .flatMap { key, list in failures(list, lookedAt: key.isEmpty ? nil : lookedBy[key]) }
    }
}

struct EventRow: Decodable, Identifiable, Sendable, Hashable {
    let id: Int
    let project_id: String?
    let actor: String?
    let type: String
    let detail: JSONValue?
    let created_at: String?
    var at: Date? { SiteDate.parse(created_at) }
}

struct AnalysisRunRow: Decodable, Identifiable, Sendable, Hashable {
    let id: String
    let project_id: String?
    let user_id: String?
    let feature: String
    let provider: String?
    let model: String?
    let attempt: Int?
    let outcome: String
    let error: String?
    let raw_text: String?
    let parsed_response: JSONValue?
    let created_at: String?
    var at: Date? { SiteDate.parse(created_at) }
    var isFailure: Bool { outcome != "ok" }
}
extension AnalysisRunRow: Attempt { var attemptKind: String { feature } }

struct AIUsageRow: Decodable, Identifiable, Sendable, Hashable {
    let id: String
    let created_at: String?
    let provider: String?
    let model: String?
    let project_id: String?
    let user_id: String?
    let feature: String?
    let step: String?
    let total_tokens: Int?
    let latency_ms: Int?
    let outcome: String?
    let error_code: String?
    let cost_usd: Double?
    let is_test: Bool?
    var at: Date? { SiteDate.parse(created_at) }
    var isFailure: Bool { (outcome ?? "ok") != "ok" }
}
extension AIUsageRow: Attempt { var attemptKind: String { feature ?? "" } }

struct IdeaSessionRow: Decodable, Identifiable, Sendable, Hashable {
    let project_id: String
    let user_id: String?
    let edit_turns: Int?
    let tokens_used: Int?
    let tier: String?
    let started_at: String?
    let updated_at: String?
    var id: String { project_id }
}

struct ProfileRow: Decodable, Identifiable, Sendable, Hashable {
    let id: String
    let role: String?
    let full_name: String?
    let locale: String?
    let email: String?
    let phone: String?
    let created_at: String?
    var at: Date? { SiteDate.parse(created_at) }
    var display: String {
        if let n = full_name, !n.isEmpty { return n }
        if let e = email, !e.isEmpty { return e }
        return "Guest \(id.prefix(8))"
    }
}

struct InquiryRow: Decodable, Identifiable, Sendable, Hashable {
    let id: String
    let name: String?
    let phone: String?
    let email: String?
    let message: String?
    let locale: String?
    let status: String?
    let created_at: String?
    let project_id: String?
    let final_quote_qar: Double?
    let quote_note: String?
    let quoted_at: String?
    let is_test: Bool?
    var at: Date? { SiteDate.parse(created_at) }
}

struct CadGenRow: Decodable, Identifiable, Sendable, Hashable {
    let id: String
    let project_id: String?
    let tier: String?
    let status: String?
    let error: String?
    let model: String?
    let created_at: String?
    let delivered_at: String?
    var at: Date? { SiteDate.parse(created_at) }
    var isFailure: Bool { (status ?? "") == "error" || (error?.isEmpty == false) }
}
extension CadGenRow: Attempt { var attemptKind: String { "cad" } }

struct PartOrderRow: Decodable, Identifiable, Sendable, Hashable {
    let id: String
    let customer_name: String?
    let customer_email: String?
    let status: String?
    let total_qar: Double?
    let created_at: String?
    let is_test: Bool?
    var at: Date? { SiteDate.parse(created_at) }
}

// MARK: - Verdict ("is it good or not")

/// A plain-language read on where an idea stands. This is a **heuristic the
/// dashboard computes**, not a field the website stores — so the UI always
/// shows the numbers it was derived from, and `reasons` explains every point.
enum IdeaSignal: String, Sendable, CaseIterable {
    case committed = "Committed"      // the customer chose a build route
    case healthy = "Looking good"     // progressing, checks pass
    case attention = "Needs a look"   // failed checks or AI errors
    case stalled = "Stalled"          // no movement, never got past the idea
    case justStarted = "Just started" // too early to judge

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

struct IdeaVerdict: Sendable {
    let signal: IdeaSignal
    let reasons: [String]
    let checksPassed: Int
    let checksFailed: Int
    let aiRuns: Int
    let aiFailures: Int
    let chatTurns: Int
    let daysSinceUpdate: Int

    /// The rule, in one place so the UI can show it verbatim.
    static let ruleText = """
    Committed  — the customer picked a build route.
    Needs a look — a design check failed, or an AI step failed and no later
                   try of it worked. "Looked at" clears it until something new fails.
    Stalled — still at the idea stage with no change for 14+ days.
    Just started — fewer than 2 chat turns and under a day old.
    Looking good — none of the above.
    """

    static func make(project: ProjectRow,
                     runs: [AnalysisRunRow],
                     session: IdeaSessionRow?,
                     lookedAt: Date? = nil,
                     now: Date = Date()) -> IdeaVerdict {
        let checks = project.checks
        let passed = checks.filter(\.ok).count
        let failed = checks.count - passed
        // Only what is still open: a step that failed and then worked is not a problem.
        let failures = Open.failures(runs, lookedAt: lookedAt).count
        // The checks change only when the idea does, so a look after its last
        // change covers them until it changes again.
        let checksSeen = lookedAt.map { $0 >= (project.updated ?? .distantPast) } ?? false
        let openChecks = checksSeen ? 0 : failed
        let turns = session?.edit_turns ?? 0
        let updated = project.updated ?? project.created ?? now
        let days = max(0, Calendar.current.dateComponents([.day], from: updated, to: now).day ?? 0)
        let ageDays = Calendar.current.dateComponents([.day], from: project.created ?? now, to: now).day ?? 0

        var reasons: [String] = []
        var signal: IdeaSignal

        if let route = project.build_route, !route.isEmpty {
            signal = .committed
            reasons.append("Build route chosen: \(route).")
        } else if openChecks > 0 || failures > 0 {
            signal = .attention
            if openChecks > 0 { reasons.append("\(failed) design check\(failed == 1 ? "" : "s") did not pass.") }
            if failures > 0 { reasons.append("\(failures) AI step\(failures == 1 ? "" : "s") failed and no later try worked.") }
        } else if (project.stage ?? "idea") == "idea" && days >= 14 {
            signal = .stalled
            reasons.append("Still at the idea stage, untouched for \(days) days.")
        } else if turns < 2 && ageDays < 1 {
            signal = .justStarted
            reasons.append("Only \(turns) chat turn\(turns == 1 ? "" : "s") so far.")
        } else {
            signal = .healthy
            reasons.append(failed > 0 || lookedAt != nil
                           ? "Nothing new has failed since it was looked at."
                           : "No failed checks and no open AI errors.")
        }

        if passed > 0 { reasons.append("\(passed) check\(passed == 1 ? "" : "s") passed.") }
        if project.componentCount > 0 { reasons.append("\(project.componentCount) components picked.") }
        if project.hasNetlist { reasons.append("Wiring produced.") }
        if project.hasEnclosure { reasons.append("Enclosure designed.") }
        if project.isTest { reasons.append("Marked as a test project.") }

        return IdeaVerdict(signal: signal, reasons: reasons,
                           checksPassed: passed, checksFailed: failed,
                           aiRuns: runs.count, aiFailures: failures,
                           chatTurns: turns, daysSinceUpdate: days)
    }
}

// MARK: - Language

enum Lang {
    static func isMostlyArabic(_ s: String) -> Bool {
        var arabic = 0, latin = 0
        for scalar in s.unicodeScalars {
            switch scalar.value {
            case 0x0600...0x06FF, 0x0750...0x077F, 0xFB50...0xFDFF, 0xFE70...0xFEFF:
                arabic += 1
            case 0x41...0x5A, 0x61...0x7A:
                latin += 1
            default:
                break
            }
        }
        return arabic > latin
    }
}
