import Foundation

/// The user's choices, in config.json, which may be edited by hand.
public struct Settings: Equatable, Sendable {
  public enum MainShortcut: String, CaseIterable, Sendable { case command, option, control }
  public enum Screen: String, CaseIterable, Sendable { case screenWithFrontmost, screenWithCursor }

  public var firstLanguage = "en"
  public var secondLanguage = "de"
  public var thirdLanguage: String?
  public var mainShortcut = MainShortcut.option
  public var screen = Screen.screenWithFrontmost
  public var opensAtLogin = true
  public var searchEngine = SearchEngine.google
  public var skinTone = SkinTone.default
  public var customSearchURL = "https://google.com/search?q=%s"
  public var shortcuts = Shortcut.defaults
  public var showsBookmarks = true
  public var hasDismissedGettingStarted = false
  public var quickLinks: [QuickLink] = []
  public var disabled: [String] = []

  public init() {}
}

/// What Sol remembers by itself, in state.json.
public struct Memory: Equatable, Sendable {
  public enum Onboarding: String, CaseIterable, Sendable {
    case start = "v1_start"
    case shortcut = "v1_shortcut"
    case quickActions = "v1_quick_actions"
    case skipped = "v1_skipped"
    case completed = "v1_completed"

    public var isDone: Bool { self == .skipped || self == .completed }
  }

  /// An app as last seen, so the search works before the first scan of a launch finishes.
  public struct App: Equatable, Sendable {
    /// Its address, `file:///Applications/Safari.app/`.
    public var id: String
    public var name: String
    public var localizedName: String?

    public init(id: String, name: String, localizedName: String?) {
      (self.id, self.name, self.localizedName) = (id, name, localizedName)
    }
  }

  public var usage = Usage()
  public var history: [String] = []
  public var onboarding = Onboarding.start
  public var apps: [App] = []
  /// How often each favourite was used.
  public var emojiUses: [String: Double] = [:]

  public init() {}

  public mutating func remember(_ query: String) { history = Self.last(history + [query]) }
  static func last(_ searches: [String]) -> [String] { searches.suffix(500) }
}

/// One of the values in a saved file.
struct SavedValue<Contents>: Sendable {
  let name: String
  /// False if the value has the wrong type. Sets `isIncomplete` if it leaves out an entry for that reason.
  let read: @Sendable (_ json: JSON, _ contents: inout Contents, _ isIncomplete: inout Bool) -> Bool
  let write: @Sendable (Contents) -> JSON

  init<Value>(
    _ name: String, _ path: WritableKeyPath<Contents, Value> & Sendable,
    read: @escaping @Sendable (JSON, inout Bool) -> Value?, write: @escaping @Sendable (Value) -> JSON
  ) {
    self.name = name
    self.read = { json, contents, isIncomplete in
      guard let value = read(json, &isIncomplete) else { return false }
      contents[keyPath: path] = value
      return true
    }
    self.write = { write($0[keyPath: path]) }
  }

  init(_ name: String, _ path: WritableKeyPath<Contents, String> & Sendable) {
    self.init(name, path, read: { json, _ in json.string }, write: JSON.string)
  }

  init(_ name: String, _ path: WritableKeyPath<Contents, Bool> & Sendable) {
    self.init(name, path, read: { json, _ in json.bool }, write: JSON.bool)
  }

  init<Choice: RawRepresentable<String> & SendableMetatype>(_ name: String, _ path: WritableKeyPath<Contents, Choice> & Sendable) {
    self.init(name, path, read: { json, _ in json.string.flatMap(Choice.init) }, write: { .string($0.rawValue) })
  }
}

/// The entries that `read` can use.
private func list<Entry>(_ json: JSON, _ isIncomplete: inout Bool, _ read: (JSON) -> Entry?) -> [Entry]? {
  guard let all = json.array else { return nil }
  let entries = all.compactMap(read)
  if entries.count < all.count { isIncomplete = true }
  return entries
}

private func dictionary<Entry>(_ json: JSON, _ isIncomplete: inout Bool, _ read: (JSON) -> Entry?) -> [String: Entry]? {
  guard let object = json.object else { return nil }
  var entries: [String: Entry] = [:]
  for (key, value) in object.entries { entries[key] = read(value) }
  if entries.count < object.keys.count { isIncomplete = true }
  return entries
}

protocol SavedContents: Sendable {
  init()
  static var values: [SavedValue<Self>] { get }
}

extension Settings: SavedContents {
  static let values: [SavedValue<Settings>] = [
    language("firstTranslationLanguage", \.firstLanguage),
    language("secondTranslationLanguage", \.secondLanguage),
    SavedValue(
      "thirdTranslationLanguage", \.thirdLanguage, read: { json, _ in json.string.map(Optional.some) },
      write: { $0.map(JSON.string) ?? .null }),
    SavedValue("globalShortcut", \.mainShortcut),
    SavedValue("showWindowOn", \.screen),
    SavedValue("launchAtLogin", \.opensAtLogin),
    SavedValue("searchEngine", \.searchEngine),
    SavedValue("emojiSkinTone", \.skinTone),
    SavedValue("customSearchUrl", \.customSearchURL),
    SavedValue(
      "shortcuts", \.shortcuts,
      read: { json, isIncomplete in
        dictionary(json, &isIncomplete, \.string)?
          .filter { !removedCommands.contains($0.key) }.mapValues(Shortcut.normalize)
      }, write: { .object($0, JSON.string) }),
    SavedValue("showInAppBrowserBookMarks", \.showsBookmarks),
    SavedValue("hasDismissedGettingStarted", \.hasDismissedGettingStarted),
    SavedValue(
      "customItems", \.quickLinks,
      read: { json, isIncomplete in list(json, &isIncomplete, QuickLink.init).map(QuickLink.withIDs) },
      write: { .array($0.map { .object($0.json) }) }),
    SavedValue(
      "disabledItemIds", \.disabled, read: { json, isIncomplete in list(json, &isIncomplete, \.string) },
      write: { .array($0.map(JSON.string)) }),
  ]

