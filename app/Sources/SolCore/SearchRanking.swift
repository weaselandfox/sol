// How the main list finds and orders its items (docs/fork/specs/04-frecency-fuzzy-ranking.md).
//
// Strong matches (exact, prefix, word start, initials) come before loose ones (letters in order).
// Within each group: frecency, then the kind of match, then the alphabet.

import Foundation

/// What is remembered about openings, by item id.
public struct Usage: Equatable, Sendable {
  /// Openings in total, scaled down at times. Very old data has item names as keys.
  public var frequencies: [String: Double] = [:]
  /// The last opening, in milliseconds since 1970.
  public var lastOpenings: [String: Double] = [:]
  /// The last 10 openings, oldest first. Absent for an item not opened since spec 4.
  public var openings: [String: [Double]] = [:]

  private static let kept = 10
  private static let maxCount = 100.0

  public init() {}

  public mutating func open(id: String, name: String, at time: Double) {
    let (count, before) = openings(of: id, name: name)
    frequencies[id] = count + 1
    lastOpenings[id] = time
    openings[id] = (before + [time]).suffix(Self.kept)
  }

  /// Counts scaled down to at most 100. Not rounded: this runs at every launch, and rounding down each
  /// time would keep a small count from ever growing.
  public mutating func rescale() {
    guard let most = frequencies.values.max(), most > Self.maxCount else { return }
    frequencies = frequencies.mapValues { $0 / most * Self.maxCount }
  }

  /// Openings from before their times were kept (spec 4) all count as made at the last one.
  private func openings(of id: String, name: String) -> (count: Double, times: [Double]) {
    let times = openings[id] ?? []
    let last = lastOpenings[id]
    // Never fewer than the openings known by their time: scaling makes counts smaller.
    let known = times.isEmpty ? (last == nil ? 0 : 1) : Double(times.count)
    let count = max(frequencies[id] ?? frequencies[name] ?? 0, known)
    if !times.isEmpty { return (count, times) }
    return (count, Array(repeating: last ?? 0, count: min(Int(count.rounded(.up)), Self.kept)))
  }

  /// How often and how recently an item was opened; 0 when never.
  func frecency(of id: String, name: String, now: Double) -> Double {
    let (count, times) = openings(of: id, name: name)
    guard !times.isEmpty else { return 0 }
    let total = times.reduce(0.0) { total, time in
      switch (now - time) / 86_400_000 {
      case ...4: total + 100
      case ...14: total + 70
      case ...31: total + 50
      case ...90: total + 30
      default: total + 10
      }
    }
    return count * total / Double(times.count)
  }
}

/// The items as the search needs them: prepared once per list instead of per keystroke.
public struct SearchIndex<Item> {
  private struct Entry {
    let item: Item
    let id: String
    let name: String
    let fields: [Field]
  }
  private var entries: [Entry] = []

  public init(_ items: [Item], id: (Item) -> String, names: (Item) -> (name: String, localized: String?, alias: String?)) {
    entries = items.map { item in
      let (name, localized, alias) = names(item)
      var fields = name.isEmpty ? [] : [Field(name)]
      if let localized, !localized.isEmpty, localized != name { fields.append(Field(localized)) }
      if let alias, !alias.isEmpty {
        let field = Field(alias)
        // Apps get their initials as alias, which would make those an exact match.
        let initials = name.components(separatedBy: " ").map { String($0.prefix(1)) }.joined()
        if field.letters != Field(initials).letters { fields.append(field) }
      }
      if fields.isEmpty { fields = [Field("")] }
      return Entry(item: item, id: id(item), name: name, fields: fields)
    }
    // Stable, and by code unit: the order counts for items that match equally well.
    entries = entries.enumerated().sorted { one, other in
      let (left, right) = (one.element.fields[0].text, other.element.fields[0].text)
      return left == right ? one.offset < other.offset : left.lexicographicallyPrecedes(right)
    }.map(\.element)
  }

