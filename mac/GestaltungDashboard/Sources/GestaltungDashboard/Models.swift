import Foundation

// MARK: - Dates

enum SiteDate {
    /// Postgres/PostgREST timestamps arrive as ISO-8601, sometimes with
    /// fractional seconds, sometimes with `+00:00`, sometimes with `Z`.
    static func parse(_ s: String?) -> Date? {
        guard let s, !s.isEmpty else { return nil }
        let withFrac = ISO8601DateFormatter()
        withFrac.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        if let d = withFrac.date(from: s) { return d }
        let plain = ISO8601DateFormatter()
        plain.formatOptions = [.withInternetDateTime]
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
    Needs a look — a design check failed, or an AI step errored.
    Stalled — still at the idea stage with no change for 14+ days.
    Just started — fewer than 2 chat turns and under a day old.
    Looking good — none of the above.
    """

    static func make(project: ProjectRow,
                     runs: [AnalysisRunRow],
                     session: IdeaSessionRow?,
                     now: Date = Date()) -> IdeaVerdict {
        let checks = project.checks
        let passed = checks.filter(\.ok).count
        let failed = checks.count - passed
        let failures = runs.filter(\.isFailure).count
        let turns = session?.edit_turns ?? 0
        let updated = project.updated ?? project.created ?? now
        let days = max(0, Calendar.current.dateComponents([.day], from: updated, to: now).day ?? 0)
        let ageDays = Calendar.current.dateComponents([.day], from: project.created ?? now, to: now).day ?? 0

        var reasons: [String] = []
        var signal: IdeaSignal

        if let route = project.build_route, !route.isEmpty {
            signal = .committed
            reasons.append("Build route chosen: \(route).")
        } else if failed > 0 || failures > 0 {
            signal = .attention
            if failed > 0 { reasons.append("\(failed) design check\(failed == 1 ? "" : "s") did not pass.") }
            if failures > 0 { reasons.append("\(failures) of \(runs.count) AI step\(runs.count == 1 ? "" : "s") failed.") }
        } else if (project.stage ?? "idea") == "idea" && days >= 14 {
            signal = .stalled
            reasons.append("Still at the idea stage, untouched for \(days) days.")
        } else if turns < 2 && ageDays < 1 {
            signal = .justStarted
            reasons.append("Only \(turns) chat turn\(turns == 1 ? "" : "s") so far.")
        } else {
            signal = .healthy
            reasons.append("No failed checks and no AI errors.")
        }

        if passed > 0 { reasons.append("\(passed) check\(passed == 1 ? "" : "s") passed.") }
        if project.componentCount > 0 { reasons.append("\(project.componentCount) components picked.") }
        if project.hasNetlist { reasons.append("Wiring produced.") }
        if project.hasEnclosure { reasons.append("Enclosure designed.") }
        if project.is_test == true { reasons.append("Marked as a test project.") }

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
