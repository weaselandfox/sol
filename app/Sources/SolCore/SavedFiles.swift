import Foundation

/// config.json and state.json: loading, saving, and never losing what the user has in them.
///
/// The user may edit both while Sol runs. Sol writes only the values that changed in Sol itself, so an edit
/// by hand stays; it keeps a copy before anything gets lost, and leaves a config.json that it can't read alone.
public final class SavedFiles {
  public struct Loaded {
    public var settings: Settings
    public var memory: Memory
    public let isConfigReadable: Bool
    public let hasSettings: Bool
    public let isFirstLaunch: Bool
  }

  private enum File: String, CaseIterable { case state = "state.json", config = "config.json" }

  /// What is in a file, which may hold anything.
  private enum Contents {
    case missing
    /// It is there, but isn't a JSON object or can't be read.
    case unreadable
    case object(JSON.Object)

    var object: JSON.Object? { if case .object(let object) = self { object } else { nil } }
  }

  /// A file as Sol last read or wrote it: what Sol compares with to see who changed what.
  private struct Seen {
    /// Nil if the file holds edits by hand that Sol hasn't loaded.
    var text: FileText?
    var values: [String: JSON] = [:]
    /// The values Sol started from: what it loaded or last saved.
    var started: [String: JSON] = [:]
  }

  private let folder: URL
  private let now: () -> Date
  /// Tells the user about problems, each once until it is over.
  private let tell: (String) -> Void
  private var seen: [File: Seen] = [:]
  private var told: Set<String> = []
  private var isLoaded = false
  /// After a load because Sol opened: nothing is written until something changes in Sol.
  private var waitsForChange = false

  public init(folder: URL, now: @escaping () -> Date, tell: @escaping (String) -> Void) {
    (self.folder, self.now, self.tell) = (folder, now, tell)
  }

  private func url(_ file: File) -> URL { folder.appending(path: file.rawValue) }

  /// Whether a file is not as Sol last read or wrote it.
  public var haveChanged: Bool { File.allCases.contains { FileText(at: url($0)) != seen[$0]?.text } }

  // MARK: Loading

  /// Reads both files. A value that isn't set gets its default, and so does one of the wrong type, after a
  /// copy of the file. What a file that isn't there or can't be read would hold comes from `current`;
  /// without it, at launch, those are the defaults too.
  /// - Parameter isAsked: tell about every problem, also those already told. Not asked: Sol opened, which
  ///   by itself writes nothing.
  /// - Parameter openLink: the quick link that is open in the form, which may put it back.
  public func load(
    over current: (settings: Settings, memory: Memory)? = nil, isAsked: Bool = true, openLink: QuickLink? = nil
  ) -> Loaded {
    isLoaded = true
    waitsForChange = !isAsked
    if isAsked { told = [] }
    if current == nil { seen = [:] }
    var problems: [String] = []
    let configFile = open(.config, &problems)
    let stateFile = open(.state, &problems)
    seen[.config, default: Seen()].text = configFile.text
    seen[.state, default: Seen()].text = stateFile.text
    let (config, state) = moveOldState(configFile.contents, stateFile.contents)

    let isComplete = { (lost: [String]) in config.object?["customItems"]?.array != nil && !lost.contains("customItems") }
    let memory = read(.state, state, over: current?.memory, &problems)
    var (settings, lost) = read(.config, config, over: current?.settings, &problems)
    // Only with the whole list of links is one that isn't in it deleted.
    if isComplete(lost) {
      settings.shortcuts = QuickLink.withoutDeleted(
        settings.shortcuts, links: settings.quickLinks + [openLink].compactMap(\.self))
    }
    report(problems)

    let isConfigReadable = if case .unreadable = config { false } else { true }
    let hasSettings = !isConfigReadable || Settings.values.contains { config.object?[$0.name] != nil }
    return Loaded(
      settings: settings, memory: memory.contents, isConfigReadable: isConfigReadable, hasSettings: hasSettings,
      isFirstLaunch: !hasSettings && !Memory.values.contains { state.object?[$0.name] != nil })
  }

  /// Reads a file that Sol may write next. One that can't be read is copied first. It stays unreadable,
  /// which means hands off, if there is no copy, and config.json always: that one is the user's to repair.
  private func open(_ file: File, _ problems: inout [String]) -> (text: FileText, contents: Contents) {
    let text = FileText(at: url(file))
    switch text {
    case .missing: return (text, .missing)
    case .text(let json):
      if let object = (try? JSON(text: json))?.object { return (text, .object(object)) }
    case .unreadable: break
    }
    let name = file.rawValue
    let copy = keepCopy(of: file)
    if file == .state, let copy {
      problems.append("\(name) can't be read. Sol starts a new one; the old one is now \(copy).")
      return (text, .missing)
    }
    problems.append(
      "\(name) can't be read, so Sol saves nothing in it until it is repaired."
        + (copy.map { "\nThere is a copy in \($0)." } ?? ""))
    return (text, .unreadable)
  }

