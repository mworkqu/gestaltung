import SwiftUI

enum Tab: String, CaseIterable, Identifiable {
    case overview = "Overview"
    case ideas = "Ideas"
    case people = "People"
    case activity = "Activity"
    case errors = "Problems"
    case system = "Hosting"

    var id: String { rawValue }

    var icon: String {
        switch self {
        case .overview: return "square.grid.2x2"
        case .ideas: return "lightbulb"
        case .people: return "person.2"
        case .activity: return "chart.bar"
        case .errors: return "exclamationmark.triangle"
        case .system: return "server.rack"
        }
    }
}

struct RootView: View {
    let store: Store
    @State private var company: CompanyStore?
    @State private var section: Section = .site(.overview)
    @State private var refreshTask: Task<Void, Never>?

    var body: some View {
        Group {
            if let error = store.configError {
                SetupNeededView(message: error)
            } else {
                NavigationSplitView {
                    sidebar
                } detail: {
                    content
                }
                .navigationTitle("Gestaltung")
                .toolbar { toolbar }
            }
        }
        .frame(minWidth: 1080, minHeight: 680)
        .task {
            await store.refresh()
            startAutoRefresh()
        }
        .onDisappear { refreshTask?.cancel() }
    }

    // MARK: - Sidebar

    private var sidebar: some View {
        List(selection: $section) {
            SwiftUI.Section("Website") {
                ForEach(Tab.allCases) { t in
                    NavigationLink(value: Section.site(t)) {
                        Label {
                            HStack {
                                Text(t.rawValue)
                                Spacer()
                                if let badge = badge(for: t) {
                                    Text("\(badge)")
                                        .font(.caption2.monospacedDigit())
                                        .foregroundStyle(t == .errors && badge > 0 ? Viz.critical : Viz.inkMuted)
                                }
                            }
                        } icon: {
                            Image(systemName: t.icon)
                        }
                    }
                }
            }

            SwiftUI.Section("Business") {
                ForEach(CompanyTab.allCases) { t in
                    NavigationLink(value: Section.company(t)) {
                        Label {
                            HStack {
                                Text(t.rawValue)
                                Spacer()
                                if let badge = companyBadge(for: t) {
                                    Text("\(badge)")
                                        .font(.caption2.monospacedDigit())
                                        .foregroundStyle(Viz.inkMuted)
                                }
                            }
                        } icon: {
                            Image(systemName: t.icon)
                        }
                    }
                }
            }

            SwiftUI.Section {
                Toggle("Include test data", isOn: Binding(
                    get: { store.includeTestData },
                    set: { store.includeTestData = $0 }
                ))
                .font(.caption)
            }
        }
        .listStyle(.sidebar)
        .frame(minWidth: 190)
        .safeAreaInset(edge: .bottom) {
            VStack(alignment: .leading, spacing: 3) {
                HStack(spacing: 5) {
                    Circle()
                        .fill(store.healthyNow ? Viz.good : Viz.critical)
                        .frame(width: 7, height: 7)
                    Text(store.healthyNow ? "Site up" : "Site problem")
                        .font(.caption).foregroundStyle(Viz.inkSecondary)
                }
                Text(store.lastRefresh.map { "updated \(Fmt.relative($0))" } ?? "loading…")
                    .font(.caption2).foregroundStyle(Viz.inkMuted)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(10)
        }
    }

    // MARK: - Detail

    @ViewBuilder
    private var content: some View {
        switch section {
        case .site(let tab):
            switch tab {
            case .overview: OverviewView(store: store, openCompany: { openCompany(.home) })
            case .ideas: IdeasView(store: store)
            case .people: PeopleView(store: store)
            case .activity: ActivityView(store: store)
            case .errors: ErrorsView(store: store)
            case .system: SystemView(store: store)
            }
        case .company(let tab):
            if let company {
                switch tab {
                case .home: CompanyHomeView(store: store, company: company,
                                            goTo: { section = .company($0) })
                case .money: MoneyView(store: store, company: company)
                case .inventory: InventoryView(store: store, company: company)
                case .intake: IntakeView(company: company)
                case .employees: EmployeesView(company: company)
                case .suppliers: SuppliersView(company: company)
                case .demand: DemandView(company: company)
                }
            } else {
                ProgressView().frame(maxWidth: .infinity, maxHeight: .infinity)
                    .background(Viz.plane)
                    // Not `.task`: creating the store replaces this spinner with
                    // the real screen, SwiftUI then cancels the spinner's task,
                    // and every table load in it ended as "cancelled".
                    .onAppear { Task { await ensureCompanyLoaded() } }
            }
        }
    }

    @ToolbarContentBuilder
    private var toolbar: some ToolbarContent {
        ToolbarItem(placement: .navigation) {
            Text(title).font(.headline)
        }
        ToolbarItem {
            if store.loading || (company?.loading ?? false) {
                ProgressView().controlSize(.small)
            } else {
                Button {
                    Task {
                        await store.refresh()
                        await company?.refresh()
                    }
                } label: {
                    Image(systemName: "arrow.clockwise")
                }
                .help("Refresh now")
            }
        }
    }

    private var title: String {
        switch section {
        case .site(let t): return t.rawValue
        case .company(let t): return t == .home ? "Company" : "Company · \(t.rawValue)"
        }
    }

    // MARK: - Loading the company side

    /// The business tables are a few thousand rows that the website screens
    /// never need, so they are not fetched until the Company side is opened
    /// for the first time.
    private func ensureCompanyLoaded() async {
        if company == nil {
            company = CompanyStore(config: store.config)
        }
        guard let company, !company.loaded, !company.loading else { return }
        await company.refresh()
    }

    private func openCompany(_ tab: CompanyTab) {
        section = .company(tab)
        Task { await ensureCompanyLoaded() }
    }

    // MARK: - Badges

    private func badge(for tab: Tab) -> Int? {
        switch tab {
        case .ideas: return store.visibleProjects.count
        case .people: return store.profiles.count
        case .errors: return store.errorFeed.count
        default: return nil
        }
    }

    private func companyBadge(for tab: CompanyTab) -> Int? {
        guard let company, company.loaded else { return nil }
        switch tab {
        case .inventory: return company.livePartsOnly.count
        // What is actually waiting for you: drafts to check, plus photos
        // nobody has described yet.
        // What is waiting for you: uploads nobody has decided about yet.
        case .employees:
            let open = company.employees?.totals.open ?? 0
            return open == 0 ? nil : open
        case .intake:
            let t = company.intake?.totals
            return (t.map { $0.ready + $0.waiting } ?? 0) == 0 ? nil : (t!.ready + t!.waiting)
        case .suppliers: return company.suppliers.count
        case .demand: return company.unservedDemand.count
        default: return nil
        }
    }

    private func startAutoRefresh() {
        refreshTask?.cancel()
        refreshTask = Task {
            while !Task.isCancelled {
                // Every fifteen minutes, while the window is open, ask whether
                // anything changed (about 9 KB, measured). Rows are downloaded
                // only for the tables that did. The toolbar button reads everything.
                try? await Task.sleep(for: .seconds(900))
                if Task.isCancelled { break }
                await store.refresh(force: false)
            }
        }
    }
}

/// Shown when the site folder or its .env.local cannot be found — with the
/// exact reason, because a dashboard that fails silently is worse than useless.
struct SetupNeededView: View {
    let message: String

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            HStack(spacing: 8) {
                Image(systemName: "wrench.and.screwdriver").foregroundStyle(Viz.warning)
                Text("The dashboard cannot find the website yet").font(.title3.weight(.semibold))
            }
            Text(message)
                .font(.system(.callout, design: .monospaced))
                .foregroundStyle(Viz.inkSecondary)
                .textSelection(.enabled)
            Divider().overlay(Viz.hairline)
            Text("""
            This app reads two things from the machine it runs on:

              • the site folder — by default ~/Projects/gestaltung-company-webpage
              • that folder's gestaltung-live/.env.local, for the database address and key

            If the site lives somewhere else, launch the app with GESTALTUNG_BASE set to \
            that folder, or run:

              defaults write com.gestaltung.dashboard baseDir -string /path/to/gestaltung-company-webpage
            """)
            .font(.caption)
            .foregroundStyle(Viz.inkSecondary)
            Spacer()
        }
        .padding(28)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .background(Viz.plane)
    }
}
