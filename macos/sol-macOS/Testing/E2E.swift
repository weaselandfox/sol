import Cocoa

// Fork: test mode for the E2E build (docs/fork/specs/00-e2e-test-suite.md).
// Upstream files call into this only at the lowest OS boundary (hotkey registration,
// login items, pasteboard, window focus, file locations, keystroke posting); feature code
// never branches on test mode. Outside the E2E build everything here is a constant or a
// no-op, and the bridge (E2EBridge.swift) isn't compiled at all.
enum E2E {
  #if SOL_E2E
    static let isOn = true
  #else
    static let isOn = false
  #endif

  /// Root of everything Sol persists: `~/.config/sol` normally. The E2E build requires
  /// `-SolConfigRoot <dir>` and refuses the real one, so a test can never touch it.
  static let configRoot: URL = {
    let real = FileManager.default.homeDirectoryForCurrentUser
      .appendingPathComponent(".config", isDirectory: true)
      .appendingPathComponent("sol", isDirectory: true)
    #if SOL_E2E
      guard let path = UserDefaults.standard.string(forKey: "SolConfigRoot"), !path.isEmpty
      else { fatalError("sol-e2e: launch with -SolConfigRoot <dir>") }
      let root = URL(fileURLWithPath: path, isDirectory: true).resolvingSymlinksInPath()
      let realPath = real.resolvingSymlinksInPath().path
      if root.path == realPath || root.path.hasPrefix(realPath + "/") {
        fatalError("sol-e2e: refusing to use the real config root \(realPath)")
      }
      try? FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
      return root
    #else
      return real
    #endif
  }()

  /// Application Support directory: the real one normally, under the config root in E2E.
  static func applicationSupportPath(_ real: String) -> String {
    #if SOL_E2E
      return configRoot.appendingPathComponent("Application Support").path
    #else
      return real
    #endif
  }

  /// In the E2E build: makes the process safe to run next to the user's session. Called from
  /// the app delegate's init, before launching finishes:
  /// - the app may never activate, so it can't take the user's focus;
  /// - `NSPasteboard.general` is this instance's private pasteboard, for native code and
  ///   React Native's Clipboard alike, so the user's clipboard is never read or written;
  /// - the app exits when the process that launched it does, so no instance is orphaned.
  static func configureProcess() {
    #if SOL_E2E
      NSApplication.shared.setActivationPolicy(.prohibited)
      E2EProcess.redirectGeneralPasteboard()
      E2EProcess.exitWithParent()
    #endif
  }

  #if SOL_E2E
    private static var secrets: [String: String] = [:]
  #endif

  /// In the E2E build: keeps a secret in memory instead of the user's Keychain, and returns
  /// true. Elsewhere returns false, and the caller uses the Keychain.
  static func storeSecret(_ key: String, _ value: String) -> Bool {
    #if SOL_E2E
      secrets[key] = value
      return true
    #else
      return false
    #endif
  }

  /// The in-memory secret for `key` (E2E build only; nil elsewhere).
  static func secret(_ key: String) -> String? {
    #if SOL_E2E
      return secrets[key]
    #else
      return nil
    #endif
  }

  /// In the E2E build: records a side effect the user could see (the action still happens).
  static func record(_ kind: String, _ payload: [String: Any] = [:]) {
    #if SOL_E2E
      E2EBridge.shared.record(kind, payload)
    #endif
  }

  /// In the E2E build: records an OS side effect instead of performing it, and returns true.
  /// Elsewhere returns false, and the caller performs it.
  static func intercept(_ kind: String, _ payload: [String: Any] = [:]) -> Bool {
    #if SOL_E2E
      E2EBridge.shared.record(kind, payload)
      return true
    #else
      return false
    #endif
  }

  /// In the E2E build: shows the panel without making it key (no focus taken), invisible
  /// and click-through unless SOL_E2E_VISIBLE=1, and returns true. Elsewhere returns false.
  static func showWithoutFocus(_ window: NSWindow) -> Bool {
    #if SOL_E2E
      let visible = ProcessInfo.processInfo.environment["SOL_E2E_VISIBLE"] == "1"
      window.alphaValue = visible ? 1 : 0
      window.ignoresMouseEvents = !visible
      window.orderFrontRegardless()
      E2EBridge.shared.record("show", [:])
      return true
    #else
      return false
    #endif
  }

  /// Starts the test bridge in the E2E build.
  static func start() {
    #if SOL_E2E
      E2EBridge.shared.start()
    #endif
  }
}

#if SOL_E2E
  enum E2EProcess {
    /// This instance's private pasteboard, which `NSPasteboard.general` returns in E2E.
    static let pasteboard = NSPasteboard.withUniqueName()

    /// Exits, releasing the private pasteboard so the pasteboard server doesn't keep it.
    static func exit() -> Never {
      pasteboard.releaseGlobally()
      Darwin.exit(0)
    }

    static func redirectGeneralPasteboard() {
      let general = NSSelectorFromString("generalPasteboard")
      guard
        let original = class_getClassMethod(NSPasteboard.self, general),
        let replacement = class_getClassMethod(
          NSPasteboard.self, #selector(NSPasteboard.e2ePrivateGeneral))
      else { fatalError("sol-e2e: could not redirect the general pasteboard") }
      method_exchangeImplementations(original, replacement)
      guard NSPasteboard.general.name == pasteboard.name else {
        fatalError("sol-e2e: the general pasteboard is still the user's")
      }
    }

    private static var parentWatch: DispatchSourceProcess?

    static func exitWithParent() {
      let parent = getppid()
      guard parent > 1 else { return }
      let source = DispatchSource.makeProcessSource(
        identifier: parent, eventMask: .exit, queue: .main)
      source.setEventHandler { E2EProcess.exit() }
      source.resume()
      parentWatch = source
      if getppid() != parent { E2EProcess.exit() }  // the parent died before the watch started
    }
  }

  extension NSPasteboard {
    @objc class func e2ePrivateGeneral() -> NSPasteboard {
      E2EProcess.pasteboard
    }
  }
#endif
