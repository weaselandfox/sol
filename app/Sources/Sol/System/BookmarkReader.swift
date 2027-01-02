import Foundation
import SolCore

/// A bookmark as Sol lists it.
nonisolated struct ListedBookmark: Equatable, Sendable {
  let id: String
  let bookmark: Bookmark
  let browser: Browser
  /// PNG; nil if the browser has none.
  var icon: Data?
}

/// The browsers' bookmarks and their icons, as the browsers have them on disk. A file is only read again when
/// it changed.
actor BookmarkReader {
  private struct Known {
    let stamp: Stamp?
    let bookmarks: [Bookmark]
  }

  private struct Stamp: Equatable {
    let file: ino_t
    let size: off_t
    let seconds: Int
    let nanoseconds: Int

    /// Take it before reading the file, so a change in between counts as one.
    init?(_ path: String) {
      var file = stat()
      guard stat(path, &file) == 0 else { return nil }
      (self.file, size) = (file.st_ino, file.st_size)
      (seconds, nanoseconds) = (file.st_mtimespec.tv_sec, file.st_mtimespec.tv_nsec)
    }
  }

  private var known: [Browser: Known] = [:]
  /// By page.
  private var icons: [Browser: [String: Data]] = [:]
  /// The pages whose icon was looked for, found or not.
  private var searched: [Browser: Set<String>] = [:]
  /// When a browser's icons couldn't be read: they are left alone for a while.
  private var failures: [Browser: Date] = [:]
  private static let retryAfter: TimeInterval = 10 * 60

  /// Per browser, the ids of its bookmarks by those of before, from the first read that found any: later the
  /// old ids, which held the place in the list, would be other bookmarks'.
  private(set) var newIDs: [Browser: [String: String]] = [:]

  private func folder(of browser: Browser) -> URL {
    E2E.homeDirectory.appending(path: "Library/\(browser.folder)", directoryHint: .isDirectory)
  }

  func read() -> [ListedBookmark] {
    for browser in Browser.allCases {
      let file = folder(of: browser).appending(path: browser.file)
      let stamp = Stamp(file.path)
      if let known = known[browser], known.stamp == stamp { continue }
      var bookmarks: [Bookmark] = []
      if stamp != nil {
        // If it can't be read now, what it had stays.
        guard let data = try? Data(contentsOf: file), let found = Bookmark.all(in: data, of: browser) else { continue }
        bookmarks = found
      }
      known[browser] = Known(stamp: stamp, bookmarks: bookmarks)
      if !bookmarks.isEmpty, newIDs[browser] == nil { newIDs[browser] = Bookmark.newIDs(bookmarks, of: browser) }
    }
    return Browser.allCases.flatMap { browser in
      let bookmarks = known[browser]?.bookmarks ?? []
      return zip(Bookmark.ids(bookmarks, of: browser), bookmarks).map {
        ListedBookmark(id: $0, bookmark: $1, browser: browser, icon: icons[browser]?[$1.url])
      }
    }
  }

  /// Looks for the icons of pages not looked for before. Returns whether there are new ones.
  func readIcons(now: Date) -> Bool {
    var hasNew = false
    for browser in Browser.allCases {
      if let failure = failures[browser], now.timeIntervalSince(failure) < Self.retryAfter { continue }
      failures[browser] = nil
      let pages = Set(known[browser]?.bookmarks.map(\.url) ?? []).subtracting(searched[browser] ?? [])
      if pages.isEmpty { continue }
      let (found, isComplete) = BrowserIcons.find(in: folder(of: browser), pages: pages)
      icons[browser, default: [:]].merge(found) { $1 }
      searched[browser, default: []].formUnion(isComplete ? pages : Set(found.keys))
      if !isComplete { failures[browser] = now }
      if !found.isEmpty { hasNew = true }
    }
    return hasNew
  }
}
