// swift-tools-version: 6.0
import PackageDescription

let package = Package(
    name: "GestaltungDashboard",
    platforms: [.macOS(.v14)],
    targets: [
        .executableTarget(
            name: "GestaltungDashboard",
            path: "Sources/GestaltungDashboard",
            swiftSettings: [.swiftLanguageMode(.v5)]
        )
    ]
)
