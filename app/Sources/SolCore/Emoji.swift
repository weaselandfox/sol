// Finds emoji by Slack-style shortcode and by keyword, for the search bar and the emoji picker
// (docs/fork/specs/05-emoji-shortcodes.md).
//
// Matches come in tiers: the whole shortcode, its start, the start of a word in it, then keywords (other
// aliases, tags, description). Within a tier: most used first, then the closest match.

import Foundation

public struct Emoji: Decodable, Sendable, Equatable {
  public let emoji: String
  public let description: String
  let aliases: [String]
  let tags: [String]
  /// Slack's names, the main one first; none for a symbol that Slack doesn't have.
  public let shortcodes: [String]
  /// The first macOS that draws it, if not all do.
  let macOS: String?
  /// With light skin, if it can have a skin tone.
  let light: String?
  /// The first macOS that draws it with a skin tone, if later.
  let lightMacOS: String?

  private static func isSupported(from first: String?, on version: String) -> Bool {
    first.map { version.compare($0, options: .numeric) != .orderedAscending } ?? true
  }

  func isSupported(on version: String) -> Bool { Self.isSupported(from: macOS, on: version) }

  /// As the user wants to see it. Every other tone is the light one with another modifier in its place.
  public func with(_ tone: SkinTone, macOS version: String) -> String {
    guard let light, let modifier = tone.modifier, Self.isSupported(from: lightMacOS, on: version) else { return emoji }
    return String(String.UnicodeScalarView(light.unicodeScalars.map { $0 == "\u{1F3FB}" ? modifier : $0 }))
  }
}

public enum SkinTone: String, CaseIterable, Sendable {
  case `default`, light
  case mediumLight = "medium-light"
  case medium
  case mediumDark = "medium-dark"
  case dark

  var modifier: Unicode.Scalar? {
    switch self {
    case .default: nil
    case .light: "\u{1F3FB}"
    case .mediumLight: "\u{1F3FC}"
    case .medium: "\u{1F3FD}"
    case .mediumDark: "\u{1F3FE}"
    case .dark: "\u{1F3FF}"
    }
  }

  public var label: String {
    self == .default ? "Default (yellow)" : rawValue.prefix(1).uppercased() + rawValue.dropFirst()
  }
  public var example: String { "🫶" + (modifier.map(String.init) ?? "") }
}

public struct EmojiIndex: Sendable {
  public struct Found: Sendable {
    public let emoji: Emoji
    /// The shortcode that matches best, else the main one; nil for a symbol without any.
    public let shortcode: String?

    public init(emoji: Emoji, shortcode: String?) {
      (self.emoji, self.shortcode) = (emoji, shortcode)
    }
  }

  private struct Name { let (name, text, tails): (String, String, [String]) }
  private struct Entry {
    let emoji: Emoji
    let names: [Name]
    let keywords: [String]
    let words: [String]
    /// All names and keywords, to skip an emoji fast.
    let text: String
  }
  private enum Tier: Int { case exact, prefix, wordStart, keyword }

  public let all: [Emoji]
  private let entries: [Entry]

  private static let known: [Emoji] = {
    let data = Bundle.core.url(forResource: "emoji", withExtension: "json").flatMap { try? Data(contentsOf: $0) }
    guard let data, let emoji = try? JSONDecoder().decode([Emoji].self, from: data) else {
      fatalError("Sol was built without its emoji")
    }
    return emoji
  }()
  private static let knownCharacters = Set(known.map(\.emoji))

  /// Whether Sol has this emoji, also if this macOS can't draw it.
  static func isKnown(_ emoji: String) -> Bool { knownCharacters.contains(emoji) }

  /// The emoji that this macOS can draw.
  public init(macOS version: String) { self.init(Self.known.filter { $0.isSupported(on: version) }) }

  init(_ emoji: [Emoji]) { (all, entries) = (emoji, emoji.map(Self.prepare)) }

