import Foundation
import Observation

/// One idea with everything the dashboard knows about it, assembled in memory
/// from the separate tables (PostgREST has no joins across all of them).
struct IdeaBundle: Identifiable, Sendable {
    let project: ProjectRow
    let owner: ProfileRow?
    let session: IdeaSessionRow?
    let events: [EventRow]
    let runs: [AnalysisRunRow]
    let usage: [AIUsageRow]
    let cad: [CadGenRow]
    let inquiry: InquiryRow?
    let verdict: IdeaVerdict

    var id: String { project.id }
    var costUSD: Double { usage.compactMap(\.cost_usd).reduce(0, +) }
    var tokens: Int { usage.compactMap(\.total_tokens).reduce(0, +) }
}

struct DayPoint: Identifiable, Sendable, Hashable {
    let day: Date
    let count: Int
    var id: Date { day }
}

struct ErrorItem: Identifiable, Sendable {
    let id = UUID()
    let when: Date?
    let source: String      // "AI step", "CAD", "Site log", "Tunnel"
    let summary: String
    let detail: String?
    let projectID: String?
    let projectName: String?
}

@Observable
@MainActor
final class Store {
    // Configuration / connection
    var config: Config?
    var configError: String?

    // Raw data
    var projects: [ProjectRow] = []
    var profiles: [ProfileRow] = []
    var sessions: [IdeaSessionRow] = []
    var events: [EventRow] = []
    var runs: [AnalysisRunRow] = []
    var usage: [AIUsageRow] = []
    var cad: [CadGenRow] = []
    var inquiries: [InquiryRow] = []
    var orders: [PartOrderRow] = []
    var partsCount: Int = 0

    // Local machine
    var ops = OpsSnapshot()

    // State
    var loading = false
    var lastRefresh: Date?
    var loadErrors: [String] = []
    var includeTestData = false

    private var supabase: Supabase?
    private var opsProbe: Ops?

    init() {
        do {
            let c = try Config.load()
            self.config = c
            self.supabase = Supabase(config: c)
            self.opsProbe = Ops(config: c)
        } catch {
            self.configError = error.localizedDescription
        }
    }

    // MARK: - Derived

    var visibleProjects: [ProjectRow] {
        includeTestData ? projects : projects.filter { $0.is_test != true }
    }

    var bundles: [IdeaBundle] {
        let profileByID = Dictionary(profiles.map { ($0.id, $0) }, uniquingKeysWith: { a, _ in a })
        let sessionByProject = Dictionary(sessions.map { ($0.project_id, $0) }, uniquingKeysWith: { a, _ in a })
        let eventsByProject = Dictionary(grouping: events.compactMap { e in e.project_id.map { ($0, e) } },
                                         by: \.0).mapValues { $0.map(\.1) }
        let runsByProject = Dictionary(grouping: runs.compactMap { r in r.project_id.map { ($0, r) } },
                                       by: \.0).mapValues { $0.map(\.1) }
        let usageByProject = Dictionary(grouping: usage.compactMap { u in u.project_id.map { ($0, u) } },
                                        by: \.0).mapValues { $0.map(\.1) }
        let cadByProject = Dictionary(grouping: cad.compactMap { c in c.project_id.map { ($0, c) } },
                                      by: \.0).mapValues { $0.map(\.1) }
        let inquiryByProject = Dictionary(inquiries.compactMap { i in i.project_id.map { ($0, i) } },
                                          uniquingKeysWith: { a, _ in a })

        return visibleProjects.map { p in
            let r = (runsByProject[p.id] ?? []).sorted { ($0.at ?? .distantPast) > ($1.at ?? .distantPast) }
            let s = sessionByProject[p.id]
            return IdeaBundle(
                project: p,
                owner: p.user_id.flatMap { profileByID[$0] },
                session: s,
                events: (eventsByProject[p.id] ?? []).sorted { ($0.at ?? .distantPast) > ($1.at ?? .distantPast) },
                runs: r,
                usage: usageByProject[p.id] ?? [],
                cad: cadByProject[p.id] ?? [],
                inquiry: inquiryByProject[p.id],
                verdict: IdeaVerdict.make(project: p, runs: r, session: s)
            )
        }
        .sorted { ($0.project.updated ?? .distantPast) > ($1.project.updated ?? .distantPast) }
    }

