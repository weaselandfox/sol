# 6. A leaner Sol

**Status:** done (2026-12-23)

## Goal

Remove the features the maintainer doesn't use: less code to keep working, to test and to merge.
Upstream still has them.

## Removed

| Feature | What went | Why |
|---|---|---|
| Window management | the 19 *Resize window …* and *Move window …* commands and their default shortcuts, `WindowManager.swift` | not used |
| Calendar | the agenda under the empty search and the *Agenda* command, Enter to join the next meeting, the menu bar event, Settings → Calendars, Calendar in Settings → Access and in the access bar, the EventKit code, usage strings and entitlement | not used; meetings are planned in another app |
| Scratchpad | the screen, its command, ⌘⇧Space and its colours | not used |
| *Kill process* | the command and its process list; `fuse.js` and `pretty-bytes`, which only it used | not used |
| Hyper key | the setting, the Caps Lock remap (`hidutil`) and the event tap | macOS's own Modifier Keys setting does what is needed |
| *Hide/Restore Notch* | the command and its wallpaper code | not used |

## Decisions (2026-12-23)

1. **Removed, not switched off.** Whole files are deleted and shared files get small cuts, so an
   upstream merge conflicts visibly where upstream changes one of these features. Keep them
   deleted then ([`FORK.md`](../../../FORK.md) → *What the fork changes*).
2. **Shortcuts saved for a removed command are dropped** when the settings load and when they are
   reloaded. Otherwise their keys stay registered as global hotkeys that do nothing, and can't be
   given to another command. Only a fixed list of ids is dropped (`src/lib/removedCommands.ts`):
   apps, scripts and bookmarks can be missing for a moment and keep their shortcut.
3. **Nothing else the user saved is erased.** Old keys stay in `config.json` and `state.json`,
   unread: the scratchpad's text is still under `note` in `state.json`. Wallpapers made by
   *Hide/Restore Notch* stay as they are.
4. **Accessibility is the only access the bar asks for.** Location and Full Disk Access stay
   optional, in Settings → Access.

## Kept

- What picks the panel's screen: `ScreenDetector.swift` and `AccessibilityElement.swift`, without
  the parts only window management used.
- The clipboard manager, file search, translation, media key forwarding, the folder commands
  (*Downloads* and its shortcut too), *Kill all apps*, and every other command and setting.
- Dead code from upstream that belongs to none of these features (`DoNotDisturb.swift`,
  `MediaHelper.swift`, `github.ts`, `weather.ts`, `various.ts`).

## Good to know

A Caps Lock remap made by an older Sol that crashed or was force-quit stays until the Mac restarts,
as before; this version doesn't undo it.

## Acceptance criteria

- No command, screen, setting, shortcut or native code of the six features is left.
- Saved shortcuts of removed commands are dropped on load and on reload; all others stay
  (`e2e/characterization/removed-commands.test.ts`, `src/lib/removedCommands.test.js`).
- Old keys in the two files don't break loading, and the scratchpad's text stays in the file.
- The panel still opens on the right screen, and the tests of what stays pass.
