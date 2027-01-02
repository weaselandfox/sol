/// What Sol does itself. The raw value is the id that usage, shortcuts and disabling go by.
nonisolated enum Command: String, CaseIterable, Sendable {
  case toggleAppearance = "toggle_appearance"
  case sleep, restart
  case shutDown = "shut_down"
  case airDrop = "airdrop"
  case lock, settings
  case createQuickLink = "create_shorcut"
  case emojiPicker = "emoji_picker"
  case downloads = "downloads_folder"
  case desktop = "desktop_folder"
  case applications = "applications_folder"
  case pictures = "pictures_folder"
  case documents = "documents_folder"
  case quit = "quit_sol"
  case relaunch = "relaunch_sol"
  case pasteAsJSON = "paste_as_json"
  case copyWifiPassword = "copy_wifi_password"
  case revealWifiPassword = "reveal_wifi_password"
  case emptyTrash = "empty_trash"

  var item: Item {
    let (name, icon, alias): (String, Item.Icon, String?) =
      switch self {
      case .toggleAppearance: ("Toggle system appearance", .image("_toggle"), "dark")
      case .sleep: ("Sleep", .image("_SleepIcon"), nil)
      case .restart: ("Restart", .image("_restart"), nil)
      case .shutDown: ("Shut Down", .image("_power"), nil)
      case .airDrop: ("AirDrop", .image("_airdrop"), nil)
      case .lock: ("Lock", .image("_LockIcon"), nil)
      case .settings: ("Sol Settings", .image("_SettingsIcon"), "preferences")
      case .createQuickLink: ("Create Quick Link", .emoji("🔗"), nil)
      case .emojiPicker: ("Emoji Picker", .emoji("😎"), nil)
      case .downloads: ("Downloads", .file("~/Downloads"), nil)
      case .desktop: ("Desktop", .file("~/Desktop"), nil)
      case .applications: ("Applications", .file("/Applications"), "application")
      case .pictures: ("Pictures", .file("~/Pictures"), nil)
      case .documents: ("Documents", .file("~/Documents"), nil)
      case .quit: ("Quit/Exit Sol", .emoji("💀"), "exit")
      case .relaunch: ("Restart Sol", .emoji("🔄"), "relaunch")
      case .pasteAsJSON: ("Paste as JSON", .emoji("📟"), nil)
      case .copyWifiPassword: ("Copy Wi-Fi Password to Clipboard", .emoji("🔑"), "wifi")
      case .revealWifiPassword: ("Reveal Wi-Fi Password", .emoji("📶"), "wifi")
      case .emptyTrash: ("Empty Trash", .emoji("🗑️"), "trash")
      }
    let action: Item.Action =
      switch icon {
      case .file(let folder): .url(folder)
      default: .command(self)
      }
    return Item(
      id: rawValue, name: name, alias: alias, kind: .command, icon: icon, keepsOpen: keepsOpen, action: action)
  }

  private var keepsOpen: Bool {
    switch self {
    case .restart, .shutDown, .settings, .createQuickLink, .emojiPicker, .emptyTrash: true
    default: false
    }
  }
}
