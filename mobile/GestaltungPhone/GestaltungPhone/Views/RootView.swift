import SwiftUI

struct RootView: View {
    /// Everywhere the app can be. The three fixed screens are bespoke; a
    /// `section` is whatever the website's report sent, by key, so adding a
    /// section to the site adds a screen here with no change to this file.
    enum Destination: Hashable {
        case overview, ideas, problems
        case section(String)
        /// The catalogue browser, pushed from the Store section.
        case products
        /// Own shelf, and the only screen that adds a part. The iPhone reaches
        /// it by tab; on an iPad it needs a place in the sidebar or there is
        /// no way to add anything at all.
        case stock
        /// The photo inbox: shoot a new product now, describe it later.
        case intake
        /// Who works here and what each of them has sent in.
        case employees
        /// The list behind one tile: which section, and which of its details.
        case detail(section: String, key: String)
    }

    @State private var store = Store()
    @State private var place: Destination = .overview
    @State private var phoneTab: PhoneTab = .overview
    @State private var ideaFilter: Signal?
    @State private var showSettings = false

    /// The iPhone's four tabs. The report's sections live under "Website",
    /// because ten tabs along the bottom would be unusable.
    enum PhoneTab: Hashable {
        case overview, ideas, stock, website, problems
    }

    // Regular width means iPad (and an iPhone in landscape on the big models):
    // room for a sidebar and a side-by-side list and detail.
    @Environment(\.horizontalSizeClass) private var hSize
    private var wide: Bool { hSize == .regular }

    var body: some View {
        Group {
            if store.signedIn {
                signedInBody
            } else {
                LoginView(store: store)
            }
        }
        .task { await store.start() }
    }

    @ViewBuilder
    private var signedInBody: some View {
        if wide { splitBody } else { tabBody }
    }

    // MARK: - iPad

    private var splitBody: some View {
        NavigationSplitView {
            sidebar
        } detail: {
            NavigationStack {
                screen(for: place)
                    .navigationDestination(for: IdeaSummary.self) { idea in
                        IdeaDetailView(store: store, idea: idea)
                    }
                    // Without this the iPad silently ignores every
                    // NavigationLink(value: Destination) — the catalogue
                    // browser and the tile lists looked tappable and did
                    // nothing, while the iPhone worked, because only the
                    // phone's stacks registered the type.
                    .navigationDestination(for: Destination.self) { screen(for: $0) }
            }
        }
        .navigationSplitViewStyle(.balanced)
        .sheet(isPresented: $showSettings) { settings }
    }

