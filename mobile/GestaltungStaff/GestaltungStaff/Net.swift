import CoreLocation
import Foundation
import Security

// Everything that talks to the outside: sign-in, the one feed, the two writes.
//
// The app holds no secret. The Supabase values below are PUBLIC — the website
// sends the same two to every browser. They only let the app ask Supabase to
// sign a person in; the website then checks that person is an admin before it
// answers anything (lib/auth/bearer.ts).

enum Config {
    static let site = "https://gestaltung360.com/api/mobile/"
    static let tokenURL = "https://jgwuafubtmpaonsznfyw.supabase.co/auth/v1/token?grant_type="
    static let anonKey = "sb_publishable_ynvZfV03QyXffaPXcu-RRA_sYmVKLw9"
    static let keychain = "com.gestaltung.staff.phone"
}

// MARK: - What the site sends

struct Feed: Decodable {
    var meetings: [Meeting]
    var jobs: [Job]
    var stock: [Part]
}

struct Meeting: Decodable, Identifiable {
    let id: String
    let startsAt: Date
    let today: Bool
    let mode: String
    let name: String
    let phone: String
    let topic: String?
    let meetLink: String?
}

struct Job: Decodable, Identifiable {
    let id: String
    let kind: String
    var status: String
    let project: String?
    let note: String?
    let etaAt: Date?
    let late: Bool
}

/// One product and how many of it are on our shelf. The shelf list calls the
/// two fields `partId` / `qty`, the catalogue search `id` / `onShelf`; this
/// reads either so the app needs one type and one screen for both.
struct Part: Decodable, Identifiable {
    let id: String
    let name: String
    let sku: String?
    var qty: Int

    private enum K: String, CodingKey { case partId, id, name, sku, qty, onShelf }

    init(id: String, name: String, sku: String?, qty: Int) {
        self.id = id; self.name = name; self.sku = sku; self.qty = qty
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: K.self)
        id = try c.decodeIfPresent(String.self, forKey: .partId) ?? c.decode(String.self, forKey: .id)
        sku = try c.decodeIfPresent(String.self, forKey: .sku)
        name = try c.decodeIfPresent(String.self, forKey: .name) ?? sku ?? "Unnamed"
        qty = try c.decodeIfPresent(Int.self, forKey: .qty) ?? c.decodeIfPresent(Int.self, forKey: .onShelf) ?? 0
    }
}

private struct Hits: Decodable { let parts: [Part] }

/// One item an employee photographed as it came in. The photo itself is on the
/// Mac; the app shows this line about it and fetches the photo only when the
/// line is opened, into memory.
struct Arrival: Decodable, Identifiable {
    var id: String { photo }
    let photo: String
    let name: String?
    let condition: String
    let qty: Int
    let comment: String?
    /// The e-mail of the employee who sent it.
    var by: String?
    let at: Date
    /// What the Mac's AI made of the photo, once it has looked.
    var ai: Guess?
    /// Where the photo was taken, if the employee shared it.
    var place: Spot?

    struct Spot: Decodable {
        let lat: Double
        let lon: Double

        var map: URL? { URL(string: "https://maps.apple.com/?ll=\(lat),\(lon)&q=\(lat),\(lon)") }
    }

    private enum CodingKeys: String, CodingKey {
        case photo, name, condition, qty, comment, by, at, ai
        case place = "where"
    }

    struct Guess: Decodable {
        struct Match: Decodable { let name: String }
        let what: String?
        let match: Match?

        /// One line for the list. A suggestion: the owner decides.
        var line: String? {
            if let match { return "AI: closest in the store is \(match.name)" }
            if let what { return "AI: looks like \(what), not found in the store" }
            return nil
        }
    }

    /// The part of the e-mail before the @: enough to tell people apart.
    var sender: String? {
        guard let by, !by.isEmpty else { return nil }
        return String(by.prefix { $0 != "@" })
    }
}

private struct Arrivals: Decodable { let arrivals: [Arrival] }

// MARK: - Errors, in words a person can act on

