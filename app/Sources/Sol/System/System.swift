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
    guard let url, NSWorkspace.shared.urlForApplication(toOpen: url) != nil else {
      return toast("Could not open URL: \(text)", .error)
    }
    if !E2E.intercept("openURL", ["url": url.absoluteString]) { NSWorkspace.shared.open(url) }
  }

  static func toast(_ text: String, _ variant: Variant, for duration: Duration = .seconds(2)) {
    if E2E.intercept("toast", ["text": text, "variant": variant.rawValue]) { return }
    Toast.shared.show(.message(text, variant), for: duration)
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

  static func copy(_ text: String) {
    NSPasteboard.general.clearContents()
    NSPasteboard.general.setString(text, forType: .string)
  }

  /// Marked, so that clipboard managers leave it out (https://nspasteboard.org).
  static func copy(password: String) {
    let item = NSPasteboardItem()  // both at once, so nothing sees it unmarked
    item.setString(password, forType: .string)
    item.setString("", forType: NSPasteboard.PasteboardType("org.nspasteboard.ConcealedType"))
    NSPasteboard.general.clearContents()
    NSPasteboard.general.writeObjects([item])
  }

  /// Pastes into the frontmost app, with ⌘V. That must not be Sol.
  static func paste(_ text: String) {
    PanelManager.shared.hide()
    copy(text)
    if E2E.intercept("paste", ["text": text]) { return }
    for isDown in [true, false] {
      let event = CGEvent(keyboardEventSource: nil, virtualKey: 9, keyDown: isDown)
      if isDown { event?.flags = .maskCommand }
      event?.post(tap: .cghidEventTap)
    }
  }

  static func run(shell script: String) {
    if E2E.intercept("shell", ["script": script]) { return }
    Toast.shared.show(.output(ScriptRun(script)))
  }

  static func run(appleScript source: String, success: String? = nil, failure: String) {
    Task {
      if let error = await AppleScripts.shared.run(source) {
        toast("\(failure): \(error)", .error)
      } else if let success {
        toast(success, .success)
      }
    }
  }

  static func quit() {
    if !E2E.intercept("quit") { NSApp.terminate(nil) }
  }

  /// Quits Sol and opens it again. A shell waits until this process is gone, so two never run at once, and
  /// gives up after 10 s, so a Sol that didn't quit isn't opened again whenever it does.
  static func relaunch() {
    let path = Bundle.main.bundlePath
    if E2E.intercept("relaunch", ["path": path]) { return }
    let script = """
      n=0
      while /bin/kill -0 "$1" 2>/dev/null; do
        n=$((n + 1)); [ "$n" -gt 100 ] && exit 1
        /bin/sleep 0.1
      done
      exec /usr/bin/open "$2"
      """
    let waiter = Process()
    waiter.executableURL = URL(filePath: "/bin/sh")
    waiter.arguments = ["-c", script, "sol-relaunch", String(getpid()), path]
    do {
      try waiter.run()
      NSApp.terminate(nil)
    } catch {
      toast("Could not restart Sol: \(error.localizedDescription)", .error, for: .seconds(4))
    }
  }
}

enum SystemInfo {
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
