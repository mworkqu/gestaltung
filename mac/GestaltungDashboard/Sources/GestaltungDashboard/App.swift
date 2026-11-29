import SwiftUI

@main
struct GestaltungDashboardApp: App {
    @State private var menuStore = Store()

    var body: some Scene {
        Window("Gestaltung Dashboard", id: "main") {
            RootView()
        }
        .windowToolbarStyle(.unified)
        .commands {
            CommandGroup(replacing: .newItem) { }
        }

        // A small live readout in the menu bar, so the site's state is visible
        // without opening the window.
        MenuBarExtra {
            MenuBarPanel(store: menuStore)
        } label: {
            Image(systemName: menuStore.configError == nil && menuStore.healthyNow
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
            await store.refresh()
            while !Task.isCancelled {
                try? await Task.sleep(for: .seconds(120))
                await store.refresh()
            }
        }
    }
}
