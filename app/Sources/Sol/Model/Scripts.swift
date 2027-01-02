import Foundation

/// The user's scripts, in the folder `scripts`.
struct Scripts {
  private(set) var items: [Item] = []
  private var seen: [String: FileStamp] = [:]

  static let folder = E2E.configRoot.appending(path: "scripts")

  /// Reads the scripts if something changed since the last time; returns whether it did. Looking takes far
  /// less than a millisecond, and unlike file system events it also follows links.
  mutating func update() -> Bool {
    let files = (try? FileManager.default.contentsOfDirectory(atPath: Self.folder.path)) ?? []
    let now = Dictionary(
      uniqueKeysWithValues: files.filter { $0.hasSuffix(".sh") || $0.hasSuffix(".applescript") }.compactMap { file in
        FileStamp(Self.folder.appending(path: file).path).map { (file, $0) }
      })
    if now == seen { return false }
    seen = now
    items = now.keys.sorted().compactMap(Self.item)
    return true
  }

  private static func item(_ file: String) -> Item? {
    guard let data = try? Data(contentsOf: folder.appending(path: file)), !data.isEmpty else { return nil }
    let source = String(decoding: data, as: UTF8.self)
    return Item(
      id: "script-\(file)", name: comment("name", in: source) ?? String(file.prefix { $0 != "." }),
      kind: .script, icon: .emoji(comment("icon", in: source) ?? "💻"),
      action: file.hasSuffix(".sh") ? .shell(source) : .appleScript(source))
  }

  /// `# name: Say Hello`
  private static func comment(_ key: String, in source: String) -> String? {
    source.split(whereSeparator: \.isNewline).lazy.compactMap { line -> String? in
      guard line.hasPrefix("#") else { return nil }
      let text = line.dropFirst().drop(while: \.isWhitespace)
      guard text.lowercased().hasPrefix("\(key):") else { return nil }
      let value = text.dropFirst(key.count + 1).trimmingCharacters(in: .whitespaces)
      return value.isEmpty ? nil : value
    }.first
  }
}
