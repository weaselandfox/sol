import SolCore
import SwiftUI

extension AppModel {
  /// Returns whether Sol handled the key; if not, it goes to the text field.
  func press(_ event: NSEvent) -> Bool {
    guard let key = Self.key(of: event) else { return false }
    let (isRepeat, modifiers) = (event.isARepeat, event.modifierFlags)
    if question != nil {
      if modifiers.contains(.command), key == "q" { return false }
      return answerQuestion(key, isRepeat: isRepeat)
    }
    if recorder.state != nil, key == .escape {
      recorder.close()
      return true
    }

    switch key {
    case .return:
      if !isRepeat { enter(modifiers) }
    case .escape:
      // Holding the Escape that closed a question must not close what is behind it too.
      if isRepeat, escapeClosedQuestion { break }
      escapeClosedQuestion = false
      escape()
    case .upArrow: up()
    case .downArrow: down()
    case "j" where modifiers.contains(.control), "n" where modifiers.contains(.control): down()
    case "k" where modifiers.contains(.control), "p" where modifiers.contains(.control): up()
    case .leftArrow where screen == .emoji: left()
    case .leftArrow where screen == .translation: up()
    case .rightArrow where screen == .emoji:
      if !emoji.isEmpty { selected = (selected + 1) % emoji.count }
    case .rightArrow where screen == .translation: down()
    case .tab: form?.isInLink.toggle()
    case "\u{7F}" where modifiers.contains(.shift):  // ⌫; `.delete` is another character
      guard let link = selectedLink else { return false }
      ask("Delete \"\(link.name)\"") { self.delete(link) }
    case "e" where modifiers.contains(.command):
      guard let link = selectedLink else { return false }
      openForm(link)
    case "," where modifiers.contains(.command): go(to: .settings(.general))
    default: return modifiers.contains(.command) && "123456789".contains(key.character)
    }
    return true
  }

  private static func key(of event: NSEvent) -> KeyEquivalent? {
    guard let character = event.charactersIgnoringModifiers?.first else { return nil }
    switch character {
    case "\u{3}": return .return  // on the keypad
    case "\u{19}": return .tab  // with Shift
    case _ where character.isLetter && !event.modifierFlags.isDisjoint(with: [.command, .control]):
      // What the key is with ⌘: a Latin letter, also on a Russian or Greek keyboard
      return (event.characters(byApplyingModifiers: .command)?.first ?? character).lowercased().first.map { KeyEquivalent($0) }
    default: return KeyEquivalent(character)
    }
  }

  private func answerQuestion(_ key: KeyEquivalent, isRepeat: Bool) -> Bool {
    switch key {
    case .return where !isRepeat: proceed()
    case .escape:
      question = nil
      escapeClosedQuestion = true
    default: break
    }
    return true  // what is behind the question stays as it is
  }

  private func escape() {
    switch screen {
    case .search, .emoji: PanelManager.shared.hide()
    default: leave()
    }
  }

  /// Back to the search.
  func leave() {
    if screen == .quickLink { form = nil }
    translating?.cancel()
    translations = nil
    screen = .search
    setQuery("")
  }

  private func down() {
    switch screen {
    case .search: selected = min(selected + 1, max(results.count - 1, 0))
    case .emoji: selected = selected + Self.columns < emoji.count ? selected + Self.columns : selected % Self.columns
    case .translation:
      if case .done(let texts) = translations { selected = (selected + 1) % texts.count }
    case .onboarding: moveShortcut(by: 1)
    case .quickLink, .settings: break
    }
  }

  private func up() {
    switch screen {
    case .search:
      // Never over typed text; again Up goes on to older queries
      let history = memory.history
      guard selected == 0, !history.isEmpty, query.isEmpty || query == recalled else {
        selected = max(selected - 1, 0)
        return
      }
      if query != recalled { historyPosition = 0 }  // from an emptied field, the last query again
      setQuery(history[history.count - 1 - historyPosition])
      recalled = query
      historyPosition = min(historyPosition + 1, history.count - 1)
    case .emoji: selected = max(selected - Self.columns, 0)
    case .translation: selected = max(selected - 1, 0)
    case .onboarding: moveShortcut(by: -1)
    case .quickLink, .settings: break
    }
  }

  private func left() {
    guard !emoji.isEmpty else { return }
    selected = selected == 0 ? min(emoji.count, Self.columns) - 1 : selected - 1
  }

  private func moveShortcut(by step: Int) {
    let all = Settings.MainShortcut.allCases
    guard memory.onboarding == .shortcut, let now = all.firstIndex(of: settings.mainShortcut),
      all.indices.contains(now + step)
    else { return }
    settings.mainShortcut = all[now + step]
  }

  private func enter(_ modifiers: NSEvent.ModifierFlags) {
    historyPosition = 0
    switch screen {
    case .search: enterInSearch(modifiers)
    case .emoji:
      if emoji.indices.contains(selected) { use(emoji[selected], modifiers) }
    case .translation: enterInTranslation()
    case .onboarding: continueOnboarding(modifiers)
    case .quickLink, .settings: break
    }
  }

  private func enterInSearch(_ modifiers: NSEvent.ModifierFlags) {
    if isEmojiMode {  // every Enter is about the selected emoji, if any
      guard emoji.indices.contains(selected) else { return }
      memory.remember(query)
      return use(emoji[selected], modifiers)
    }
    if query.isEmpty { return useBar() }
    memory.remember(query)
    if modifiers.contains(.shift) { return translate() }
    if modifiers.contains(.command) || results.isEmpty { return searchWeb() }
    guard let current else { return }
    if current.kind == .answer, let answer { return copy(answer.copied, toast: "Copied to clipboard") }
    memory.usage.open(id: current.id, name: current.name, at: Clock.milliseconds)
    if !current.keepsOpen { PanelManager.shared.hide() }
    run(current)
  }

  /// A click on a row or an emoji uses it.
  func click(_ index: Int) {
    guard question == nil else { return }
    selected = index
    enter([])
  }

  /// What the bar under an empty search offers.
  func useBar() {
    if isMissingAccess { return go(to: .settings(.access)) }
    if settings.hasDismissedGettingStarted { return }
    System.open(url: "https://sol.ospfranco.com/getting_started")
    PanelManager.shared.hide()
    settings.hasDismissedGettingStarted = true
  }

  private func continueOnboarding(_ modifiers: NSEvent.ModifierFlags) {
    switch memory.onboarding {
    case .start: memory.onboarding = .shortcut
    case .shortcut where modifiers.contains(.shift):
      System.open(url: "/System/Library/PreferencePanes/Keyboard.prefPane")
    case .shortcut: memory.onboarding = .quickActions
    case .quickActions, .skipped, .completed:
      memory.onboarding = .completed
      leave()
    }
  }

  // MARK: Asking first

  func ask(_ title: String, _ proceed: @escaping () -> Void) { question = Question(title: title, proceed: proceed) }

  func proceed() {
    let question = question
    self.question = nil
    question?.proceed()
  }
}