  /// The items the query finds, best first; all of them, most used first, without a query.
  public func search(_ query: String, usage: Usage, now: Double) -> [Item] {
    let wanted = Field(query)
    if !query.isEmpty, wanted.plain.isEmpty { return [] }  // only spaces
    return entries.enumerated()
      .compactMap { order, entry -> (item: Item, match: Match, frecency: Double, order: Int)? in
        let match = query.isEmpty ? .exact : entry.fields.compactMap { $0.match(wanted) }.min()
        guard let match else { return nil }
        return (entry.item, match, usage.frecency(of: entry.id, name: entry.name, now: now), order)
      }
      .sorted {
        if $0.match.isLoose != $1.match.isLoose { return $1.match.isLoose }
        if $0.frecency != $1.frecency { return $0.frecency > $1.frecency }
        return $0.match == $1.match ? $0.order < $1.order : $0.match < $1.match
      }
      .map(\.item)
  }
}

/// How well an item matches, the best first.
private enum Match: Comparable {
  case exact, prefix, wordStart, initials
  /// The letters in order, spread over this many.
  case loose(Int)

  var isLoose: Bool { if case .loose = self { true } else { false } }
}

private struct Field {
  /// Lower-case, without accents; symbols included.
  let plain: String
  let words: [[UInt16]]
  /// The words with one space in between.
  let text: [UInt16]
  /// The words without spaces.
  let letters: [UInt16]
  let initials: [UInt16]

  // Left out without splitting a word: accents (after decomposing), apostrophes, invisible marks and
  // emoji variation selectors.
  private static let ignored = Pattern(
    "[\\u0300-\\u036f\\ufe00-\\ufe0f'‘’ʻʼ\\u00ad\\u200b-\\u200f\\u202a-\\u202e\\u2060-\\u2069\\ufeff]")
  // Letters and digits, in any script; everything else separates words. `+` and `#` stay with the word
  // before them, also when more follows (C++, C#, C++20).
  private static let word = Pattern(#"[\p{L}\p{N}][\p{L}\p{M}\p{N}]*[+#]*"#)

  init(_ value: String) {
    plain = Self.ignored.remove(from: value.lowercased().decomposedStringWithCanonicalMapping).singleSpaced
    let found = Self.word.all(in: plain)
    words = found.map { Array($0.utf16) }
    text = Array(found.joined(separator: " ").utf16)
    letters = Array(found.joined().utf16)
    initials = found.flatMap { Array(String($0.unicodeScalars.prefix(1)).utf16) }
  }

  func match(_ query: Field) -> Match? {
    if query.words.isEmpty { return matchSymbols(query.plain) }
    if text == query.text { return .exact }
    if text.starts(with: query.text) { return .prefix }
    if query.words.count == 1 {
      // "wifi" for "Wi-Fi"
      if letters == query.text { return .exact }
      if letters.starts(with: query.text) { return .prefix }
    }
    if query.words.allSatisfy({ start in words.contains { $0.starts(with: start) } }) { return .wordStart }
    if query.words.count == 1, query.text.count > 1, initials.starts(with: query.text) { return .initials }
    return span(of: query.letters).map(Match.loose)
  }

  /// For a query without letters or digits (an emoji, say): the name has it as typed.
  private func matchSymbols(_ symbols: String) -> Match? {
    if plain == symbols { return .exact }
    if plain.hasPrefix(symbols) { return .prefix }
    if plain.contains(" \(symbols)") { return .wordStart }
    return plain.contains(symbols) ? .loose(symbols.utf16.count) : nil
  }

  /// The length of the shortest part of the letters that has the wanted ones in order.
  private func span(of wanted: [UInt16]) -> Int? {
    var shortest: Int?
    var start = letters.startIndex
    while let first = letters[start...].firstIndex(of: wanted[0]) {
      var end = first
      for letter in wanted.dropFirst() {
        guard let next = letters[(end + 1)...].firstIndex(of: letter) else { return shortest }
        end = next
      }
      shortest = min(shortest ?? .max, end - first + 1)
      start = first + 1
    }
    return shortest
  }
}
