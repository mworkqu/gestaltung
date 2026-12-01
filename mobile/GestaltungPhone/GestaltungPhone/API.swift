import Foundation

/// Calls the website's read-only dashboard endpoint. Every request carries the
/// signed-in admin's Supabase access token; the app itself can read nothing.
struct API: Sendable {
    let auth: Auth

    enum APIError: LocalizedError {
        case signInNeeded
        case notAllowed
        case rateLimited
        case unavailable
        case notFound
        case http(Int)
        case network(String)
        case decoding(String)

        var errorDescription: String? {
            switch self {
            case .signInNeeded: return "Your session has expired — please sign in again."
            case .notAllowed: return "This account is not an admin of the site."
            case .rateLimited: return "Too many requests. Try again in a moment."
            case .unavailable: return "The site is up but its database settings are missing."
            case .notFound: return "That item no longer exists on the site."
            case .http(let c): return "The site answered with an error (HTTP \(c))."
            case .network(let m): return m
            case .decoding(let m): return "Could not read the site's reply — \(m)"
            }
        }
    }

    private var session: URLSession {
        let c = URLSessionConfiguration.ephemeral
        c.timeoutIntervalForRequest = 30
        c.waitsForConnectivity = false
        return URLSession(configuration: c)
    }

    func summary(includeTest: Bool) async throws -> Summary {
        var comps = URLComponents(url: Config.summaryURL, resolvingAgainstBaseURL: false)!
        if includeTest { comps.queryItems = [URLQueryItem(name: "test", value: "1")] }
        return try await get(comps.url!, as: Summary.self)
    }

    func report() async throws -> Report {
        try await get(Config.reportURL, as: Report.self)
    }

    func detail(id: String) async throws -> IdeaDetail {
        var comps = URLComponents(url: Config.summaryURL, resolvingAgainstBaseURL: false)!
        comps.queryItems = [URLQueryItem(name: "project", value: id)]
        return try await get(comps.url!, as: IdeaDetail.self)
    }

    /// Supply, inventory and demand in one read.
    func business(includeTest: Bool) async throws -> BusinessSummary {
        var comps = URLComponents(url: Config.businessURL, resolvingAgainstBaseURL: false)!
        if includeTest { comps.queryItems = [URLQueryItem(name: "test", value: "1")] }
        return try await get(comps.url!, as: BusinessSummary.self)
    }

    /// Catalogue search for the "add an item" screen.
    func searchParts(_ query: String) async throws -> [PartHit] {
        var comps = URLComponents(url: Config.businessURL, resolvingAgainstBaseURL: false)!
        comps.queryItems = [URLQueryItem(name: "q", value: query)]
        return try await get(comps.url!, as: PartHits.self).parts
    }

    /// Put units on our own shelf. The one call in this app that writes.
    ///
    /// Pass `partId` for something already in the catalogue, or `newName` for
    /// something that is not — the site creates it, unpublished, then counts it.
    func addStock(partId: String?, newName: String?, unitPrice: Double?, qty: Int) async throws -> AddStockOutcome {
        var body: [String: Any] = ["qty": qty]
        if let partId {
            body["partId"] = partId
        } else if let newName {
            var np: [String: Any] = ["name": newName]
            if let unitPrice { np["unitPrice"] = unitPrice }
            body["newPart"] = np
        }
        return try await post(Config.stockURL, body: body, as: AddStockOutcome.self)
    }

    /// The catalogue, one category at a time. `category` nil means everything.
    func products(category: String?, limit: Int = 100) async throws -> ProductList {
        var comps = URLComponents(url: Config.productsURL, resolvingAgainstBaseURL: false)!
        var items = [URLQueryItem(name: "limit", value: String(limit))]
        if let category, !category.isEmpty { items.append(URLQueryItem(name: "category", value: category)) }
        comps.queryItems = items
        return try await get(comps.url!, as: ProductList.self)
    }

