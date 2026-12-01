import Foundation

// Who works here and what each of them has sent in: /api/mobile/employees.
//
// The counting rules (what counts as an employee, what "matched" means, what
// is still to go through) live on the site in lib/mobile/employees.ts, so this
// Mac and the phone show the same numbers rather than two Swift and TypeScript
// implementations drifting apart. This file only fetches and decodes.
//
// It READS. There is nothing here that creates, changes or deletes anything.

struct EmployeesAPI: Sendable {
    let config: Config
    let session: SiteSession

    typealias APIError = StockAPI.APIError

    // MARK: - Shapes

    struct Upload: Decodable, Sendable, Identifiable, Hashable {
        let photo: String
        let at: String
        let by: String
        /// What the employee typed, else what the AI guessed.
        let what: String?
        let whatIsGuess: Bool
        let condition: String
        let qty: Int
        let comment: String?
        /// "matched", "no_match", "waiting" or "no_photo" — the AI's verdict.
        let result: String
        /// "approved", "skipped" or "open" — what you did with it.
        let state: String
        let inbox: String?
        let matchPartId: String?
        let matchName: String?
        let matchSku: String?
        let confidence: String?

        var id: String { photo }

        var resultLabel: String {
            switch result {
            case "matched": return matchName.map { "Matches \($0)" } ?? "Matched in the store"
            case "no_match": return "Nothing like it in the store"
            case "waiting": return "Not looked at yet"
            default: return "Photo gone to USB"
            }
        }

        var stateLabel: String {
            switch state {
            case "approved": return "In the catalogue"
            case "skipped": return "Skipped"
            default: return "Still to go through"
            }
        }

        var conditionLabel: String {
            switch condition {
            case "new": return "New"
            case "good": return "Good"
            case "used": return "Used"
            case "damaged": return "Damaged"
            default: return condition
            }
        }

        var when: String {
            let iso = ISO8601DateFormatter()
            iso.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
            let plain = ISO8601DateFormatter()
            plain.formatOptions = [.withInternetDateTime]
            guard let date = iso.date(from: at) ?? plain.date(from: at) else { return at }
            return date.formatted(date: .abbreviated, time: .shortened)
        }
    }

    struct Employee: Decodable, Sendable, Identifiable, Hashable {
        let id: String?
        let name: String
        let email: String?
        let role: String
        let since: String?
        let lastSignInAt: String?
        let isYou: Bool
        let uploads: Int
        let units: Int
        let firstAt: String?
        let lastAt: String?
        let matched: Int
        let noMatch: Int
        let waiting: Int
        let noPhoto: Int
        let approved: Int
        let skipped: Int
        let recent: [Upload]

        /// Identifiable needs something even for a sender with no account.
        var idKey: String { id ?? email ?? name }

        var roleLabel: String {
            switch role {
            case "super_admin": return "Full access"
            case "workshop": return "Workshop"
            case "none": return "No account"
            default: return role
            }
        }

        /// Uploads nobody has decided about yet.
        var open: Int { max(0, uploads - approved - skipped) }

        var line: String {
            if uploads == 0 { return "Nothing sent yet." }
            let items = "\(uploads) upload\(uploads == 1 ? "" : "s")"
            let units = self.units == uploads ? "" : ", \(self.units) items"
            let left = open > 0 ? ", \(open) still to go through" : ""
            return "\(items)\(units)\(left)."
        }
    }

    struct Totals: Decodable, Sendable, Hashable {
        let people: Int
        let idle: Int
        let uploads: Int
        let units: Int
        let matched: Int
        let noMatch: Int
        let waiting: Int
        let noPhoto: Int
        let approved: Int
        let skipped: Int
        let open: Int
    }

    struct View_: Decodable, Sendable {
        let employees: [Employee]
        let totals: Totals
        let log: [Upload]
        /// True when something arrived from an address with no account.
        let hasUnknownSenders: Bool
    }

    // MARK: - Calls

    private var url: URL { config.siteOrigin.appendingPathComponent("api/mobile/employees") }

    func load() async throws -> View_ {
        var req = URLRequest(url: url)
        req.httpMethod = "GET"
        return try await send(req, as: View_.self)
    }

    // MARK: - Plumbing

    private var urlSession: URLSession {
        let c = URLSessionConfiguration.ephemeral
        c.timeoutIntervalForRequest = 45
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
        case 401: throw APIError.signInNeeded
        case 403: throw APIError.notAllowed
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
