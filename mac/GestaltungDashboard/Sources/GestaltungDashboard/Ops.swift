import Foundation

// MARK: - Local machine facts

struct ProcessFact: Sendable, Identifiable {
    let id = UUID()
    let label: String
    let pid: Int32?
    let elapsed: String?     // etime, e.g. "04:21:07"
    let cpu: String?
    let memoryMB: Double?
    let command: String?
    var running: Bool { pid != nil }
}

struct HealthLine: Sendable, Identifiable, Hashable {
    let id = UUID()
    let raw: String
    let date: Date?
    let ok: Bool
    let publicCode: String?
    let localCode: String?
    let note: String?
}

struct ProbeResult: Sendable {
    let url: URL
    let statusCode: Int?
    let milliseconds: Double?
    let error: String?
    var healthy: Bool {
        guard let c = statusCode else { return false }
        return [200, 301, 302, 307, 308].contains(c)
    }
}

struct LogTail: Sendable, Identifiable {
    let id = UUID()
    let name: String
    let path: String
    let modified: Date?
    let sizeBytes: Int64
    let lines: [String]
    /// Lines that look like trouble, newest last.
    var errorLines: [String] {
        lines.filter { l in
            let s = l.lowercased()
            return s.contains("err ") || s.contains("error") || s.contains("fail")
                || s.contains("warn") || s.contains("exception")
        }
    }

    /// The trouble that is still current, each line with its own time when the
    /// log writes one.
    ///   - A log whose lines carry a timestamp (the tunnel): the last 24 hours.
    ///     An error that has not come back for a day has passed.
    ///   - A log without timestamps (the site's error log): only what was
    ///     written since the site last started. An update restarts the site, so
    ///     an error the update fixed disappears, and one it did not comes back.
    ///     Lines that are not trouble are left out (see `isTunnelNoise`).
    var openErrorLines: [(line: String, when: Date?)] {
        let stamped = errorLines.map { (line: $0, when: LogTail.stamp(of: $0)) }
        if stamped.contains(where: { $0.when != nil }) {
            let cutoff = Date().addingTimeInterval(-86_400)
            return stamped.filter { ($0.when ?? .distantPast) >= cutoff && !LogTail.isTunnelNoise($0.line) }
        }
        guard let start = lines.lastIndex(where: { $0.contains("[server] ready") }) else { return stamped }
        let since = LogTail(name: name, path: path, modified: modified, sizeBytes: sizeBytes,
                            lines: Array(lines[(start + 1)...]))
        return since.errorLines.map { (line: $0, when: nil) }
    }

    /// Tunnel lines that the tunnel writes as errors but that mean nothing is
    /// wrong with the site:
    ///   - a visitor closed the page before it finished loading, or one of the
    ///     tunnel's four connections to Cloudflare was replaced (routine);
    ///   - the second copy of a failed request. The tunnel writes each one
    ///     twice; the copy that names `originService=` is dropped.
    /// A real outage still shows: the health check fails, and "Unable to reach
    /// the origin service" lines are kept.
    static func isTunnelNoise(_ line: String) -> Bool {
        let s = line.lowercased()
        if s.contains("context canceled") || s.contains("client disconnected")
            || s.contains("stream closed") || s.contains("; cancel")
            || s.contains("connection closed") || s.contains("edge closed") { return true }
        return s.contains(" originservice=")
    }

    /// True when `when` falls in the few seconds a site restart takes. The
    /// update script and the health check both restart the site; pages loading
    /// in that moment are cut off, which the tunnel logs as an error.
    static func isDuringRestart(_ when: Date?, restarts: [Date]) -> Bool {
        guard let when else { return false }
        return restarts.contains { r in
            let gap = when.timeIntervalSince(r)
            return gap >= -30 && gap <= 120
        }
    }

    /// The moments the site was restarted, read from lines such as
    /// `2026-12-06 02:07:59 +0300 restarting com.gestaltung.site`.
    static func restarts(in text: String) -> [Date] {
        let f = DateFormatter()
        f.locale = Locale(identifier: "en_US_POSIX")
        f.dateFormat = "yyyy-MM-dd HH:mm:ss Z"
        var out: [Date] = []
        text.enumerateLines { line, _ in
            guard line.contains("restarting com.gestaltung.site"), line.count >= 25,
                  let d = f.date(from: String(line.prefix(25))) else { return }
            out.append(d)
        }
        return out
    }

