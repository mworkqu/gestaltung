import SwiftUI

/// Who works here, and what each of them has sent in.
///
/// The Intake screen is a list of things. This is the list of people, which is
/// what you want when the question is "who added that, and when" rather than
/// "what came in". Everyone with a staff account is here whether or not they
/// have ever sent anything — knowing who has sent nothing is half the point.
///
/// Two different questions are kept apart on every row, because collapsing
/// them loses both answers:
///
///   what the AI thought   matched / nothing like it / not looked at yet
///   what YOU did with it  in the catalogue / skipped / still to go through
struct EmployeesView: View {
    @Bindable var company: CompanyStore

    @State private var selected: String?
    @State private var showEveryUpload = false

    private var view: EmployeesAPI.View_? { company.employees }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                header
                if let err = company.employeesError {
                    Label(err, systemImage: "exclamationmark.triangle")
                        .font(.callout).foregroundStyle(Viz.critical)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .padding(12)
                        .background(Viz.critical.opacity(0.08), in: RoundedRectangle(cornerRadius: 10))
                }
                if view?.hasUnknownSenders == true { unknownSenderWarning }
                people
                log
            }
            .padding(20)
        }
        .background(Viz.plane)
        .task { if company.employees == nil { await company.refreshEmployees() } }
    }

    // MARK: - Header

    private var header: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(spacing: 12) {
                StatTile(label: "People", value: "\(view?.totals.people ?? 0)",
                         hint: idleHint, accent: Viz.inkPrimary, icon: "person.2")
                StatTile(label: "Uploads", value: "\(view?.totals.uploads ?? 0)",
                         hint: "\(view?.totals.units ?? 0) items in all", accent: Viz.series1, icon: "camera")
                StatTile(label: "Still to go through", value: "\(view?.totals.open ?? 0)",
                         hint: "\(view?.totals.approved ?? 0) in the catalogue, \(view?.totals.skipped ?? 0) skipped",
                         accent: (view?.totals.open ?? 0) > 0 ? Viz.warning : Viz.good, icon: "tray")
                StatTile(label: "Not looked at yet", value: "\(view?.totals.waiting ?? 0)",
                         hint: "The Mac's AI only runs when the site is quiet.", accent: Viz.inkSecondary, icon: "hourglass")
            }
            HStack(spacing: 8) {
                Button { Task { await company.refreshEmployees() } } label: { Label("Refresh", systemImage: "arrow.clockwise") }
                if company.employeesBusy { ProgressView().controlSize(.small) }
                Spacer()
            }
        }
    }

    private var idleHint: String {
        let idle = view?.totals.idle ?? 0
        return idle == 0 ? "Everyone has sent something." : "\(idle) have sent nothing yet."
    }

    private var unknownSenderWarning: some View {
        Label("Something arrived from an address with no account on the site. It is listed below with no role.",
              systemImage: "questionmark.circle")
            .font(.callout)
            .foregroundStyle(Viz.warning)
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(12)
            .background(Viz.warning.opacity(0.10), in: RoundedRectangle(cornerRadius: 10))
    }

    // MARK: - People

    private var people: some View {
        Card("Everyone", subtitle: "Busiest first. Click a person to see only their uploads.") {
            if (view?.employees ?? []).isEmpty {
                EmptyHint(text: company.employeesBusy ? "Loading…" : "No staff accounts found.")
            } else {
                VStack(spacing: 0) {
                    ForEach(view?.employees ?? [], id: \.idKey) { person in
                        personRow(person)
                        if person.idKey != view?.employees.last?.idKey { Divider().overlay(Viz.hairline) }
                    }
                }
            }
        }
    }

    private func personRow(_ p: EmployeesAPI.Employee) -> some View {
        let isSelected = selected == (p.email ?? p.idKey)
        return VStack(alignment: .leading, spacing: 6) {
            HStack(alignment: .firstTextBaseline, spacing: 8) {
                Text(p.name).font(.headline).foregroundStyle(Viz.inkPrimary)
                if p.isYou { Pill(text: "You", color: Viz.series1) }
                Pill(text: p.roleLabel, color: p.role == "none" ? Viz.warning : Viz.inkSecondary)
                Spacer()
                Text(p.line).font(.caption).foregroundStyle(Viz.inkSecondary)
            }
            HStack(spacing: 14) {
                if let e = p.email {
                    Text(e).font(.caption2).foregroundStyle(Viz.inkMuted).textSelection(.enabled)
                }
                if let last = p.lastAt { Text("last \(shortDate(last))").font(.caption2).foregroundStyle(Viz.inkMuted) }
                if p.uploads > 0 {
                    Pill(text: "\(p.approved) in catalogue", color: Viz.good)
                    if p.open > 0 { Pill(text: "\(p.open) open", color: Viz.warning) }
                    if p.waiting > 0 { Pill(text: "\(p.waiting) not looked at", color: Viz.inkSecondary) }
                    if p.noPhoto > 0 { Pill(text: "\(p.noPhoto) photo gone", color: Viz.inkMuted) }
                }
            }
            if isSelected && !p.recent.isEmpty {
                VStack(spacing: 8) {
                    ForEach(p.recent) { uploadRow($0, showWho: false) }
                }
                .padding(.top, 4)
            }
        }
        .padding(.vertical, 10)
        .contentShape(Rectangle())
        .onTapGesture { selected = isSelected ? nil : (p.email ?? p.idKey) }
    }

    // MARK: - The log

    private var log: some View {
        Card("Everything sent in", subtitle: "Newest first, from everyone.", trailing: AnyView(
            Toggle("Show all", isOn: $showEveryUpload).toggleStyle(.switch).controlSize(.small)
        )) {
            let all = view?.log ?? []
            let shown = showEveryUpload ? all : Array(all.prefix(20))
            if all.isEmpty {
                EmptyHint(text: "Nothing has been photographed yet.")
            } else {
                VStack(spacing: 10) {
                    ForEach(shown) { uploadRow($0, showWho: true) }
                }
                if !showEveryUpload && all.count > shown.count {
                    Text("\(all.count - shown.count) more.").font(.caption).foregroundStyle(Viz.inkMuted)
                }
            }
        }
    }

    private func uploadRow(_ u: EmployeesAPI.Upload, showWho: Bool) -> some View {
        HStack(alignment: .top, spacing: 12) {
            VStack(alignment: .leading, spacing: 3) {
                HStack(spacing: 6) {
                    Text(u.what ?? "No name given")
                        .font(.system(size: 13, weight: .medium))
                        .foregroundStyle(u.what == nil ? Viz.inkMuted : Viz.inkPrimary)
                    if u.whatIsGuess { Pill(text: "AI's words", color: Viz.inkMuted) }
                    Pill(text: u.conditionLabel, color: Viz.inkSecondary)
                    if u.qty > 1 { Pill(text: "×\(u.qty)", color: Viz.inkSecondary) }
                }
                HStack(spacing: 10) {
                    if showWho { Text(u.by).font(.caption2).foregroundStyle(Viz.inkSecondary) }
                    Text(u.when).font(.caption2).foregroundStyle(Viz.inkMuted)
                }
                if let c = u.comment { Text(c).font(.caption2).foregroundStyle(Viz.inkMuted) }
            }
            Spacer(minLength: 8)
            VStack(alignment: .trailing, spacing: 4) {
                Pill(text: u.stateLabel, color: stateColor(u.state))
                Text(u.resultLabel)
                    .font(.caption2)
                    .foregroundStyle(resultColor(u.result))
                    .multilineTextAlignment(.trailing)
                if let sku = u.matchSku { Text(sku).font(.caption2).foregroundStyle(Viz.inkMuted) }
            }
            .frame(width: 220, alignment: .trailing)
        }
        .padding(10)
        .background(Viz.plane, in: RoundedRectangle(cornerRadius: 8))
    }

    private func stateColor(_ s: String) -> Color {
        switch s {
        case "approved": return Viz.good
        case "skipped": return Viz.inkMuted
        default: return Viz.warning
        }
    }

    private func resultColor(_ r: String) -> Color {
        switch r {
        case "matched": return Viz.good
        case "no_match": return Viz.series2
        case "no_photo": return Viz.inkMuted
        default: return Viz.inkSecondary
        }
    }

    private func shortDate(_ iso: String) -> String {
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        let plain = ISO8601DateFormatter()
        plain.formatOptions = [.withInternetDateTime]
        guard let d = f.date(from: iso) ?? plain.date(from: iso) else { return iso }
        return d.formatted(date: .abbreviated, time: .shortened)
    }
}