  private func read<Values: SavedContents>(
    _ file: File, _ contents: Contents, over current: Values?, _ problems: inout [String]
  ) -> (contents: Values, lost: [String]) {
    seen[file, default: Seen()].values = [:]
    guard let object = contents.object else { return (current ?? Values(), []) }

    var values = Values()
    var wrong: [String] = []
    var incomplete: [String] = []
    for value in Values.values {
      let json = object[value.name]
      if let json, json != .null {
        var isIncomplete = false
        if !value.read(json, &values, &isIncomplete) { wrong.append(value.name) }
        if isIncomplete { incomplete.append(value.name) }
      }
      seen[file]?.started[value.name] = nil  // the first save tells
      seen[file]?.values[value.name] = json
    }

    let name = file.rawValue
    let lost = wrong + incomplete
    if lost.isEmpty {
      told = told.filter { !$0.hasPrefix(name) }  // that's over
      return (values, [])
    }
    let copy = keepCopy(of: file)
    var lines: [String] = []
    if !wrong.isEmpty {
      lines.append("\(name): Sol can't use what it has for \(wrong.joined(separator: ", ")), and uses the default.")
    }
    if !incomplete.isEmpty {
      lines.append("\(name): Sol leaves out the entries it can't use in \(incomplete.joined(separator: ", ")).")
    }
    if let copy { lines.append("The file as it was is in \(copy).") }
    problems.append(lines.joined(separator: "\n"))
    // Without a copy they stay in the file, as something that saving hasn't seen.
    if copy == nil { for name in lost { seen[file]?.values[name] = nil } }
    return (values, lost)
  }

  /// Sol once kept everything in config.json: what belongs in state.json moves there. What state.json has
  /// wins; if that drops another value, only after a copy of config.json.
  private func moveOldState(_ config: Contents, _ state: Contents) -> (config: Contents, state: Contents) {
    guard var settings = config.object else { return (config, state) }
    if case .unreadable = state { return (config, state) }
    let old = Memory.values.map(\.name).filter { settings[$0] != nil }
    if old.isEmpty { return (config, state) }

    let newer = state.object ?? JSON.Object()
    var all = JSON.Object()
    for name in old { all[name] = settings[name] }
    let isDropping = old.contains { newer[$0] != nil && newer[$0] != all[$0] }
    for (name, value) in newer.entries { all[name] = value }
    for name in old { settings[name] = nil }
    if isDropping, keepCopy(of: .config) == nil { return (config, .object(all)) }
    guard write(.state, all) else { return (config, .object(all)) }
    _ = write(.config, settings)
    return (.object(settings), .object(all))
  }

  // MARK: Saving

  public func save(_ settings: Settings) { save(.config, settings) }
  public func save(_ memory: Memory) { save(.state, memory) }

  /// Writes what changed in Sol. The rest of the file stays as it is on disk. If a value was changed there
  /// too, Sol's is saved, after a copy of the file.
  private func save<Values: SavedContents>(_ file: File, _ contents: Values) {
    // Before that, defaults would replace what is in the files.
    precondition(isLoaded, "\(file.rawValue) must be loaded before it is saved")
    var known = seen[file] ?? Seen()
    defer { seen[file] = known }
    let mine = Values.values.map { ($0.name, $0.write(contents)) }
    for (name, value) in mine where known.started[name] == nil { known.started[name] = value }
    if mine.allSatisfy({ known.values[$0] == $1 }) { return }
    if waitsForChange, mine.allSatisfy({ known.started[$0] == $1 }) { return }

    var problems: [String] = []
    defer { report(problems) }
    let (text, current) = open(file, &problems)
    var object = JSON.Object()
    var changes: [(String, JSON)] = []
    var clash: String?
    switch current {
    case .unreadable: return
    case .missing: changes = mine
    case .object(let found):
      object = found
      (changes, clash) = self.changes(file, found, mine, known, &problems)
    }
    guard !changes.isEmpty else { return }
    for (name, value) in changes {
      object[name] =
        if let new = value.object, let old = object[name]?.object { .object(new.ordered(as: old)) } else { value }
    }

    let isAsLoaded = text == known.text
    guard let written = writeFile(file, object) else {
      problems.append(cantWrite(file))
      return
    }
    for (name, value) in changes { (known.values[name], known.started[name]) = (value, value) }
    // It may also have what was changed by hand: the next time Sol opens, it loads that.
    known.text = isAsLoaded || text == .missing ? written : nil
    if let clash { problems.append(clash) }
  }