    private var sidebar: some View {
        // iOS wants an optional selection here; the rest of the app wants a
        // definite place, so bridge the two.
        List(selection: Binding(
            get: { Optional(place) },
            set: { if let value = $0 { place = value } }
        )) {
            Section("Ideas") {
                row(.overview, "Overview", "square.grid.2x2")
                row(.ideas, "Ideas", "lightbulb", badge: store.totals.ideas)
                row(.problems, "Problems", "exclamationmark.triangle", badge: store.totals.needAttention)
            }
            Section("Stock") {
                row(.stock, "Own shelf", "shippingbox")
                row(.intake, "Intake", "camera.viewfinder", badge: store.intake?.totals.ready ?? 0)
                row(.employees, "Employees", "person.2", badge: store.employees?.totals.open ?? 0)
            }
            Section("The website") {
                if store.sections.isEmpty {
                    Text(store.reportError == nil ? "Loading…" : "Not available")
                        .font(.caption)
                        .foregroundStyle(Viz.inkMuted)
                } else {
                    ForEach(store.sections) { section in
                        row(.section(section.key), section.title, section.symbol)
                    }
                }
            }
        }
        .navigationTitle("Gestaltung")
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) { refreshControl }
        }
        .safeAreaInset(edge: .bottom) { sidebarFooter }
    }

    private func row(_ destination: Destination, _ title: String, _ symbol: String, badge: Int? = nil) -> some View {
        NavigationLink(value: destination) {
            Label(title, systemImage: symbol)
                .badge(badge ?? 0)
        }
    }

    private var sidebarFooter: some View {
        VStack(spacing: 0) {
            Divider().overlay(Viz.hairline)
            Button {
                showSettings = true
            } label: {
                HStack(spacing: 8) {
                    Image(systemName: "gearshape")
                    Text("Settings").font(.callout)
                    Spacer()
                    Text(Fmt.relative(store.lastRefresh))
                        .font(.caption2).foregroundStyle(Viz.inkMuted)
                }
                .padding(.horizontal, 16)
                .padding(.vertical, 11)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
        }
        .background(.bar)
    }

    // MARK: - The screens

    @ViewBuilder
    private func screen(for destination: Destination) -> some View {
        switch destination {
        case .overview:
            OverviewView(store: store, place: $place, ideaFilter: $ideaFilter)
                .navigationTitle("Overview")
        case .ideas:
            IdeasView(store: store, filter: $ideaFilter, wide: wide)
                .navigationTitle("Ideas")
        case .problems:
            ProblemsView(store: store)
                .navigationTitle("Problems")
        case .section(let key):
            if let section = store.section(key) {
                ReportSectionView(section: section, wide: wide)
                    .navigationTitle(section.title)
            } else {
                MissingSection(message: store.reportError)
                    .navigationTitle("Not available")
            }
        case .products:
            ProductsView(store: store)
        case .stock:
            StockView(store: store)
                .navigationTitle("Stock")
        case .intake:
            IntakeScreen(store: store)
        case .employees:
            EmployeesScreen(store: store)
        case .detail(let sectionKey, let key):
            if let section = store.section(sectionKey), let detail = section.detail(key) {
                ReportDetailView(section: section, detail: detail, wide: wide)
            } else {
                // The report was refreshed and this list is no longer in it.
                MissingSection(message: store.reportError)
                    .navigationTitle("Not available")
            }
        }
    }

    // MARK: - iPhone

    private var tabBody: some View {
        TabView(selection: $phoneTab) {
            NavigationStack {
                OverviewView(store: store, place: $place, ideaFilter: $ideaFilter, onJump: jump)
                    .navigationTitle("Gestaltung")
                    .toolbar { toolbar }
                    .navigationDestination(for: IdeaSummary.self) { idea in
                        IdeaDetailView(store: store, idea: idea)
                    }
                    .navigationDestination(for: Destination.self) { screen(for: $0) }
            }
            .tabItem { Label("Overview", systemImage: "square.grid.2x2") }
            .tag(PhoneTab.overview)

            NavigationStack {
                IdeasView(store: store, filter: $ideaFilter)
                    .navigationTitle("Ideas")
                    .toolbar { toolbar }
                    .navigationDestination(for: IdeaSummary.self) { idea in
                        IdeaDetailView(store: store, idea: idea)
                    }
            }
            .tabItem { Label("Ideas", systemImage: "lightbulb") }
            .badge(store.totals.ideas)
            .tag(PhoneTab.ideas)

            NavigationStack {
                StockView(store: store)
                    .navigationTitle("Stock")
                    .navigationBarTitleDisplayMode(.inline)
                    .toolbar { toolbar }
            }
            .tabItem { Label("Stock", systemImage: "shippingbox") }
            .tag(PhoneTab.stock)

            NavigationStack {
                WebsiteListView(store: store)
                    .navigationTitle("Website")
                    .toolbar { toolbar }
                    .navigationDestination(for: Destination.self) { screen(for: $0) }
            }
            .tabItem { Label("Website", systemImage: "globe") }
            .tag(PhoneTab.website)

            NavigationStack {
                ProblemsView(store: store)
                    .navigationTitle("Problems")
                    .toolbar { toolbar }
            }
            .tabItem { Label("Problems", systemImage: "exclamationmark.triangle") }
            .badge(store.totals.needAttention)
            .tag(PhoneTab.problems)
        }
        .refreshable { await store.refresh() }
        .sheet(isPresented: $showSettings) { settings }
    }

    /// The Overview's shortcuts: on an iPhone they switch tab, on an iPad they
    /// move the sidebar's selection.
    private func jump(_ destination: Destination) {
        place = destination
        switch destination {
        case .overview: phoneTab = .overview
        case .ideas: phoneTab = .ideas
        case .problems: phoneTab = .problems
        case .stock, .intake, .employees: phoneTab = .stock
        case .section, .products, .detail: phoneTab = .website
        }
    }

    @ToolbarContentBuilder
    private var toolbar: some ToolbarContent {
        ToolbarItem(placement: .topBarLeading) {
            Button { showSettings = true } label: { Image(systemName: "gearshape") }
        }
        ToolbarItem(placement: .topBarTrailing) { refreshControl }
    }

    @ViewBuilder
    private var refreshControl: some View {
        if store.loading {
            ProgressView().controlSize(.small)
        } else {
            Button { Task { await store.refresh() } } label: {
                Image(systemName: "arrow.clockwise")
            }
        }
    }

    private var settings: some View {
        NavigationStack {
            List {
                Section("Data") {
                    Toggle("Include test projects", isOn: Binding(
                        get: { store.includeTest },
                        set: { value in
                            store.includeTest = value
                            Task { await store.refresh() }
                        }
                    ))
                    HStack {
                        Text("Last refresh")
                        Spacer()
                        Text(Fmt.dateTime(store.lastRefresh)).foregroundStyle(.secondary)
                    }
                    HStack {
                        Text("Report covers")
                        Spacer()
                        Text("\(store.report?.windowDays ?? 30) days").foregroundStyle(.secondary)
                    }
                    HStack {
                        Text("Site")
                        Spacer()
                        Text(Config.siteOrigin.host ?? "—").foregroundStyle(.secondary)
                    }
                }
                if let message = store.errorMessage {
                    Section("Last problem") {
                        Text(message).font(.caption).foregroundStyle(Viz.critical)
                    }
                }
                if let message = store.reportError {
                    Section("Website report") {
                        Text(message).font(.caption).foregroundStyle(Viz.critical)
                    }
                }
                if let missing = store.report?.unavailable, !missing.isEmpty {
                    Section("Sections the site could not read") {
                        Text(missing.joined(separator: ", ")).font(.caption).foregroundStyle(Viz.inkSecondary)
                    }
                }
                Section {
                    Button("Sign out", role: .destructive) {
                        Task {
                            await store.signOut()
                            showSettings = false
                        }
                    }
                }
                Section {
                    Text("This app only reads. It cannot change anything on the website, and it carries no database key — it asks the site for data with your own login.")
                        .font(.caption2).foregroundStyle(Viz.inkMuted)
                }
            }
            .navigationTitle("Settings")
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button("Done") { showSettings = false }
                }
            }
        }
    }
}

