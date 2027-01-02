// swift-tools-version: 6.2
import Foundation
import PackageDescription

// The E2E build (scripts/swift-e2e-build.sh) has the test mode compiled in; no other build does.
let isE2E = ProcessInfo.processInfo.environment["SOL_E2E"] == "1"

let package = Package(
  name: "Sol",
  platforms: [.macOS(.v26)],
  // Shortcuts that work in every app: macOS only has an old C interface for those.
  dependencies: [.package(url: "https://github.com/soffes/HotKey", exact: "0.2.1")],
  targets: [
    // What Sol knows: no UI, no macOS services, no state.
    .target(name: "SolCore", resources: [.copy("Resources/emoji.json"), .copy("Resources/emoji-license.txt")]),
    .executableTarget(
      name: "Sol", dependencies: ["SolCore", "HotKey"], resources: [.copy("Resources/icons")],
      swiftSettings: [.defaultIsolation(MainActor.self)] + (isE2E ? [.define("SOL_E2E")] : [])),
    .testTarget(name: "SolCoreTests", dependencies: ["SolCore"]),
  ]
)
