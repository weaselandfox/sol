import Foundation

/// The user's scripts, in the folder `scripts`. The trial reads them once, at launch.
enum Scripts {
  static func items() -> [Item] {
    let folder = E2E.configRoot.appending(path: "scripts")
    let files = ((try? FileManager.default.contentsOfDirectory(atPath: folder.path)) ?? []).sorted()
    return files.compactMap { file in
      guard file.hasSuffix(".sh") || file.hasSuffix(".applescript"),
        let source = try? String(contentsOf: folder.appending(path: file), encoding: .utf8), !source.isEmpty
      else { return nil }
      return Item(
        id: "script-\(file)", name: comment("name", in: source) ?? String(file.prefix { $0 != "." }),
        kind: .script, icon: .emoji(comment("icon", in: source) ?? "💻"),
        action: file.hasSuffix(".sh") ? .shell(source) : .appleScript(source))
    }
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
