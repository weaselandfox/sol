import Testing

@testable import SolCore

private let index = EmojiIndex(macOS: "27.0")

/// What the query finds, best first, as "👍 thumbsup" (only the emoji for a symbol).
private func find(_ query: String, in index: EmojiIndex = index, uses: [String: Double] = [:]) -> [String] {
  index.search(query, uses: uses).map { [$0.emoji.emoji, $0.shortcode].compactMap(\.self).joined(separator: " ") }
}

@Suite("Finding emoji") struct EmojiSearchTests {
  @Test(arguments: [
    ":th", ":thu", ":tada:", ":+1", ":-1", ":8ball", ":e-mail", ":ok_hand",
  ])
  func isAShortcode(query: String) { #expect(EmojiIndex.isShortcode(query)) }

  @Test(arguments: [
    "", ":", "::", ":t", ":t:", "tada", "tada:", " :tada", ":tada ", ":thumbs up", ":tada::", "a :tada",
    ":Tada", ":)", "12:30",
  ])
  func isNoShortcode(query: String) { #expect(!EmojiIndex.isShortcode(query)) }

  // `:hugs`, `:star_struck`: Slack's name shows, whichever was typed
  @Test(arguments: [
    (":thu", "👍 thumbsup"), (":+1", "👍 +1"), (":-1", "👎 -1"), (":joy", "😂 joy"), (":tada:", "🎉 tada"),
    (":ok", "🆗 ok"), (":8b", "🎱 8ball"), (":e-m", "📧 e-mail"), (":flag-nl", "🇳🇱 flag-nl"),
    (":hugs", "🤗 hugging_face"), (":star_struck", "🤩 star-struck"), (":umbrella", "☂️ umbrella"),
    ("tada", "🎉 tada"), ("Thumbs Up", "👍 +1"), ("ok hand", "👌 ok_hand"), ("star struck", "🤩 star-struck"),
    ("cote d'ivoire", "🇨🇮 flag-ci"), ("bullet", "•"), ("left arrow", "⬅️ arrow_left"),
  ])
  func putsFirst(query: String, found: String) { #expect(find(query).first == found) }

  @Test(arguments: [
    (":ok", "👌 ok_hand", "the start of its shortcode"), (":ok", "👍 +1", "a tag"),
    (":up", "👍 thumbsup", "a word in a compound"), (":up", "☝️ point_up", "a word"),
    (":neth", "🇳🇱 flag-nl", "its description"), (":eyes_big", "😃 smiley", "words in any order"),
  ])
  func findsBy(query: String, found: String, by: String) { #expect(find(query).contains(found), "by \(by)") }

  @Test(arguments: ["", ":", ":xyz", ":humb", ":--", ":__", ":+-"])
  func findsNothing(query: String) { #expect(find(query).isEmpty) }

  @Test func aCompleteShortcodePutsItsOwnEmojiFirstAndIsFoundFromItsSecondCharacter() {
    for emoji in index.all {
      for shortcode in emoji.shortcodes {
        #expect(find(":\(shortcode):").first == "\(emoji.emoji) \(shortcode)")
        for length in 2...max(shortcode.count, 2) {
          #expect(!find(":\(shortcode.prefix(length))", in: EmojiIndex([emoji])).isEmpty)
        }
      }
    }
  }

  // MARK: Order

  private let fox = EmojiIndex(
    [
      ("tag", ["a"], ["fox"]), ("word", ["red_fox"], []), ("longer", ["fox_running"], []), ("prefix", ["fox_run"], []),
      ("exact", ["other", "fox"], []), ("tag prefix", ["b"], ["foxes"]), ("none", ["c"], []),
    ].map {
      Emoji(
        emoji: $0, description: "", aliases: [], tags: $2, shortcodes: $1, macOS: nil, light: nil, lightMacOS: nil)
    })

  @Test func theShortcodeItsStartAWordInItThenKeywordsTheClosestFirst() {
    for query in [":fox", ":fox:"] {
      #expect(
        fox.search(query).map(\.emoji.emoji) == ["exact", "prefix", "longer", "word", "tag", "tag prefix"])
    }
  }

  @Test func theMostUsedFirstButOnlyAmongEqualKindsOfMatch() {
    let found = fox.search(":fox", uses: ["prefix": 1, "longer": 2, "tag prefix": 9, "word": 3])
    #expect(found.map(\.emoji.emoji) == ["exact", "longer", "prefix", "word", "tag prefix", "tag"])
    #expect(find(":thu", uses: ["👎": 1]).prefix(2) == ["👎 thumbsdown", "👍 thumbsup"])
  }
}

@Suite("Emoji on this macOS") struct EmojiVersionTests {
  private let all = Dictionary(uniqueKeysWithValues: index.all.map { ($0.emoji, $0) })

  @Test(arguments: [
    ("👋", SkinTone.default, "27.0", "👋"), ("😀", .dark, "27.0", "😀"), ("❤️", .dark, "27.0", "❤️"),
    ("👋", .mediumLight, "14.0", "👋🏼"), ("☝️", .medium, "14.0", "☝🏽"), ("👩‍⚕️", .dark, "14.0", "👩🏿‍⚕️"),
    ("🧑‍🤝‍🧑", .mediumDark, "14.0", "🧑🏾‍🤝‍🧑🏾"), ("💑", .light, "14.0", "💑🏻"),
    // Only from some version on
    ("🚶‍➡️", .medium, "14.3.99", "🚶‍➡️"), ("🚶‍➡️", .medium, "14.4", "🚶🏽‍➡️"),
    ("👯", .dark, "26.3", "👯"), ("👯", .dark, "26.4", "👯🏿"), ("🤼", .dark, "27.0", "🤼🏿"),
  ])
  func skinTone(emoji: String, tone: SkinTone, macOS: String, shown: String) throws {
    #expect(try #require(all[emoji]).with(tone, macOS: macOS) == shown)
  }

  @Test(arguments: [
    ("14.3.99", "14.4", false), ("14.10", "14.4", true), ("14.4", "14.10", false), ("14.4", "14.4.1", false),
    ("14.4.10", "14.4.2", true), ("15.0", "14.10.99", true), ("27.0", "26.4", true),
  ])
  func isSupported(version: String, first: String, isSupported: Bool) {
    let emoji = Emoji(
      emoji: "x", description: "", aliases: [], tags: [], shortcodes: [], macOS: first, light: nil, lightMacOS: nil)
    #expect(emoji.isSupported(on: version) == isSupported)
  }
}