  /// An empty language is the default one.
  private static func language(
    _ name: String, _ path: WritableKeyPath<Settings, String> & Sendable
  ) -> SavedValue<Settings> {
    let fallback = Settings()[keyPath: path]
    return SavedValue(name, path, read: { json, _ in json.string.map { $0.isEmpty ? fallback : $0 } }, write: JSON.string)
  }
}

extension Memory: SavedContents {
  // Of numbers and times, what isn't one is skipped: nothing of the user's gets lost.
  static let values: [SavedValue<Memory>] = [
    SavedValue(
      "frequencies", \.usage.frequencies,
      read: { json, _ in
        json.object.map { object in
          var usage = Usage()
          for (id, count) in object.entries { usage.frequencies[id] = count.double }
          usage.rescale()
          return usage.frequencies
        }
      }, write: { .object($0, JSON.double) }),
    SavedValue(
      "selectionTimestamps", \.usage.lastOpenings,
      read: { json, _ in
        json.object.map { Dictionary(uniqueKeysWithValues: $0.entries.compactMap { id, time in time.double.map { (id, $0) } }) }
      }, write: { .object($0, JSON.double) }),
    SavedValue(
      "openingTimestamps", \.usage.openings,
      read: { json, isIncomplete in
        dictionary(json, &isIncomplete, \.array)?.mapValues { $0.compactMap(\.double).suffix(10) }.filter { !$0.value.isEmpty }
      }, write: { .object($0) { .array($0.map(JSON.double)) } }),
    SavedValue(
      "history", \.history, read: { json, isIncomplete in list(json, &isIncomplete, \.string).map(Memory.last) },
      write: { .array($0.map(JSON.string)) }),
    SavedValue("onboardingStep", \.onboarding),
    SavedValue("apps", \.apps, read: { json, isIncomplete in list(json, &isIncomplete, App.init) }, write: { .array($0.map(\.json)) }),
    SavedValue(
      "emoji", \.emojiUses,
      read: { json, _ in
        guard let emoji = json.object else { return nil }
        guard let uses = emoji["frequentlyUsedEmojis"], uses != .null else { return [:] }
        return uses.object.map { Memory.emojiUses($0) }
      },
      write: { uses in
        var emoji = JSON.Object()
        let saved = Dictionary(uses.map { (Memory.codePoints($0), $1) }, uniquingKeysWith: +)
        emoji["frequentlyUsedEmojis"] = .object(saved, JSON.double)
        return .object(emoji)
      }),
  ]

  /// Saved by their code points, `cp:1f602`; once as they are.
  private static func codePoints(_ emoji: String) -> String {
    "cp:" + emoji.unicodeScalars.map { String($0.value, radix: 16) }.joined(separator: "-")
  }

  private static func emojiUses(_ saved: JSON.Object) -> [String: Double] {
    saved.entries.reduce(into: [:]) { uses, entry in
      let count = entry.value.double ?? entry.value.string.flatMap(Double.init) ?? 0
      guard count > 0, count.isFinite else { return }
      var emoji = entry.key
      if emoji.hasPrefix("cp:") {
        let scalars = emoji.dropFirst(3).split(separator: "-").map { UInt32($0, radix: 16).flatMap(Unicode.Scalar.init) }
        guard !scalars.isEmpty, !scalars.contains(nil) else { return }
        emoji = String(String.UnicodeScalarView(scalars.compactMap(\.self)))
      }
      if EmojiIndex.isKnown(emoji) { uses[emoji, default: 0] += count }
    }
  }
}

extension Memory.App {
  fileprivate init?(_ json: JSON) {
    guard let app = json.object, ["name", "localizedName", "alias", "text"].allSatisfy({ app[$0].isText }) else { return nil }
    self.init(id: app["id"]?.string ?? "", name: app["name"]?.string ?? "", localizedName: app["localizedName"]?.string)
  }

  /// With what the app in React Native reads too.
  fileprivate var json: JSON {
    var app = JSON.Object()
    app["id"] = .string(id)
    app["type"] = .string("APPLICATION")
    app["url"] = .string(URL(string: id)?.path(percentEncoded: false) ?? id)
    app["name"] = .string(name)
    app["localizedName"] = localizedName.map(JSON.string)
    app["isRunning"] = .bool(false)
    app["alias"] = .string(name.initials)
    return .object(app)
  }
}

extension String {
  /// "vsc" for Visual Studio Code.
  public var initials: String {
    lowercased().components(separatedBy: " ").map { String($0.prefix(1)) }.joined()
  }
}
