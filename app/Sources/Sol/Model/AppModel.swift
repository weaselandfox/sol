import SolCore
import SwiftUI

/// What Sol shows and remembers, and what the user does to it. Everything happens on the main actor, in
/// the order it arrives: typed text, keys, and the panel showing and hiding.
@Observable final class AppModel {
  enum Screen { case search, emoji }

  struct Question {
    let title: String
    let proceed: () -> Void
  }

  /// The emoji picker's columns.
  static let columns = 7

  private(set) var query = ""
  private(set) var selected = 0
  private(set) var screen = Screen.search
  private(set) var answer: Answer?
  /// What the search lists for the query.
  private(set) var results: [Item] = []
  /// What the emoji picker lists. The trial has no row of favourites and no skin tones yet.
  private(set) var emoji: [EmojiIndex.Found] = []
  private(set) var question: Question?
  private(set) var isCommandHeld = false
  private(set) var isMissingAccess = false
  private(set) var settings = Settings.load()

  @ObservationIgnored private var memory = Memory.load() { didSet { memory.save() } }
  @ObservationIgnored private var apps: [Item] = []
  @ObservationIgnored private let commands = Command.allCases.map(\.item) + SystemSettings.items()
  @ObservationIgnored private let scripts = Scripts.items()
  @ObservationIgnored private var index = SearchIndex<Item>([], id: \.id) { ($0.name, $0.localizedName, $0.alias) }
  @ObservationIgnored private var historyPosition = 0
  /// What Up last put in the search.
  @ObservationIgnored private var recalled: String?
  /// Escape closed a question and hasn't been pressed anew since.
  @ObservationIgnored private var escapeClosedQuestion = false

  private static let emojiIndex = EmojiIndex(macOS: E2E.osVersion)

  init() {
    registerShortcuts()
    updateIndex()
  }

  // MARK: What shows

  var isEmojiMode: Bool { screen == .search && EmojiIndex.isShortcode(query) }

  var current: Item? { results.indices.contains(selected) ? results[selected] : nil }

  /// The row shown when a query has no results.
  var webSearch: Item {
    Item(
      id: "web_search", name: settings.searchEngine.label(for: query, customURL: settings.customSearchURL),
      kind: .web, icon: settings.searchEngine == .google ? .image("_google") : .emoji("🔍"))
  }

  /// The height of the panel for what it shows.
  var height: Double {
    if screen != .search || question != nil { return Metrics.full }
    if query.isEmpty { return Metrics.field + (hasBar ? Metrics.bar : 0) }
    // No results still take one row: the one that says so. An answer is as high as two.
    let rows = max(results.count, 1) + (answer == nil ? 0 : 1)
    return Metrics.field + Double(min(rows, Metrics.rows)) * Metrics.row + Metrics.belowRows + Metrics.footer
  }

  var hasBar: Bool { query.isEmpty && (isMissingAccess || !settings.hasDismissedGettingStarted) }

  // MARK: Searching

  func setQuery(_ text: String) {
    query = text.singleLine
    selected = 0
    // Once edited, a recalled query is the user's own text
    if query != recalled { recalled = nil }
    answer = nil
    if screen == .search, !query.isEmpty, !isEmojiMode {
      answer = query == "ip" ? SystemInfo.ipAddress.map(Answer.text) : Answer(query: query, now: Clock.now)
    }
    updateResults()
  }

  private func updateIndex() {
    let all = apps + commands + settings.quickLinks + scripts
    index = SearchIndex(all.filter { !settings.disabled.contains($0.id) }, id: \.id) {
      ($0.name, $0.localizedName, $0.alias)
    }
    updateResults()
  }

  private func updateResults() {
    switch screen {
    case .emoji:
      emoji =
        query.isEmpty
        ? Self.emojiIndex.all.map { .init(emoji: $0, shortcode: nil) }
        : Self.emojiIndex.search(query, uses: memory.emojiUses)
      results = []
    case .search where query.isEmpty:
      results = []
    case .search where isEmojiMode:
      emoji = Self.emojiIndex.search(query, uses: memory.emojiUses).filter { $0.shortcode != nil }
      results = emoji.map {
        Item(
          id: "emoji:\($0.emoji.emoji)", name: ":\($0.shortcode ?? ""):", kind: .emoji,
          icon: .emoji($0.emoji.emoji), subName: $0.emoji.description)
      }
    case .search:
      let address = WebAddress.url(query).map {
        Item(id: "open_url", name: "Open URL", kind: .web, icon: .emoji("🌎"), action: .url($0))
      }
      let answerRow = answer.map { _ in Item(id: "temporary", name: "", kind: .answer) }
      results = [address, answerRow].compactMap(\.self) + index.search(query, usage: memory.usage, now: Clock.milliseconds)
    }
  }

