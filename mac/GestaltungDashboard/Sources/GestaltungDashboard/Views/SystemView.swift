import SwiftUI
import Charts
import AppKit

/// The hosting side: the processes serving the site from this Mac, the tunnel
/// that puts it on the internet, the commit being served, the certificate, and
/// the health check history. This replaces the "deployments" panel a
/// Vercel-hosted site would have — nothing here is deployed to a cloud, so what
/// matters is what is running on this machine right now.
struct SystemView: View {
    let store: Store

    private var uptimePoints: [UptimePoint] {
        store.ops.health.suffix(120).compactMap { line in
            line.date.map { UptimePoint(at: $0, ok: line.ok) }
        }
    }

    private var uptimePercent: Double? {
        let recent = store.ops.health.suffix(288)   // ~24 h at one check per 5 min
        guard !recent.isEmpty else { return nil }
        return Double(recent.filter(\.ok).count) / Double(recent.count) * 100
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 12), count: 4), spacing: 12) {
                    StatTile(label: "Public URL",
                             value: store.ops.publicProbe?.statusCode.map(String.init) ?? "down",
                             hint: store.config?.siteOrigin.host,
                             accent: (store.ops.publicProbe?.healthy ?? false) ? Viz.good : Viz.critical,
                             icon: "globe")
                    StatTile(label: "Uptime, last 24 h",
                             value: uptimePercent.map { String(format: "%.1f%%", $0) } ?? "—",
                             hint: "\(store.ops.health.count) checks on file",
                             accent: (uptimePercent ?? 100) >= 99 ? Viz.good : Viz.warning,
                             icon: "heart.text.square")
                    StatTile(label: "Certificate",
                             value: store.ops.tls?.daysLeft.map { "\($0) d" } ?? "—",
                             hint: store.ops.tls?.issuer ?? store.ops.tls?.error,
                             accent: (store.ops.tls?.daysLeft ?? 99) < 14 ? Viz.warning : Viz.good,
                             icon: "lock")
                    StatTile(label: "Disk free",
                             value: store.ops.diskFreeGB.map { String(format: "%.0f GB", $0) } ?? "—",
                             hint: "on the volume holding the site",
                             accent: (store.ops.diskFreeGB ?? 999) < 10 ? Viz.critical : Viz.inkPrimary,
                             icon: "internaldrive")
                }

                HStack(alignment: .top, spacing: 12) {
                    Card("What is running", subtitle: "Processes and launchd jobs on this Mac.") {
                        VStack(alignment: .leading, spacing: 10) {
                            ProcessLine(fact: store.ops.site)
                            ProcessLine(fact: store.ops.tunnel)
                            Divider().overlay(Viz.hairline)
                            if store.ops.launchdJobs.isEmpty {
                                EmptyHint(text: "No com.gestaltung launchd jobs are loaded.")
                            } else {
                                ForEach(store.ops.launchdJobs.sorted(by: { $0.key < $1.key }), id: \.key) { label, status in
                                    HStack(spacing: 8) {
                                        Image(systemName: status.hasPrefix("running") ? "checkmark.circle.fill" : "pause.circle.fill")
                                            .font(.caption2)
                                            .foregroundStyle(status.hasPrefix("running") ? Viz.good : Viz.warning)
                                        Text(label).font(.caption.monospaced())
                                            .frame(maxWidth: .infinity, alignment: .leading)
                                        Text(status).font(.caption2).foregroundStyle(Viz.inkSecondary)
                                    }
                                }
                            }
                        }
                    }

                    Card("What is being served", subtitle: "The build the website is actually running.") {
                        VStack(alignment: .leading, spacing: 6) {
                            KeyValue(key: "Folder", value: store.config?.liveDir.path ?? "—", mono: true)
                            KeyValue(key: "Branch", value: store.ops.git.branch ?? "—", mono: true)
                            KeyValue(key: "Commit", value: store.ops.git.shortSHA ?? "—", mono: true)
                            if let s = store.ops.git.subject { KeyValue(key: "Message", value: s) }
                            KeyValue(key: "Committed", value: Fmt.dateTime(store.ops.git.committedAt))
                            KeyValue(key: "Uncommitted edits",
                                     value: store.ops.git.dirty == true ? "yes — the folder differs from the commit" : "no",
                                     valueColor: store.ops.git.dirty == true ? Viz.warning : Viz.good)
                            Divider().overlay(Viz.hairline)
                            KeyValue(key: "Build id", value: store.ops.buildID ?? "—", mono: true)
                            KeyValue(key: "Built", value: Fmt.dateTime(store.ops.builtAt))
                            KeyValue(key: "Database", value: store.config?.supabaseURL.host ?? "—", mono: true)
                        }
                    }
                }

                Card("Health checks", subtitle: "Every five minutes, from the cron on this Mac. Green is a healthy answer (200 or a redirect).") {
                    VStack(alignment: .leading, spacing: 10) {
                        UptimeStrip(points: uptimePoints)
                        Divider().overlay(Viz.hairline)
                        VStack(alignment: .leading, spacing: 4) {
                            ForEach(store.ops.health.reversed().prefix(14)) { line in
                                HStack(spacing: 8) {
                                    Image(systemName: line.ok ? "checkmark.circle.fill" : "xmark.circle.fill")
                                        .font(.caption2)
                                        .foregroundStyle(line.ok ? Viz.good : Viz.critical)
                                    Text(Fmt.dateTime(line.date)).font(.caption2.monospaced())
                                        .foregroundStyle(Viz.inkSecondary).frame(width: 150, alignment: .leading)
                                    Text("public \(line.publicCode ?? "—") · local \(line.localCode ?? "—")")
                                        .font(.caption2).foregroundStyle(Viz.inkSecondary)
                                    if let n = line.note {
                                        Pill(text: n, color: Viz.warning)
                                    }
                                    Spacer()
                                }
                            }
                            if store.ops.health.isEmpty { EmptyHint(text: "No health log yet.") }
                        }
                    }
                }

                Card("Connection", subtitle: "Where this dashboard reads from. Nothing is written back — every query is read-only.") {
                    VStack(alignment: .leading, spacing: 6) {
                        KeyValue(key: "Site folder", value: store.config?.baseDir.path ?? "—", mono: true)
                        KeyValue(key: "Settings read from", value: store.config?.envFile.path ?? "—", mono: true)
                        KeyValue(key: "Database host", value: store.config?.supabaseURL.host ?? "—", mono: true)
                        KeyValue(key: "Service key", value: "read from .env.local at launch, never stored here",
                                 valueColor: Viz.inkSecondary)
                        KeyValue(key: "Last refresh", value: Fmt.dateTime(store.lastRefresh))
                        if !store.loadErrors.isEmpty {
                            Divider().overlay(Viz.hairline)
                            Text("Problems reading data").font(.caption.weight(.medium)).foregroundStyle(Viz.critical)
                            ForEach(store.loadErrors, id: \.self) { e in
                                Text(e).font(.caption2.monospaced()).foregroundStyle(Viz.critical)
                                    .textSelection(.enabled)
                            }
                        }
                        HStack(spacing: 8) {
                            Button("Open site folder") {
                                if let d = store.config?.liveDir { NSWorkspace.shared.open(d) }
                            }
                            Button("Open logs folder") {
                                if let d = store.config?.logsDir { NSWorkspace.shared.open(d) }
                            }
                            Button("Open the website") {
                                if let u = store.config?.siteOrigin { NSWorkspace.shared.open(u) }
                            }
                        }
                        .controlSize(.small)
                        .padding(.top, 4)
                    }
                }
            }
            .padding(16)
        }
        .background(Viz.plane)
    }
}

