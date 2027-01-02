import Cocoa

/// Test mode: what the E2E build does differently (e2e/PROTOCOL.md). The rest of Sol calls this only where
/// it reaches outside itself. In every other build all of it is a constant or does nothing.
enum E2E {
  #if SOL_E2E
    nonisolated static let isOn = true
  #else
    nonisolated static let isOn = false
  #endif

  /// Where everything Sol saves lives. The E2E build refuses the real one, so a test can't touch it.
  nonisolated static let configRoot: URL = {
    let real = FileManager.default.homeDirectoryForCurrentUser.appending(path: ".config/sol")
    guard isOn else { return real }
    guard let path = UserDefaults.standard.string(forKey: "SolConfigRoot"), !path.isEmpty else {
      fatalError("sol-e2e: launch with -SolConfigRoot <dir>")
    }
    let root = URL(filePath: path, directoryHint: .isDirectory).resolvingSymlinksInPath()
    let forbidden = real.resolvingSymlinksInPath().path
    if root.path == forbidden || root.path.hasPrefix(forbidden + "/") {
      fatalError("sol-e2e: refusing to use the real config root")
    }
    return root
  }()

  nonisolated static let homeDirectory =
    isOn ? configRoot.appending(path: "e2e/home") : FileManager.default.homeDirectoryForCurrentUser

  /// The macOS that emoji go by; pinned in a test, so results don't change with the machine.
  nonisolated static let osVersion: String = {
    if isOn { return UserDefaults.standard.string(forKey: "SolOSVersion") ?? "26.0" }
    let version = ProcessInfo.processInfo.operatingSystemVersion
    return "\(version.majorVersion).\(version.minorVersion)"
  }()

  /// From the range for documentation (RFC 5737).
  static let ipAddress = "192.0.2.1"

  /// Notes something a user would see happen. It still happens.
  static func record(_ kind: String, _ details: [String: Any] = [:]) {
    #if SOL_E2E
      Bridge.shared.record(kind, details)
    #endif
  }

  /// True in a test, which only notes what Sol would have done outside itself.
  static func intercept(_ kind: String, _ details: [String: Any] = [:]) -> Bool {
    record(kind, details)
    return isOn
  }

  /// Shows the panel without the keyboard, and unseen unless SOL_E2E_VISIBLE=1, so tests can run while
  /// the user works. False outside a test.
  static func showWithoutFocus(_ window: NSWindow) -> Bool {
    guard isOn else { return false }
    let isVisible = ProcessInfo.processInfo.environment["SOL_E2E_VISIBLE"] == "1"
    window.alphaValue = isVisible ? 1 : 0
    window.ignoresMouseEvents = !isVisible
    window.orderFrontRegardless()
    record("show")
    return true
  }

  /// What the test says macOS allows, or nil outside one.
  static func fixturePermission(_ name: String) -> String? {
    guard isOn else { return nil }
    return (fixture("permissions.json") as? [String: String])?[name]
      ?? (name == "accessibility" ? "authorized" : "notDetermined")
  }

  /// What Sol last asked macOS for, since the launch or the last reset.
  static var opensAtLogin = false

  /// What macOS says about the login item, whatever Sol asks for, if the test says so.
  static func fixtureLoginItem() -> LoginItem.Status {
    (fixture("permissions.json") as? [String: String])?["launchAtLogin"].flatMap(LoginItem.Status.init)
      ?? (opensAtLogin ? .enabled : .notRegistered)
  }

  /// How long an AppleScript takes that waits for another app.
  nonisolated static let appleScriptSeconds =
    (ProcessInfo.processInfo.environment["SOL_E2E_APPLESCRIPT_MS"].flatMap(Double.init) ?? 0) / 1000

  /// The folders to look for apps in, if the test has them: then `apps.json` doesn't count.
  nonisolated static func fixtureApplicationFolders() -> [URL]? {
    let folder = configRoot.appending(path: "e2e/Applications")
    guard isOn, FileManager.default.fileExists(atPath: folder.path) else { return nil }
    return [folder, homeDirectory.appending(path: "Applications")]
  }

  /// The apps the test says are installed, or nil outside one.
  nonisolated static func fixtureApplications() -> [Application]? {
    guard isOn, fixtureApplicationFolders() == nil else { return nil }
    return (fixture("apps.json") as? [[String: Any]] ?? []).compactMap { app in
      guard let name = app["name"] as? String, let path = app["path"] as? String else { return nil }
      return Application(
        name: name, localizedName: app["localizedName"] as? String ?? name,
        url: URL(filePath: path, directoryHint: .isDirectory), isRunning: app["isRunning"] as? Bool ?? false)
    }
  }

  nonisolated static func fixture(_ name: String) -> Any? {
    (try? Data(contentsOf: configRoot.appending(path: "e2e/\(name)")))
      .flatMap { try? JSONSerialization.jsonObject(with: $0) }
  }

  static func loadClock() {
    guard isOn else { return }
    let time = (fixture("clock.json") as? [String: Any])?["now"] as? String
    Clock.frozen = time.flatMap(date)
    #if SOL_E2E
      if let time, Clock.frozen == nil {
        Bridge.shared.errors.append(["kind": "js", "message": "invalid time in e2e/clock.json: \(time)"])
      }
    #endif
  }

  static func date(_ text: String) -> Date? {
    (try? Date(text, strategy: .iso8601))
      ?? (try? Date(text, strategy: Date.ISO8601FormatStyle(includingFractionalSeconds: true)))
  }

  /// Before the app launches: it may never take the focus, has a clipboard of its own, and ends with the
  /// process that started it.
  static func configureProcess() {
    #if SOL_E2E
      NSApplication.shared.setActivationPolicy(.prohibited)
      let isDark = UserDefaults.standard.string(forKey: "SolAppearance") == "dark"
      NSApplication.shared.appearance = NSAppearance(named: isDark ? .darkAqua : .aqua)
      PrivatePasteboard.install()
      exitWithParent()
      loadClock()
    #endif
  }

  static func start() {
    #if SOL_E2E
      Bridge.shared.start()
    #endif
  }

  #if SOL_E2E
    private static var parentWatch: DispatchSourceProcess?

    private static func exitWithParent() {
      let parent = getppid()
      let watch = DispatchSource.makeProcessSource(identifier: parent, eventMask: .exit, queue: .main)
      watch.setEventHandler { exit(0) }
      watch.resume()
      parentWatch = watch
      if getppid() != parent { exit(0) }  // it ended before the watch began
    }
  #endif
}

#if SOL_E2E
  /// What `NSPasteboard.general` returns in a test, for the text field's ⌘C and ⌘V too.
  nonisolated enum PrivatePasteboard {
    nonisolated(unsafe) static let pasteboard = NSPasteboard.withUniqueName()

    static func install() {
      guard let original = class_getClassMethod(NSPasteboard.self, NSSelectorFromString("generalPasteboard")),
        let replacement = class_getClassMethod(NSPasteboard.self, #selector(NSPasteboard.privateGeneral))
      else { fatalError("sol-e2e: could not replace the clipboard") }
      method_exchangeImplementations(original, replacement)
      guard NSPasteboard.general.name == pasteboard.name else { fatalError("sol-e2e: still the user's clipboard") }
      atexit { PrivatePasteboard.pasteboard.releaseGlobally() }
    }
  }

  extension NSPasteboard {
    @objc nonisolated class func privateGeneral() -> NSPasteboard { PrivatePasteboard.pasteboard }
  }
#endif
