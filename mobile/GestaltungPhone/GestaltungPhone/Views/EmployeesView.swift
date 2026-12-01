import SwiftUI

/// Who works here, and what each of them has sent in.
///
/// The admin's side of the staff app. Tap a person to see only their uploads;
/// the bottom section is everything, newest first, whoever sent it.
///
/// Every upload answers two separate questions, and the screen keeps them
/// apart because collapsing them loses both:
///
///   what the AI thought   matched / nothing like it / not looked at yet
///   what you did with it  in the catalogue / skipped / still to go through
struct EmployeesScreen: View {
    let store: Store

    @State private var openPerson: String?

    private var view: EmployeesSummary? { store.employees }

    var body: some View {
        List {
            if let err = store.employeesError {
                Section { Text(err).font(.caption).foregroundStyle(Viz.critical) }
            }
            totalsSection
            if view?.hasUnknownSenders == true {
                Section {
                    Label("Something arrived from an address with no account on the site. It is in the list with no role.",
                          systemImage: "questionmark.circle")
                        .font(.caption)
                        .foregroundStyle(Viz.warning)
                }
            }
            peopleSection
            logSection
        }
        .navigationTitle("Employees")
        .refreshable { await store.refreshEmployees() }
        .task { if store.employees == nil { await store.refreshEmployees() } }
    }

    // MARK: - Totals

    private var totalsSection: some View {
        Section {
            LazyVGrid(columns: [GridItem(.flexible(), spacing: 12), GridItem(.flexible(), spacing: 12)], spacing: 12) {
                StatTile(label: "People", value: "\(view?.totals.people ?? 0)",
                         hint: idleHint, icon: "person.2")
                StatTile(label: "Uploads", value: "\(view?.totals.uploads ?? 0)",
                         hint: "\(view?.totals.units ?? 0) items in all", icon: "camera")
                StatTile(label: "To go through", value: "\(view?.totals.open ?? 0)",
                         hint: "\(view?.totals.approved ?? 0) in the catalogue", icon: "tray")
                StatTile(label: "Not looked at", value: "\(view?.totals.waiting ?? 0)",
                         hint: "The AI runs when the site is quiet.", icon: "hourglass")
            }
            .listRowInsets(EdgeInsets(top: 8, leading: 0, bottom: 8, trailing: 0))
            .listRowBackground(Color.clear)
        }
    }

    private var idleHint: String {
        let idle = view?.totals.idle ?? 0
        return idle == 0 ? "All have sent something" : "\(idle) sent nothing yet"
    }

    // MARK: - People

    @ViewBuilder
    private var peopleSection: some View {
        let people = view?.employees ?? []
        Section {
            if people.isEmpty {
                Text(store.employeesBusy ? "Loading…" : "No staff accounts found.")
                    .font(.caption).foregroundStyle(Viz.inkMuted)
            } else {
                ForEach(people, id: \.idKey) { p in
                    personRow(p)
                }
            }
        } header: {
            Text("Everyone (\(people.count))")
        }
    }

    private func personRow(_ p: StaffMember) -> some View {
        let isOpen = openPerson == p.idKey
        return VStack(alignment: .leading, spacing: 6) {
            HStack(spacing: 6) {
                Text(p.name).font(.system(size: 15, weight: .semibold)).foregroundStyle(Viz.inkPrimary)
                if p.isYou { Pill(text: "You", color: Viz.series1) }
                Pill(text: p.roleLabel, color: p.role == "none" ? Viz.warning : Viz.inkSecondary)
                Spacer()
                if p.uploads > 0 {
                    Image(systemName: isOpen ? "chevron.up" : "chevron.down")
                        .font(.caption2).foregroundStyle(Viz.inkMuted)
                }
            }
            Text(p.line).font(.caption).foregroundStyle(Viz.inkSecondary)
            if let e = p.email {
                Text(e).font(.caption2).foregroundStyle(Viz.inkMuted)
            }
            if p.uploads > 0 {
                HStack(spacing: 6) {
                    Pill(text: "\(p.approved) added", color: Viz.good)
                    if p.open > 0 { Pill(text: "\(p.open) open", color: Viz.warning) }
                    if p.waiting > 0 { Pill(text: "\(p.waiting) waiting", color: Viz.inkSecondary) }
                }
            }
            if isOpen {
                VStack(spacing: 8) {
                    ForEach(p.recent) { uploadRow($0, showWho: false) }
                }
                .padding(.top, 2)
            }
        }
        .padding(.vertical, 4)
        .contentShape(Rectangle())
        .onTapGesture {
            guard p.uploads > 0 else { return }
            openPerson = isOpen ? nil : p.idKey
        }
    }

    // MARK: - The log

    @ViewBuilder
    private var logSection: some View {
        let log = view?.log ?? []
        Section {
            if log.isEmpty {
                Text("Nothing has been photographed yet.").font(.caption).foregroundStyle(Viz.inkMuted)
            } else {
                ForEach(log.prefix(50)) { uploadRow($0, showWho: true) }
            }
        } header: {
            Text("Everything sent in")
        } footer: {
            if log.count > 50 { Text("Showing the newest 50 of \(log.count).") }
        }
    }

    private func uploadRow(_ u: StaffUpload, showWho: Bool) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack(spacing: 6) {
                Text(u.what ?? "No name given")
                    .font(.system(size: 14, weight: .medium))
                    .foregroundStyle(u.what == nil ? Viz.inkMuted : Viz.inkPrimary)
                if u.whatIsGuess { Pill(text: "AI", color: Viz.inkMuted) }
                if u.qty > 1 { Pill(text: "×\(u.qty)", color: Viz.inkSecondary) }
            }
            HStack(spacing: 8) {
                if showWho { Text(u.by).font(.caption2).foregroundStyle(Viz.inkSecondary).lineLimit(1) }
                Text(u.when).font(.caption2).foregroundStyle(Viz.inkMuted)
                Text(u.conditionLabel).font(.caption2).foregroundStyle(Viz.inkMuted)
            }
            if let c = u.comment {
                Text(c).font(.caption2).foregroundStyle(Viz.inkMuted)
            }
            HStack(spacing: 6) {
                Pill(text: u.stateLabel, color: stateColor(u.state))
                Text(u.resultLabel).font(.caption2).foregroundStyle(resultColor(u.result)).lineLimit(2)
            }
        }
        .padding(.vertical, 4)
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
}
