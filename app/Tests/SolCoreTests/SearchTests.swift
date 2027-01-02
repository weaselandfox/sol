import Foundation
import Testing

@testable import SolCore

private func search(_ query: String, in names: [String], usage: Usage = Usage()) -> [String] {
  SearchIndex(names, id: \.self) { ($0, nil, nil) }.search(query, usage: usage, now: 1_797_674_400_000)
}

@Test func aPrefixComesBeforeAWordStartAndThatBeforeLettersInOrder() {
  #expect(search("cal", in: ["Tropical", "Notion Calendar", "Calendar"]) == ["Calendar", "Notion Calendar", "Tropical"])
}

@Test func theMostUsedOfEqualMatchesComesFirst() {
  var usage = Usage()
  usage.open(id: "Calendar", name: "Calendar", at: 1_797_674_000_000)
  #expect(search("cal", in: ["Calculator", "Calendar"]) == ["Calculator", "Calendar"])
  #expect(search("cal", in: ["Calculator", "Calendar"], usage: usage) == ["Calendar", "Calculator"])
}

@Test func aCustomSearchAddressNeedsAPlaceForTheQuery() {
  #expect(SearchEngine.custom.url(for: "a b", customURL: "https://x.example/?q=%s") == "https://x.example/?q=a%20b")
  #expect(SearchEngine.custom.url(for: "a b", customURL: "not a url") == nil)
}

@Test func emojiAreFoundByTheirShortcode() {
  let index = EmojiIndex(macOS: "26.0")
  #expect(index.search(":train2").first?.shortcode == "train2")
  #expect(EmojiIndex.isShortcode(":tr"))
  #expect(!EmojiIndex.isShortcode("train"))
}
