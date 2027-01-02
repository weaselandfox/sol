import Foundation
import Testing

@testable import SolCore

private func bookmark(_ title: String, _ guid: String?) -> Bookmark {
  Bookmark(title: title, url: "https://\(title.lowercased()).example/", guid: guid)
}
private let news = bookmark("News", "guid-news")
private let docs = bookmark("Docs", "guid-docs")
private let wiki = bookmark("Wiki", "guid-wiki")

@Suite("Bookmarks") struct BookmarkTests {
  @Test("Every root's bookmarks are listed in order, with the folder they are in")
  func chromium() {
    let file = """
      {"roots": {
        "bookmark_bar": {"children": [
          {"type": "url", "name": "News", "url": "https://news.example/", "guid": "guid-news"},
          {"type": "folder", "name": "Work", "children": [
            {"type": "folder", "name": "Deep", "children": [
              {"type": "url", "name": "Docs", "url": "https://docs.example/"}]}]},
          {"type": "url", "name": "No address"},
          {"type": "folder", "name": "Empty"}]},
        "other": {"children": [{"type": "url", "name": "Wiki", "url": "https://wiki.example/", "guid": "guid-wiki"}]},
        "synced": null,
        "sync_transaction_version": "5"}}
      """
    var inFolder = bookmark("Docs", nil)
    inFolder.folder = "Deep"
    #expect(Bookmark.all(in: Data(file.utf8), of: .chrome) == [news, inFolder, wiki])
  }

  @Test("A file without bookmarks has none; one that can't be read isn't taken for that")
  func unreadable() {
    #expect(Bookmark.all(in: Data("{}".utf8), of: .chrome) == [])
    #expect(Bookmark.all(in: Data(#"{ "roots": {"#.utf8), of: .chrome) == nil)
    #expect(Bookmark.all(in: Data("no plist".utf8), of: .safari) == nil)
  }

  @Test("A bookmark keeps its id when it is renamed, or others come before it")
  func stableID() {
    #expect(Bookmark.ids([docs], of: .chrome) == ["chrome:guid-docs"])
    var renamed = docs
    renamed.title = "Handbook"
    #expect(Bookmark.ids([news, renamed], of: .chrome)[1] == "chrome:guid-docs")
    #expect(Bookmark.ids([docs], of: .edge) == ["edge:guid-docs"])
  }

  @Test("Without the browser's own id, the address counts and not the place")
  func idByAddress() {
    let ids = Bookmark.ids([news, bookmark("Docs", nil), bookmark("Docs", "")], of: .safari)
    #expect(ids == ["safari:guid-news", "safari:https://docs.example/", "safari:https://docs.example/#2"])
  }

  @Test("All ids differ, also if the browser's own don't")
  func differentIDs() {
    #expect(Set(Bookmark.ids([news, news, bookmark("Docs", "guid-news#2"), news], of: .chrome)).count == 4)
  }

  // MARK: Moving what is saved

  private let ids = Bookmark.newIDs([news, docs, wiki], of: .chrome)

  @Test("Everything saved for a bookmark moves; the rest stays")
  func moves() {
    var settings = Settings()
    settings.shortcuts = ["lock": "command+l", "Docs_chrome_1": "command+d"]
    settings.disabled = ["airdrop", "News_chrome_0", "sleep"]
    settings.moveIDs(ids)
    #expect(settings.shortcuts == ["lock": "command+l", "chrome:guid-docs": "command+d"])
    #expect(settings.disabled == ["airdrop", "chrome:guid-news", "sleep"])

    var memory = Memory()
    memory.usage.frequencies = ["Docs_chrome_1": 4, "Docs_edge_1": 2]
    memory.usage.lastOpenings = ["Docs_chrome_1": 1000]
    memory.usage.openings = ["Docs_chrome_1": [500, 1000], "lock": [1]]
    memory.moveIDs(ids)
    #expect(memory.usage.frequencies == ["chrome:guid-docs": 4, "Docs_edge_1": 2])
    #expect(memory.usage.lastOpenings == ["chrome:guid-docs": 1000])
    #expect(memory.usage.openings == ["chrome:guid-docs": [500, 1000], "lock": [1]])
  }

  @Test("An id that no bookmark has now stays")
  func unknownIDs() {
    var settings = Settings()
    settings.shortcuts = ["Old_chrome_1": "command+1", "Docs_chrome_7": "command+2"]
    let before = settings
    settings.moveIDs(ids)
    #expect(settings == before)
  }

  @Test("A value the new id already has wins, also an empty shortcut; nothing moves twice")
  func newValueWins() {
    var settings = Settings()
    settings.shortcuts = ["Docs_chrome_1": "command+d", "chrome:guid-docs": ""]
    settings.disabled = ["chrome:guid-docs", "Docs_chrome_1"]
    settings.moveIDs(ids)
    #expect(settings.shortcuts == ["chrome:guid-docs": ""])
    #expect(settings.disabled == ["chrome:guid-docs"])
    let moved = settings
    settings.moveIDs(ids)
    #expect(settings == moved)
  }

  @Test("Two bookmarks with the same title keep what is theirs")
  func sameTitle() {
    var settings = Settings()
    settings.shortcuts = ["Docs_safari_0": "command+1", "Docs_safari_1": "command+2"]
    settings.moveIDs(Bookmark.newIDs([docs, bookmark("Docs", "second")], of: .safari))
    #expect(settings.shortcuts == ["safari:guid-docs": "command+1", "safari:second": "command+2"])
  }
}
