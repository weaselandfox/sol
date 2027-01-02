import Cocoa
@preconcurrency import HotKey
import SolCore

/// The shortcuts that work in every app. A test only notes them, so it can't take them from the user's Sol.
enum GlobalShortcuts {
  private static var main: HotKey?
  private static var items: [HotKey] = []

  /// Shows and hides Sol: with Space.
  static func register(main shortcut: Settings.MainShortcut) {
    if E2E.intercept("setGlobalShortcut", ["key": shortcut.rawValue]) { return }
    let modifier: NSEvent.ModifierFlags =
      switch shortcut {
      case .command: .command
      case .option: .option
      case .control: .control
      }
    main = nil  // first, or the same one couldn't be registered again
    main = HotKey(key: .space, modifiers: modifier, keyDownHandler: { PanelManager.shared.toggle() })
  }

  static func register(items shortcuts: [String: String]) {
    if E2E.intercept("updateHotkeys", ["hotkeys": shortcuts]) { return }
    items = []
    items = shortcuts.compactMap { id, shortcut in
      guard let (key, modifiers) = parse(shortcut) else { return nil }
      return HotKey(key: key, modifiers: modifiers, keyUpHandler: { PanelManager.shared.model.pressShortcut(of: id) })
    }
  }

  private static func parse(_ shortcut: String) -> (Key, NSEvent.ModifierFlags)? {
    var modifiers: NSEvent.ModifierFlags = []
    var key: Key?
    for part in Shortcut.normalize(shortcut).split(separator: "+") {
      switch part {
      case "command": modifiers.insert(.command)
      case "option": modifiers.insert(.option)
      case "control": modifiers.insert(.control)
      case "shift": modifiers.insert(.shift)
      case "up": key = .upArrow
      case "down": key = .downArrow
      case "left": key = .leftArrow
      case "right": key = .rightArrow
      default: key = Key(string: String(part))
      }
    }
    return key.map { ($0, modifiers) }
  }
}
