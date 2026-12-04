import SwiftUI

@main
struct GestaltungDashboardApp: App {
    /// One store for the window and the menu bar. They used to have one each,
    /// which downloaded everything twice.
    @State private var store = Store()

    var body: some Scene {
        Window("Gestaltung Dashboard", id: "main") {
            RootView(store: store)
        }
        .windowToolbarStyle(.unified)
        .commands {
            CommandGroup(replacing: .newItem) { }
        }

        // A small live readout in the menu bar, so the site's state is visible
        // without opening the window.
        MenuBarExtra {
            MenuBarPanel(store: store)
        } label: {
            Image(systemName: store.configError == nil && store.healthyNow
                  ? "circle.fill" : "exclamationmark.circle.fill")
        }
    }
}

struct MenuBarPanel: View {
    let store: Store
    @Environment(\.openWindow) private var openWindow

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            if let err = store.configError {
                Text("Setup needed").font(.headline)
                Text(err).font(.caption).foregroundStyle(.secondary).lineLimit(4)
            } else {
                HStack(spacing: 6) {
                    Image(systemName: store.healthyNow ? "checkmark.circle.fill" : "exclamationmark.triangle.fill")
                        .foregroundStyle(store.healthyNow ? Viz.good : Viz.critical)
                    Text(store.healthyNow ? "gestaltung360.com is up" : "Site problem")
                        .font(.callout.weight(.medium))
                }
                Divider()
                Text("\(store.visibleProjects.count) ideas · \(store.bundles.filter { $0.verdict.signal == .attention }.count) need a look")
                    .font(.caption)
                Text("\(store.errorFeed.count) problems logged")
                    .font(.caption)
                Text(store.lastRefresh.map { "updated \(Fmt.relative($0))" } ?? "loading…")
                    .font(.caption2).foregroundStyle(.secondary)
            }
            Divider()
            Button("Open dashboard") { openWindow(id: "main") }
            Button("Refresh") { Task { await store.refresh() } }
            Divider()
            Button("Quit") { NSApplication.shared.terminate(nil) }
        }
        .padding(12)
        .frame(width: 250)
        .task {
            if store.lastRefresh == nil { await store.refresh() }
            // The site's health is checked on this Mac and costs nothing, so it
            // stays frequent. The database is re-read by the window, slowly.
            while !Task.isCancelled {
                try? await Task.sleep(for: .seconds(120))
                await store.refreshOps()
            }
        }
    }
}
