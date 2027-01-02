import SolCore
import SwiftUI

typealias Settings = SolCore.Settings  // not SwiftUI's

/// What Sol shows and remembers, and what the user does to it. Everything happens on the main actor, in
/// the order it arrives: typed text, keys, and the panel showing and hiding.
///
/// Here: the state, searching, and the panel. The rest is in extensions: AppModel+Keys, +Actions, +Settings.
@Observable final class AppModel {
  enum Screen: Equatable { case search, emoji, translation, quickLink, onboarding, settings(SettingsPage) }
  enum SettingsPage: String, CaseIterable { case general, translation, items, scripts, access, about }

  struct Question {
    let title: String
    let proceed: () -> Void
  }

  /// A place in the emoji picker, or an emoji in the search.
  struct EmojiChoice {
    /// Nil for an empty place, in the row of favourites.
    let emoji: Emoji?
    /// In the user's skin tone.
    let text: String
    /// The one the query found.
    let shortcode: String?
  }

  enum Translations { case loading, failed, done([String]) }

  /// The emoji picker's columns, and how many favourites there are.
  static let columns = 7

  var screen = Screen.search
  /// A field takes the keyboard each time Sol shows.
  private(set) var isShown = false
  /// The row, tile or card that Enter uses.
  var selected = 0
  private(set) var query = ""
  private(set) var answer: Answer?
  /// What the search lists for the query.
  private(set) var results: [Item] = []
  private(set) var emoji: [EmojiChoice] = []
  private(set) var hasFavouriteEmoji = false
  var translations: Translations?
  var question: Question?
  /// The quick link that is being made or changed. It stays while Sol is hidden, so an address can be copied
  /// elsewhere.
  var form: QuickLinkForm?
  var isCommandHeld = false
  var access = Access()
  /// What macOS last said; nil: not asked yet.
  var loginItem: LoginItem.Status?
  @ObservationIgnored var changingLoginItem: Task<Void, Never>?
  let recorder = ShortcutRecorder()
  /// The items with this shortcut, in Settings → Items.
  var shortcutFilter: String?
  private(set) var scripts = Scripts()

  var settings = Settings() { didSet { if !isLoading { settingsChanged(from: oldValue) } } }
  var memory = Memory() { didSet { if !isLoading { files.save(memory) } } }

  @ObservationIgnored var isLoading = false
  @ObservationIgnored let files = SavedFiles(folder: E2E.configRoot, now: { Clock.now }) {
    System.toast($0, .error, for: .seconds(10))
  }
  @ObservationIgnored private(set) var items: [Item] = []
  @ObservationIgnored private var index = SearchIndex<Item>([], id: \.id) { ($0.name, $0.localizedName, $0.alias) }
  @ObservationIgnored private var apps: [Item] = []
  @ObservationIgnored private var foundApps: [Application]?
  @ObservationIgnored private var bookmarks: [ListedBookmark] = []
  @ObservationIgnored private let bookmarkReader = BookmarkReader()
  @ObservationIgnored private let commands = Command.allCases.map(\.item) + SystemSettings.items()
  @ObservationIgnored var translating: Task<Void, Never>?
  /// The look at which apps and bookmarks there are now, at each show.
  @ObservationIgnored private(set) var loading: Task<Void, Never>?
  @ObservationIgnored private var watchingScripts: Task<Void, Never>?
  @ObservationIgnored var historyPosition = 0
  /// What Up last put in the search.
  @ObservationIgnored var recalled: String?
  /// Escape closed a question and hasn't been pressed anew since.
  @ObservationIgnored var escapeClosedQuestion = false

  private static let emojiIndex = EmojiIndex(macOS: E2E.osVersion)
  private static let emojiByText = Dictionary(emojiIndex.all.map { ($0.emoji, $0) }) { first, _ in first }

  /// Loads everything, as at launch.
  func start() {
    try? FileManager.default.createDirectory(at: Scripts.folder, withIntermediateDirectories: true)
    _ = scripts.update()
    loadFiles()
    // As last seen, until the first scan is done
    apps = memory.apps.map { app in
      Item(
        id: app.id, name: app.name, localizedName: app.localizedName, alias: app.name.initials, kind: .app,
        icon: URL(string: app.id).map { .file($0.path) }, action: .open(URL(string: app.id)?.path ?? app.id))
    }
    updateIndex()
  }

  /// Lets go of what would go on without it.
  func stop() {
    watchingScripts?.cancel()
    translating?.cancel()
    recorder.close()
  }

  // MARK: What shows

  var isEmojiMode: Bool { screen == .search && EmojiIndex.isShortcode(query) }

  var current: Item? { results.indices.contains(selected) ? results[selected] : nil }

  /// The selected row, if it is a quick link.
  var selectedLink: QuickLink? {
    guard screen == .search, current?.kind == .quickLink else { return nil }
    return settings.quickLinks.first { $0.id == current?.id }
  }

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

  var isMissingAccess: Bool { !access.isAccessibilityTrusted }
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

  func updateIndex() {
    items =
      apps + commands + settings.quickLinks.map(Item.init) + scripts.items
      + (settings.showsBookmarks ? bookmarks.map(Item.init) : [])
    index = SearchIndex(items, id: \.id) { ($0.name, $0.localizedName, $0.alias) }
    let chosen = selected > 0 ? current?.id : nil
    updateResults()
    if let chosen { selected = results.firstIndex { $0.id == chosen } ?? 0 }  // it may have moved
  }

