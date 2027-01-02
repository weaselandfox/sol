import Cocoa

@main
final class SolApp: NSObject, NSApplicationDelegate {
  static func main() {
    let delegate = SolApp()
    NSApplication.shared.delegate = delegate
    E2E.configureProcess()
    NSApplication.shared.mainMenu = menu()
    withExtendedLifetime(delegate) { NSApplication.shared.run() }
  }

  func applicationDidFinishLaunching(_: Notification) {
    PanelManager.shared.show()
    E2E.start()
  }

  func applicationShouldHandleReopen(_: NSApplication, hasVisibleWindows _: Bool) -> Bool {
    PanelManager.shared.show()
    return true
  }

  @objc func quit() {
    if !E2E.intercept("quit") { NSApplication.shared.terminate(nil) }
  }

  /// Never seen, as Sol has no menu bar, but it is what makes ⌘A, ⌘C and ⌘Q work.
  private static func menu() -> NSMenu {
    func submenu(_ title: String, _ items: [(String, Selector, String)]) -> NSMenuItem {
      let menu = NSMenu(title: title)
      for (title, action, key) in items { menu.addItem(withTitle: title, action: action, keyEquivalent: key) }
      let item = NSMenuItem()
      item.submenu = menu
      return item
    }
    let menu = NSMenu()
    menu.addItem(submenu("Sol", [("Quit Sol", #selector(SolApp.quit), "q")]))
    menu.addItem(
      submenu(
        "Edit",
        [
          ("Undo", Selector(("undo:")), "z"), ("Redo", Selector(("redo:")), "Z"),
          ("Cut", #selector(NSText.cut), "x"), ("Copy", #selector(NSText.copy), "c"),
          ("Paste", #selector(NSText.paste), "v"), ("Select All", #selector(NSText.selectAll), "a"),
        ]))
    return menu
  }
}