  /// Which of Sol's values must go into the file, and what to tell once they are in it.
  private func changes(
    _ file: File, _ object: JSON.Object, _ mine: [(String, JSON)], _ known: Seen, _ problems: inout [String]
  ) -> ([(String, JSON)], clash: String?) {
    var changes: [(String, JSON)] = []
    var clashes: [(String, JSON)] = []
    for (name, value) in mine {
      let now = object[name]
      if value == known.values[name] || value == now { continue }
      if now == nil || now == known.values[name] {
        changes.append((name, value))
      } else if value != known.started[name] {
        clashes.append((name, value))
      }  // else only the file changed
    }
    if clashes.isEmpty { return (changes, nil) }

    let names = clashes.map(\.0).joined(separator: ", ")
    guard let copy = keepCopy(of: file) else {
      problems.append("\(file.rawValue) was changed outside Sol and can't be copied, so Sol didn't save \(names).")
      return (changes, nil)
    }
    return (
      changes + clashes,
      "\(file.rawValue) was changed outside Sol, and so was \(names) in Sol. Sol's is saved; the file as it was is in \(copy)."
    )
  }

  private func cantWrite(_ file: File) -> String { "\(file.rawValue) can't be written, so Sol's changes aren't saved." }

  private func writeFile(_ file: File, _ object: JSON.Object) -> FileText? {
    let text = JSON.object(object).text()
    guard SavedFiles.write(text, to: url(file)) else { return nil }
    told.remove(cantWrite(file))  // that's over
    return .text(text)
  }

  private func write(_ file: File, _ object: JSON.Object) -> Bool {
    guard let text = writeFile(file, object) else { return false }
    seen[file, default: Seen()].text = text
    return true
  }

  private func report(_ problems: [String]) {
    let news = problems.filter { told.insert($0).inserted }
    if !news.isEmpty { tell(news.joined(separator: "\n")) }
  }

  // MARK: On disk

  /// Writes for the user only: state.json has the search history. For a symbolic link (settings kept in a
  /// folder of dotfiles, say) this writes what it points to, and the link stays.
  static func write(_ text: String, to url: URL) -> Bool {
    var target = url
    for _ in 0..<32 {  // as many links in a row as macOS follows
      guard let next = try? FileManager.default.destinationOfSymbolicLink(atPath: target.path) else { break }
      target =
        next.hasPrefix("/")
        ? URL(filePath: next) : target.deletingLastPathComponent().resolvingSymlinksInPath().appending(path: next)
    }
    do {
      try FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
      try Data(text.utf8).write(to: target, options: .atomic)
      try? FileManager.default.setAttributes([.posixPermissions: 0o600], ofItemAtPath: target.path)
      return true
    } catch {
      NSLog("%@", "Failed to write \(url.lastPathComponent): \(error)")
      return false
    }
  }

  // Only the names given below: a copy the user made and named is theirs.
  private static let copyName = Pattern(#"\.backup-\d{8}T\d{6}(-\d+)?\.json$"#)

  /// Keeps the file as it is now in a copy next to it, `config.backup-<time>.json`, unless one of the copies
  /// is the same; the newest five stay. Returns the copy's name, or nil if there is none.
  private func keepCopy(of file: File) -> String? {
    let files = FileManager.default
    let base = url(file).deletingPathExtension().lastPathComponent
    guard let data = files.contents(atPath: url(file).path), let names = try? files.contentsOfDirectory(atPath: folder.path)
    else { return nil }
    let copies = names.filter { $0.hasPrefix("\(base).backup-") && Self.copyName.matches($0) }.map { folder.appending(path: $0) }
    if let same = copies.first(where: { files.contents(atPath: $0.path) == data }) {
      // It counts as new again, so it isn't the next to go.
      try? files.setAttributes([.modificationDate: Date()], ofItemAtPath: same.path)
      return same.lastPathComponent
    }

    let time = now().ISO8601Format(.iso8601(timeZone: .gmt, dateSeparator: .omitted, timeSeparator: .omitted))
    var copy = folder.appending(path: "\(base).backup-\(time).json")
    var number = 2
    while files.fileExists(atPath: copy.path) {
      copy = folder.appending(path: "\(base).backup-\(time)-\(number).json")
      number += 1
    }
    guard files.createFile(atPath: copy.path, contents: data, attributes: [.posixPermissions: 0o600]),
      files.contents(atPath: copy.path) == data
    else {
      try? files.removeItem(at: copy)  // half a copy, on a full disk
      NSLog("%@", "Failed to copy \(file.rawValue)")
      return nil
    }
    let age = { (url: URL) in
      (try? files.attributesOfItem(atPath: url.path))?[.modificationDate] as? Date ?? .distantPast
    }
    for old in copies.sorted(by: { age($0) > age($1) }).dropFirst(4) { try? files.removeItem(at: old) }
    return copy.lastPathComponent
  }
}

/// A file's text, or why there is none.
private enum FileText: Equatable {
  case missing, unreadable
  case text(String)

  init(at url: URL) {
    guard let data = FileManager.default.contents(atPath: url.path) else {
      self = FileManager.default.fileExists(atPath: url.path) ? .unreadable : .missing
      return
    }
    // Strict: read leniently, a file that isn't UTF-8 would be saved damaged.
    self = String(data: data, encoding: .utf8).map(FileText.text) ?? .unreadable
  }
}
