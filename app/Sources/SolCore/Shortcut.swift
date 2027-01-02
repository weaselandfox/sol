import Foundation


/// A keyboard shortcut as Sol saves it: `command+option+q`.
public enum Shortcut {
  public static let defaults = ["lock": "command+option+q", "emoji_picker": "command+control+space"]

  private static let names = [
    "cmd": "command", "⌘": "command", "⌥": "option", "⌃": "control", "⇧": "shift", "↩": "return", "␣": "space",
    "→": "right", "←": "left", "↑": "up", "↓": "down",
    "\u{f703}": "right", "\u{f702}": "left", "\u{f700}": "up", "\u{f701}": "down", "\r": "return",
  ]
  private static let symbols = [
    "control": "⌃", "option": "⌥", "command": "⌘", "shift": "⇧", "return": "↩", "space": "␣", "right": "→",
    "left": "←", "up": "↑", "down": "↓",
  ]

  public static func normalize(_ shortcut: String) -> String {
    shortcut.split(separator: "+").map { key in
      if let name = names[String(key)] { return name }
      let trimmed = key.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
      return names[trimmed] ?? trimmed
    }.filter { !$0.isEmpty }.joined(separator: "+")
  }

  /// What the keys of a shortcut show.
  public static func symbols(_ shortcut: String) -> [String] {
    normalize(shortcut).split(separator: "+").map { symbols[String($0)] ?? String($0) }
  }
}

/// Commands that Sol had once. A shortcut saved for one would stay a global shortcut that does nothing,
/// and couldn't be given to another. A fixed list, not "whatever has no item": an app, script or bookmark
/// can be missing for a moment and must keep its shortcut.
let removedCommands: Set<String> = [
  // Windows
  "resize_fullscreen", "resize_right_half", "resize_left_half", "resize_top_half", "resize_bottom_half",
  "resize_top_left", "resize_top_right", "resize_bottom_left", "resize_bottom_right", "resize_left_third",
  "resize_center_third", "resize_right_third", "resize_left_two_thirds", "resize_right_two_thirds",
  "move_next_screen", "move_previous_screen", "move_to_previous_space", "move_to_next_space", "move_center",
  // Calendar, scratchpad, processes, the notch, files, the clipboard
  "agenda", "scratchpad", "process_manager", "hide_notch", "file_search", "clipboard_manager",
  // Commands
  "kill_all_apps", "generate_nano_id", "generate_uuid", "generate_lorem_ipsum", "start_google_meet",
  "check_for_updates", "developer_folder",
]
