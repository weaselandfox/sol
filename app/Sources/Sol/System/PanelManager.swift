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
    // SwiftUI's text field doesn't report what ⌘Z and ⇧⌘Z do to its text.
    for change in [Notification.Name.NSUndoManagerDidUndoChange, .NSUndoManagerDidRedoChange] {
      NotificationCenter.default.addObserver(self, selector: #selector(takeOverText), name: change, object: nil)
    }
  }

  @objc private func takeOverText() {
    guard let field = panel.firstResponder as? NSTextView, field.string != model.query else { return }
    model.setQuery(field.string)
  }

  func windowDidResignKey(_ notification: Notification) { hide() }

  /// Everything as right after launch.
  func startAnew() async {
    model = AppModel()
    await model.loadApps()
  }

  /// The user is putting together a character, in Japanese say: the keys are the input method's then.
  var isComposing: Bool { (panel.firstResponder as? NSTextInputClient)?.hasMarkedText() == true }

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

  func drawNow() { panel.drawNow() }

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