struct Failure: LocalizedError {
    let errorDescription: String?
    /// True when the only way forward is signing in again.
    var signedOut = false

    init(_ text: String, signedOut: Bool = false) {
        errorDescription = text
        self.signedOut = signedOut
    }

    static func http(_ code: Int) -> Failure {
        switch code {
        case 401: return Failure("Please sign in again.", signedOut: true)
        case 403: return Failure("This account is not an admin of the site.")
        case 404: return Failure("That is no longer on the site.")
        case 409: return Failure("Someone already started this job.")
        case 413: return Failure("That photo is too large to send.")
        case 429: return Failure("Too many requests. Try again in a minute.")
        case 503: return Failure("The Mac could not save it. Nothing was sent — try again.")
        default: return Failure("The site answered with an error (\(code)).")
        }
    }
}

// MARK: - Session

/// Signs in against Supabase and carries the token on every call. Only the
/// tokens are kept, in the Keychain; the password is never stored.
actor Session {
    private struct Tokens: Codable {
        var access: String
        var refresh: String
        var expires: Date
    }

    private var tokens: Tokens?

    init() {
        let query: [String: Any] = Self.item.merging([
            kSecReturnData as String: true,
            kSecMatchLimit as String: kSecMatchLimitOne,
        ]) { a, _ in a }
        var found: CFTypeRef?
        if SecItemCopyMatching(query as CFDictionary, &found) == errSecSuccess, let data = found as? Data {
            tokens = try? JSONDecoder().decode(Tokens.self, from: data)
        }
    }

    var signedIn: Bool { tokens != nil }

    func signIn(email: String, password: String) async throws {
        try await grant("password", ["email": email, "password": password])
    }

    func signOut() {
        tokens = nil
        SecItemDelete(Self.item as CFDictionary)
    }

    func get<T: Decodable>(_ path: String, as type: T.Type) async throws -> T {
        let data = try await send(path, body: nil)
        let decoder = JSONDecoder()
        decoder.dateDecodingStrategy = .custom { d in
            let text = try d.singleValueContainer().decode(String.self)
            guard let date = Self.isoDate(text) else {
                throw Failure("Could not read a date from the site.")
            }
            return date
        }
        do { return try decoder.decode(type, from: data) } catch let f as Failure { throw f } catch {
            throw Failure("Could not read the site's reply.")
        }
    }

    /// Catalogue search for "add a part".
    func search(_ text: String) async throws -> [Part] {
        let q = text.addingPercentEncoding(withAllowedCharacters: .alphanumerics) ?? ""
        return try await get("business?q=\(q)", as: Hits.self).parts
    }

    /// Set the counted units of one product on our shelf.
    func setShelf(_ partId: String, qty: Int) async throws {
        let data = try await send("stock", body: ["partId": partId, "qty": qty])
        // The site answers 200 even when the count itself was refused, with the
        // reason inside — so look, rather than report a save that did not happen.
        let reply = try? JSONSerialization.jsonObject(with: data) as? [String: Any]
        if let shelf = reply?["shelf"] as? [String: Any], let reason = shelf["error"] as? String {
            throw Failure("The count was not saved (\(reason)).")
        }
    }

    func startJob(_ id: String) async throws {
        _ = try await send("staff", body: ["job": id])
    }

    func arrivals() async throws -> [Arrival] {
        try await get("arrivals", as: Arrivals.self).arrivals
    }

    /// One photo back from the Mac, to look at. Held in memory by whoever
    /// asked; nothing is written to the phone.
    func arrivalPhoto(_ name: String) async throws -> Data {
        let q = name.addingPercentEncoding(withAllowedCharacters: .alphanumerics) ?? ""
        return try await send("arrivals?photo=\(q)", body: nil)
    }

    /// Hand one photo and what the employee said about it to the Mac. The
    /// JPEG exists only in memory here; nothing is written to the phone.
    func sendArrival(jpeg: Data, name: String, condition: String, qty: Int, comment: String, place: CLLocation?) async throws {
        var query = URLComponents()
        query.queryItems = [
            URLQueryItem(name: "condition", value: condition),
            URLQueryItem(name: "qty", value: String(qty)),
            URLQueryItem(name: "name", value: name),
            URLQueryItem(name: "comment", value: comment),
        ]
        if let place {
            query.queryItems? += [
                URLQueryItem(name: "lat", value: String(place.coordinate.latitude)),
                URLQueryItem(name: "lon", value: String(place.coordinate.longitude)),
                URLQueryItem(name: "acc", value: String(Int(max(place.horizontalAccuracy, 0).rounded()))),
            ]
        }
        _ = try await send("arrivals?\(query.percentEncodedQuery ?? "")", data: jpeg, type: "image/jpeg")
    }

    // MARK: Internals

    private static let item: [String: Any] = [
        kSecClass as String: kSecClassGenericPassword,
        kSecAttrService as String: Config.keychain,
        kSecAttrAccount as String: "tokens",
    ]

    private static func isoDate(_ text: String) -> Date? {
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        if let d = f.date(from: text) { return d }
        f.formatOptions = [.withInternetDateTime]
        return f.date(from: text)
    }

    private func send(_ path: String, body: [String: Any]?) async throws -> Data {
        try await send(path, data: body.map { try JSONSerialization.data(withJSONObject: $0) }, type: "application/json")
    }

    private func send(_ path: String, data body: Data?, type: String) async throws -> Data {
        guard tokens != nil else { throw Failure.http(401) }
        if let t = tokens, t.expires < Date().addingTimeInterval(60) {
            do { try await grant("refresh_token", ["refresh_token": t.refresh]) } catch {
                // A refresh token that no longer works means the session is over.
                signOut()
                throw Failure.http(401)
            }
        }
        var req = URLRequest(url: URL(string: Config.site + path)!)
        req.setValue("Bearer \(tokens?.access ?? "")", forHTTPHeaderField: "Authorization")
        if let body {
            req.httpMethod = "POST"
            req.setValue(type, forHTTPHeaderField: "Content-Type")
            req.httpBody = body
        }
        let (data, code) = try await run(req)
        guard code == 200 else {
            if code == 401 { signOut() }
            throw Failure.http(code)
        }
        return data
    }

    private func grant(_ type: String, _ body: [String: String]) async throws {
        var req = URLRequest(url: URL(string: Config.tokenURL + type)!)
        req.httpMethod = "POST"
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.setValue(Config.anonKey, forHTTPHeaderField: "apikey")
        req.httpBody = try JSONSerialization.data(withJSONObject: body)

        let (data, code) = try await run(req)
        let reply = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] ?? [:]
        guard code == 200,
              let access = reply["access_token"] as? String,
              let refresh = reply["refresh_token"] as? String,
              let seconds = reply["expires_in"] as? Double
        else {
            let said = reply["error_description"] ?? reply["msg"] ?? "That email and password did not work."
            throw Failure("\(said)")
        }
        let fresh = Tokens(access: access, refresh: refresh, expires: Date().addingTimeInterval(seconds))
        tokens = fresh
        if let data = try? JSONEncoder().encode(fresh) {
            SecItemDelete(Self.item as CFDictionary)
            // Readable after the first unlock, and never synced to iCloud.
            let add = Self.item.merging([
                kSecValueData as String: data,
                kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlock,
            ]) { a, _ in a }
            SecItemAdd(add as CFDictionary, nil)
        }
    }

    private func run(_ req: URLRequest) async throws -> (Data, Int) {
        var req = req
        req.timeoutInterval = 30
        // No URL cache on disk: the answers are never reused and the app is
        // meant to take no room on the phone beyond itself.
        req.cachePolicy = .reloadIgnoringLocalCacheData
        do {
            let (data, response) = try await URLSession.shared.data(for: req)
            return (data, (response as? HTTPURLResponse)?.statusCode ?? 0)
        } catch {
            throw Failure(error.localizedDescription)
        }
    }
}
