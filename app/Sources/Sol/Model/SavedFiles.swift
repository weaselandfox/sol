import Foundation
import SolCore
import SwiftUI

/// The user's choices, in config.json. The trial only reads them.
struct Settings {
  var searchEngine = SearchEngine.google
  var customSearchURL = "https://google.com/search?q=%s"
  var shortcuts = ["lock": "command+option+q", "emoji_picker": "command+control+space"]
  var quickLinks: [Item] = []
  var disabled: Set<String> = []
  var hasDismissedGettingStarted = false

  static func load() -> Settings {
    let file = SavedFile.config.read()
    var settings = Settings()
    if let engine = (file["searchEngine"] as? String).flatMap(SearchEngine.init) { settings.searchEngine = engine }
    if let url = file["customSearchUrl"] as? String { settings.customSearchURL = url }
    if let shortcuts = file["shortcuts"] as? [String: String] { settings.shortcuts = shortcuts }
    if let links = file["customItems"] as? [[String: Any]] { settings.quickLinks = links.compactMap(quickLink) }
    settings.disabled = Set(file["disabledItemIds"] as? [String] ?? [])
    settings.hasDismissedGettingStarted = file["hasDismissedGettingStarted"] as? Bool ?? false
    return settings
  }

  private static func quickLink(_ link: [String: Any]) -> Item? {
    guard let name = link["name"] as? String, let text = link["text"] as? String else { return nil }
    return Item(
      id: link["id"] as? String ?? name, name: name, kind: .quickLink,
      icon: (link["icon"] as? String).map { .tinted($0, Color(hex: link["color"] as? String)) },
      action: link["isApplescript"] as? Bool == true ? .appleScript(text) : .quickLink(text))
  }
}

/// What Sol remembers by itself, in state.json.
struct Memory {
  var usage = Usage()
  var history: [String] = []
  var emojiUses: [String: Double] = [:]

  static func load() -> Memory {
    let file = SavedFile.state.read()
    var memory = Memory()
    memory.usage.frequencies = file["frequencies"] as? [String: Double] ?? [:]
    memory.usage.lastOpenings = file["selectionTimestamps"] as? [String: Double] ?? [:]
    memory.usage.openings = file["openingTimestamps"] as? [String: [Double]] ?? [:]
    memory.usage.rescale()
    memory.history = (file["history"] as? [String] ?? []).suffix(500)
    let emoji = (file["emoji"] as? String).flatMap { try? JSONDecoder().decode(EmojiUses.self, from: Data($0.utf8)) }
    memory.emojiUses = Dictionary(
      (emoji?.frequentlyUsedEmojis ?? [:]).map { (decode($0), $1) }, uniquingKeysWith: +)
    return memory
  }

  /// Saved as text within the file.
  private struct EmojiUses: Codable { let frequentlyUsedEmojis: [String: Double] }

  func save() {
    let uses = Dictionary(uniqueKeysWithValues: emojiUses.map { (Self.encode($0), $1) })
    let emoji = (try? JSONEncoder().encode(EmojiUses(frequentlyUsedEmojis: uses))) ?? Data()
    SavedFile.state.update([
      "frequencies": usage.frequencies, "selectionTimestamps": usage.lastOpenings,
      "openingTimestamps": usage.openings, "history": history,
      "emoji": String(decoding: emoji, as: UTF8.self),
    ])
  }

  /// `cp:1f602`: by its code points.
  private static func encode(_ emoji: String) -> String {
    "cp:" + emoji.unicodeScalars.map { String($0.value, radix: 16) }.joined(separator: "-")
  }

  private static func decode(_ saved: String) -> String {
    guard saved.hasPrefix("cp:") else { return saved }
    let scalars = saved.dropFirst(3).split(separator: "-").compactMap { UInt32($0, radix: 16).flatMap(Unicode.Scalar.init) }
    return String(String.UnicodeScalarView(scalars))
  }
}

/// For the trial only reading and plain writing. What the old app does for edits by hand, files it can't
/// read and copies (persisted-config.ts) comes with the rewrite of the saved-files tests.
enum SavedFile: String {
  case config = "config.json"
  case state = "state.json"

  private var url: URL { E2E.configRoot.appending(path: rawValue) }

  func read() -> [String: Any] {
    (try? Data(contentsOf: url)).flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] } ?? [:]
  }

  /// Leaves the rest of the file as it is.
  func update(_ values: [String: Any]) {
    let contents = read().merging(values) { $1 }
    do {
      try JSONSerialization.data(withJSONObject: contents, options: [.prettyPrinted, .sortedKeys]).write(to: url, options: .atomic)
    } catch {
      NSLog("%@", "Could not write \(rawValue): \(error)")
    }
  }
}

extension Color {
  init(hex: String?) {
    let value = hex.flatMap { Int($0.trimmingPrefix("#"), radix: 16) } ?? 0x888888
    self.init(red: Double(value >> 16 & 255) / 255, green: Double(value >> 8 & 255) / 255, blue: Double(value & 255) / 255)
  }
}
