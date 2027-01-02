import SwiftUI

/// The window Sol lives in. An AppKit panel, because SwiftUI has no window that takes the keyboard without
/// making its app the active one.
final class Panel: NSPanel, NSWindowDelegate {
  let glass = GlassView(frame: .zero, radius: GlassView.panelRadius)

  init() {
    super.init(contentRect: .zero, styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: false)
    hasShadow = true
    level = .floating
    collectionBehavior = [.fullScreenAuxiliary, .canJoinAllSpaces]
    isMovableByWindowBackground = true
    isReleasedWhenClosed = false
    isOpaque = false
    backgroundColor = .clear
    contentView = glass
    delegate = self
    // A borderless window has none, so a screen reader wouldn't know what it is.
    setAccessibilitySubrole(.floatingWindow)
  }

  // Never in the E2E build, so a test can't take the user's keystrokes.
  override var canBecomeKey: Bool { !E2E.isOn }
  override var canBecomeMain: Bool { !E2E.isOn }

  func windowDidResignKey(_ notification: Notification) { PanelManager.shared.hide() }
}

final class PanelManager {
  static let shared = PanelManager()

  let panel = Panel()
  private(set) var model = AppModel()
  private let content: NSHostingView<RootView>

  private init() {
    content = NSHostingView(rootView: RootView(model: model))
    content.sizingOptions = []
    content.autoresizingMask = [.width, .height]
    panel.glass.addContent(content)
    NSEvent.addLocalMonitorForEvents(matching: [.keyDown, .flagsChanged]) { [weak self] event in
      self?.handle(event) == true ? nil : event
    }
    // SwiftUI's text field doesn't report what ⌘Z and ⇧⌘Z do to its text.
    for change in [Notification.Name.NSUndoManagerDidUndoChange, .NSUndoManagerDidRedoChange] {
      NotificationCenter.default.addObserver(self, selector: #selector(takeOverText), name: change, object: nil)
    }
  }

  @objc private func takeOverText() {
    guard let field = panel.firstResponder as? NSTextView, field.string != model.query else { return }
    model.setQuery(field.string)
  }

  /// Everything as right after launch.
  func startAnew() async {
    model = AppModel()
    content.rootView = RootView(model: model)
    await model.loadApps()
  }

  /// Returns whether Sol took the event; if not, it goes to the text field.
  func handle(_ event: NSEvent) -> Bool {
    if event.type == .flagsChanged {
      model.modifiersChanged(event.modifierFlags)
      return false
    }
    // Enter first completes what an input method is composing.
    if event.keyCode == KeyCode.enter, (panel.firstResponder as? NSTextInputClient)?.hasMarkedText() == true {
      return false
    }
    guard model.keyDown(event) else { return false }
    drawNow()  // the field must hold what the key put there before the next key types in it
    return true
  }

  func show() {
    place(height: model.height)
    if !E2E.showWithoutFocus(panel) { panel.makeKeyAndOrderFront(nil) }
    model.didShow()
    drawNow()
  }

  func toggle() { panel.isVisible ? hide() : show() }

  func hide() {
    guard panel.isVisible else { return }
    panel.orderOut(nil)
    model.didHide()
    // The field must be empty before the user can type again, and ⌘Z must not bring the old text back.
    drawNow()
    (panel.firstResponder as? NSTextView)?.undoManager?.removeAllActions()
    E2E.record("hide")
  }

  /// Has SwiftUI show what the model holds now, instead of when the main thread is next free.
  func drawNow() { content.layoutSubtreeIfNeeded() }

  /// The top edge stays where it is: 30% above the middle of the screen.
  func place(height: Double) {
    guard let screen = panel.isVisible ? panel.screen : NSScreen.main ?? NSScreen.screens.first else { return }
    let area = screen.visibleFrame
    let x = panel.isVisible ? panel.frame.minX : (area.midX - Metrics.width / 2).rounded(.down)
    let top = (area.midY + area.height * 0.3).rounded(.down)
    panel.setFrame(NSRect(x: x, y: top - height, width: Metrics.width, height: height), display: true)
    panel.invalidateShadow()
  }
}
