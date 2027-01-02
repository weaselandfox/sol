// The browsers' bookmarks: what is in their files, the id each bookmark gets in Sol, and moving what was
// saved under the ids of before.

import Foundation

public enum Browser: String, CaseIterable, Sendable {
  case safari, brave, chrome, vivaldi, edge

  /// Where it has its bookmarks and their icons, in the Library folder.
  public var folder: String {
    switch self {
    case .safari: "Safari"
    case .brave: "Application Support/BraveSoftware/Brave-Browser/Default"
    case .chrome: "Application Support/Google/Chrome/Default"
    case .vivaldi: "Application Support/Vivaldi/Default"
    case .edge: "Application Support/Microsoft Edge/Default"
    }
  }

  public var file: String { self == .safari ? "Bookmarks.plist" : "Bookmarks" }
}

public struct Bookmark: Equatable, Sendable {
  public var title: String
  public var url: String
  /// What the browser itself calls it.
  public var guid: String?
  public var folder: String?

  /// What a browser's file holds; nil if it can't be read.
  public static func all(in data: Data, of browser: Browser) -> [Bookmark]? {
    if browser == .safari {
      return (try? PropertyListSerialization.propertyList(from: data, format: nil)).map(safari)
    }
    guard let roots = (try? JSON(text: String(decoding: data, as: UTF8.self)))?.object else { return nil }
    return roots["roots"]?.object?.entries.flatMap { chromium($0.value.object?["children"], folder: nil) } ?? []
  }

  private static func chromium(_ children: JSON?, folder: String?) -> [Bookmark] {
    (children?.array ?? []).flatMap { child -> [Bookmark] in
      guard let node = child.object else { return [] }
      let name = node["name"]?.string ?? ""
      if node["type"]?.string == "folder" { return chromium(node["children"], folder: name) }
      guard node["type"]?.string == "url", let address = node["url"] else { return [] }
      let url = address.string ?? address.text()  // listed also if it is no text
      if url.isEmpty { return [] }
      return [Bookmark(title: name, url: url, guid: node["guid"]?.string, folder: folder)]
    }
  }

  private static func safari(_ entry: Any) -> [Bookmark] {
    guard let entry = entry as? [String: Any] else { return [] }
    if let children = entry["Children"] as? [Any] { return children.flatMap(safari) }
    guard let url = entry["URLString"] as? String else { return [] }
    let title = (entry["URIDictionary"] as? [String: Any])?["title"] as? String ?? ""
    return [Bookmark(title: title.isEmpty ? url : title, url: url, guid: entry["WebBookmarkUUID"] as? String)]
  }

  /// An id per bookmark of one browser, all different. It goes by the browser's own id, so it stays when
  /// the bookmark is renamed or moved, or others come and go; without one, by the address.
  public static func ids(_ bookmarks: [Bookmark], of browser: Browser) -> [String] {
    var used: Set<String> = []
    return bookmarks.map { bookmark in
      let guid = bookmark.guid.flatMap { $0.isEmpty ? nil : $0 }
      let base = "\(browser.rawValue):\(guid ?? bookmark.url)"
      var id = base
      var number = 2
      while !used.insert(id).inserted {
        id = "\(base)#\(number)"
        number += 1
      }
      return id
    }
  }

  /// The new id by the one Sol used before, which held the bookmark's place in the list. So `bookmarks` must
  /// be the browser's whole list, as Sol listed it then.
  public static func newIDs(_ bookmarks: [Bookmark], of browser: Browser) -> [String: String] {
    let ids = ids(bookmarks, of: browser)
    return Dictionary(
      bookmarks.enumerated().map { ("\($1.title)_\(browser.rawValue)_\($0)", ids[$0]) }, uniquingKeysWith: { $1 })
  }
}

/// What is saved under an old id, under the new one instead. A value the new id already has stays.
private func move<Value>(_ values: inout [String: Value], to newIDs: [String: String]) {
  for id in values.keys {
    guard let newID = newIDs[id], let value = values.removeValue(forKey: id) else { continue }
    if values[newID] == nil { values[newID] = value }
  }
}

extension Settings {
  public mutating func moveIDs(_ newIDs: [String: String]) {
    move(&shortcuts, to: newIDs)
    guard disabled.contains(where: { newIDs[$0] != nil }) else { return }
    disabled = disabled.reduce(into: []) { ids, id in
      let id = newIDs[id] ?? id
      if !ids.contains(id) { ids.append(id) }
    }
  }
}

extension Memory {
  public mutating func moveIDs(_ newIDs: [String: String]) {
    move(&usage.frequencies, to: newIDs)
    move(&usage.lastOpenings, to: newIDs)
    move(&usage.openings, to: newIDs)
  }
}
