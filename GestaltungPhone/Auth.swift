import Foundation
import Security

/// Sign-in against Supabase, and the token the API calls carry.
///
/// The app holds no secret of its own. It exchanges the admin's email and
/// password with Supabase for an access token, keeps the refresh token in the
/// iOS Keychain, and sends the access token to the website. The password is
/// never written to disk and never kept in memory after the exchange.
actor Auth {
    struct Tokens: Codable, Sendable {
        let accessToken: String
        let refreshToken: String
        let expiresAt: Date

        var isFresh: Bool { expiresAt > Date().addingTimeInterval(60) }

        enum CodingKeys: String, CodingKey {
            case accessToken = "access_token"
            case refreshToken = "refresh_token"
            case expiresAt = "expires_at"
        }
    }

    /// What Supabase answers on a token grant.
    private struct GrantResponse: Decodable {
        let access_token: String
        let refresh_token: String
        let expires_in: Int
    }

    private struct GrantError: Decodable {
        let error_description: String?
        let msg: String?
        let error: String?
        var message: String? { error_description ?? msg ?? error }
    }

    enum AuthError: LocalizedError {
        case badCredentials(String?)
        case network(String)
        case notSignedIn

        var errorDescription: String? {
            switch self {
            case .badCredentials(let m): return m ?? "That email and password did not work."
            case .network(let m): return m
            case .notSignedIn: return "Please sign in."
            }
        }
    }

    private var tokens: Tokens?
    private let session: URLSession = {
        let c = URLSessionConfiguration.ephemeral
        c.timeoutIntervalForRequest = 30
        return URLSession(configuration: c)
    }()

    init() {
        tokens = Keychain.loadTokens()
    }

    var isSignedIn: Bool { tokens != nil }

    // MARK: - Sign in / out

    func signIn(email: String, password: String) async throws {
        var url = URLComponents(url: Config.tokenURL, resolvingAgainstBaseURL: false)!
        url.queryItems = [URLQueryItem(name: "grant_type", value: "password")]
        let body = ["email": email, "password": password]
        let grant = try await grant(url: url.url!, body: body)
        store(grant)
    }

    func signOut() {
        tokens = nil
        Keychain.clearTokens()
    }

    /// A valid access token, refreshing it first when it is about to expire.
    func accessToken() async throws -> String {
        guard let current = tokens else { throw AuthError.notSignedIn }
        if current.isFresh { return current.accessToken }

        var url = URLComponents(url: Config.tokenURL, resolvingAgainstBaseURL: false)!
        url.queryItems = [URLQueryItem(name: "grant_type", value: "refresh_token")]
        do {
            let grant = try await grant(url: url.url!, body: ["refresh_token": current.refreshToken])
            store(grant)
            return grant.access_token
        } catch {
            // A refresh token that no longer works means the session is over.
            signOut()
            throw AuthError.notSignedIn
        }
    }

    // MARK: - Internals

    private func store(_ g: GrantResponse) {
        let t = Tokens(accessToken: g.access_token,
                       refreshToken: g.refresh_token,
                       expiresAt: Date().addingTimeInterval(TimeInterval(g.expires_in)))
        tokens = t
        Keychain.saveTokens(t)
    }

    private func grant(url: URL, body: [String: String]) async throws -> GrantResponse {
        var req = URLRequest(url: url)
        req.httpMethod = "POST"
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.setValue(Config.supabaseAnonKey, forHTTPHeaderField: "apikey")
        req.httpBody = try JSONSerialization.data(withJSONObject: body)

        let (data, response): (Data, URLResponse)
        do {
            (data, response) = try await session.data(for: req)
        } catch {
            throw AuthError.network(error.localizedDescription)
        }
        let code = (response as? HTTPURLResponse)?.statusCode ?? 0
        guard (200...299).contains(code) else {
            let message = (try? JSONDecoder().decode(GrantError.self, from: data))?.message
            throw AuthError.badCredentials(message)
        }
        do {
            return try JSONDecoder().decode(GrantResponse.self, from: data)
        } catch {
            throw AuthError.network("Could not read the sign-in reply.")
        }
    }
}

// MARK: - Keychain

/// The refresh token lives in the Keychain, reachable only after the first
/// unlock of the device, and never synced to iCloud.
enum Keychain {
    private static let service = "com.gestaltung.dashboard.phone"
    private static let account = "supabase-tokens"

    static func saveTokens(_ t: Auth.Tokens) {
        guard let data = try? JSONEncoder().encode(t) else { return }
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: account,
        ]
        SecItemDelete(query as CFDictionary)
        var add = query
        add[kSecValueData as String] = data
        add[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlock
        SecItemAdd(add as CFDictionary, nil)
    }

    static func loadTokens() -> Auth.Tokens? {
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: account,
            kSecReturnData as String: true,
            kSecMatchLimit as String: kSecMatchLimitOne,
        ]
        var item: CFTypeRef?
        guard SecItemCopyMatching(query as CFDictionary, &item) == errSecSuccess,
              let data = item as? Data else { return nil }
        return try? JSONDecoder().decode(Auth.Tokens.self, from: data)
    }

    static func clearTokens() {
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: account,
        ]
        SecItemDelete(query as CFDictionary)
    }
}
