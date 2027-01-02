import SwiftUI

/// Shows, hides and places the window Sol lives in.
final class PanelManager: NSObject, NSWindowDelegate {
  static let shared = PanelManager()

  let panel: Panel
  private(set) var model = AppModel() { didSet { current.model = model } }
  private let current: CurrentModel

  /// A test starts anew with another model.
  @Observable final class CurrentModel {
    fileprivate(set) var model: AppModel
    init(_ model: AppModel) { self.model = model }
  }

  private override init() {
    let current = CurrentModel(model)
    self.current = current
    panel = Panel(takesKeyboard: true) { RootView(current: current) }
    super.init()
    panel.isMovableByWindowBackground = true
    panel.delegate = self
    panel.onKey = { [unowned self] in model.press($0) }
    // SwiftUI's text field doesn't report what ⌘Z and ⇧⌘Z do to its text.
    for change in [Notification.Name.NSUndoManagerDidUndoChange, .NSUndoManagerDidRedoChange] {
      NotificationCenter.default.addObserver(self, selector: #selector(takeOverText), name: change, object: nil)
    }
  }

  @objc private func takeOverText() {
    (panel.firstResponder as? NSTextView)?.didChangeText()
  }

  /// The screen to show things on: Sol's own while it shows, else the one the user chose in Settings.
  var screen: NSScreen? {
    if panel.isVisible { return panel.screen }
    let main = NSScreen.screens.first
    let withMouse = NSScreen.screens.first { $0.frame.contains(NSEvent.mouseLocation) } ?? main
    guard NSScreen.screens.count > 1, model.settings.screen == .screenWithFrontmost, let main else { return withMouse }

    // The frontmost app's first window. From the top down, as the window server counts.
    let app = NSWorkspace.shared.frontmostApplication?.processIdentifier
    let windows = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID)
    let window = (windows as? [[CFString: Any]] ?? []).first {
      $0[kCGWindowOwnerPID] as? pid_t == app && $0[kCGWindowLayer] as? Int == 0
    }
    guard let bounds = window?[kCGWindowBounds] as! CFDictionary?, var frame = CGRect(dictionaryRepresentation: bounds)
    else { return withMouse }
    frame.origin.y = main.frame.maxY - frame.maxY
    let share = { (screen: NSScreen) in
      let shared = screen.frame.intersection(frame)
      return shared.isNull ? 0 : shared.width * shared.height
    }
    return NSScreen.screens.filter { share($0) > 0 }.max { share($0) < share($1) } ?? withMouse
  }

  func windowDidResignKey(_ notification: Notification) { hide() }

  /// Everything as right after launch, for a test.
  func startAnew() async {
    // With an emptied field: now and then, SwiftUI kept text that a redo had just put there when only the model
    // behind it changed.
    model.leave()
    hide()
    model.stop()
    model = AppModel()
    model.start()
    show()
    await model.loading?.value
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
    let field = panel.firstResponder as? NSTextView
    if field?.hasMarkedText() == true {  // a character half put together goes too
      field?.inputContext?.discardMarkedText()
      field?.unmarkText()
    }
    model.didHide()
    // The field must be empty before the user can type again, and ⌘Z must not bring the old text back.
    drawNow()
    field?.undoManager?.removeAllActions()
    E2E.record("hide")
  }

  func drawNow() { panel.drawNow() }

  /// The top edge stays where it is: 30% above the middle of the screen.
  func place(height: Double) {
    guard let area = screen?.visibleFrame else { return }
    let x = panel.isVisible ? panel.frame.minX : (area.midX - Metrics.width / 2).rounded(.down)
    let top = (area.midY + area.height * 0.3).rounded(.down)
    panel.setFrame(NSRect(x: x, y: top - height, width: Metrics.width, height: height), display: true)
    panel.invalidateShadow()
  }
}