    /// Fix one product's name, its price, or both, and get the product back as
    /// the database now holds it. Pass nil to leave a field alone.
    func editProduct(id: String, name: String?, unitPrice: Double?) async throws -> ProductItem {
        var body: [String: Any] = ["partId": id]
        if let name { body["name"] = name }
        if let unitPrice { body["unitPrice"] = unitPrice }
        return try await send(Config.productsURL, method: "PATCH", body: body, as: ProductItem.self)
    }

    /// Who works here and what each of them has sent in. A read.
    func employees() async throws -> EmployeesSummary {
        try await get(Config.employeesURL, as: EmployeesSummary.self)
    }

    // MARK: - The photo inbox

    /// Photos waiting, and the drafts Claude has written for them.
    func intake() async throws -> IntakeView {
        try await get(Config.intakeURL, as: IntakeView.self)
    }

    /// Put one picture in the inbox. It becomes nothing else until a draft is
    /// applied: no part, no product, nothing in the shop.
    func uploadPhoto(_ data: Data, contentType: String) async throws -> String {
        let token = try await tokenOrThrow()
        var req = URLRequest(url: Config.intakeURL)
        req.httpMethod = "POST"
        req.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        req.setValue(contentType, forHTTPHeaderField: "Content-Type")
        req.httpBody = data
        // A full-size photo on a phone line needs longer than a JSON call.
        req.timeoutInterval = 90
        return try await send(req, as: IntakeSaved.self).path
    }

    /// Turn one draft into a part on our shelf, with the count you typed.
    func applyDraft(_ path: String, qty: Int) async throws -> IntakeApplied {
        try await post(Config.intakeApplyURL, body: ["draft": path, "qty": qty], as: IntakeApplied.self)
    }

    /// Throw a draft away without creating anything.
    func discardDraft(_ path: String) async throws {
        struct Removed: Decodable { let removed: [String] }
        _ = try await post(Config.intakeApplyURL, body: ["draft": path, "discard": true], as: Removed.self)
    }

    private func post<T: Decodable>(_ url: URL, body: [String: Any], as type: T.Type) async throws -> T {
        try await send(url, method: "POST", body: body, as: T.self)
    }

    /// One place where a write is built, so POST and PATCH cannot drift apart.
    private func send<T: Decodable>(_ url: URL, method: String, body: [String: Any], as type: T.Type) async throws -> T {
        let token = try await tokenOrThrow()
        var req = URLRequest(url: url)
        req.httpMethod = method
        req.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.httpBody = try? JSONSerialization.data(withJSONObject: body)
        return try await send(req, as: T.self)
    }

    private func get<T: Decodable>(_ url: URL, as type: T.Type) async throws -> T {
        let token = try await tokenOrThrow()
        var req = URLRequest(url: url)
        req.httpMethod = "GET"
        req.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        req.cachePolicy = .reloadIgnoringLocalCacheData
        return try await send(req, as: T.self)
    }

    /// One place where a reply turns into either a value or a typed error.
    private func send<T: Decodable>(_ req: URLRequest, as type: T.Type) async throws -> T {
        let data: Data
        let response: URLResponse
        do {
            (data, response) = try await session.data(for: req)
        } catch {
            throw APIError.network(error.localizedDescription)
        }

        let code = (response as? HTTPURLResponse)?.statusCode ?? 0
        switch code {
        case 200...299: break
        case 401: throw APIError.signInNeeded
        case 403: throw APIError.notAllowed
        case 404: throw APIError.notFound
        case 429: throw APIError.rateLimited
        case 503: throw APIError.unavailable
        default: throw APIError.http(code)
        }

        do {
            return try JSONDecoder().decode(T.self, from: data)
        } catch {
            throw APIError.decoding(String(describing: error).prefix(200).description)
        }
    }

    private func tokenOrThrow() async throws -> String {
        do {
            return try await auth.accessToken()
        } catch {
            throw APIError.signInNeeded
        }
    }
}
