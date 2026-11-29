import Foundation

// Signing in to the site as the owner, so this Mac can use the site's own API.
//
// Why this exists at all, when the app already holds the service-role key:
//
// Putting units on the shelf is not just a number in `own_stock`. The website
// also gives the product an own-stock supplier offer at one day, parks that
// offer when the count goes back to zero, and switches a mirror product to
// 'markup' first. That is what actually makes our shelf sell ahead of Voltaat,
// DigiKey and Mouser (docs/SOURCING_ORDER.md) — a count on its own changes
// nothing a customer can see.
//
// That logic lives in one place on the site (lib/admin/shelf-apply.ts) and is
// reached through POST /api/mobile/stock, which authenticates a *person*, not a
// key. So the owner signs in here once, and this Mac uses the same write path
// as the phone. The alternative — reimplementing the offer rules in Swift —
// is exactly the kind of second copy that drifts out of step.
//
// The service key is still used for every read. Only this one write goes
// through the site.

actor SiteSession {
    private let config: Config

    private var accessTokenValue: String?
    private var accessTokenExpiry: Date?

    init(config: Config) {
        self.config = config
    }

    enum SessionError: LocalizedError {
        case noAnonKey
        case badCredentials(String)
        case network(String)
        case notSignedIn

        var errorDescription: String? {
            switch self {
            case .noAnonKey:
                return "NEXT_PUBLIC_SUPABASE_ANON_KEY is missing from .env.local, so this Mac cannot sign in to the site."
            case .badCredentials(let m): return m
            case .network(let m): return m
            case .notSignedIn: return "Sign in to the site first."
            }
        }
    }

    /// True when a refresh token is on this Mac, whether or not it still works.
    var hasSavedSession: Bool { Keychain.read() != nil }

    private var session: URLSession {
        let c = URLSessionConfiguration.ephemeral
        c.timeoutIntervalForRequest = 30
        return URLSession(configuration: c)
    }

    // MARK: - Signing in

    func signIn(email: String, password: String) async throws {
        guard !config.anonKey.isEmpty else { throw SessionError.noAnonKey }

        var url = URLComponents(url: config.supabaseURL.appendingPathComponent("auth/v1/token"),
                                resolvingAgainstBaseURL: false)!
        url.queryItems = [URLQueryItem(name: "grant_type", value: "password")]

        let body = try JSONSerialization.data(withJSONObject: ["email": email, "password": password])
        let token = try await tokenRequest(url: url.url!, body: body)
        store(token)
    }

    func signOut() {
        accessTokenValue = nil
        accessTokenExpiry = nil
        Keychain.delete()
    }

    /// A usable access token, refreshing it when it is close to expiry.
    func accessToken() async throws -> String {
        if let t = accessTokenValue, let exp = accessTokenExpiry, exp.timeIntervalSinceNow > 60 {
            return t
        }
        guard let refresh = Keychain.read() else { throw SessionError.notSignedIn }

        var url = URLComponents(url: config.supabaseURL.appendingPathComponent("auth/v1/token"),
                                resolvingAgainstBaseURL: false)!
        url.queryItems = [URLQueryItem(name: "grant_type", value: "refresh_token")]
        let body = try JSONSerialization.data(withJSONObject: ["refresh_token": refresh])

        do {
            let token = try await tokenRequest(url: url.url!, body: body)
            store(token)
            return token.accessToken
        } catch {
            // A refresh token that no longer works is worse than none: it makes
            // the app look signed in and fail every write.
            Keychain.delete()
            throw SessionError.notSignedIn
        }
    }

    // MARK: - Plumbing

    private struct TokenReply: Decodable {
        let access_token: String
        let refresh_token: String
        let expires_in: Int?
    }

    private struct Token {
        let accessToken: String
        let refreshToken: String
        let expiresIn: Int
    }

    private func tokenRequest(url: URL, body: Data) async throws -> Token {
        var req = URLRequest(url: url)
        req.httpMethod = "POST"
        req.setValue(config.anonKey, forHTTPHeaderField: "apikey")
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.httpBody = body

        let data: Data
        let response: URLResponse
        do {
            (data, response) = try await session.data(for: req)
        } catch {
            throw SessionError.network(error.localizedDescription)
        }

        let code = (response as? HTTPURLResponse)?.statusCode ?? 0
        guard (200...299).contains(code) else {
            let message = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any]
            let text = (message?["error_description"] as? String)
                ?? (message?["msg"] as? String)
                ?? "Sign-in failed (HTTP \(code))."
            throw SessionError.badCredentials(text)
        }

        guard let reply = try? JSONDecoder().decode(TokenReply.self, from: data) else {
            throw SessionError.badCredentials("The site's sign-in reply could not be read.")
        }
        return Token(accessToken: reply.access_token, refreshToken: reply.refresh_token, expiresIn: reply.expires_in ?? 3600)
    }

    private func store(_ token: Token) {
        accessTokenValue = token.accessToken
        accessTokenExpiry = Date().addingTimeInterval(TimeInterval(token.expiresIn))
        Keychain.write(token.refreshToken)
    }

    /// The refresh token in the login keychain. The access token is kept in
    /// memory only, so quitting the app leaves nothing usable behind on disk
    /// beyond the refresh token the owner can revoke by signing out.
    enum Keychain {
        private static let service = "com.gestaltung.dashboard.mac"
        private static let account = "site-refresh-token"

        private static var base: [String: Any] {
            [kSecClass as String: kSecClassGenericPassword,
             kSecAttrService as String: service,
             kSecAttrAccount as String: account]
        }

        static func write(_ value: String) {
            delete()
            var q = base
            q[kSecValueData as String] = Data(value.utf8)
            q[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlock
            SecItemAdd(q as CFDictionary, nil)
        }

        static func read() -> String? {
            var q = base
            q[kSecReturnData as String] = true
            q[kSecMatchLimit as String] = kSecMatchLimitOne
            var out: CFTypeRef?
            guard SecItemCopyMatching(q as CFDictionary, &out) == errSecSuccess,
                  let data = out as? Data,
                  let s = String(data: data, encoding: .utf8), !s.isEmpty else { return nil }
            return s
        }

        static func delete() {
            SecItemDelete(base as CFDictionary)
        }
    }
}
