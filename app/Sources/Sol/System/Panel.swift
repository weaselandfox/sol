import SwiftUI

/// A window of SwiftUI content that floats over every app without making Sol the active one. SwiftUI has no
/// such window itself, so this is the one place where Sol makes windows with AppKit.
final class Panel: NSPanel {
  private let content: NSHostingView<AnyView>
  private let takesKeyboard: Bool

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

  /// Has SwiftUI show what the model holds now, instead of when the main thread is next free.
  func drawNow() { content.layoutSubtreeIfNeeded() }
}
