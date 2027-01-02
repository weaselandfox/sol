import SolCore
import SwiftUI

/// Something the user can find and run.
nonisolated struct Item: Identifiable, Sendable {
  enum Kind: String, Sendable {
    case app = "Application"
    case command = "Command"
    case systemSettings = "System Settings"
    case quickLink = "Quick Link"
    case script = "Script"
    case bookmark = "Browser Bookmark"
    case web = "Web"
    /// What Sol worked out from the query: the calculator's result, say.
    case answer
    case emoji
  }

  enum Icon: Sendable {
    /// As macOS draws it for this file.
    case file(String)
    case emoji(String)
    case image(String)
    case tinted(String, Color)
    /// The icon the browser has for the page, if any, with the browser's own.
    case bookmark(Data?, Browser)
  }

  enum Action: Sendable {
    /// Opens an app or a file.
    case open(String)
    case url(String)
    case quickLink(String)
    case appleScript(String)
    case shell(String)
    case command(Command)
    case none
  }

  let id: String
  var name: String
  var localizedName: String?
  var alias: String?
  var kind: Kind
  var icon: Icon?
  /// An emoji's description, a bookmark's folder.
  var subName: String?
  var isRunning = false
  /// Sol stays open: the item shows something in it.
  var keepsOpen = false
  var action = Action.none

  /// What the search calls it.
  var title: String {
    guard kind == .app else { return name }
    return localizedName.flatMap { $0.allSatisfy(\.isWhitespace) ? nil : $0 } ?? name
  }
}

extension Item {
  init(_ app: Application) {
    self.init(
      id: app.url.absoluteString, name: app.name, localizedName: app.localizedName, alias: app.name.initials,
      kind: .app, icon: .file(app.url.path), isRunning: app.isRunning,
      action: .open(app.url.path(percentEncoded: false)))
  }

  init(_ link: QuickLink) {
    self.init(
      id: link.id, name: link.name, localizedName: link.localizedName, alias: link.alias, kind: .quickLink,
      icon: link.icon.isEmpty ? nil : .tinted(link.icon, Color(hex: link.color)),
      action: link.isAppleScript ? .appleScript(link.text) : .quickLink(link.text))
  }

  init(_ listed: ListedBookmark) {
    let folder = listed.bookmark.folder.map { $0.count > 16 ? $0.prefix(16) + "..." : $0 }
    self.init(
      id: listed.id, name: listed.bookmark.title, kind: .bookmark, icon: .bookmark(listed.icon, listed.browser),
      subName: folder, action: .url(listed.bookmark.url))
  }
}

extension Color {
  nonisolated init(hex: String) {
    let value = Int(hex.trimmingPrefix("#"), radix: 16) ?? 0x888888
    self.init(red: Double(value >> 16 & 255) / 255, green: Double(value >> 8 & 255) / 255, blue: Double(value & 255) / 255)
  }
}