    func signalCounts() -> [(IdeaSignal, Int)] {
        let all = bundles
        return IdeaSignal.allCases.map { s in (s, all.filter { $0.verdict.signal == s }.count) }
    }

    /// Daily counts for the last `days` days, zero-filled so the chart has no gaps.
    func series(_ dates: [Date], days: Int = 30) -> [DayPoint] {
        let cal = Calendar.current
        let today = cal.startOfDay(for: Date())
        guard let from = cal.date(byAdding: .day, value: -(days - 1), to: today) else { return [] }
        var buckets: [Date: Int] = [:]
        for d in dates where d >= from {
            buckets[cal.startOfDay(for: d), default: 0] += 1
        }
        return (0..<days).compactMap { i in
            cal.date(byAdding: .day, value: i, to: from).map { DayPoint(day: $0, count: buckets[$0] ?? 0) }
        }
    }

    var newIdeasSeries: [DayPoint] { series(visibleProjects.compactMap(\.created)) }
    var aiCallSeries: [DayPoint] { series(usage.filter { includeTestData || $0.is_test != true }.compactMap(\.at)) }
    var eventSeries: [DayPoint] { series(events.compactMap(\.at)) }
    var inquirySeries: [DayPoint] { series(inquiries.filter { includeTestData || $0.is_test != true }.compactMap(\.at)) }

    var totalAICostUSD: Double {
        usage.filter { includeTestData || $0.is_test != true }.compactMap(\.cost_usd).reduce(0, +)
    }

    var costLast30USD: Double {
        let cutoff = Date().addingTimeInterval(-30 * 86400)
        return usage
            .filter { includeTestData || $0.is_test != true }
            .filter { ($0.at ?? .distantPast) >= cutoff }
            .compactMap(\.cost_usd).reduce(0, +)
    }

    /// Everything that went wrong, newest first: failed AI steps, failed CAD
    /// runs, and error lines from the site and tunnel logs.
    var errorFeed: [ErrorItem] {
        let nameByID = Dictionary(projects.map { ($0.id, $0.title) }, uniquingKeysWith: { a, _ in a })
        var out: [ErrorItem] = []

        for r in runs where r.isFailure {
            out.append(ErrorItem(
                when: r.at,
                source: "AI step",
                summary: "\(r.feature) · \(r.outcome)\(r.model.map { " · \($0)" } ?? "")",
                detail: r.error ?? r.raw_text.map { String($0.prefix(1500)) },
                projectID: r.project_id,
                projectName: r.project_id.flatMap { nameByID[$0] }))
        }
        for u in usage where u.isFailure {
            out.append(ErrorItem(
                when: u.at,
                source: "AI call",
                summary: "\(u.feature ?? "ai") · \(u.outcome ?? "error")\(u.error_code.map { " · \($0)" } ?? "")",
                detail: nil,
                projectID: u.project_id,
                projectName: u.project_id.flatMap { nameByID[$0] }))
        }
        for c in cad where c.isFailure {
            out.append(ErrorItem(
                when: c.at,
                source: "CAD",
                summary: "cad · \(c.status ?? "error")",
                detail: c.error,
                projectID: c.project_id,
                projectName: c.project_id.flatMap { nameByID[$0] }))
        }
        for log in ops.logs where log.name == "Site errors" || log.name == "Tunnel" {
            for line in log.errorLines.suffix(40) {
                out.append(ErrorItem(when: log.modified, source: "Log · \(log.name)",
                                     summary: String(line.prefix(160)),
                                     detail: line.count > 160 ? line : nil,
                                     projectID: nil, projectName: nil))
            }
        }
        return out.sorted { ($0.when ?? .distantPast) > ($1.when ?? .distantPast) }
    }

