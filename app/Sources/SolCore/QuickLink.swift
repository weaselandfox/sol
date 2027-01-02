import CryptoKit
import Foundation

/// A link or AppleScript that the user made. Kept as the JSON it is saved as, so what Sol doesn't know of
/// in a link made by hand stays in it.
public struct QuickLink: Equatable, Identifiable, Sendable {
  public internal(set) var json: JSON.Object

  /// Nil if the search can't use it: what it reads must be text.
  init?(_ json: JSON) {
    guard let object = json.object,
      ["name", "localizedName", "alias", "text"].allSatisfy({ object[$0].isText })
    else { return nil }
    self.json = object
  }

  public init(id: String, name: String, text: String, icon: String, color: String) {
    json = JSON.Object()
    json["type"] = .string("CUSTOM")
    json["id"] = .string(id)
    self.fill(name: name, text: text, icon: icon, color: color)
  }

  public mutating func fill(name: String, text: String, icon: String, color: String) {
    for (key, value) in [("name", name), ("text", text), ("icon", icon), ("color", color)] {
      json[key] = .string(value)
    }
  }

  public var id: String {
    get { json["id"]?.string ?? "" }
    set { json["id"] = .string(newValue) }
  }
  public var name: String { json["name"]?.string ?? "" }
  public var localizedName: String? { json["localizedName"]?.string }
  public var alias: String? { json["alias"]?.string }
  public var text: String { json["text"]?.string ?? "" }
  public var icon: String { json["icon"]?.string ?? "" }
  public var color: String { json["color"]?.string ?? "" }
  public var isAppleScript: Bool { json["isApplescript"]?.bool ?? false }

  public static func newID() -> String { UUID().uuidString.lowercased() }

  /// Old links, and those added by hand, may have no id, or the one of a link before them. A new one comes
  /// from what is in the link, so it is the same at every load until Sol writes it.
  static func withIDs(_ links: [QuickLink]) -> [QuickLink] {
    var ids = Set(links.map(\.id))
    var kept: Set<String> = []
    return links.map { link in
      if !link.id.isEmpty, kept.insert(link.id).inserted { return link }
      var link = link
      var id = uuid(from: JSON.object(link.json).text(indented: false))
      while !ids.insert(id).inserted { id = uuid(from: id) }  // the same link twice
      link.id = id
      return link
    }
  }

  /// A version 5 UUID.
  private static func uuid(from text: String) -> String {
    let url: [UInt8] = [0x6b, 0xa7, 0xb8, 0x11, 0x9d, 0xad, 0x11, 0xd1, 0x80, 0xb4, 0x00, 0xc0, 0x4f, 0xd4, 0x30, 0xc8]
    var bytes = Array(Insecure.SHA1.hash(data: url + text.utf8).prefix(16))
    bytes[6] = bytes[6] & 0x0F | 0x50
    bytes[8] = bytes[8] & 0x3F | 0x80
    return bytes.withUnsafeBytes { UUID(uuid: $0.loadUnaligned(as: uuid_t.self)).uuidString.lowercased() }
  }

  /// Whether Sol made this id for a quick link. Nothing else in Sol has such ids. Left out: those that
  /// were once random numbers ("0.7234…"); their shortcuts stay.
  private static func isMade(_ id: String) -> Bool {
    if uuidPattern.matches(id) { return true }
    guard let time = timePattern.groups(id)?[1].flatMap({ Double(Int($0, radix: 36) ?? 0) }) else { return false }
    return (firstTime...Date().timeIntervalSince1970 * 1000).contains(time)
  }
  private static let uuidPattern = Pattern(#"^[0-9a-f]{8}-[0-9a-f]{4}-[45][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$"#)
  // Sol's ids between 2026-12-27 and the rewrite in Swift start with the time.
  private static let timePattern = Pattern("^([0-9a-z]{8})-[0-9a-z]+$")
  private static let firstTime = 1_798_329_600_000.0

  /// The shortcuts without those of deleted links. `links` must be all there are. Another id that has no
  /// item stays: an app can be missing for a moment, and the id of a link made by hand can't be told from it.
  static func withoutDeleted(_ shortcuts: [String: String], links: [QuickLink]) -> [String: String] {
    let ids = Set(links.map(\.id))
    return shortcuts.filter { ids.contains($0.key) || !isMade($0.key) }
  }

  public static let colors = [
    "#bec2c8", "#e2e2e2", "#5e6ad2", "#26b5ce", "#0f7488", "#4cb782", "#0f783c", "#f2c94c", "#5a450d", "#f2994a",
    "#db6e1f", "#f7c8c1", "#eb5757", "#c52828",
  ]
}

extension JSON? {
  /// Text, or nothing.
  var isText: Bool { self == nil || self == .null || self?.string != nil }
}