  func updateResults() {
    results = []
    switch screen {
    case .emoji: emoji = pickerEmoji()
    case .search where isEmojiMode:
      emoji = foundEmoji().filter { $0.shortcode != nil }
      results = emoji.map {
        Item(
          id: "emoji:\($0.emoji?.emoji ?? "")", name: ":\($0.shortcode ?? ""):", kind: .emoji, icon: .emoji($0.text),
          subName: $0.emoji?.description)
      }
    case .search where !query.isEmpty:
      let address = WebAddress.url(query).map {
        Item(id: "open_url", name: "Open URL", kind: .web, icon: .emoji("🌎"), action: .url($0))
      }
      let answerRow = answer.map { _ in Item(id: "temporary", name: "", kind: .answer) }
      let disabled = Set(settings.disabled)
      let found = index.search(query, usage: memory.usage, now: Clock.milliseconds)
      results = [address, answerRow].compactMap(\.self) + found.filter { !disabled.contains($0.id) }
    default: break
    }
  }

  /// For Settings: disabled ones too.
  func listedItems(_ query: String) -> [Item] {
    let found = index.search(query, usage: memory.usage, now: Clock.milliseconds)
    guard let shortcutFilter else { return found }
    let keys = shortcutFilter.split(separator: "+")
    return found.filter { item in
      let shortcut = settings.shortcuts[item.id]?.split(separator: "+") ?? []
      return keys.allSatisfy(shortcut.contains)
    }
  }

  // MARK: Emoji

  private func choice(_ emoji: Emoji, shortcode: String? = nil) -> EmojiChoice {
    EmojiChoice(emoji: emoji, text: emoji.with(settings.skinTone, macOS: E2E.osVersion), shortcode: shortcode)
  }

  private func foundEmoji() -> [EmojiChoice] {
    Self.emojiIndex.search(query, uses: memory.emojiUses).map { choice($0.emoji, shortcode: $0.shortcode) }
  }

  /// The ones used most that this macOS has, the most used first.
  private var favourites: [Emoji] {
    let uses = memory.emojiUses.filter { Self.emojiByText[$0.key] != nil }
      .sorted { $0.value == $1.value ? $0.key < $1.key : $0.value > $1.value }
    return uses.prefix(Self.columns).compactMap { Self.emojiByText[$0.key] }
  }

  private func pickerEmoji() -> [EmojiChoice] {
    let favourites = query.isEmpty ? favourites.map { choice($0) } : []
    hasFavouriteEmoji = !favourites.isEmpty
    if !query.isEmpty { return foundEmoji() }
    let gap = favourites.isEmpty ? 0 : Self.columns - favourites.count
    let empty = [EmojiChoice](repeating: EmojiChoice(emoji: nil, text: "", shortcode: nil), count: gap)
    return favourites + empty + Self.emojiIndex.all.map { choice($0) }
  }

  /// A new one takes the place of the favourite that is used least.
  func countUse(of emoji: Emoji) {
    let favourites = favourites
    if memory.emojiUses[emoji.emoji] == nil, favourites.count == Self.columns, let last = favourites.last {
      memory.emojiUses[last.emoji] = nil
    }
    memory.emojiUses[emoji.emoji, default: 0] += 1
  }

  // MARK: What is on the Mac

  private func loadApps() async {
    let found = await ApplicationSearcher.shared.allApplications().filter { $0.name != "sol" }
    guard found != foundApps else { return }
    foundApps = found
    apps = found.map(Item.init)
    let saved = found.map {
      Memory.App(id: $0.url.absoluteString, name: $0.name, localizedName: $0.localizedName)
    }
    if saved != memory.apps { memory.apps = saved }
    updateIndex()
  }

  private func loadBookmarks() async {
    take(await bookmarkReader.read())
    await moveOldIDs()
    if await bookmarkReader.readIcons(now: Clock.now) { take(await bookmarkReader.read()) }
  }

  private func take(_ found: [ListedBookmark]) {
    guard found != bookmarks else { return }
    bookmarks = found
    updateIndex()
  }

  /// Gives what is saved under a bookmark's id of before to the one it has now.
  func moveOldIDs() async {
    for ids in await bookmarkReader.newIDs.values {
      var (settings, memory) = (settings, memory)
      settings.moveIDs(ids)
      memory.moveIDs(ids)
      if memory != self.memory { self.memory = memory }
      if settings != self.settings { self.settings = settings }
    }
  }

  func updateScripts() {
    if scripts.update() { updateIndex() }
  }

  // MARK: The panel

  func didShow() {
    isShown = true
    loadFilesIfChanged()
    access = Access(location: access.location)
    updateScripts()
    watchingScripts?.cancel()
    watchingScripts = Task { [weak self] in
      while !Task.isCancelled {
        try? await Task.sleep(for: .milliseconds(500))
        self?.updateScripts()
      }
    }
    loading = Task { [weak self] in
      async let apps: Void? = self?.loadApps()
      async let bookmarks: Void? = self?.loadBookmarks()
      _ = await (apps, bookmarks)
    }
  }

  /// A result stays for the next time; everything else starts anew.
  func didHide() {
    isShown = false
    watchingScripts?.cancel()
    isCommandHeld = false
    question = nil  // Enter must not answer a question nobody sees
    recorder.close()  // nor a shortcut be recorded
    translating?.cancel()
    translations = nil
    go(to: form == nil ? .search : .quickLink)
    historyPosition = 0
    recalled = nil
  }

  /// A result in the search stays there.
  func go(to screen: Screen) {
    self.screen = screen
    selected = 0
    if screen != .search || answer == nil { setQuery("") }
  }
}