    var healthyNow: Bool {
        guard let p = ops.publicProbe else { return false }
        return p.healthy && ops.site.running && ops.tunnel.running
    }

    // MARK: - Loading

    func refresh() async {
        guard let supabase, let opsProbe else { return }
        loading = true
        loadErrors = []
        defer { loading = false; lastRefresh = Date() }

        // The local machine never depends on the network, so start it first.
        async let opsSnapshot = opsProbe.snapshot()

        // Each table is fetched independently: one failing table must not blank
        // the whole dashboard, so every failure is collected and shown instead.
        async let projectsTask = fetch("projects") {
            try await supabase.rows("projects",
                select: "id,user_id,name,notes,brief,stage,status,build_route,is_test,contact_email,created_at,updated_at,studio,spec,bom,netlist,firmware,disciplines,cad_tier",
                order: "updated_at.desc", limit: 500, as: ProjectRow.self)
        }
        async let profilesTask = fetch("profiles") {
            try await supabase.rows("profiles", select: "id,role,full_name,locale,email,phone,created_at",
                                    order: "created_at.desc", limit: 1000, as: ProfileRow.self)
        }
        async let sessionsTask = fetch("idea_sessions") {
            try await supabase.rows("idea_sessions", order: "updated_at.desc", limit: 1000, as: IdeaSessionRow.self)
        }
        async let eventsTask = fetch("project_events") {
            try await supabase.rows("project_events", order: "created_at.desc", limit: 2000, as: EventRow.self)
        }
        async let runsTask = fetch("analysis_runs") {
            try await supabase.rows("analysis_runs",
                select: "id,project_id,user_id,feature,provider,model,attempt,outcome,error,raw_text,parsed_response,created_at",
                order: "created_at.desc", limit: 1000, as: AnalysisRunRow.self)
        }
        async let usageTask = fetch("ai_usage") {
            try await supabase.rows("ai_usage", order: "created_at.desc", limit: 2000, as: AIUsageRow.self)
        }
        async let cadTask = fetch("cad_generations") {
            try await supabase.rows("cad_generations",
                select: "id,project_id,tier,status,error,model,created_at,delivered_at",
                order: "created_at.desc", limit: 500, as: CadGenRow.self)
        }
        async let inquiriesTask = fetch("inquiries") {
            try await supabase.rows("inquiries", order: "created_at.desc", limit: 500, as: InquiryRow.self)
        }
        async let ordersTask = fetch("part_orders") {
            try await supabase.rows("part_orders",
                select: "id,customer_name,customer_email,status,total_qar,created_at,is_test",
                order: "created_at.desc", limit: 500, as: PartOrderRow.self)
        }
        async let partsTask = fetchCount("parts") { try await supabase.count("parts") }

        projects = await projectsTask ?? projects
        profiles = await profilesTask ?? profiles
        sessions = await sessionsTask ?? sessions
        events = await eventsTask ?? events
        runs = await runsTask ?? runs
        usage = await usageTask ?? usage
        cad = await cadTask ?? cad
        inquiries = await inquiriesTask ?? inquiries
        orders = await ordersTask ?? orders
        partsCount = await partsTask ?? partsCount
        ops = await opsSnapshot
    }

    private func fetch<T>(_ label: String, _ work: () async throws -> [T]) async -> [T]? {
        do { return try await work() } catch {
            loadErrors.append("\(label): \(error.localizedDescription)")
            return nil
        }
    }

    private func fetchCount(_ label: String, _ work: () async throws -> Int) async -> Int? {
        do { return try await work() } catch {
            loadErrors.append("\(label): \(error.localizedDescription)")
            return nil
        }
    }
}
