import Foundation

/// Runs AppleScripts one at a time, on a thread of its own: one can take as long as the app it talks to.
actor AppleScripts {
  static let shared = AppleScripts()

  private let queue = DispatchSerialQueue(label: "com.weaselandfox.sol.applescript", qos: .userInitiated)
  nonisolated var unownedExecutor: UnownedSerialExecutor { queue.asUnownedSerialExecutor() }

  /// The error, if there was one.
  func run(_ source: String) -> String? {
    if E2E.isOn {
      DispatchQueue.main.sync { E2E.record("appleScript", ["source": source]) }
      Thread.sleep(forTimeInterval: E2E.appleScriptSeconds)
      return nil
    }
    var error: NSDictionary?
    NSAppleScript(source: source)?.executeAndReturnError(&error)
    return error.map { $0[NSAppleScript.errorMessage] as? String ?? "unknown error" }
  }

  /// Looks at the appearance only when it is its turn, so two in a row change it twice.
  func toggleAppearance() -> String? {
    let isDark = UserDefaults.standard.string(forKey: "AppleInterfaceStyle") == "Dark"
    return run(#"tell application "System Events" to tell appearance preferences to set dark mode to \#(!isDark)"#)
  }
}
