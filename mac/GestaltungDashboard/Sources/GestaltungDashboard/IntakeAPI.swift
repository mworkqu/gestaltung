import Foundation

// The photo inbox: /api/mobile/intake and /api/mobile/intake/apply.
//
// The flow this serves, in the owner's words: take a picture of a new product
// now, let Claude work out what it is later, and only then does it become a
// part on the shelf. So a photo posted here is NOT a product — it is a photo
// in a private bucket, and nothing in the shop changes until a draft is
// applied with a count.
//
// Same auth as StockAPI (the signed-in owner's bearer token), same error
// vocabulary, and the apply call lands in the same shelf rules as every other
// way of adding stock.

struct IntakeAPI: Sendable {
    let config: Config
    let session: SiteSession

    typealias APIError = StockAPI.APIError

    // MARK: - Shapes

    struct Photo: Decodable, Sendable, Identifiable, Hashable {
        let path: String
        let bytes: Int
        let at: String
        /// True once Claude has written a draft for it: waiting for you, not for Claude.
        let drafted: Bool
        /// Who put it in the inbox. Photos from before this was recorded have none.
        let by: String?
        var id: String { path }

        var sizeText: String {
            bytes > 0 ? ByteCountFormatter.string(fromByteCount: Int64(bytes), countStyle: .file) : "—"
        }
    }

    struct NewPart: Decodable, Sendable, Hashable {
        let name: String
        let nameAr: String?
        let sku: String?
        let category: String?
        let unitPrice: Double?
        let description: String?
        let tags: [String]?
        let specs: [String: String]?
    }

    struct Draft: Decodable, Sendable, Hashable {
        let photo: String
        let title: String
        let existingPartId: String?
        let newPart: NewPart?
        /// "high", "medium" or "low".
        let confidence: String
        let questions: [String]?
        let notes: String?
        let suggestedQty: Int?
        let at: String
    }

    struct DraftFile: Decodable, Sendable, Identifiable, Hashable {
        let path: String
        let draft: Draft
        var id: String { path }
    }

    /// One person's photos, for a screen arranged by who sent what.
    struct PhotoGroup: Decodable, Sendable, Identifiable, Hashable {
        let by: String?
        let label: String
        let photos: [Photo]
        /// Still waiting for Claude to describe them.
        let waiting: Int
        let lastAt: String
        var id: String { by ?? "\u{0}unattributed" }
    }

    struct View_: Decodable, Sendable {
        let waiting: [Photo]
        /// The same photos, arranged by who sent them.
        let groups: [PhotoGroup]
        let ready: [DraftFile]
        let totals: Totals
        /// Photo path → a signed URL that works for a quarter of an hour.
        let urls: [String: String]

        struct Totals: Decodable, Sendable {
            let waiting: Int
            let ready: Int
        }
    }

    struct Applied: Decodable, Sendable {
        let partId: String
        let created: Bool
        let name: String?
        let qty: Int
        /// Which extra fields from the draft were written onto the new part.
        let enriched: [String]

        var plain: String {
            let what = name ?? "the item"
            let head = created ? "Created \(what) and counted \(qty)" : "Counted \(qty) of \(what)"
            let extra = enriched.isEmpty ? "" : " Also saved: \(enriched.joined(separator: ", "))."
            return "\(head). It now sells from our own shelf first, next day.\(extra)"
        }
    }

    private struct Removed: Decodable { let removed: [String] }

    // MARK: - Calls

    private var intakeURL: URL { config.siteOrigin.appendingPathComponent("api/mobile/intake") }
    private var applyURL: URL { config.siteOrigin.appendingPathComponent("api/mobile/intake/apply") }

    func load() async throws -> View_ {
        var req = URLRequest(url: intakeURL)
        req.httpMethod = "GET"
        return try await send(req, as: View_.self)
    }

    /// Put one picture in the inbox. Nothing else happens to it.
    func upload(_ data: Data, contentType: String) async throws -> String {
        struct Saved: Decodable { let path: String }
        var req = URLRequest(url: intakeURL)
        req.httpMethod = "POST"
        req.setValue(contentType, forHTTPHeaderField: "Content-Type")
        req.httpBody = data
        return try await send(req, as: Saved.self).path
    }

    /// Turn a draft into a part on the shelf, with the count you typed.
    func apply(draft path: String, qty: Int) async throws -> Applied {
        var req = URLRequest(url: applyURL)
        req.httpMethod = "POST"
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.httpBody = try? JSONSerialization.data(withJSONObject: ["draft": path, "qty": qty])
        return try await send(req, as: Applied.self)
    }

    /// Throw a draft away: Claude got it wrong, or the photo was a mistake.
    func discard(draft path: String) async throws {
        var req = URLRequest(url: applyURL)
        req.httpMethod = "POST"
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.httpBody = try? JSONSerialization.data(withJSONObject: ["draft": path, "discard": true])
        _ = try await send(req, as: Removed.self)
    }

    /// Drop a photo nobody has drafted yet.
    func discard(photo path: String) async throws {
        var comps = URLComponents(url: intakeURL, resolvingAgainstBaseURL: false)!
        comps.queryItems = [URLQueryItem(name: "path", value: path)]
        var req = URLRequest(url: comps.url!)
        req.httpMethod = "DELETE"
        _ = try await send(req, as: Removed.self)
    }

    // MARK: - Plumbing

    private var urlSession: URLSession {
        let c = URLSessionConfiguration.ephemeral
        // A full-size photo on a slow line needs longer than a JSON call.
        c.timeoutIntervalForRequest = 90
        return URLSession(configuration: c)
    }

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
        case 413: throw APIError.rejected("the picture is too big")
        case 415: throw APIError.rejected("that file is not a photo we can read")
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
