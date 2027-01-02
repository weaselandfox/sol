import SwiftUI

/// A window of SwiftUI content that floats over every app without making Sol the active one. SwiftUI has no
/// such window itself, so this is the one place where Sol makes windows with AppKit.
final class Panel: NSPanel {
  private let content: NSHostingView<AnyView>
  private let takesKeyboard: Bool
  /// Gets every key press first; returns whether it handled the key.
  var onKey: (NSEvent) -> Bool = { _ in false }

  init(takesKeyboard: Bool, @ViewBuilder content: () -> some View) {
    self.content = NSHostingView(rootView: AnyView(content()))
    self.takesKeyboard = takesKeyboard
    super.init(contentRect: .zero, styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: false)
    level = .floating
    collectionBehavior = [.fullScreenAuxiliary, .canJoinAllSpaces]
    isReleasedWhenClosed = false
    isOpaque = false
    backgroundColor = .clear
    self.content.sizingOptions = []
    contentView = self.content
    // A borderless window has none, so a screen reader wouldn't know what it is.
    setAccessibilitySubrole(.floatingWindow)
  }

  // Never in the E2E build, so a test can't take the user's keystrokes.
  override var canBecomeKey: Bool { takesKeyboard && !E2E.isOn }
  override var canBecomeMain: Bool { canBecomeKey }

  /// What the content takes, not stretched.
  var fittingSize: NSSize {
    content.layoutSubtreeIfNeeded()
    return content.fittingSize
  }

  // MARK: The keyboard

  // Keys come in here and not in SwiftUI's `onKeyPress`: that one works only while SwiftUI has given something
  // the focus, and it does so a moment late, or not at all when the field that had it goes.

  override func sendEvent(_ event: NSEvent) {
    if event.type == .keyDown, take(event) { return }
    super.sendEvent(event)
  }

  /// Where keys with ⌘ come in.
  override func performKeyEquivalent(with event: NSEvent) -> Bool {
    take(event) || super.performKeyEquivalent(with: event)
  }

  private func take(_ key: NSEvent) -> Bool {
    drawNow()  // what the key before it changed
    // The user is putting together a character, in Japanese say: the keys are the input method's then.
    if (firstResponder as? NSTextInputClient)?.hasMarkedText() == true { return false }
    return onKey(key)
  }

  /// Has SwiftUI show what the model holds now, and gives the keyboard to the field that is to have it, instead
  /// of when the main thread is next free.
  func drawNow() {
    content.layoutSubtreeIfNeeded()
    KeyboardTaker.giveKeyboard(in: content)
  }
}
