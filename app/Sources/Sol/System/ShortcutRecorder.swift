import Carbon.HIToolbox
import Cocoa

/// Records the next key combination, before macOS or any other app can act on it: that takes a tap on the
/// keyboard, which needs Accessibility access.
@Observable final class ShortcutRecorder {
  enum State: Equatable {
    case listening
    case recorded([String])
    /// macOS doesn't let Sol see the keys.
    case denied
  }

  /// Nil while it is closed.
  private(set) var state: State?

  @ObservationIgnored private var record: ([String]) -> Void = { _ in }
  @ObservationIgnored private var closing: Task<Void, Never>?
  @ObservationIgnored private var tap: CFMachPort?
  /// The key that ended the recording. Held, it repeats: ⌘Q would still quit Sol.
  @ObservationIgnored private var lastKey: Int64?
  @ObservationIgnored private var lettingGo: Task<Void, Never>?

  func open(_ record: @escaping ([String]) -> Void) {
    close()
    self.record = record
    state = E2E.intercept("recordShortcut") || listen() ? .listening : .denied
  }

  func close() {
    closing?.cancel()
    state = nil
    if lastKey == nil { removeTap() }
  }

  func close(after delay: Duration) {
    closing = Task {
      try? await Task.sleep(for: delay)
      if !Task.isCancelled { close() }
    }
  }

  private func listen() -> Bool {
    removeTap()
    let tap = CGEvent.tapCreate(
      tap: .cgSessionEventTap, place: .headInsertEventTap, options: .defaultTap,
      eventsOfInterest: 1 << CGEventType.keyDown.rawValue,
      callback: { _, type, event, recorder in
        let isTaken = MainActor.assumeIsolated {
          Unmanaged<ShortcutRecorder>.fromOpaque(recorder!).takeUnretainedValue().take(type, event)
        }
        return isTaken ? nil : Unmanaged.passUnretained(event)
      }, userInfo: Unmanaged.passUnretained(self).toOpaque())
    guard let tap else { return false }
    self.tap = tap
    CFRunLoopAddSource(CFRunLoopGetMain(), CFMachPortCreateRunLoopSource(nil, tap, 0), .commonModes)
    return true
  }

  /// Returns whether no app may see the key.
  private func take(_ type: CGEventType, _ event: CGEvent) -> Bool {
    guard type == .keyDown else { return false }
    let key = event.getIntegerValueField(.keyboardEventKeycode)
    if state == .listening {
      if let event = NSEvent(cgEvent: event), press(event) {
        lastKey = key
        letGoSoon()
      }
      return true
    }
    guard key == lastKey, event.getIntegerValueField(.keyboardEventAutorepeat) != 0 else { return false }
    letGoSoon()
    return true
  }

  /// The longest delay before a key repeats is 2 s (System Settings → Keyboard).
  private func letGoSoon() {
    lettingGo?.cancel()
    lettingGo = Task {
      try? await Task.sleep(for: .seconds(3))
      if !Task.isCancelled, state != .listening { removeTap() }
    }
  }

  private func removeTap() {
    lettingGo?.cancel()
    lastKey = nil
    if let tap { CFMachPortInvalidate(tap) }
    tap = nil
  }

  /// Tab is ignored, Escape cancels, any other key with a character is the shortcut. Returns whether that
  /// ended the recording.
  func press(_ event: NSEvent) -> Bool {
    switch Int(event.keyCode) {
    case kVK_Tab: return false
    case kVK_Escape:
      state = nil
      return true
    default:
      guard let keys = Self.keys(of: event) else { return false }
      state = .recorded(keys)
      record(keys)
      return true
    }
  }

  /// Nil for a key without a character, such as some media keys.
  private static func keys(of event: NSEvent) -> [String]? {
    let modifiers: [(NSEvent.ModifierFlags, String)] = [
      (.command, "command"), (.option, "option"), (.control, "control"), (.shift, "shift"),
    ]
    let names = [
      kVK_RightArrow: "right", kVK_LeftArrow: "left", kVK_UpArrow: "up", kVK_DownArrow: "down", kVK_Return: "return",
      kVK_Space: "space",
    ]
    let key = names[Int(event.keyCode)] ?? event.charactersIgnoringModifiers?.lowercased() ?? ""
    return key.isEmpty ? nil : modifiers.filter { event.modifierFlags.contains($0.0) }.map(\.1) + [key]
  }
}