  func loadApps() async {
    let found = await ApplicationSearcher.shared.allApplications()
    apps = found.filter { $0.name != "sol" }.map { app in
      Item(
        id: app.url.absoluteString, name: app.name, localizedName: app.localizedName,
        alias: app.name.lowercased().components(separatedBy: " ").map { String($0.prefix(1)) }.joined(),
        kind: .app, icon: .file(app.url.path), isRunning: app.isRunning,
        action: .open(app.url.path(percentEncoded: false)))
    }
    updateIndex()
  }

  // MARK: The panel

  func didShow() {
    isMissingAccess = !SystemInfo.isAccessibilityTrusted
    Task { await loadApps() }
  }

  /// A result stays for the next time; everything else starts anew.
  func didHide() {
    isCommandHeld = false
    question = nil  // Enter must not answer a question nobody sees
    screen = .search
    if answer == nil { setQuery("") }
    selected = 0
    historyPosition = 0
    recalled = nil
  }

  // MARK: Keys

  func modifiersChanged(_ flags: NSEvent.ModifierFlags) {
    isCommandHeld = flags.contains(.command)
  }

  /// Returns whether Sol handled the key; if not, it goes to the text field.
  func keyDown(_ event: NSEvent) -> Bool {
    let (code, flags) = (Int(event.keyCode), event.modifierFlags)
    if question != nil { return answerQuestion(code, isRepeat: event.isARepeat) }

    switch code {
    case KeyCode.enter:
      if !event.isARepeat { enter(flags) }
    case KeyCode.escape:
      // Holding the Escape that closed a question must not close what is behind it too.
      if event.isARepeat, escapeClosedQuestion { break }
      escapeClosedQuestion = false
      PanelManager.shared.hide()
    case KeyCode.up: up()
    case KeyCode.down: down()
    case KeyCode.j where flags.contains(.control), KeyCode.n where flags.contains(.control): down()
    case KeyCode.k where flags.contains(.control), KeyCode.p where flags.contains(.control): up()
    case KeyCode.left where screen == .emoji && !emoji.isEmpty:
      selected = selected == 0 ? min(emoji.count, Self.columns) - 1 : selected - 1
    case KeyCode.right where screen == .emoji && !emoji.isEmpty:
      selected = (selected + 1) % emoji.count
    case KeyCode.tab: break
    default:
      return flags.contains(.command) && "123456789".contains(event.charactersIgnoringModifiers ?? "-")
    }
    return true
  }

  private func answerQuestion(_ code: Int, isRepeat: Bool) -> Bool {
    switch code {
    case KeyCode.enter where !isRepeat: proceed()
    case KeyCode.escape:
      question = nil
      escapeClosedQuestion = true
    default: break
    }
    return true  // what is behind the question stays as it is
  }

  private func down() {
    switch screen {
    case .search: selected = min(selected + 1, max(results.count - 1, 0))
    case .emoji: selected = selected + Self.columns < emoji.count ? selected + Self.columns : selected % Self.columns
    }
  }

  private func up() {
    if screen == .emoji {
      selected = max(selected - Self.columns, 0)
      return
    }
    // Never over typed text; again Up goes on to older queries
    let history = memory.history
    guard selected == 0, !history.isEmpty, query.isEmpty || query == recalled else {
      selected = max(selected - 1, 0)
      return
    }
    if query != recalled { historyPosition = 0 }  // from an emptied field, the last query again
    setQuery(history[history.count - 1 - historyPosition])
    recalled = query
    historyPosition = min(historyPosition + 1, history.count - 1)
  }

