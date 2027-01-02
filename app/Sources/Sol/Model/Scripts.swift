import Foundation

/// The user's scripts, in the folder `scripts`.
struct Scripts {
  private(set) var items: [Item] = []
  private var seen: [String: Stamp] = [:]

  static let folder = E2E.configRoot.appending(path: "scripts")

  /// A file, or the one at the end of the links there, as it is now.
  private struct Stamp: Equatable {
    let file: ino_t
    let size: off_t
    let mode: mode_t
    let seconds: Int
    let nanoseconds: Int

    init?(_ path: String) {
      var file = stat()
      guard stat(path, &file) == 0 else { return nil }
      (self.file, size, mode) = (file.st_ino, file.st_size, file.st_mode)
      (seconds, nanoseconds) = (file.st_mtimespec.tv_sec, file.st_mtimespec.tv_nsec)
    }
  }

  /// Reads the scripts if something changed since the last time; returns whether it did. Looking takes far
  /// less than a millisecond, and unlike file system events it also follows links.
  mutating func update() -> Bool {
    let files = (try? FileManager.default.contentsOfDirectory(atPath: Self.folder.path)) ?? []
    let now = Dictionary(
      uniqueKeysWithValues: files.filter { $0.hasSuffix(".sh") || $0.hasSuffix(".applescript") }.compactMap { file in
        Stamp(Self.folder.appending(path: file).path).map { (file, $0) }
      })
    if now == seen { return false }
    seen = now
    items = now.keys.sorted().compactMap(Self.item)
    return true
  }

  private static func item(_ file: String) -> Item? {
    guard let source = try? String(contentsOf: folder.appending(path: file), encoding: .utf8), !source.isEmpty
    else { return nil }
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