/// The iPhone's index of report sections: one row each, with the section's own
/// first tile as a preview so the list is useful before you tap anything.
struct WebsiteListView: View {
    let store: Store

    var body: some View {
        ScrollView {
            VStack(spacing: 10) {
                if store.sections.isEmpty {
                    MissingSection(message: store.reportError)
                        .padding(.top, 40)
                } else {
                    ForEach(store.sections) { section in
                        NavigationLink(value: RootView.Destination.section(section.key)) {
                            SectionRow(section: section)
                        }
                        .buttonStyle(.plain)
                    }
                }
            }
            .padding(14)
        }
        .background(Viz.plane)
    }
}

private struct SectionRow: View {
    let section: ReportSection

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 8) {
                Image(systemName: section.symbol)
                    .font(.callout)
                    .foregroundStyle(Viz.series1)
                    .frame(width: 20)
                Text(section.title).font(.headline).foregroundStyle(Viz.inkPrimary)
                Spacer()
                Image(systemName: "chevron.right").font(.caption2).foregroundStyle(Viz.inkMuted)
            }
            Text(section.blurb).font(.caption).foregroundStyle(Viz.inkSecondary)

            if !section.tiles.isEmpty {
                HStack(spacing: 14) {
                    ForEach(section.tiles.prefix(3)) { tile in
                        VStack(alignment: .leading, spacing: 1) {
                            Text(tile.value).font(.callout.weight(.semibold)).foregroundStyle(Viz.inkPrimary)
                            Text(tile.label).font(.caption2).foregroundStyle(Viz.inkMuted).lineLimit(1)
                        }
                    }
                    Spacer(minLength: 0)
                }
            }

            if let first = section.notes.first {
                Text(first).font(.caption2).foregroundStyle(Viz.inkSecondary).lineLimit(2)
            }
        }
        .padding(14)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Viz.surface, in: RoundedRectangle(cornerRadius: 14))
        .overlay(RoundedRectangle(cornerRadius: 14).strokeBorder(Viz.hairline, lineWidth: 1))
    }
}

/// Shown where a section should be when the site could not build it.
struct MissingSection: View {
    let message: String?

    var body: some View {
        VStack(spacing: 10) {
            Image(systemName: "chart.bar.xaxis").font(.largeTitle).foregroundStyle(Viz.inkMuted)
            Text(message ?? "The site has not sent this part of the report yet.")
                .font(.callout)
                .foregroundStyle(Viz.inkSecondary)
                .multilineTextAlignment(.center)
        }
        .padding(24)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(Viz.plane)
    }
}