    /// `2026-12-05T06:13:17Z WRN …` → that moment.
    static func stamp(of line: String) -> Date? {
        guard let first = line.split(separator: " ", maxSplits: 1).first, first.count >= 20 else { return nil }
        return SiteDate.parse(String(first))
    }
}

struct GitFact: Sendable {
    let shortSHA: String?
    let subject: String?
    let committedAt: Date?
    let dirty: Bool?
    let branch: String?
}

struct TLSFact: Sendable {
    let issuer: String?
    let notAfter: Date?
    let daysLeft: Int?
    let error: String?
}

struct OpsSnapshot: Sendable {
    var site = ProcessFact(label: "Website (server.mjs)", pid: nil, elapsed: nil, cpu: nil, memoryMB: nil, command: nil)
    var tunnel = ProcessFact(label: "Cloudflare tunnel", pid: nil, elapsed: nil, cpu: nil, memoryMB: nil, command: nil)
    var launchdJobs: [String: String] = [:]   // label -> status
    var health: [HealthLine] = []
    var consecutiveFailures: Int?
    var publicProbe: ProbeResult?
    var localProbe: ProbeResult?
    var git = GitFact(shortSHA: nil, subject: nil, committedAt: nil, dirty: nil, branch: nil)
    var buildID: String?
    var builtAt: Date?
    var logs: [LogTail] = []
    /// When the site was restarted (by an update or by the health check).
    var siteRestarts: [Date] = []
    var tls: TLSFact?
    var diskFreeGB: Double?
}

// MARK: - Probing

/// Reads the state of the self-hosted site from this Mac: the processes, the
/// launchd jobs, the health-check log the cron writes, the git commit that is
/// actually being served, and a live request to the public URL.
struct Ops: Sendable {
    let config: Config

    func snapshot() async -> OpsSnapshot {
        var snap = OpsSnapshot()

        snap.site = processFact(label: "Website (server.mjs)", pattern: "gestaltung-live/server.mjs")
        snap.tunnel = processFact(label: "Cloudflare tunnel", pattern: "cloudflared")
        snap.launchdJobs = launchdJobs()
        let (lines, fails) = healthLog()
        snap.health = lines
        snap.consecutiveFailures = fails
        snap.git = gitFact()
        let (bid, bat) = buildInfo()
        snap.buildID = bid
        snap.builtAt = bat
        snap.logs = logTails()
        snap.siteRestarts = siteRestarts()
        snap.diskFreeGB = diskFreeGB()

        async let pub = probe(config.siteOrigin)
        async let loc = probe(URL(string: "http://127.0.0.1:3000/")!)
        async let tls = tlsFact()
        snap.publicProbe = await pub
        snap.localProbe = await loc
        snap.tls = await tls

        return snap
    }

    // MARK: Processes

    private func processFact(label: String, pattern: String) -> ProcessFact {
        guard let out = Shell.run("/usr/bin/pgrep", ["-f", pattern]),
              let first = out.split(separator: "\n").first,
              let pid = Int32(first.trimmingCharacters(in: .whitespaces)) else {
            return ProcessFact(label: label, pid: nil, elapsed: nil, cpu: nil, memoryMB: nil, command: nil)
        }
        // etime, %cpu, rss(KB), command
        guard let ps = Shell.run("/bin/ps", ["-o", "etime=,pcpu=,rss=,command=", "-p", String(pid)]),
              !ps.trimmingCharacters(in: .whitespaces).isEmpty else {
            return ProcessFact(label: label, pid: pid, elapsed: nil, cpu: nil, memoryMB: nil, command: nil)
        }
        let parts = ps.trimmingCharacters(in: .whitespaces)
            .split(separator: " ", maxSplits: 3, omittingEmptySubsequences: true)
        let etime = parts.count > 0 ? String(parts[0]) : nil
        let cpu = parts.count > 1 ? String(parts[1]) : nil
        let rssKB = parts.count > 2 ? Double(parts[2]) : nil
        let command = parts.count > 3 ? String(parts[3]) : nil
        return ProcessFact(label: label, pid: pid, elapsed: etime, cpu: cpu,
                           memoryMB: rssKB.map { $0 / 1024 }, command: command)
    }

    private func launchdJobs() -> [String: String] {
        guard let out = Shell.run("/bin/launchctl", ["list"]) else { return [:] }
        var jobs: [String: String] = [:]
        for line in out.split(separator: "\n") {
            guard line.contains("com.gestaltung") else { continue }
            let cols = line.split(separator: "\t", omittingEmptySubsequences: false).map(String.init)
            guard cols.count >= 3 else { continue }
            let pid = cols[0], status = cols[1], label = cols[2]
            jobs[label] = pid == "-" ? "not running (last exit \(status))" : "running (pid \(pid))"
        }
        return jobs
    }

