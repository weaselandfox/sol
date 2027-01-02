// What Sol does with config.json and state.json: loading, saving, and never losing what the user has in
// them. On real files in a folder of its own per test.

import Foundation
import Testing

@testable import SolCore

private func json(_ text: String) -> JSON { try! JSON(text: text) }

private func with(_ text: String, _ changes: [String: String?]) -> String {
  var object = json(text).object!
  for (key, value) in changes { object[key] = value.map(json) }
  return JSON.object(object).text()
}

private let wiki = ##"{"id":"wiki","name":"Wiki","icon":"Book","color":"#5e6ad2","text":"https://wiki.example.com","type":"CUSTOM"}"##
private let byHand = with(wiki, ["id": #""hand""#, "name": #""By hand""#])
private let new = with(wiki, ["id": #""new""#, "name": #""New""#])
private let safari = "file:///Applications/Safari.app/"

/// Settings as a user has them, nothing at its default.
private let config = """
  {"firstTranslationLanguage":"nl","secondTranslationLanguage":"en","thirdTranslationLanguage":"fr",
  "globalShortcut":"control","showWindowOn":"screenWithCursor","launchAtLogin":false,"searchEngine":"custom",
  "emojiSkinTone":"medium","customSearchUrl":"https://search.example.com/?q=%s",
  "shortcuts":{"lock":"command+shift+l","wiki":"command+option+w"},"showInAppBrowserBookMarks":false,
  "hasDismissedGettingStarted":true,"customItems":[\(wiki)],"disabledItemIds":["airdrop"]}
  """
private let state = """
  {"frequencies":{"lock":3,"\(safari)":12.5},"selectionTimestamps":{"lock":1000,"\(safari)":2000},
  "openingTimestamps":{"lock":[500,1000],"\(safari)":[2000]},"history":["2+2","wiki"],
  "onboardingStep":"v1_completed","apps":[{"id":"\(safari)","type":"APPLICATION","url":"/Applications/Safari.app/",
  "name":"Safari","localizedName":"Safari","isRunning":false,"alias":"s"}],
  "emoji":{"frequentlyUsedEmojis":{"cp:1f600":4}}}
  """
/// `config` after an edit by hand.
private let edited = with(
  config,
  [
    "globalShortcut": #""command""#, "customItems": "[\(wiki),\(byHand)]",
    "shortcuts": #"{"lock":"command+shift+l","wiki":"command+option+w","hand":"command+option+h"}"#,
  ])
private let defaults = """
  {"firstTranslationLanguage":"en","secondTranslationLanguage":"de","thirdTranslationLanguage":null,
  "globalShortcut":"option","showWindowOn":"screenWithFrontmost","launchAtLogin":true,"searchEngine":"google",
  "emojiSkinTone":"default","customSearchUrl":"https://google.com/search?q=%s",
  "shortcuts":{"lock":"command+option+q","emoji_picker":"command+control+space"},"showInAppBrowserBookMarks":true,
  "hasDismissedGettingStarted":false,"customItems":[],"disabledItemIds":[]}
  """
private let broken = #"{ "searchEngine": "bing", "customItems": [ oops"#

/// Sol as far as its files go: it loads them at launch and when it opens, and saves each change.
private final class Sol {
  let folder = FileManager.default.temporaryDirectory.appending(path: "sol-\(UUID().uuidString)")
  private var files: SavedFiles!
  private(set) var told: [String] = []
  private(set) var launch: SavedFiles.Loaded!
  var settings = Settings() { didSet { files.save(settings) } }
  var memory = Memory() { didSet { files.save(memory) } }

  init(config: String? = nil, state: String? = nil, launching: Bool = true) {
    try! FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
    if let config { write("config.json", config) }
    if let state { write("state.json", state) }
    if launching { start() }
  }

  deinit {
    allowCopies(true)
    try? FileManager.default.removeItem(at: folder)
  }

  func start() {
    told = []
    files = SavedFiles(folder: folder, now: { Date(timeIntervalSince1970: 1_797_674_400) }, tell: { [unowned self] in told.append($0) })
    launch = files.load()
    (settings, memory) = (launch.settings, launch.memory)
  }

  func open(openLink: QuickLink? = nil) {
    guard files.haveChanged else { return }
    let loaded = files.load(over: (settings, memory), isAsked: false, openLink: openLink)
    (settings, memory) = (loaded.settings, loaded.memory)
  }

  func reload() {
    let loaded = files.load(over: (settings, memory))
    (settings, memory) = (loaded.settings, loaded.memory)
  }

  func write(_ name: String, _ text: String) { try! Data(text.utf8).write(to: folder.appending(path: name)) }
  func text(_ name: String) -> String? { try? String(contentsOf: folder.appending(path: name), encoding: .utf8) }
  func json(_ name: String) -> JSON? { text(name).flatMap { try? JSON(text: $0) } }
  func remove(_ name: String) { try! FileManager.default.removeItem(at: folder.appending(path: name)) }
  func copies(_ name: String) -> [String] {
    try! FileManager.default.contentsOfDirectory(atPath: folder.path)
      .filter { $0.hasPrefix("\(name).backup-") }.sorted().map { text($0)! }
  }
  func setMode(_ mode: Int, _ path: String) {
    try! FileManager.default.setAttributes([.posixPermissions: mode], ofItemAtPath: folder.appending(path: path).path)
  }
  /// Nothing can be added to the folder, so config.json moves to one where it can still be written.
  func allowCopies(_ allow: Bool) {
    if !allow {
      for name in ["config.json", "state.json"] where text(name) != nil {
        let real = folder.appending(path: "real")
        try? FileManager.default.createDirectory(at: real, withIntermediateDirectories: true)
        try! FileManager.default.moveItem(at: folder.appending(path: name), to: real.appending(path: name))
        try! FileManager.default.createSymbolicLink(atPath: folder.appending(path: name).path, withDestinationPath: "real/\(name)")
      }
    }
    setMode(allow ? 0o700 : 0o500, "")
  }
  /// Neither file can be written: both are in a folder that can't be changed.
  func allowWrites(_ allow: Bool) { setMode(allow ? 0o700 : 0o500, "") }

  func link(_ text: String) -> QuickLink { QuickLink(try! JSON(text: text))! }
}

@Suite struct Loading {
  @Test func withoutFilesItStartsWithTheDefaults() {
    let sol = Sol()
    #expect(sol.launch.isFirstLaunch && !sol.launch.hasSettings)
    #expect(sol.settings == Settings())
    #expect(sol.json("config.json") == json(defaults))
    #expect(sol.memory.onboarding == .start)
    #expect(sol.told.isEmpty)
  }

  @Test func filesInUseLoadAsTheyAreAndStayAsTheyAre() {
    let sol = Sol(config: config, state: state)
    #expect(!sol.launch.isFirstLaunch)
    #expect(sol.settings.searchEngine == .custom && sol.settings.mainShortcut == .control)
    #expect(sol.settings.skinTone == .medium && sol.settings.thirdLanguage == "fr")
    #expect(sol.settings.quickLinks.map(\.name) == ["Wiki"])
    #expect(sol.memory.usage.frequencies == ["lock": 3, safari: 12.5])
    #expect(sol.memory.history == ["2+2", "wiki"])
    #expect(sol.memory.emojiUses == ["😀": 4])
    #expect(sol.memory.apps == [.init(id: safari, name: "Safari", localizedName: "Safari")])
    #expect(sol.text("config.json") == config)
    #expect(sol.text("state.json") == state)
  }

  @Test func anOldConfigThatHoldsEverythingIsSplit() {
    let history = (0..<600).map { "\"search \($0)\"" }.joined(separator: ",")
    let old = """
      {"globalShortcut":"command","launchAtLogin":false,"note":"from a feature that is gone",
      "customItems":[{"name":"No id yet","text":"https://example.com","type":"CUSTOM"}],
      "shortcuts":{"lock":"⌘+⌥+l","agenda":"cmd+shift+a","emoji_picker":""},
      "frequencies":{"lock":400,"sleep":100},"history":[\(history)],"onboardingStep":"v1_skipped",
      "emoji":{"frequentlyUsedEmojis":{"😀":2,"not an emoji":1}}}
      """
    let sol = Sol(config: old, state: #"{"frequencies":{"lock":200,"sleep":50,"broken":null}}"#)
    #expect(sol.settings.mainShortcut == .command)
    #expect(sol.settings.shortcuts == ["lock": "command+option+l", "emoji_picker": ""])
    #expect(!sol.settings.quickLinks[0].id.isEmpty)
    #expect(sol.memory.usage.frequencies == ["lock": 100, "sleep": 25])  // state.json wins
    #expect(sol.memory.history.count == 500 && sol.memory.history.last == "search 599")
    #expect(sol.memory.emojiUses == ["😀": 2])

    let saved = sol.json("config.json")!.object!
    for key in ["frequencies", "history", "onboardingStep", "emoji"] {
      #expect(saved[key] == nil)
      #expect(sol.json("state.json")?.object?[key] != nil)
    }
    #expect(saved["note"] == .string("from a feature that is gone"))
    #expect(saved["customItems"]?.array?[0].object?["id"]?.string == sol.settings.quickLinks[0].id)
    #expect(sol.told.isEmpty)
    #expect(sol.copies("config") == [old])  // its frequencies are dropped
  }

  @Test func aLinkWithoutIDGetsTheSameOneUntilItIsSaved() {
    let link = JSON.Object(#"{"name":"Docs","text":"https://example.com"}"#)
    let links = QuickLink.withIDs([QuickLink(.object(link))!, QuickLink(.object(link))!])
    #expect(links == QuickLink.withIDs([QuickLink(.object(link))!, QuickLink(.object(link))!]))
    #expect(Set(links.map(\.id)).count == 2)
    // As the app in React Native makes it
    #expect(links[0].id == "e4b0ca7c-651b-50ac-80bc-1f86719ad734")
  }
}

@Suite struct Unreadable {
  @Test(arguments: [broken, "", "[]", #"{"a":"\ud800"}"#])
  func aConfigThatCantBeReadStaysWithACopy(text: String) {
    let sol = Sol(config: text, state: state)
    #expect(!sol.launch.isConfigReadable && !sol.launch.isFirstLaunch)
    #expect(sol.settings == Settings())
    #expect(sol.copies("config") == [text])
    #expect(sol.told.count == 1 && sol.told[0].contains("config.json"))

    sol.open()
    sol.settings.searchEngine = .duckduckgo
    sol.memory.remember("new")
    #expect(sol.text("config.json") == text)
    #expect(sol.memory.history.contains("new") && sol.text("state.json")!.contains("new"))
    sol.start()
    #expect(sol.copies("config") == [text])  // the same file, the same copy
  }

  @Test func onceRepairedItLoadsAndIsSavedAgain() {
    let sol = Sol(config: broken)
    sol.write("config.json", config)
    sol.reload()
    sol.settings.searchEngine = .bing
    #expect(sol.json("config.json") == json(with(config, ["searchEngine": #""bing""#])))
  }

  @Test func repairedButNotLoadedItOnlyGetsWhatChangedInSol() {
    let sol = Sol(config: broken)
    sol.write("config.json", config)
    sol.settings.firstLanguage = "it"
    #expect(sol.json("config.json") == json(with(config, ["firstTranslationLanguage": #""it""#])))
  }

  @Test func aReloadWithAMistakeInTheFileKeepsTheSettings() {
    let sol = Sol(config: config, state: state)
    let before = sol.settings
    sol.write("config.json", broken)
    sol.reload()
    sol.reload()
    #expect(sol.settings == before)
    #expect(sol.text("config.json") == broken)
    #expect(sol.told.count == 2)  // asked twice
  }

  @Test func aStateThatCantBeReadIsCopiedThenStartedAnew() {
    let sol = Sol(config: config, state: "{ half")
    #expect(sol.copies("state") == ["{ half"])
    #expect(sol.told.count == 1 && sol.told[0].contains("state.json"))
    sol.memory.remember("again")
    #expect(sol.json("state.json")?.object?["history"] == json(#"["again"]"#))
  }

  @Test func aStateThatBreaksWhileSolRunsIsWrittenAgainWithAllSolKnows() {
    let sol = Sol(config: config, state: state)
    sol.write("state.json", "{ half")
    sol.memory.remember("new")
    #expect(sol.copies("state") == ["{ half"])
    #expect(sol.json("state.json") == json(with(state, ["history": #"["2+2","wiki","new"]"#])))
  }

  @Test func filesThatCantEvenBeCopiedAreLeftAlone() {
    let sol = Sol(config: config, state: state, launching: false)
    sol.setMode(0, "config.json")
    sol.setMode(0, "state.json")
    sol.start()
    sol.memory.remember("new")
    sol.settings.searchEngine = .bing
    sol.setMode(0o600, "config.json")
    sol.setMode(0o600, "state.json")
    #expect(sol.text("config.json") == config && sol.text("state.json") == state)
    #expect(sol.told.count == 1)
    #expect(sol.told[0].contains("config.json") && sol.told[0].contains("state.json"))
  }
}

@Suite struct WrongValues {
  @Test(arguments: [
    ("firstTranslationLanguage", "1"), ("thirdTranslationLanguage", "false"), ("globalShortcut", #""shift""#),
    ("showWindowOn", #""nowhere""#), ("launchAtLogin", #""yes""#), ("searchEngine", #""altavista""#),
    ("emojiSkinTone", "3"), ("customSearchUrl", "{}"), ("shortcuts", #"["command+l"]"#),
    ("showInAppBrowserBookMarks", "0"), ("hasDismissedGettingStarted", #""no""#), ("customItems", "{}"),
    ("disabledItemIds", "[1]"),
  ])
  func onlyThatOneGetsItsDefaultAndTheOldFileIsKept(key: String, value: String) {
    let original = with(config, [key: value])
    let sol = Sol(config: original, state: state)
    let expected = with(config, [key: json(defaults).object![key]!.text()])
    #expect(sol.json("config.json") == json(expected))
    #expect(sol.copies("config") == [original])
    #expect(sol.told.count == 1 && sol.told[0].contains(key))
    sol.settings.secondLanguage = "es"
    #expect(sol.json("config.json") == json(with(expected, ["secondTranslationLanguage": #""es""#])))
  }

  @Test(arguments: [
    ("frequencies", "[]"), ("selectionTimestamps", #""x""#), ("openingTimestamps", "3"), ("history", "[1]"),
    ("onboardingStep", "5"), ("apps", "[null]"), ("emoji", #"{"frequentlyUsedEmojis":5}"#),
  ])
  func inTheStateToo(key: String, value: String) {
    let original = with(state, [key: value])
    let sol = Sol(config: config, state: original)
    #expect(sol.copies("state") == [original])
    #expect(sol.told.count == 1 && sol.told[0].contains(key))
    sol.memory.remember("new")
    var saved = sol.json("state.json")!.object!
    var others = json(state).object!
    #expect(saved["history"]?.array?.last == .string("new"))
    for key in [key, "history"] { (saved[key], others[key]) = (nil, nil) }
    #expect(saved == others)
  }

  @Test(arguments: [
    ("shortcuts", #"{"lock":null,"wiki":"command+option+w"}"#, #"{"wiki":"command+option+w"}"#),
    ("customItems", "[\(wiki),null,\(with(wiki, ["name": "7"])),\(new)]", "[\(wiki),\(new)]"),
    ("disabledItemIds", #"["airdrop",1]"#, #"["airdrop"]"#),
  ])
  func oneWrongEntryIsLeftOutAlone(key: String, value: String, kept: String) {
    let original = with(config, [key: value])
    let sol = Sol(config: original, state: state)
    #expect(sol.json("config.json") == json(with(config, [key: kept])))
    #expect(sol.copies("config") == [original])
    #expect(sol.told.count == 1 && sol.told[0].contains(key))
  }

  @Test func nullMeansNotSet() {
    let sol = Sol(config: with(config, ["customSearchUrl": "null", "shortcuts": "null"]), state: state)
    #expect(sol.settings.customSearchURL == Settings().customSearchURL)
    #expect(sol.settings.shortcuts == Shortcut.defaults)
    #expect(sol.told.isEmpty && sol.copies("config").isEmpty)
  }

  @Test func withoutACopyItStaysInTheFile() {
    let sol = Sol(config: config, state: with(state, ["emoji": #"{"frequentlyUsedEmojis":5}"#]), launching: false)
    sol.allowCopies(false)
    sol.start()
    sol.memory.remember("new")
    // A file in a folder that can be changed, so this one is saved.
    #expect(sol.json("state.json")?.object?["history"]?.array?.last == .string("new"))
    #expect(sol.json("state.json")?.object?["emoji"] == json(#"{"frequentlyUsedEmojis":5}"#))
  }
}

@Suite struct Saving {
  @Test func openingLoadsAnEditByHandAndWritesNothingAndTheNextChangeKeepsIt() {
    let sol = Sol(config: config, state: state)
    sol.write("config.json", edited)
    sol.open()
    #expect(sol.settings.mainShortcut == .command)
    #expect(sol.text("config.json") == edited)
    sol.settings.quickLinks.append(sol.link(new))
    #expect(sol.json("config.json") == json(with(edited, ["customItems": "[\(wiki),\(byHand),\(new)]"])))
    #expect(sol.copies("config").isEmpty && sol.told.isEmpty)
  }

  @Test func openingLeavesAFileAsItIsAlsoIfSolWouldCompleteIt() {
    let sol = Sol(config: config, state: state)
    let text = #"{"customItems":[{"name":"No id","text":"https://example.com"},5]}"#
    sol.write("config.json", text)
    sol.open()
    #expect(sol.text("config.json") == text)
    sol.settings.searchEngine = .bing
    let saved = sol.json("config.json")!.object!
    #expect(saved["searchEngine"] == .string("bing") && saved["firstTranslationLanguage"] == .string("en"))
    #expect(saved["customItems"]?.array?.count == 1)
    #expect(sol.copies("config") == [text])
  }

  @Test func aFileThatBreaksWhileSolRunsIsToldOnce() {
    let sol = Sol(config: config, state: state)
    sol.write("config.json", broken)
    for engine in [SearchEngine.google, .bing, .google] {
      sol.open()
      sol.settings.searchEngine = engine
    }
    #expect(sol.told.count == 1)
    #expect(sol.text("config.json") == broken)
    #expect(sol.copies("config") == [broken])
    sol.write("config.json", edited)
    sol.open()
    #expect(sol.settings.quickLinks.count == 2)
  }

  @Test func theSameSettingChangedByHandAndInSolIsSolsWithACopy() {
    let sol = Sol(config: config, state: state)
    sol.write("config.json", edited)
    sol.settings.quickLinks.append(sol.link(new))
    #expect(sol.json("config.json") == json(with(edited, ["customItems": "[\(wiki),\(new)]"])))
    #expect(sol.copies("config") == [edited])
    #expect(sol.told.count == 1 && sol.told[0].contains("customItems"))
    sol.open()  // what was only changed by hand loads now
    #expect(sol.settings.mainShortcut == .command && sol.settings.shortcuts["hand"] != nil)
  }

  @Test func withoutACopyASettingChangedByHandIsntReplaced() {
    let sol = Sol(config: config, state: state)
    sol.write("config.json", edited)
    sol.allowCopies(false)
    sol.settings.quickLinks.append(sol.link(new))
    #expect(sol.text("config.json") == edited)
    #expect(sol.told.count == 1 && sol.told[0].contains("customItems"))
  }

  @Test func aBrokenConfigRepairedWhileSolIsOpenGetsNoDefaults() {
    let sol = Sol(config: broken, state: state)
    sol.write("config.json", edited)
    sol.settings.quickLinks.append(sol.link(new))
    #expect(sol.json("config.json") == json(with(edited, ["customItems": "[\(new)]"])))
    #expect(sol.copies("config").contains(edited))
    #expect(sol.told.count == 2)
  }

  @Test func aFileThatCantBeWrittenIsToldOnceUntilItCan() {
    let sol = Sol(config: config, state: state)
    sol.allowWrites(false)
    sol.settings.searchEngine = .bing
    sol.settings.searchEngine = .google
    #expect(sol.told == ["config.json can't be written, so Sol's changes aren't saved."])
    #expect(sol.text("config.json") == config)
    sol.allowWrites(true)
    sol.settings.firstLanguage = "it"
    let both: [String: String?] = ["searchEngine": #""google""#, "firstTranslationLanguage": #""it""#]
    #expect(sol.json("config.json") == json(with(config, both)))
    sol.allowWrites(false)
    sol.settings.searchEngine = .bing
    #expect(sol.told.count == 2)
  }

  @Test func anOldConfigPutBackIsCopiedBeforeItsOldValuesMakeWay() {
    let old = with(config, ["history": #"["old"]"#, "frequencies": #"{"lock":9}"#])
    for canCopy in [true, false] {
      let sol = Sol(config: config, state: state)
      sol.write("config.json", old)
      if !canCopy { sol.allowCopies(false) }
      sol.open()
      #expect(sol.copies("config") == (canCopy ? [old] : []))
      #expect(sol.json("config.json") == json(canCopy ? config : old))
      #expect(sol.memory.history == ["2+2", "wiki"])
    }
  }

  @Test func aChangeLeavesOtherEditsAlone() {
    let sol = Sol(config: config, state: state)
    let edits: [String: String?] = ["searchEngine": #""bing""#, "mine": "1.50"]
    sol.write("config.json", with(config, edits))
    sol.settings.firstLanguage = "it"
    #expect(sol.json("config.json") == json(with(config, edits.merging(["firstTranslationLanguage": #""it""#]) { $1 })))
    #expect(sol.text("config.json")!.contains("1.50"))
  }

  @Test func aDeletedFileComesBackCompleteWithTheNextChange() {
    let sol = Sol(config: config, state: state)
    sol.remove("config.json")
    sol.reload()
    #expect(sol.settings.searchEngine == .custom)
    sol.remove("config.json")
    sol.settings.searchEngine = .bing
    #expect(sol.json("config.json") == json(with(config, ["searchEngine": #""bing""#])))
  }

  @Test func theFileIsForTheUserAloneAndALinkToItStays() throws {
    let sol = Sol(config: config, state: state)
    sol.allowCopies(false)  // moves the files, with links in their place
    sol.settings.searchEngine = .bing
    let link = sol.folder.appending(path: "config.json").path
    #expect(try FileManager.default.destinationOfSymbolicLink(atPath: link) == "real/config.json")
    let attributes = try FileManager.default.attributesOfItem(atPath: sol.folder.appending(path: "real/config.json").path)
    #expect(attributes[.posixPermissions] as? Int == 0o600)
    #expect(sol.text("config.json")!.contains("bing"))
  }

  @Test func theNewestFiveCopiesStayAndThoseOfTheUser() {
    let sol = Sol(config: config, state: state)
    sol.write("config.backup-mine.json", "mine")
    for number in 0..<7 {
      sol.write("config.json", "broken \(number)")
      sol.reload()
    }
    #expect(sol.copies("config").count == 6)
    #expect(sol.copies("config").contains("mine") && sol.copies("config").contains("broken 6"))
  }
}

@Suite struct ShortcutsOfDeletedLinks {
  static let uuid = "3f0c6b1e-8a52-4c1d-9e0f-1a2b3c4d5e6f"
  static let timed = "\(String(Int(Date().timeIntervalSince1970 * 1000), radix: 36))-k3j9x0q2abc"
  static let kept = [
    "lock": "command+1", "emoji_picker": "", safari: "command+2", "file:///Applications/Gone.app/": "command+3",
    "script-gone.sh": "command+4", "chrome:0a000000-0000-4000-8000-000000000001": "command+5",
    "Docs_chrome_3": "command+6", "my-wiki": "command+7", "0.7234501928374651": "command+0",
    "meetings-standup": "command+8",  // reads as a time, but not one Sol made ids at
  ]

  private func launch(links: String?) -> Sol {
    let all = Self.kept.merging([Self.uuid: "command+8", Self.timed: "command+9"]) { $1 }
    return Sol(config: with(config, ["shortcuts": JSON.object(all, JSON.string).text(), "customItems": links]), state: state)
  }

  @Test func goAtLaunchAndThoseOfAnythingElseStay() {
    #expect(launch(links: "[\(wiki)]").settings.shortcuts == Self.kept)
  }

  @Test(arguments: [
    "[\(with(wiki, ["id": "\"\(uuid)\""])),\(with(wiki, ["id": "\"\(timed)\""]))]",
    "[\(wiki),\(with(wiki, ["id": "\"\(uuid)\"", "name": "7"]))]", #"{"links":[]}"#, nil,
  ])
  func stayIfTheirLinkIsOrMayBeThere(links: String?) {
    let shortcuts = launch(links: links).settings.shortcuts
    #expect(shortcuts[Self.uuid] == "command+8" && shortcuts[Self.timed] == "command+9")
  }

  @Test func stayWithTheLinkThatIsOpenInTheForm() {
    let link = with(wiki, ["id": "\"\(Self.uuid)\""])
    let sol = launch(links: "[\(link)]")
    sol.write("config.json", with(sol.text("config.json")!, ["customItems": "[]"]))
    sol.open(openLink: sol.link(link))
    #expect(sol.settings.shortcuts[Self.uuid] == "command+8")
  }
}

@Suite struct JSONTests {
  @Test(arguments: [
    #"{"b":1,"a":[1.10,-0,2e5,true,false,null,"é😀\n\"\\"]}"#, "[]", "{}", "\"\"", "12345678901234567890123",
  ])
  func staysAsWritten(text: String) throws { #expect(try JSON(text: text).text(indented: false) == text) }

  @Test(arguments: [
    "", "{", "[1,]", "{\"a\":1,}", "01", "+1", "1.", ".5", "nul", "'a'", "\"\n\"", "\"\\x\"", "{\"a\" 1}", "1 2", "NaN",
    "\"\\ud800\"", String(repeating: "[", count: 5000),
  ])
  func isntJSON(text: String) { #expect(throws: JSON.Invalid.self) { try JSON(text: text) } }

  @Test func isWrittenWithTwoSpaces() throws {
    #expect(try JSON(text: #" {"a":[1,{"b":[]}] } "#).text() == "{\n  \"a\": [\n    1,\n    {\n      \"b\": []\n    }\n  ]\n}")
  }

  @Test func theOrderOfKeysDoesntCount() { #expect(json(#"{"a":1,"b":2.0}"#) == json(#"{"b":2,"a":1}"#)) }
}

extension JSON.Object {
  fileprivate init(_ text: String) { self = json(text).object! }
}