  private func enter(_ flags: NSEvent.ModifierFlags) {
    historyPosition = 0
    if screen == .emoji || isEmojiMode {
      guard emoji.indices.contains(selected) else { return }
      if screen == .search { remember(query) }
      return use(emoji[selected], flags)
    }
    guard !query.isEmpty else { return }
    remember(query)
    if flags.contains(.command) || results.isEmpty { return searchWeb() }
    guard let current else { return }
    if current.kind == .answer, let answer {
      copy(answer.copied, toast: "Copied to clipboard")
    } else {
      memory.usage.open(id: current.id, name: current.name, at: Clock.milliseconds)
      if !current.keepsOpen { PanelManager.shared.hide() }
      run(current)
    }
  }

  /// A click on a row runs it.
  func click(_ row: Int) {
    guard question == nil else { return }
    selected = row
    enter([])
  }

  // MARK: Doing it

  private func remember(_ query: String) {
    memory.history = (memory.history + [query]).suffix(500)
  }

  private func searchWeb() {
    if let url = settings.searchEngine.url(for: query, customURL: settings.customSearchURL) {
      System.open(url: url)
    } else {
      System.toast(
        "Invalid search URL. Please ensure the URL is a valid search engine URL and includes a query parameter. Example: https://google.com/search?q=%s",
        .error)
    }
    PanelManager.shared.hide()
  }

  private func copy(_ text: String, toast: String) {
    NSPasteboard.general.clearContents()
    NSPasteboard.general.setString(text, forType: .string)
    System.toast(toast, .success)
    PanelManager.shared.hide()
  }

  /// Enter pastes the emoji, ⌘Enter copies it, ⌥Enter copies its shortcode.
  private func use(_ found: EmojiIndex.Found, _ flags: NSEvent.ModifierFlags) {
    if flags.contains(.command) { return copy(found.emoji.emoji, toast: "Copied") }
    if flags.contains(.option) {
      guard let shortcode = found.shortcode ?? found.emoji.shortcodes.first else {
        return System.toast("\(found.emoji.emoji) has no shortcode", .error)
      }
      return copy(":\(shortcode):", toast: "Copied")
    }
    memory.emojiUses[found.emoji.emoji, default: 0] += 1
    PanelManager.shared.hide()
    System.type(found.emoji.emoji)
  }

  private func run(_ item: Item) {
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
    case .emojiPicker:
      screen = screen == .emoji ? .search : .emoji
      setQuery("")
    case .sleep:
      System.run(appleScript: #"tell application "Finder" to sleep"#, failure: "Could not sleep")
    case .lock:
      System.run(
        appleScript: #"tell application "System Events" to keystroke "q" using {control down, command down}"#,
        failure: "Could not lock")
    case .restart:
      ask("Restart Computer", #"tell application "Finder" to restart"#, done: "Restarting", failure: "Could not restart")
    case .shutDown:
      ask("Shut Down", #"tell application "Finder" to shut down"#, done: "Shutting down", failure: "Could not power off")
    case .emptyTrash:
      ask("Clear Trash", #"tell application "Finder" to empty trash"#, done: "Trash emptied", failure: "Could not empty trash")
    default:
      System.toast("\(command.item.name) isn't in the trial yet", .error)
    }
  }

  // MARK: Asking first

  private func ask(_ title: String, _ script: String, done: String, failure: String) {
    question = Question(title: title) { System.run(appleScript: script, success: done, failure: failure) }
  }

  func proceed() {
    let question = question
    self.question = nil
    question?.proceed()
  }

  func cancel() { question = nil }

  // MARK: Global shortcuts

  private func registerShortcuts() {
    let enabled = settings.shortcuts.filter { !settings.disabled.contains($0.key) }
    // The trial doesn't register them with macOS yet.
    _ = E2E.intercept("updateHotkeys", ["hotkeys": enabled])
  }

  func pressShortcut(of id: String) {
    let all = apps + commands + settings.quickLinks + scripts
    guard let item = all.first(where: { $0.id == id }), !settings.disabled.contains(id) else { return }
    memory.usage.open(id: id, name: item.name, at: Clock.milliseconds)
    run(item)
    // Also for an item that asks to be confirmed first.
    if screen == .emoji || question != nil { PanelManager.shared.show() }
  }
}

/// Key codes of the keys that Sol handles itself.
nonisolated enum KeyCode {
  static let (enter, tab, escape) = (36, 48, 53)
  static let (left, right, down, up) = (123, 124, 125, 126)
  static let (j, k, n, p) = (38, 40, 45, 35)
}
