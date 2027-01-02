import Cocoa

/// The time, which a test can freeze.
enum Clock {
  static var frozen: Date?
  static var now: Date { frozen ?? Date() }
  static var milliseconds: Double { (now.timeIntervalSince1970 * 1000).rounded() }
}

/// What Sol has macOS and other apps do.
enum System {
  enum Variant: String { case success, error }

  static func open(file path: String) {
    if E2E.intercept("openFile", ["path": path]) { return }
    NSWorkspace.shared.open(URL(filePath: path))
  }

  /// An address, or a file or folder by its path.
  static func open(url text: String) {
    let isPath = text.hasPrefix("/") || text.hasPrefix("~")
    let url = isPath ? URL(filePath: (text as NSString).expandingTildeInPath) : URL(string: text)
    if let url, E2E.intercept("openURL", ["url": url.absoluteString]) { return }
    guard let url, NSWorkspace.shared.open(url) else { return toast("Could not open URL: \(text)", .error) }
  }

  static func open(link text: String) {
    guard let url = URL(string: text), NSWorkspace.shared.urlForApplication(toOpen: url) != nil else {
      return toast("Could not open URL: \(text)", .error)
    }
    open(url: text)
  }

  static func toast(_ text: String, _ variant: Variant) {
    if E2E.intercept("toast", ["text": text, "variant": variant.rawValue]) { return }
    NSLog("%@", "Toast: \(text)")  // the trial has no toast window yet
  }

  /// Types into the frontmost app.
  static func type(_ text: String) {
    if E2E.intercept("insert", ["text": text]) { return }
    let source = CGEventSource(stateID: .hidSystemState)
    var characters = Array(text.utf16)
    for isDown in [true, false] {
      let event = CGEvent(keyboardEventSource: source, virtualKey: 0, keyDown: isDown)
      event?.keyboardSetUnicodeString(stringLength: characters.count, unicodeString: &characters)
      event?.post(tap: .cghidEventTap)
    }
  }

  static func run(shell script: String) {
    if E2E.intercept("shell", ["script": script]) { return }
    NSLog("The trial has no output window for scripts yet")
  }

  static func run(appleScript source: String, success: String? = nil, failure: String) {
    Task {
      if E2E.intercept("appleScript", ["source": source]) {
        if let success { toast(success, .success) }
      } else if let error = await AppleScripts.shared.run(source) {
        toast("\(failure): \(error)", .error)
      } else if let success {
        toast(success, .success)
      }
    }
  }
}

/// Runs AppleScripts off the main actor, one at a time: one can take as long as the app it talks to.
actor AppleScripts {
  static let shared = AppleScripts()

  /// The error, if there was one.
  func run(_ source: String) -> String? {
    var error: NSDictionary?
    NSAppleScript(source: source)?.executeAndReturnError(&error)
    return error.map { $0[NSAppleScript.errorMessage] as? String ?? "unknown error" }
  }
}

enum SystemInfo {
  static var isAccessibilityTrusted: Bool {
    E2E.fixturePermission("accessibility").map { $0 == "authorized" } ?? AXIsProcessTrusted()
  }

  /// Of Wi-Fi or the first network port.
  static var ipAddress: String? {
    if E2E.isOn { return E2E.ipAddress }
    var first: UnsafeMutablePointer<ifaddrs>?
    guard getifaddrs(&first) == 0 else { return nil }
    defer { freeifaddrs(first) }
    for interface in sequence(first: first, next: { $0?.pointee.ifa_next }).compactMap(\.self) {
      guard let address = interface.pointee.ifa_addr, address.pointee.sa_family == UInt8(AF_INET),
        String(cString: interface.pointee.ifa_name) == "en0"
      else { continue }
      var host = [CChar](repeating: 0, count: Int(NI_MAXHOST))
      getnameinfo(address, socklen_t(address.pointee.sa_len), &host, socklen_t(host.count), nil, 0, NI_NUMERICHOST)
      return String(decoding: host.prefix { $0 != 0 }.map(UInt8.init(bitPattern:)), as: UTF8.self)
    }
    return nil
  }
}
