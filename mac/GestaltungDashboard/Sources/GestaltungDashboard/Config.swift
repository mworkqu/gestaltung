import Foundation

/// Everything the dashboard needs to know about *this* machine's install of the
/// site. Nothing is hard-coded: the Supabase URL and the service-role key are
/// read at launch from the live site's own `.env.local`, so no secret is ever
/// compiled into this app or stored in its preferences.
struct Config: Sendable {
    let supabaseURL: URL
    let serviceKey: String
    /// The publishable (anon) key. Used only to sign the owner in to the site's
    /// own API — never to read data, which still goes through the service key.
    let anonKey: String
    var anonKeyPresent: Bool { !anonKey.isEmpty }
    let siteOrigin: URL

    /// ~/Projects/gestaltung-company-webpage
    let baseDir: URL
    /// …/gestaltung-live  — the build that is actually serving traffic
    let liveDir: URL
    /// …/logs
    let logsDir: URL
    /// …/live-scripts
    let scriptsDir: URL

    var envFile: URL { liveDir.appendingPathComponent(".env.local") }

    // MARK: - Loading

    enum LoadError: LocalizedError {
        case noBaseDir(tried: [String])
        case noEnvFile(URL)
        case missingKey(String, URL)
        case badURL(String)

        var errorDescription: String? {
            switch self {
            case .noBaseDir(let tried):
                return "Could not find the site folder. Looked in:\n" + tried.map { "  • \($0)" }.joined(separator: "\n")
            case .noEnvFile(let url):
                return "No .env.local at \(url.path) — the dashboard reads the database settings from there."
            case .missingKey(let key, let url):
                return "\(key) is not set in \(url.path)."
            case .badURL(let s):
                return "NEXT_PUBLIC_SUPABASE_URL is not a valid URL: \(s)"
            }
        }
    }

    /// Candidate locations for the site checkout, best guess first. An explicit
    /// `GESTALTUNG_BASE` environment variable always wins.
    static func candidateBaseDirs() -> [URL] {
        var out: [URL] = []
        if let override = ProcessInfo.processInfo.environment["GESTALTUNG_BASE"], !override.isEmpty {
            out.append(URL(fileURLWithPath: (override as NSString).expandingTildeInPath))
        }
        if let saved = UserDefaults.standard.string(forKey: "baseDir"), !saved.isEmpty {
            out.append(URL(fileURLWithPath: saved))
        }
        let home = FileManager.default.homeDirectoryForCurrentUser
        out.append(home.appendingPathComponent("Projects/gestaltung-company-webpage"))
        out.append(home.appendingPathComponent("gestaltung-company-webpage"))
        return out
    }

    static func load() throws -> Config {
        let fm = FileManager.default
        var tried: [String] = []
        var base: URL?
        for c in candidateBaseDirs() {
            tried.append(c.path)
            if fm.fileExists(atPath: c.appendingPathComponent("gestaltung-live").path) {
                base = c
                break
            }
        }
        guard let baseDir = base else { throw LoadError.noBaseDir(tried: tried) }

        let liveDir = baseDir.appendingPathComponent("gestaltung-live")
        let envFile = liveDir.appendingPathComponent(".env.local")
        guard fm.fileExists(atPath: envFile.path) else { throw LoadError.noEnvFile(envFile) }

        let env = try parseEnvFile(envFile)
        guard let rawURL = env["NEXT_PUBLIC_SUPABASE_URL"], !rawURL.isEmpty else {
            throw LoadError.missingKey("NEXT_PUBLIC_SUPABASE_URL", envFile)
        }
        guard let url = URL(string: rawURL), url.host != nil else { throw LoadError.badURL(rawURL) }
        guard let key = env["SUPABASE_SERVICE_ROLE_KEY"], !key.isEmpty else {
            throw LoadError.missingKey("SUPABASE_SERVICE_ROLE_KEY", envFile)
        }

        // SITE_ORIGIN lives in the launchd plist rather than .env.local, so fall
        // back to the production origin the self-host server.mjs defaults to.
        let origin = env["SITE_ORIGIN"].flatMap { URL(string: $0) }
            ?? URL(string: "https://gestaltung360.com")!

        return Config(
            supabaseURL: url,
            serviceKey: key,
            anonKey: env["NEXT_PUBLIC_SUPABASE_ANON_KEY"] ?? "",
            siteOrigin: origin,
            baseDir: baseDir,
            liveDir: liveDir,
            logsDir: baseDir.appendingPathComponent("logs"),
            scriptsDir: baseDir.appendingPathComponent("live-scripts")
        )
    }

    /// Minimal dotenv reader: `KEY=value`, `#` comments, optional quotes.
    /// Deliberately does not do variable interpolation — the real file does not
    /// use it, and guessing would be worse than not supporting it.
    static func parseEnvFile(_ url: URL) throws -> [String: String] {
        let text = try String(contentsOf: url, encoding: .utf8)
        var out: [String: String] = [:]
        for rawLine in text.split(separator: "\n", omittingEmptySubsequences: false) {
            var line = rawLine.trimmingCharacters(in: .whitespaces)
            if line.isEmpty || line.hasPrefix("#") { continue }
            if line.hasPrefix("export ") { line = String(line.dropFirst(7)) }
            guard let eq = line.firstIndex(of: "=") else { continue }
            let key = line[line.startIndex..<eq].trimmingCharacters(in: .whitespaces)
            var value = line[line.index(after: eq)...].trimmingCharacters(in: .whitespaces)
            if value.count >= 2,
               (value.hasPrefix("\"") && value.hasSuffix("\"")) || (value.hasPrefix("'") && value.hasSuffix("'")) {
                value = String(value.dropFirst().dropLast())
            }
            if !key.isEmpty { out[key] = value }
        }
        return out
    }
}