    // MARK: Health log

    private func healthLog() -> ([HealthLine], Int?) {
        let logURL = config.logsDir.appendingPathComponent("health.log")
        let raw = (try? String(contentsOf: logURL, encoding: .utf8)) ?? ""
        let fmt = DateFormatter()
        fmt.locale = Locale(identifier: "en_US_POSIX")
        fmt.dateFormat = "yyyy-MM-dd HH:mm:ss Z"

        let lines: [HealthLine] = raw.split(separator: "\n").suffix(400).map { line in
            let s = String(line)
            // "2026-11-22 01:41:02 +0300 OK  public=307 local=307 (recovered …)"
            let stamp = s.count >= 25 ? String(s.prefix(25)) : s
            let date = fmt.date(from: stamp)
            let rest = s.count >= 25 ? String(s.dropFirst(25)).trimmingCharacters(in: .whitespaces) : s
            let ok = rest.hasPrefix("OK")
            func field(_ name: String) -> String? {
                guard let r = rest.range(of: "\(name)=") else { return nil }
                let after = rest[r.upperBound...]
                return String(after.prefix { !$0.isWhitespace })
            }
            var note: String? = nil
            if let p = rest.firstIndex(of: "("), let q = rest.lastIndex(of: ")"), p < q {
                note = String(rest[rest.index(after: p)..<q])
            }
            return HealthLine(raw: s, date: date, ok: ok,
                              publicCode: field("public"), localCode: field("local"), note: note)
        }

        let failURL = config.logsDir.appendingPathComponent("health-fails")
        let fails = (try? String(contentsOf: failURL, encoding: .utf8))
            .flatMap { Int($0.trimmingCharacters(in: .whitespacesAndNewlines)) }
        return (lines, fails)
    }

    // MARK: Git + build

    private func gitFact() -> GitFact {
        let dir = config.liveDir.path
        func git(_ args: [String]) -> String? {
            Shell.run("/usr/bin/git", ["-C", dir] + args)?.trimmingCharacters(in: .whitespacesAndNewlines)
        }
        let sha = git(["rev-parse", "--short", "HEAD"])
        let subject = git(["log", "-1", "--format=%s"])
        let iso = git(["log", "-1", "--format=%cI"])
        let branch = git(["rev-parse", "--abbrev-ref", "HEAD"])
        let status = git(["status", "--porcelain"])
        return GitFact(shortSHA: sha,
                       subject: subject,
                       committedAt: SiteDate.parse(iso),
                       dirty: status.map { !$0.isEmpty },
                       branch: branch)
    }

    private func buildInfo() -> (String?, Date?) {
        let idURL = config.liveDir.appendingPathComponent(".next/BUILD_ID")
        let id = (try? String(contentsOf: idURL, encoding: .utf8))?.trimmingCharacters(in: .whitespacesAndNewlines)
        let attrs = try? FileManager.default.attributesOfItem(atPath: idURL.path)
        return (id, attrs?[.modificationDate] as? Date)
    }

    private func diskFreeGB() -> Double? {
        guard let v = try? config.baseDir.resourceValues(forKeys: [.volumeAvailableCapacityKey]),
              let bytes = v.volumeAvailableCapacity else { return nil }
        return Double(bytes) / 1_073_741_824
    }

    // MARK: Logs

    private func siteRestarts() -> [Date] {
        ["update.log", "health.log"].flatMap { file -> [Date] in
            let url = config.logsDir.appendingPathComponent(file)
            guard let text = try? String(contentsOf: url, encoding: .utf8) else { return [] }
            return LogTail.restarts(in: text)
        }
    }

    private func logTails() -> [LogTail] {
        let wanted = [
            ("Site errors", "site.err.log"),
            ("Site output", "site.log"),
            ("Tunnel", "tunnel.log"),
            ("Health", "health.log"),
            ("Last build", "build-1.log"),
            ("Last update", "update.log"),
        ]
        let fm = FileManager.default
        return wanted.compactMap { name, file in
            let url = config.logsDir.appendingPathComponent(file)
            guard fm.fileExists(atPath: url.path) else { return nil }
            let attrs = try? fm.attributesOfItem(atPath: url.path)
            let text = (try? String(contentsOf: url, encoding: .utf8)) ?? ""
            let lines = text.split(separator: "\n", omittingEmptySubsequences: false)
                // The tunnel log is read deeper: its open problems are "the last
                // 24 hours", and a busy day writes far more than 300 lines.
                .suffix(name == "Tunnel" ? 4000 : 300).map(String.init)
            return LogTail(name: name,
                           path: url.path,
                           modified: attrs?[.modificationDate] as? Date,
                           sizeBytes: (attrs?[.size] as? NSNumber)?.int64Value ?? 0,
                           lines: lines)
        }
    }

