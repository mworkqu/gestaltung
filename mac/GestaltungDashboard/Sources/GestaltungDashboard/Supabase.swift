import Foundation

/// Read-only PostgREST client. The dashboard never writes: every call here is a
/// GET. That is deliberate — this app watches the live site, it does not change
/// its data, so a bug in the dashboard cannot damage a customer's project.
actor Supabase {
    private let base: URL
    private let key: String
    private let session: URLSession

    init(config: Config) {
        self.base = config.supabaseURL.appendingPathComponent("rest/v1")
        self.key = config.serviceKey
        let cfg = URLSessionConfiguration.ephemeral
        cfg.timeoutIntervalForRequest = 30
        cfg.httpAdditionalHeaders = [
            "apikey": config.serviceKey,
            "Authorization": "Bearer \(config.serviceKey)",
            "Accept": "application/json",
        ]
        self.session = URLSession(configuration: cfg)
    }

    enum SupabaseError: LocalizedError {
        case http(Int, String, table: String)
        case badResponse(String)

        var errorDescription: String? {
            switch self {
            case .http(let code, let body, let table):
                return "\(table): HTTP \(code)\(body.isEmpty ? "" : " — \(body.prefix(300))")"
            case .badResponse(let s):
                return s
            }
        }
    }

    private func request(_ table: String, query: [String: String], countOnly: Bool) -> URLRequest {
        var comps = URLComponents(url: base.appendingPathComponent(table), resolvingAgainstBaseURL: false)!
        comps.queryItems = query.map { URLQueryItem(name: $0.key, value: $0.value) }
        var req = URLRequest(url: comps.url!)
        req.httpMethod = "GET"
        if countOnly {
            req.setValue("count=exact", forHTTPHeaderField: "Prefer")
            req.setValue("0-0", forHTTPHeaderField: "Range")
        }
        return req
    }

    /// Fetch rows and decode them.
    func rows<T: Decodable>(_ table: String,
                            select: String = "*",
                            order: String? = nil,
                            limit: Int? = nil,
                            filters: [String: String] = [:],
                            as type: T.Type = T.self) async throws -> [T] {
        var q = filters
        q["select"] = select
        if let order { q["order"] = order }
        if let limit { q["limit"] = String(limit) }

        let (data, response) = try await session.data(for: request(table, query: q, countOnly: false))
        guard let http = response as? HTTPURLResponse else {
            throw SupabaseError.badResponse("No HTTP response for \(table)")
        }
        guard (200...299).contains(http.statusCode) else {
            throw SupabaseError.http(http.statusCode, String(data: data, encoding: .utf8) ?? "", table: table)
        }
        do {
            return try JSONDecoder().decode([T].self, from: data)
        } catch {
            throw SupabaseError.badResponse("\(table): could not read the reply — \(error)")
        }
    }

    /// A fingerprint of a table: its row count plus the newest value of a
    /// timestamp column, in one request of a few hundred bytes. If it has not
    /// changed since the last look, the table has not either, and the full
    /// rows need not be downloaded again.
    func stamp(_ table: String, column: String) async throws -> String {
        let q = ["select": column, "order": "\(column).desc"]
        let (data, response) = try await session.data(for: request(table, query: q, countOnly: true))
        guard let http = response as? HTTPURLResponse else {
            throw SupabaseError.badResponse("No HTTP response for \(table)")
        }
        guard (200...299).contains(http.statusCode) else {
            throw SupabaseError.http(http.statusCode, String(data: data, encoding: .utf8) ?? "", table: table)
        }
        let range = http.value(forHTTPHeaderField: "content-range") ?? ""
        return range + "|" + (String(data: data, encoding: .utf8) ?? "")
    }

    /// Exact row count, read from the `content-range` header.
    func count(_ table: String, filters: [String: String] = [:]) async throws -> Int {
        var q = filters
        q["select"] = "id"
        let (data, response) = try await session.data(for: request(table, query: q, countOnly: true))
        guard let http = response as? HTTPURLResponse else {
            throw SupabaseError.badResponse("No HTTP response for \(table)")
        }
        guard (200...299).contains(http.statusCode) else {
            throw SupabaseError.http(http.statusCode, String(data: data, encoding: .utf8) ?? "", table: table)
        }
        guard let range = http.value(forHTTPHeaderField: "content-range"),
              let total = range.split(separator: "/").last, let n = Int(total) else {
            return 0
        }
        return n
    }
}
