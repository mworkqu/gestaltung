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
    var includeTestData = false { didSet { recompute() } }

    // Worked out once after each load, not on every screen update: the screens
    // read these many times per redraw, and building them walks every table.
    private(set) var bundles: [IdeaBundle] = []
    private(set) var errorFeed: [ErrorItem] = []
    private(set) var lookedBy: [String: Date] = [:]
    private(set) var openRunFailures: [AnalysisRunRow] = []
    private(set) var openUsageFailures: [AIUsageRow] = []
    private(set) var openCadFailures: [CadGenRow] = []

    private func recompute() {
        lookedBy = makeLookedBy()
        let hidden = hiddenProjectIDs
        openRunFailures = Open.failures(runs.filter { !hidden.contains($0.project_id ?? "") },
                                        project: \.project_id, lookedBy: lookedBy)
        openUsageFailures = Open.failures(
            usage.filter { (includeTestData || $0.is_test != true) && !hidden.contains($0.project_id ?? "") },
            project: \.project_id, lookedBy: lookedBy)
        openCadFailures = Open.failures(cad.filter { !hidden.contains($0.project_id ?? "") },
                                        project: \.project_id, lookedBy: lookedBy)
        bundles = makeBundles()
        errorFeed = makeErrorFeed()
    }

    private var supabase: Supabase?
    private var writer: SupabaseWrite?
    private var opsProbe: Ops?
    /// Set while a "Looked at" is being saved, and if saving it failed.
    var markingLooked: String?
    var markLookedError: String?
    /// Each table's fingerprint at the last successful download of it.
    private var stamps: [String: String] = [:]

    init() {
        do {
            let c = try Config.load()
            self.config = c
            self.supabase = Supabase(config: c)
            self.writer = SupabaseWrite(config: c, journal: WriteJournal())
            self.opsProbe = Ops(config: c)
        } catch {
            self.configError = error.localizedDescription
        }
    }

    // MARK: - Derived

    var visibleProjects: [ProjectRow] {
        includeTestData ? projects : projects.filter { !$0.isTest }
    }

    /// When the owner last pressed "Looked at" on each idea.
    private func makeLookedBy() -> [String: Date] {
        var out: [String: Date] = [:]
        for e in events where e.type == Open.lookedAtEvent {
            guard let id = e.project_id, let at = e.at else { continue }
            if at > (out[id] ?? .distantPast) { out[id] = at }
        }
        return out
    }

    /// Ideas hidden as tests: their failures are not the owner's problem either.
    private var hiddenProjectIDs: Set<String> {
        includeTestData ? [] : Set(projects.filter(\.isTest).map(\.id))
    }

    // Open items only (see `recompute`). A failure that a later try made good,
    // or that the owner has looked at, is history: neither listed nor counted.

    /// Records that the owner has looked at an idea. The red label clears
    /// until something new fails on it. One row in `project_events`; nothing
    /// about the idea itself changes.
    func markLooked(_ projectID: String) async {
        guard let writer else { return }
        markingLooked = projectID
        markLookedError = nil
        do {
            let row = try await writer.markLookedAt(projectID: projectID)
            events.insert(row, at: 0)
            recompute()
        } catch {
            markLookedError = error.localizedDescription
        }
        markingLooked = nil
    }

    private func makeBundles() -> [IdeaBundle] {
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

        let looked = lookedBy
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
                verdict: IdeaVerdict.make(project: p, runs: r, session: s, lookedAt: looked[p.id])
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
    var eventSeries: [DayPoint] { series(events.filter { $0.type != Open.lookedAtEvent }.compactMap(\.at)) }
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
    private func makeErrorFeed() -> [ErrorItem] {
        let nameByID = Dictionary(projects.map { ($0.id, $0.title) }, uniquingKeysWith: { a, _ in a })
        var out: [ErrorItem] = []

        for r in openRunFailures {
            out.append(ErrorItem(
                when: r.at,
                source: "AI step",
                summary: "\(r.feature) · \(r.outcome)\(r.model.map { " · \($0)" } ?? "")",
                detail: r.error ?? r.raw_text.map { String($0.prefix(1500)) },
                projectID: r.project_id,
                projectName: r.project_id.flatMap { nameByID[$0] }))
        }
        for u in openUsageFailures {
            out.append(ErrorItem(
                when: u.at,
                source: "AI call",
                summary: "\(u.feature ?? "ai") · \(u.outcome ?? "error")\(u.error_code.map { " · \($0)" } ?? "")",
                detail: nil,
                projectID: u.project_id,
                projectName: u.project_id.flatMap { nameByID[$0] }))
        }
        for c in openCadFailures {
            out.append(ErrorItem(
                when: c.at,
                source: "CAD",
                summary: "cad · \(c.status ?? "error")",
                detail: c.error,
                projectID: c.project_id,
                projectName: c.project_id.flatMap { nameByID[$0] }))
        }
        for log in ops.logs where log.name == "Site errors" || log.name == "Tunnel" {
            for (line, when) in log.openErrorLines.suffix(40) {
                // A page cut off while the site restarted is expected: say so.
                let restart = log.name == "Tunnel" && LogTail.isDuringRestart(when, restarts: ops.siteRestarts)
                out.append(ErrorItem(when: when ?? log.modified, source: "Log · \(log.name)",
                                     summary: (restart ? "Site restart (normal): " : "") + String(line.prefix(160)),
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

    /// The tables the dashboard reads, each with the column that moves when
    /// the table does. `stamp` turns that into a fingerprint of a few hundred
    /// bytes, so a table is downloaded only when something in it changed.
    private static let watched: [(table: String, column: String)] = [
        ("projects", "updated_at"), ("idea_sessions", "updated_at"), ("part_orders", "updated_at"),
        ("project_events", "created_at"), ("analysis_runs", "created_at"), ("ai_usage", "created_at"),
        ("profiles", "created_at"), ("cad_generations", "created_at"), ("inquiries", "created_at"),
    ]
    /// These three have no "last changed" column, so an edit to an existing
    /// row does not move their fingerprint. They are small, so they are read
    /// again whenever anything else moved.
    private static let noChangeColumn: Set<String> = ["profiles", "cad_generations", "inquiries"]

    /// Every byte fetched here counts against the database plan's monthly
    /// download allowance, and this runs unattended all day, so it is kept
    /// small on purpose (in December 2026 a once-a-minute refresh of everything
    /// used 570 MB a day and took the project over its limit):
    ///  - A timed refresh (`force: false`) first asks each table for its
    ///    fingerprint and downloads only the tables that moved. With no
    ///    customer activity it downloads no rows at all.
    ///  - `force: true` (the Refresh button, and the first load) reads everything.
    ///  - `analysis_runs` leaves out `raw_text` and `parsed_response`: they
    ///    were 95% of that table's size and no screen showed them.
    func refresh(force: Bool = true) async {
        guard let supabase, let opsProbe else { return }
        guard !loading else { return }
        loading = true
        loadErrors = []
        defer { loading = false; lastRefresh = Date() }

        // The local machine never depends on the network, so start it first.
        async let opsSnapshot = opsProbe.snapshot()

        var seen: [String: String] = [:]
        await withTaskGroup(of: (String, String?).self) { group in
            for w in Self.watched {
                group.addTask { (w.table, try? await supabase.stamp(w.table, column: w.column)) }
            }
            for await (table, stamp) in group { if let stamp { seen[table] = stamp } }
        }
        let fresh = seen
        let known = stamps
        // A fingerprint that could not be read counts as "moved": better one
        // extra download than a screen that silently stops updating.
        let moved = Set(Self.watched.map(\.table).filter { force || fresh[$0] == nil || fresh[$0] != known[$0] })
        let want: (String) -> Bool = { moved.contains($0) || (!moved.isEmpty && Self.noChangeColumn.contains($0)) }
        let (wProjects, wProfiles, wSessions) = (want("projects"), want("profiles"), want("idea_sessions"))
        let (wEvents, wRuns, wUsage) = (want("project_events"), want("analysis_runs"), want("ai_usage"))
        let (wCad, wInquiries, wOrders) = (want("cad_generations"), want("inquiries"), want("part_orders"))
        let wParts = !moved.isEmpty

        // Each table is fetched independently: one failing table must not blank
        // the whole dashboard, so every failure is collected and shown instead.
        async let projectsTask: [ProjectRow]? = wProjects ? await fetch("projects") {
            try await supabase.rows("projects",
                select: "id,user_id,name,notes,brief,stage,status,build_route,is_test,contact_email,created_at,updated_at,studio,spec,bom,netlist,firmware,disciplines,cad_tier",
                order: "updated_at.desc", limit: 500, as: ProjectRow.self)
        } : nil
        async let profilesTask: [ProfileRow]? = wProfiles ? await fetch("profiles") {
            try await supabase.rows("profiles", select: "id,role,full_name,locale,email,phone,created_at",
                                    order: "created_at.desc", limit: 1000, as: ProfileRow.self)
        } : nil
        async let sessionsTask: [IdeaSessionRow]? = wSessions ? await fetch("idea_sessions") {
            try await supabase.rows("idea_sessions", order: "updated_at.desc", limit: 1000, as: IdeaSessionRow.self)
        } : nil
        async let eventsTask: [EventRow]? = wEvents ? await fetch("project_events") {
            try await supabase.rows("project_events", order: "created_at.desc", limit: 2000, as: EventRow.self)
        } : nil
        async let runsTask: [AnalysisRunRow]? = wRuns ? await fetch("analysis_runs") {
            try await supabase.rows("analysis_runs",
                select: "id,project_id,user_id,feature,provider,model,attempt,outcome,error,created_at",
                order: "created_at.desc", limit: 1000, as: AnalysisRunRow.self)
        } : nil
        async let usageTask: [AIUsageRow]? = wUsage ? await fetch("ai_usage") {
            try await supabase.rows("ai_usage", order: "created_at.desc", limit: 2000, as: AIUsageRow.self)
        } : nil
        async let cadTask: [CadGenRow]? = wCad ? await fetch("cad_generations") {
            try await supabase.rows("cad_generations",
                select: "id,project_id,tier,status,error,model,created_at,delivered_at",
                order: "created_at.desc", limit: 500, as: CadGenRow.self)
        } : nil
        async let inquiriesTask: [InquiryRow]? = wInquiries ? await fetch("inquiries") {
            try await supabase.rows("inquiries", order: "created_at.desc", limit: 500, as: InquiryRow.self)
        } : nil
        async let ordersTask: [PartOrderRow]? = wOrders ? await fetch("part_orders") {
            try await supabase.rows("part_orders",
                select: "id,customer_name,customer_email,status,total_qar,created_at,is_test",
                order: "created_at.desc", limit: 500, as: PartOrderRow.self)
        } : nil
        async let partsTask: Int? = wParts ? await fetchCount("parts") { try await supabase.count("parts") } : nil

        // A table's fingerprint is remembered only once its rows arrived, so a
        // failed download is tried again next time.
        if let v = await projectsTask { projects = v; stamps["projects"] = fresh["projects"] }
        if let v = await profilesTask { profiles = v; stamps["profiles"] = fresh["profiles"] }
        if let v = await sessionsTask { sessions = v; stamps["idea_sessions"] = fresh["idea_sessions"] }
        if let v = await eventsTask { events = v; stamps["project_events"] = fresh["project_events"] }
        if let v = await runsTask { runs = v; stamps["analysis_runs"] = fresh["analysis_runs"] }
        if let v = await usageTask { usage = v; stamps["ai_usage"] = fresh["ai_usage"] }
        if let v = await cadTask { cad = v; stamps["cad_generations"] = fresh["cad_generations"] }
        if let v = await inquiriesTask { inquiries = v; stamps["inquiries"] = fresh["inquiries"] }
        if let v = await ordersTask { orders = v; stamps["part_orders"] = fresh["part_orders"] }
        partsCount = await partsTask ?? partsCount
        ops = await opsSnapshot
        recompute()
    }

    /// Only the checks on this Mac (site, tunnel, logs). Uses no database
    /// download at all, so it can run often.
    func refreshOps() async {
        guard let opsProbe else { return }
        ops = await opsProbe.snapshot()
        errorFeed = makeErrorFeed()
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
