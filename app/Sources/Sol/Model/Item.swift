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
  var subName: String?
  var isRunning = false
  /// Sol stays open: the item shows something in it.
  var keepsOpen = false
  var action = Action.none

  var title: String {
    localizedName.flatMap { $0.allSatisfy(\.isWhitespace) ? nil : $0 } ?? name
  }
}
