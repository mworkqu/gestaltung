import Foundation

// The site's own stock endpoints, called as the signed-in owner.
//
// This is the whole reason SiteSession exists: putting units on the shelf has
// to run the site's shelf rules (the own-stock offer at one day, the park at
// zero, the markup switch for a mirror product), and those live on the site.
// Writing `own_stock` straight from here would save a number that changes
// nothing a customer sees.

struct StockAPI: Sendable {
    let config: Config
    let session: SiteSession

    enum APIError: LocalizedError {
        case signInNeeded
        case notAllowed
        case notFound
        case rateLimited
        case unavailable
        case rejected(String)
        case http(Int)
        case network(String)

        var errorDescription: String? {
            switch self {
            case .signInNeeded: return "Sign in to the site to change stock."
            case .notAllowed: return "That account is not a super admin of the site."
            case .notFound: return "That part no longer exists."
            case .rateLimited: return "Too many changes in a minute. Wait a moment."
            case .unavailable: return "The site could not reach its database."
            case .rejected(let f): return "The site rejected the request (\(f))."
            case .http(let c): return "The site answered with an error (HTTP \(c))."
            case .network(let m): return m
            }
        }
    }

    private var urlSession: URLSession {
        let c = URLSessionConfiguration.ephemeral
        c.timeoutIntervalForRequest = 30
        return URLSession(configuration: c)
    }

    private var businessURL: URL { config.siteOrigin.appendingPathComponent("api/mobile/business") }
    private var stockURL: URL { config.siteOrigin.appendingPathComponent("api/mobile/stock") }

    // MARK: - Reading the catalogue

    struct PartHit: Decodable, Sendable, Identifiable {
        let id: String
        let sku: String?
        let name: String?
        let nameAr: String?
        let category: String?
        let unitPrice: Double
        /// Units already counted on our shelf.
        let onShelf: Int

        var label: String { name ?? nameAr ?? sku ?? "Untitled" }
    }

    private struct Hits: Decodable { let parts: [PartHit] }

    func search(_ query: String) async throws -> [PartHit] {
        let trimmed = query.trimmingCharacters(in: .whitespacesAndNewlines)
        guard trimmed.count >= 2 else { return [] }
        var comps = URLComponents(url: businessURL, resolvingAgainstBaseURL: false)!
        comps.queryItems = [URLQueryItem(name: "q", value: trimmed)]

        var req = URLRequest(url: comps.url!)
        req.httpMethod = "GET"
        return try await send(req, as: Hits.self).parts
    }

    // MARK: - Writing

    struct Outcome: Decodable, Sendable {
        let partId: String
        /// True when the part was not in the catalogue and has just been made.
        let created: Bool
        let sku: String?
        let name: String?
        let shelf: Shelf

        struct Shelf: Decodable, Sendable {
            let ok: Bool?
            let qty: Int?
            /// "added", "parked", "none" or "failed".
            let offer: String?
            let reason: String?
            let priceFixed: Double?
            let error: String?
        }

        /// One sentence for the journal and the UI.
        var plain: String {
            let what = name ?? sku ?? "the item"
            if let e = shelf.error { return "Nothing saved — \(e)." }
            let n = shelf.qty ?? 0
            let head = created ? "Created \(what) and counted \(n)" : "Counted \(n) of \(what)"
            switch shelf.offer {
            case "added": return "\(head). It now sells from our own shelf first, next day."
            case "parked": return "\(head). At zero our offer is parked, so other suppliers show."
            case "failed": return "\(head), but the own-stock offer failed\(shelf.reason.map { " (\($0))" } ?? "")."
            default: return "\(head)."
            }
        }
    }

    /// Set the shelf count for a part that already exists in the catalogue.
    func setCount(partID: String, qty: Int) async throws -> Outcome {
        try await post(["partId": partID, "qty": qty])
    }

    /// Create a part that is not in the catalogue, then count it.
    func addNewPart(name: String, unitPrice: Double?, qty: Int) async throws -> Outcome {
        var newPart: [String: Any] = ["name": name]
        if let unitPrice { newPart["unitPrice"] = unitPrice }
        return try await post(["newPart": newPart, "qty": qty])
    }

    private func post(_ body: [String: Any]) async throws -> Outcome {
        var req = URLRequest(url: stockURL)
        req.httpMethod = "POST"
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.httpBody = try? JSONSerialization.data(withJSONObject: body)
        return try await send(req, as: Outcome.self)
    }

    // MARK: - Plumbing

    private func send<T: Decodable>(_ request: URLRequest, as type: T.Type) async throws -> T {
        var req = request
        let token: String
        do {
            token = try await session.accessToken()
        } catch {
            throw APIError.signInNeeded
        }
        req.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        req.cachePolicy = .reloadIgnoringLocalCacheData

        let data: Data
        let response: URLResponse
        do {
            (data, response) = try await urlSession.data(for: req)
        } catch {
            throw APIError.network(error.localizedDescription)
        }

        let code = (response as? HTTPURLResponse)?.statusCode ?? 0
        switch code {
        case 200...299: break
        case 400:
            let field = ((try? JSONSerialization.jsonObject(with: data)) as? [String: Any])?["field"] as? String
            throw APIError.rejected(field ?? "bad request")
        case 401: throw APIError.signInNeeded
        case 403: throw APIError.notAllowed
        case 404: throw APIError.notFound
        case 429: throw APIError.rateLimited
        case 503: throw APIError.unavailable
        default: throw APIError.http(code)
        }

        guard let decoded = try? JSONDecoder().decode(T.self, from: data) else {
            throw APIError.http(code)
        }
        return decoded
    }
}