  private static let query = Pattern("^:([a-z0-9_+-]{2,}):?$")
  // Not at the start: `-1` is a name
  private static let separators = Pattern(#"(?<=.)[\s_-]+"#)
  private static let marks = Pattern("[\\u0300-\\u036f'’]")
  private static let noWord = Pattern(#"[^\p{L}\p{N}+]+"#)
  private static let colons = Pattern("^:|:$")
  private static let wordStart = Pattern("^[^_-]")
  private static let letter = Pattern(#"[\p{L}\p{N}]"#)

  /// Whether the whole query is a shortcode (`:thu`, `:tada:`).
  public static func isShortcode(_ text: String) -> Bool { query.matches(text) }

  /// Shortcodes are compared with `_` for every separator: `star-struck`, `star_struck`.
  private static func name(_ value: String) -> String {
    separators.replace(in: value.lowercased()) { _ in "_" }
  }

  /// Lower-case words with one space in between, without accents and punctuation.
  private static func keyword(_ value: String) -> String {
    let plain = marks.remove(from: value.lowercased().decomposedStringWithCanonicalMapping)
    return noWord.replace(in: plain) { _ in " " }.trimmingCharacters(in: .whitespaces)
  }

  /// Where words start in a name, also in a compound: `thumbsup` is "thumbs up".
  private static func tails(_ text: String, _ words: [String]) -> [String] {
    var tails: [String] = []
    var rest = text[...]
    for (index, part) in text.components(separatedBy: "_").enumerated() {
      if index > 0 { tails.append(String(rest)) }
      for word in words where word.count > 1 && word.count < part.count && part.hasSuffix(word) {
        tails.append(String(rest.dropFirst(part.count - word.count)))
      }
      rest = rest.dropFirst(part.count + 1)
    }
    return tails
  }

  private static func prepare(_ emoji: Emoji) -> Entry {
    let description = keyword(emoji.description).components(separatedBy: " ")
    let names = (emoji.shortcodes.isEmpty ? emoji.aliases : emoji.shortcodes).map { value in
      let text = name(value)
      return Name(name: value, text: text, tails: tails(text, description))
    }
    let keywords = ([emoji.description] + emoji.aliases + emoji.tags).map(keyword)
    return Entry(
      emoji: emoji, names: names, keywords: keywords,
      words: (names.map { keyword($0.name) } + keywords).flatMap { $0.components(separatedBy: " ") },
      text: (names.map(\.text) + keywords).joined(separator: "\n"))
  }

  /// The emoji the query finds, best first. A colon before or after it is ignored. `uses`: how often each
  /// was used.
  public func search(_ text: String, uses: [String: Double] = [:]) -> [Found] {
    let typed = Self.colons.remove(from: text.trimmingCharacters(in: .whitespaces))
      .trimmingCharacters(in: .whitespaces)
    let query = Self.name(typed)
    guard !query.isEmpty else { return [] }
    // Not for `-1`, which isn't the keyword "1", nor without a letter or digit
    let isKeyword = Self.wordStart.matches(query) && Self.letter.matches(query)
    let words = isKeyword ? Self.keyword(typed).components(separatedBy: " ") : []

    return entries.enumerated()
      .compactMap { index, entry -> (found: Found, rank: (Int, Double, Int, Int))? in
        guard words.allSatisfy(entry.text.contains) else { return nil }
        var (tier, distance) = (Tier.keyword, Int.max)
        var best = entry.names.first
        for name in entry.names {
          let match = Self.match(name, query)
          let length = name.text.utf16.count
          // The less is left to type, the closer
          if match.rawValue < tier.rawValue || (match == tier && match != .keyword && length < distance) {
            (tier, distance, best) = (match, length, name)
          }
        }
        if tier == .keyword {
          guard isKeyword, let match = Self.matchKeywords(entry, words) else { return nil }
          distance = match
        }
        let shortcode = entry.emoji.shortcodes.isEmpty ? nil : best?.name
        return (
          Found(emoji: entry.emoji, shortcode: shortcode),
          (tier.rawValue, -(uses[entry.emoji.emoji] ?? 0), distance, index)
        )
      }
      .sorted { $0.rank < $1.rank }
      .map(\.found)
  }

  private static func match(_ name: Name, _ query: String) -> Tier {
    if name.text == query { return .exact }
    if name.text.hasPrefix(query) { return .prefix }
    return name.tails.contains { $0.hasPrefix(query) } ? .wordStart : .keyword
  }

  /// How well the keywords match, lower is better; nil when they don't.
  private static func matchKeywords(_ entry: Entry, _ starts: [String]) -> Int? {
    let query = starts.joined(separator: " ")
    if entry.keywords.contains(query) { return 0 }
    if entry.keywords.contains(where: { $0.hasPrefix(query) }) { return 1 }
    if entry.keywords.contains(where: { $0.contains(" \(query)") }) { return 2 }
    let isSpread = starts.count > 1 && starts.allSatisfy { start in entry.words.contains { $0.hasPrefix(start) } }
    return isSpread ? 3 : nil
  }
}

extension Bundle {
  /// In the app, the package's files are where macOS wants them; elsewhere, where Swift put them.
  fileprivate static let core =
    main.resourceURL.flatMap { Bundle(url: $0.appending(path: "Sol_SolCore.bundle")) } ?? module
}
