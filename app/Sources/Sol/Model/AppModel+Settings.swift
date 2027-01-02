import SolCore
import SwiftUI

extension AppModel {
  // MARK: The files

  /// Takes over what the files hold: at launch, with defaults for the rest, when the user asks, or because
  /// they were changed by hand.
  /// - Parameter isAsked: the user asked; else Sol opened, which by itself writes nothing.
  func loadFiles(over current: (settings: Settings, memory: Memory)? = nil, isAsked: Bool = true) {
    var loaded = files.load(over: current, isAsked: isAsked, openLink: form?.original)
    if let current {
      loaded.memory.onboarding = current.memory.onboarding  // it may be on screen
      loaded.memory.apps = current.memory.apps  // the saved ones are only for the launch
    } else if loaded.hasSettings {
      loaded.memory.onboarding = .completed  // who has settings is past it
    }
    isLoading = true
    (settings, memory) = (loaded.settings, loaded.memory)
    isLoading = false

    GlobalShortcuts.register(main: settings.mainShortcut)
    registerItemShortcuts()
    if let current {
      updateIndex()
      if settings.opensAtLogin != current.settings.opensAtLogin { applyLoginItem(.edit) }
      Task { [weak self] in await self?.moveOldIDs() }  // edits can bring back ids from before
    } else {
      if !memory.onboarding.isDone { screen = .onboarding }
      // Not for a default that isn't the user's choice (yet)
      if loaded.isConfigReadable, !loaded.isFirstLaunch { applyLoginItem(.launch) }
    }
    // Last: the OS smoke test takes a written state.json as the sign that the shortcuts work (e2e/driver/os.ts).
    files.save(settings)
    files.save(memory)
  }

  func loadFilesIfChanged() {
    if files.haveChanged { loadFiles(over: (settings, memory), isAsked: false) }
  }

  /// The one place for what a changed setting means, wherever it is changed.
  func settingsChanged(from old: Settings) {
    files.save(settings)
    if settings.mainShortcut != old.mainShortcut { GlobalShortcuts.register(main: settings.mainShortcut) }
    if (settings.shortcuts, settings.disabled) != (old.shortcuts, old.disabled) { registerItemShortcuts() }
    if settings.quickLinks != old.quickLinks || settings.showsBookmarks != old.showsBookmarks
      || settings.disabled != old.disabled
    {
      updateIndex()
    }
  }

  // MARK: Shortcuts of items

  private func registerItemShortcuts() {
    GlobalShortcuts.register(items: settings.shortcuts.filter { !settings.disabled.contains($0.key) })
  }

  func restoreShortcuts() {
    settings.shortcuts = Shortcut.defaults
    registerItemShortcuts()  // also if nothing changed: another app may have let go of one
  }

  func pressShortcut(of id: String) {
    loadFilesIfChanged()
    updateScripts()
    guard let item = items.first(where: { $0.id == id }), !settings.disabled.contains(id) else { return }
    memory.usage.open(id: id, name: item.name, at: Clock.milliseconds)
    run(item)
    if item.keepsOpen { PanelManager.shared.show() }
  }

  /// Opens the recorder for the item's shortcut.
  func recordShortcut(of id: String) {
    recorder.open { [weak self] keys in
      self?.recorder.close(after: .seconds(2))
      self?.setShortcut(keys.joined(separator: "+"), of: id)
    }
  }

  /// Opens the recorder to look for the items with a shortcut.
  func recordShortcutFilter() {
    recorder.open { [weak self] keys in
      self?.recorder.close(after: .milliseconds(500))
      self?.shortcutFilter = Shortcut.normalize(keys.joined(separator: "+"))
    }
  }

  private func setShortcut(_ shortcut: String, of id: String) {
    let shortcut = Shortcut.normalize(shortcut)
    if settings.shortcuts.contains(where: { $0.value == shortcut && $0.key != id }) {
      return System.toast("Shortcut already exists", .error, for: .seconds(4))
    }
    settings.shortcuts[id] = shortcut
  }

  func setEnabled(_ isEnabled: Bool, _ id: String) {
    var settings = settings
    settings.disabled.removeAll { $0 == id }
    if !isEnabled {
      settings.disabled.append(id)
      settings.shortcuts[id] = nil
    }
    self.settings = settings
  }

  // MARK: Opening at login

  /// Whether macOS opens Sol at login: not always what the user chose.
  var opensAtLogin: Bool { loginItem.map { $0 == .enabled } ?? settings.opensAtLogin }

  var loginItemNote: String? {
    guard settings.opensAtLogin, !opensAtLogin else { return nil }
    return loginItem == .requiresApproval
      ? "Needs your approval in System Settings → General → Login Items"
      : "Not switched on: Sol tries that the next time it starts"
  }

  func setOpensAtLogin(_ isOn: Bool) {
    settings.opensAtLogin = isOn
    applyLoginItem(.choice)
  }

  enum LoginItemReason { case launch, edit, choice }

  /// Has macOS do what the setting says. The user's choice always asks. A launch or an edit by hand asks only
  /// if the status calls for it: a missing login item comes back, but one the user switched off in System
  /// Settings stays off. Whoever just chose it hears when macOS doesn't do it; after a launch only Settings
  /// shows that.
  private func applyLoginItem(_ reason: LoginItemReason) {
    let isWanted = settings.opensAtLogin
    changingLoginItem = Task { [weak self, before = changingLoginItem] in
      await before?.value
      var status = await LoginItem.status()
      var error: String?
      guard isWanted == self?.settings.opensAtLogin else { return }  // chosen anew meanwhile
      if reason == .choice || status.isRegistered != isWanted { (status, error) = await LoginItem.set(isWanted) }
      self?.loginItem = status
      if reason == .launch { return }
      if isWanted, status == .requiresApproval {
        System.toast(
          "To open Sol at login, allow it in System Settings → General → Login Items", .error, for: .seconds(10))
      } else if isWanted ? status != .enabled : status.isRegistered || error != nil {
        System.toast(
          "Could not switch \(isWanted ? "on" : "off") Open at login" + (error.map { ": \($0)" } ?? ""), .error,
          for: .seconds(10))
      }
    }
  }

  // MARK: Access

  /// Each hides Sol first: it would lie over macOS' question or System Settings.
  func requestAccessibility() {
    PanelManager.shared.hide()
    Task { [weak self] in
      await Access.requestAccessibility()
      self?.access = Access(location: self?.access.location ?? .notDetermined)
    }
  }

  func openDiskAccess() {
    PanelManager.shared.hide()
    Access.openSettings("AllFiles")
  }

  func requestLocation() {
    PanelManager.shared.hide()
    if access.location != .notDetermined { return Access.openSettings("LocationServices") }
    Task { [weak self] in
      await LocationAccess.shared.request()
      self?.access.location = LocationAccess.shared.status
    }
  }
}