    // MARK: Network

    private func probe(_ url: URL) async -> ProbeResult {
        var req = URLRequest(url: url)
        req.httpMethod = "GET"
        req.timeoutInterval = 20
        req.cachePolicy = .reloadIgnoringLocalAndRemoteCacheData
        let cfg = URLSessionConfiguration.ephemeral
        // Follow nothing: a 307 from the locale middleware is a healthy answer,
        // exactly as mac-health.sh treats it.
        let session = URLSession(configuration: cfg, delegate: NoRedirect(), delegateQueue: nil)
        let start = Date()
        do {
            let (_, response) = try await session.data(for: req)
            let ms = Date().timeIntervalSince(start) * 1000
            return ProbeResult(url: url,
                               statusCode: (response as? HTTPURLResponse)?.statusCode,
                               milliseconds: ms, error: nil)
        } catch {
            return ProbeResult(url: url, statusCode: nil,
                               milliseconds: Date().timeIntervalSince(start) * 1000,
                               error: error.localizedDescription)
        }
    }

    /// TLS expiry via the system openssl. Cloudflare terminates TLS for the
    /// tunnel, so this describes the edge certificate visitors actually get.
    private func tlsFact() async -> TLSFact {
        guard let host = config.siteOrigin.host else { return TLSFact(issuer: nil, notAfter: nil, daysLeft: nil, error: "no host") }
        let script = "echo | /usr/bin/openssl s_client -servername \(host) -connect \(host):443 2>/dev/null | /usr/bin/openssl x509 -noout -issuer -enddate"
        guard let out = Shell.run("/bin/sh", ["-c", script], timeout: 15), !out.isEmpty else {
            return TLSFact(issuer: nil, notAfter: nil, daysLeft: nil, error: "could not read the certificate")
        }
        var issuer: String?
        var notAfter: Date?
        let fmt = DateFormatter()
        fmt.locale = Locale(identifier: "en_US_POSIX")
        fmt.dateFormat = "MMM d HH:mm:ss yyyy zzz"
        for line in out.split(separator: "\n") {
            if line.hasPrefix("issuer=") {
                let v = String(line.dropFirst(7))
                issuer = v.split(separator: ",").first { $0.contains("O=") || $0.contains("CN=") }
                    .map { $0.replacingOccurrences(of: "O=", with: "")
                             .replacingOccurrences(of: "CN=", with: "")
                             .trimmingCharacters(in: .whitespaces) } ?? v
            }
            if line.hasPrefix("notAfter=") {
                notAfter = fmt.date(from: String(line.dropFirst(9)).trimmingCharacters(in: .whitespaces))
            }
        }
        let days = notAfter.map { Calendar.current.dateComponents([.day], from: Date(), to: $0).day ?? 0 }
        return TLSFact(issuer: issuer, notAfter: notAfter, daysLeft: days, error: nil)
    }
}

private final class NoRedirect: NSObject, URLSessionTaskDelegate {
    func urlSession(_ session: URLSession, task: URLSessionTask,
                    willPerformHTTPRedirection response: HTTPURLResponse,
                    newRequest request: URLRequest) async -> URLRequest? {
        nil
    }
}

// MARK: - Shell

enum Shell {
    /// Runs a command and returns stdout. Used only for read-only system
    /// queries (ps, pgrep, git, launchctl, openssl) — never to change anything.
    static func run(_ path: String, _ args: [String], timeout: TimeInterval = 10) -> String? {
        guard FileManager.default.isExecutableFile(atPath: path) else { return nil }
        let p = Process()
        p.executableURL = URL(fileURLWithPath: path)
        p.arguments = args
        let out = Pipe()
        p.standardOutput = out
        p.standardError = Pipe()
        do { try p.run() } catch { return nil }

        let deadline = Date().addingTimeInterval(timeout)
        let data = out.fileHandleForReading.readDataToEndOfFile()
        while p.isRunning && Date() < deadline {
            usleep(20_000)
        }
        if p.isRunning { p.terminate() }
        return String(data: data, encoding: .utf8)
    }
}
