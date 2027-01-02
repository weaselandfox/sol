import SolCore
import SwiftUI

extension AppModel {
  func run(_ item: Item) {
    switch item.action {
    case .open(let path): System.open(file: path)
    case .url(let url): System.open(url: url)
    case .quickLink(let link): System.open(link: link)
    case .appleScript(let source): System.run(appleScript: source, failure: "Could not run \(item.name)")
    case .shell(let script): System.run(shell: script)
    case .command(let command): run(command)
    case .none: break
    }
  }

  private func run(_ command: Command) {
    switch command {
    case .settings: go(to: .settings(.general))
    case .emojiPicker: go(to: screen == .emoji ? .search : .emoji)
    case .createQuickLink: openForm(nil)
    case .toggleAppearance:
      Task {
        if let error = await AppleScripts.shared.toggleAppearance() {
          System.toast("Could not change the appearance: \(error)", .error)
        }
      }
    case .sleep:
      System.run(appleScript: #"tell application "Finder" to sleep"#, failure: "Could not sleep")
    case .lock:
      System.run(
        appleScript: #"tell application "System Events" to keystroke "q" using {control down, command down}"#,
        failure: "Could not lock")
    case .airDrop: System.run(appleScript: Self.airDrop, failure: "Could not open AirDrop")
    case .restart:
      ask("Restart Computer", #"tell application "Finder" to restart"#, done: "Restarting", failure: "Could not restart")
    case .shutDown:
      ask("Shut Down", #"tell application "Finder" to shut down"#, done: "Shutting down", failure: "Could not power off")
    case .emptyTrash:
      ask("Clear Trash", #"tell application "Finder" to empty trash"#, done: "Trash emptied", failure: "Could not empty trash")
    case .quit: System.quit()
    case .relaunch: System.relaunch()
    case .pasteAsJSON: pasteAsJSON()
    case .copyWifiPassword:
      readWifiPassword { _, _ in System.toast("Password copied to clipboard", .success) }
    case .revealWifiPassword:
      readWifiPassword { Toast.shared.show(network: $0, password: $1) }
    case .downloads, .desktop, .applications, .pictures, .documents: break  // these open their folder
    }
  }

  private func ask(_ title: String, _ script: String, done: String, failure: String) {
    ask(title) { System.run(appleScript: script, success: done, failure: failure) }
  }

  private static let airDrop = """
    tell application "Finder"
      if exists window "AirDrop" then
        tell application "System Events" to tell application process "Finder" to ¬
          perform action "AXRaise" of (windows whose title is "AirDrop")
      else
        if (count Finder windows) > 0 then make new Finder window
        tell application "System Events" to ¬
          click menu item "AirDrop" of menu 1 of menu bar item "Go" of menu bar 1 of application process "Finder"
      end if
      activate
    end tell
    """

  private func pasteAsJSON() {
    guard let text = NSPasteboard.general.string(forType: .string), !text.isEmpty else { return }
    let formatted = try? JSON.format(text)
    System.paste(formatted ?? text)
    formatted == nil ? System.toast("Not a valid JSON", .error) : System.toast("Pasted!", .success)
  }

  private func readWifiPassword(_ use: @escaping (_ network: String, _ password: String) -> Void) {
    Task {
      do throws(WiFi.Failure) {
        guard let (network, password) = try await WiFi.password() else {
          return System.toast("No password found", .error)
        }
        System.copy(password: password)
        use(network, password)
      } catch {
        System.toast("Could not retrieve password: \(error.message)", .error)
      }
    }
  }

  func searchWeb() {
    if let url = settings.searchEngine.url(for: query, customURL: settings.customSearchURL) {
      System.open(url: url)
    } else {
      System.toast(
        "Invalid search URL. Please ensure the URL is a valid search engine URL and includes a query parameter. Example: https://google.com/search?q=%s",
        .error)
    }
    PanelManager.shared.hide()
  }

  func copy(_ text: String, toast: String) {
    System.copy(text)
    System.toast(toast, .success)
    PanelManager.shared.hide()
  }

  /// Enter pastes the emoji, ⌘Enter copies it, ⌥Enter copies its shortcode.
  func use(_ choice: EmojiChoice, _ modifiers: NSEvent.ModifierFlags) {
    guard let emoji = choice.emoji else { return }
    if modifiers.contains(.command) { return copy(choice.text, toast: "Copied") }
    if modifiers.contains(.option) {
      guard let shortcode = choice.shortcode ?? emoji.shortcodes.first else {
        return System.toast("\(choice.text) has no shortcode", .error)
      }
      return copy(":\(shortcode):", toast: "Copied")
    }
    countUse(of: emoji)
    PanelManager.shared.hide()
    System.type(choice.text)
  }

  // MARK: Translating

  /// The languages the user reads; the cards show them in this order.
  var languages: [String] {
    [settings.firstLanguage, settings.secondLanguage, settings.thirdLanguage ?? ""].filter { !$0.isEmpty }
  }

  func translate() {
    screen = .translation
    selected = 0
    translations = .loading
    translating?.cancel()
    translating = Task { [weak self, query, languages] in
      let texts = await Translator.translate(query, to: languages)
      // Another one was asked for since, or the user left
      if !Task.isCancelled { self?.translations = texts.map(Translations.done) ?? .failed }
    }
  }

  func enterInTranslation() {
    switch translations {
    case .failed where !query.isEmpty: translate()
    case .done(let texts) where texts.indices.contains(selected):
      System.copy(texts[selected])
      PanelManager.shared.hide()
    default: break
    }
  }

  // MARK: Quick links

  /// For a new link or, given one, to change it. A form that is still open for the same link goes on.
  func openForm(_ link: QuickLink?) {
    let isOpen = link.map { editedLink?.id == $0.id } ?? (form != nil && form?.original == nil)
    if !isOpen {
      form = QuickLinkForm(original: link, color: QuickLink.colors[NSApp.effectiveAppearance.isDark ? 1 : 0])
    }
    go(to: .quickLink)
  }

  /// The link that is open in the form, if it is still exactly as it was then. After an edit by hand it may be
  /// changed or gone, and its id another link's: saving then adds a link, so it never replaces one.
  private var editedLink: QuickLink? {
    settings.quickLinks.first { $0 == form?.original }
  }

  func saveForm() {
    guard let form else { return }
    guard [form.name, form.text].allSatisfy({ !$0.allSatisfy(\.isWhitespace) }) else {
      return System.toast("A quick link needs a name and a link", .error)
    }
    var link =
      form.original ?? QuickLink(id: QuickLink.newID(), name: form.name, text: form.text, icon: form.icon, color: form.color)
    link.fill(name: form.name, text: form.text, icon: form.icon, color: form.color)
    if let edited = editedLink, let index = settings.quickLinks.firstIndex(of: edited) {
      settings.quickLinks[index] = link
    } else {
      if settings.quickLinks.contains(where: { $0.id == link.id }) { link.id = QuickLink.newID() }
      settings.quickLinks.append(link)
    }
    leave()
  }

  func delete(_ link: QuickLink) {
    if editedLink?.id == link.id { form = nil }
    var settings = settings
    settings.quickLinks.removeAll { $0.id == link.id }
    settings.shortcuts[link.id] = nil
    self.settings = settings
    selected = min(selected, max(results.count - 1, 0))  // the last row may be gone
  }
}

/// What is typed in the form for a quick link.
struct QuickLinkForm {
  /// As it was when the form opened; nil for a new one.
  let original: QuickLink?
  var name = ""
  var text = ""
  var icon = "Apple"
  var color: String
  /// The keyboard is in the field for the link, not in the one for the name.
  var isInLink = false

  init(original: QuickLink?, color: String) {
    self.original = original
    self.color = color
    guard let original else { return }
    (name, text) = (original.name, original.text)
    if !original.icon.isEmpty { icon = original.icon }
    if !original.color.isEmpty { self.color = original.color }
  }
}