struct UptimePoint: Identifiable, Hashable {
    let at: Date
    let ok: Bool
    var id: Date { at }
}

/// One cell per check, oldest left. Shape and label carry the meaning as well
/// as the colour: the legend names both states in words.
private struct UptimeStrip: View {
    let points: [UptimePoint]

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            if points.isEmpty {
                EmptyHint(text: "No checks recorded yet.")
            } else {
                HStack(spacing: 2) {
                    ForEach(points) { p in
                        RoundedRectangle(cornerRadius: 2)
                            .fill(p.ok ? Viz.good : Viz.critical)
                            .frame(height: 26)
                            .help("\(Fmt.dateTime(p.at)) — \(p.ok ? "healthy" : "failed")")
                    }
                }
                HStack(spacing: 14) {
                    HStack(spacing: 4) {
                        RoundedRectangle(cornerRadius: 2).fill(Viz.good).frame(width: 9, height: 9)
                        Text("healthy").font(.caption2).foregroundStyle(Viz.inkSecondary)
                    }
                    HStack(spacing: 4) {
                        RoundedRectangle(cornerRadius: 2).fill(Viz.critical).frame(width: 9, height: 9)
                        Text("failed").font(.caption2).foregroundStyle(Viz.inkSecondary)
                    }
                    Spacer()
                    Text("oldest \(Fmt.relative(points.first?.at)) → newest \(Fmt.relative(points.last?.at))")
                        .font(.caption2).foregroundStyle(Viz.inkMuted)
                }
            }
        }
    }
}

private struct ProcessLine: View {
    let fact: ProcessFact
    var body: some View {
        HStack(alignment: .top, spacing: 8) {
            Image(systemName: fact.running ? "play.circle.fill" : "stop.circle.fill")
                .foregroundStyle(fact.running ? Viz.good : Viz.critical)
            VStack(alignment: .leading, spacing: 2) {
                Text(fact.label).font(.caption.weight(.medium)).foregroundStyle(Viz.inkPrimary)
                if fact.running {
                    Text("pid \(fact.pid.map(String.init) ?? "—") · up \(fact.elapsed ?? "—") · cpu \(fact.cpu ?? "—")% · \(fact.memoryMB.map { String(format: "%.0f MB", $0) } ?? "—")")
                        .font(.caption2).foregroundStyle(Viz.inkSecondary)
                } else {
                    Text("not running").font(.caption2).foregroundStyle(Viz.critical)
                }
            }
            Spacer()
        }
    }
}
