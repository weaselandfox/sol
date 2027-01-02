import Foundation

/// The pages of System Settings that Sol lists.
nonisolated enum SystemSettings {
  static func items() -> [Item] {
    let folders = [
      "/System/Library/PreferencePanes", "/Library/PreferencePanes",
      E2E.homeDirectory.appending(path: "Library/PreferencePanes").path,
    ]
    return folders.flatMap(panes) + extra
  }

  private static func panes(in folder: String) -> [Item] {
    let files = (try? FileManager.default.contentsOfDirectory(atPath: folder)) ?? []
    return files.filter { !ignored.contains($0) }.map { file in
      let path = "\(folder)/\(file)"
      return Item(
        id: path, name: displayName(path) ?? names[file] ?? spaced(file), kind: .systemSettings,
        icon: file == "Bluetooth.prefPane" ? .image("_bluetooth") : .file("/System/Applications/System Settings.app"),
        action: .url(path))
    }
  }

  private static func displayName(_ path: String) -> String? {
    guard let data = FileManager.default.contents(atPath: "\(path)/Contents/Info.plist"),
      let plist = try? PropertyListSerialization.propertyList(from: data, format: nil) as? [String: Any],
      let name = plist["CFBundleDisplayName"] as? String, !name.allSatisfy(\.isWhitespace)
    else { return nil }
    return name
  }

  /// "PrivacySettings.prefPane" is "Privacy Settings".
  private static func spaced(_ file: String) -> String {
    file.replacing(".prefPane", with: "").reduce(into: "") { name, letter in
      if ("A"..."Z").contains(letter), !name.isEmpty { name.append(" ") }
      name.append(letter)
    }
  }

  private static let ignored: Set<String> = [
    "ClassKitPreferencePane.prefPane", "ClassroomSettings.prefPane", "DesktopScreenEffectsPref.prefPane",
    "DigiHubDiscs.prefPane", "EnergySaver.prefPane", "EnergySaverPref.prefPane", "Expose.prefPane",
    "PrintAndFax.prefPane", "Spotlight.prefPane", "Sound.prefPane", "UniversalAccessPref.prefPane",
    "TouchID.prefPane", "Displays.prefPane", "Battery.prefPane", "Network.prefPane", "Passwords.prefPane",
  ]

  private static let names = [
    "Accounts.prefPane": "Users & Groups", "AppleIDPrefPane.prefPane": "Apple ID",
    "DateAndTime.prefPane": "Date & Time", "FamilySharingPrefPane.prefPane": "Family",
    "PrintAndScan.prefPane": "Printers & Scanners", "PrivacyAndSecurity.prefPane": "Privacy & Security",
    "SharingPref.prefPane": "Sharing",
  ]

  private static let extra: [Item] = {
    let pane = "/System/Library/PreferencePanes/"
    func item(_ id: String, _ name: String, _ icon: String, _ action: Item.Action, alias: String? = nil) -> Item {
      Item(id: "\(id)_settings", name: name, alias: alias, kind: .systemSettings, icon: .image("_\(icon)"), action: action)
    }
    func open(_ page: String) -> Item.Action { .shell("open x-apple.systempreferences:com.apple.\(page)") }
    return [
      item("wallpaper", "Wallpaper", "wallpaper", open("Wallpaper-Settings.extension")),
      item("siri", "Siri & Spotlight", "siri", .url(pane + "Spotlight.prefPane")),
      item("wifi", "Wi-Fi", "wifi", open("wifi-settings-extension"), alias: "wifi"),
      item("sound", "Sound", "sound", .url(pane + "Sound.prefPane")),
      item("accessibility", "Accessibility", "accessibility", .url(pane + "UniversalAccessPref.prefPane")),
      item("password", "Touch ID & Password", "touch", .url(pane + "TouchID.prefPane")),
      item("display", "Display", "display", .url(pane + "Displays.prefPane")),
      item("battery", "Battery", "battery", open("preference.battery")),
      item("network", "Network", "network", .url(pane + "Network.prefPane")),
    ]
  }()
}
