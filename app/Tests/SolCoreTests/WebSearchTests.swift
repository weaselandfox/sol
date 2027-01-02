import Foundation
import Testing

@testable import SolCore

@Suite("Web addresses") struct WebAddressTests {
  @Test(arguments: [
    "example.com",
    "EXAMPLE.COM",
    "www.example.co.uk",
    "example.com.",
    "my-site.example.com",
    "a--b.example.com",
    "1password.com",
    "münchen.de",
    "例え.テスト",
    "example.com/path?q=1#top",
    "example.com?q=1",
    "example.com#top",
    "example.com/a:b@c",
    "example.com:8080",
    "example.com:8080/path",
    "user@example.com",
    "user:secret@example.com:8080/path",
    "a@b@example.com",
    "8.8.8.8",
    "8.8.8.8:53",
    "user@8.8.8.8/path",
    "172.15.0.1",
    "172.32.0.1",
    "223.255.255.254",
    "https://example.com",
    "https://example.com/path?next=https://other.example",
    "HTTPS://example.com",
    "http://example.com:8080",
    "http://user@example.com",
    "https://8.8.8.8",
  ])
  func isOne(text: String) { #expect(WebAddress.url(text) != nil) }

  @Test(arguments: [
    "",
    "example",
    "example.c",
    "example.c0m",
    "example..com",
    ".example.com",
    "-example.com",
    "example-.com",
    "exa_mple.com",
    "example.com page",
    " example.com",
    "example.com/a b",
    "example.com\n",
    "example.com:8",
    "example.com:123456",
    "example.com:80a",
    "example.com:",
    "@example.com",
    "user@",
    "user@example",
    "3.14",
    "1.2.3",
    "0.8.8.8",
    "224.0.0.1",
    "8.8.8.0",
    "8.8.8.255",
    "8.8.256.8",
    "8.8.8.8.8",
    // Private and local networks
    "10.0.0.1",
    "127.0.0.1",
    "169.254.1.1",
    "192.168.1.1",
    "172.16.0.1",
    "172.31.255.1",
    "http://192.168.1.1",
    "https://",
    "https://example",
    "https:example.com",
    "ftp://example.com",
  ])
  func isNone(text: String) { #expect(WebAddress.url(text) == nil) }

  /// A regular expression can take seconds for these.
  @Test(arguments: [
    ("", "this.is.a.long.sentence.", "words_x"), ("0.", "00.", ""), ("", "a", "_"), ("a", "-", "_"), ("", "@", ""),
    ("", "a@", "_"), ("", "a.example@", "_"), ("", "/@", "_"), ("example.com", ":80", ""),
  ])
  func longTextIsToldApartAtOnce(start: String, part: String, end: String) {
    let text = start + String(repeating: part, count: 20_000 / part.count) + end
    let time = ContinuousClock().measure { #expect(WebAddress.url(text) == nil) }
    #expect(time < .milliseconds(500))
  }

  @Test(arguments: [
    ("example.com", "https://example.com"), ("user@example.com:8080/path", "https://user@example.com:8080/path"),
    ("https://example.com", "https://example.com"), ("HTTP://example.com", "HTTP://example.com"),
  ])
  func opens(text: String, url: String) { #expect(WebAddress.url(text) == url) }
}

private let custom = "https://example.com/find?lang=en&q=%s"

@Suite("Search engines") struct SearchEngineTests {
  @Test(
    arguments: [
      (SearchEngine.google, "https://google.com/search?q="), (.bing, "https://bing.com/search?q="),
      (.duckduckgo, "https://duckduckgo.com/?q="), (.perplexity, "https://perplexity.ai/search/new?q="),
      (.custom, "https://example.com/find?q="),
    ],
    ["sol launcher", "AT&T stock", "C# vs F#", "c++ tutorial", "what is 100%?", "a=b;c/d", "$& $1", "größe 你好"])
  func searchesForExactlyTheQuery(engine: (SearchEngine, String), query: String) throws {
    let url = try #require(engine.0.url(for: query, customURL: "https://example.com/find?q=%s"))
    #expect(url.hasPrefix(engine.1))
    #expect(!url.contains("+"))  // which would be read as a space
    #expect(URLComponents(string: url)?.queryItems?.first { $0.name == "q" }?.value == query)
  }

  @Test(arguments: [
    (SearchEngine.google, custom, "Google"), (.duckduckgo, custom, "DuckDuckGo"),
    (.custom, "https://search.example.com/?q=%s", "search.example.com"),
    (.custom, "https://www.example.com/find?q=%s", "example.com"), (.custom, "http://localhost:8080/?q=%s", "localhost"),
    (.custom, "https://example.com?q=%s", "example.com"), (.custom, "https://example.com", "example.com"),
    (.custom, "not a url", "the web"), (.custom, "https://", "the web"), (.custom, "ftp://example.com/?q=%s", "the web"),
    (.custom, "", "the web"),
  ])
  func isNamedByItsHost(engine: SearchEngine, url: String, name: String) { #expect(engine.name(customURL: url) == name) }

  @Test(arguments: [
    ("qwxzv", "qwxzv"), (#"a "b" $&"#, #"a "b" $&"#),
    // Cut after 40 characters, never in the middle of an emoji
    (String(repeating: "a", count: 40), String(repeating: "a", count: 40)),
    (String(repeating: "a", count: 41), String(repeating: "a", count: 39) + "…"),
    (String(repeating: "a", count: 38) + " bcd", String(repeating: "a", count: 38) + "…"),
    (String(repeating: "😀", count: 41), String(repeating: "😀", count: 39) + "…"),
  ])
  func quotesTheQuery(query: String, shown: String) {
    #expect(SearchEngine.google.label(for: query, customURL: custom) == "Search Google for \"\(shown)\"")
  }

  @Test func aCustomAddressNeedsAPlaceForTheQuery() {
    #expect(SearchEngine.custom.url(for: "a b", customURL: "https://x.example/?q=%s") == "https://x.example/?q=a%20b")
    #expect(SearchEngine.custom.url(for: "a b", customURL: "not a url") == nil)
  }
}

@Suite("Shortcuts") struct ShortcutTests {
  @Test(arguments: [
    ("command+shift+k", "command+shift+k"), ("cmd+K", "command+k"), ("⌘+⌥+⌃+⇧+↩", "command+option+control+shift+return"),
    (" Command + Space ", "command+space"), ("control+\u{f700}", "control+up"), ("command++1", "command+1"), ("", ""),
  ])
  func areSavedInOneForm(typed: String, saved: String) { #expect(Shortcut.normalize(typed) == saved) }

  @Test(arguments: Shortcut.defaults.values) func theDefaultsAreInThatForm(shortcut: String) {
    #expect(Shortcut.normalize(shortcut) == shortcut)
  }
}
