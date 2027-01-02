# How Sol works

Sol is one Swift app: SwiftUI for what it shows, AppKit for the window and the keyboard, no other language.
It was React Native until version 2; the [specs](specs/README.md) and the history before 3.0 describe that one.

## 1. Architecture

### 1.1 The parts

A Swift package in `app/`, built without an Xcode project (`scripts/build.sh`):

| Target | What |
|---|---|
| `SolCore` | What Sol knows: search ranking, calculator, units, time zones, emoji, bookmarks, what is saved. No UI, no macOS services, no state, so its tests need no app. |
| `Sol` | The app. `Model/`: what Sol shows and does. `Views/`: SwiftUI. `System/`: the window and everything outside the app. `Testing/`: the test mode. |
| `SolCoreTests` | Unit tests (Swift Testing). |

The one dependency is [HotKey](https://github.com/soffes/HotKey), for shortcuts that work in every app: macOS
has only an old C interface for those.

### 1.2 One model, one thread

- **`AppModel`** holds everything Sol shows and remembers (`@Observable`). Views read it and call it; nothing
  else has state that matters. Its extensions: `+Keys` (what each key does), `+Actions` (running items,
  translation, quick links), `+Settings` (files, shortcuts, login item, access).
- **The app's code is on the main actor** unless it says otherwise (`defaultIsolation` in `Package.swift`). So
  typed text, keys, showing and hiding are handled at once and in order, and nothing can overtake anything. Keep
  it so: a `Task` or `DispatchQueue.main.async` between an input and its effect brings races back.
- **Slow work is off it** and comes back with `await`: the app scan (`ApplicationSearcher`), bookmarks
  (`BookmarkReader`), AppleScript (`AppleScripts`, one at a time), the login item, scripts. After an `await`,
  check that the result is still wanted.
- **Start:** `SolApp` (an `NSApplication` with a delegate) loads the model and shows the panel. The app is
  `LSUIElement`: no Dock icon.
- **Test mode.** The E2E build (`SOL_E2E`) adds the bridge in `Testing/`. In every build a few files call `E2E`
  (`Testing/E2E.swift`), a constant or a no-op outside the E2E build. `scripts/e2e-rules.sh` lists them and
  refuses others ([testing](testing.md)).

### 1.3 The window and the keyboard: why AppKit

- **SwiftUI has no window that takes the keyboard without making its app the active one,** and a launcher needs
  that. So Sol's windows are one class, `Panel` (an `NSPanel` with SwiftUI content): the main panel, toasts and
  a script's output.
- **Keys are handled in the panel** (`sendEvent` and, with ⌘, `performKeyEquivalent`), which hands them to
  `AppModel.press`. What that doesn't take goes to the text field. SwiftUI's `onKeyPress` works only while
  something has SwiftUI's focus, and that comes a moment late or is lost when the focused field goes.
- **Fields get the keyboard with `.takesKeyboard(when:)`** (`KeyboardTaker`), not `FocusState`, for the same
  reason. Before each key the panel has SwiftUI draw what the model holds now (`drawNow`), so the key goes to the
  field that should have it.
- While an input method composes a character, all keys are its own. While a question shows, only Enter,
  Escape and ⌘Q do something, and a held key doesn't answer it.
- A key with ⌘ or ⌃ counts as the Latin letter it has with ⌘, also on a Russian or Greek layout.
- ⌘A, ⌘C, ⌘V, ⌘Z and ⌘Q come from the menu in `SolApp`, which nobody sees. SwiftUI's field doesn't report an
  undo, so `PanelManager.takeOverText` does.

### 1.4 The panel and global shortcuts

- **`PanelManager`** shows, hides and places the panel: 700 wide, as high as `AppModel.height` says (a sum of the
  sizes in `Metrics`, not a measured layout). The panel **hides when it is no longer key**, which is how a click
  outside closes Sol. Hiding empties the field before the user can type again.
- **Which screen:** the one with the frontmost app's window or with the mouse, by the setting.
- **`GlobalShortcuts`:** the main one is ⌘, ⌥ or ⌃ with Space and acts when the key goes down; an item's is a string such as
  `control+option+left` and acts when the key goes **up** (`AppModel.pressShortcut`).
- **Recording a shortcut** (`ShortcutRecorder`) takes the keys of the whole session with an event tap, so a
  shortcut another app uses can be recorded. It needs Accessibility.

### 1.5 The search

1. `QueryField` -> `AppModel.setQuery`. In the search `Answer` tries a time zone, a unit conversion and the
   calculator; `ip` is the address. The first result is a row of its own.
2. `items` = apps + commands and System Settings panes + quick links + scripts + bookmarks. `SearchIndex` prepares
   them when one changes (`updateIndex`).
3. `updateResults` ranks them ([spec 4](specs/04-frecency-fuzzy-ranking.md)) on name, localized name and
   alias, leaves out disabled ones and puts *Open URL* and the answer on top. With a `:shortcode`
   (`isEmojiMode`) it lists only emoji ([spec 5](specs/05-emoji-shortcodes.md)).
4. Enter (`enterInSearch`): in emoji mode paste, copy with ⌘, or copy the shortcode with ⌥. On an empty query:
   Settings → Access if access is missing, else once the getting-started page. ⇧ translates; ⌘, or no results,
   searches the web. An answer is copied. Anything else counts as used, Sol hides (unless `keepsOpen`) and
   `run` runs it.

Results that come later, such as a scan, keep the selected item selected.

### 1.6 Reading apps, bookmarks and scripts

Each time Sol shows, it looks whether something changed (`FileStamp`) and reads only that.

- **Apps** (`ApplicationSearcher`): the application folders of the Mac, the system and the user, with aliases and
  links followed, and the display name from Spotlight. They are walked again only when one of the folders, links or
  apps isn't as it was, or something couldn't be read. Which apps run is asked every time, and so is the name of
  an app that changed in the last hour, since Spotlight may still have the old one. The list is saved in
  `state.json`, so the search works before the first scan is done.
- **Bookmarks** (`BookmarkReader`, `SolCore/Bookmarks`): Safari (needs Full Disk Access), Chrome, Brave, Vivaldi
  and Edge. A file that can't be read keeps the bookmarks it had. An id is `<browser>:<the browser's own id>`, or
  the address without one. Sol once used the place in the list: what is saved under such an id moves at the first
  read that finds bookmarks in that browser; one that no bookmark has stays in the files.
- **Bookmark icons** (`BrowserIcons`): from a copy of the browser's own icon database, since a running browser may
  hold it locked. Read once per bookmark while Sol runs; files that couldn't be read are tried again later.
- **Scripts** (`Scripts`): looked at each half second while Sol shows. That takes far less than a millisecond, and
  unlike file system events it follows links.

### 1.7 The look

One idea: every window is a piece of clear glass, and what is selected is a second piece on top of it. Neutral on
purpose: no accent colour, and macOS' own is not used. Light and dark count the same.

- **All of it is in `Views/Style.swift`:** the glass, the selection, the colours (`strong`, `quiet`, `chip`,
  `card`, `control`, `filled`) and `Metrics`. Use those, not colours of your own.
- **The veil** under the glass keeps text readable over a white document in dark mode and a dark one in light mode:
  check both when you change it. Thicker, and it no longer looks like glass.
- **Little on it:** no text that repeats what is already there, and no hint for every row. The search window is
  as high as its results; the footer names the main key, and the others while ⌘ is held.
- **Settings** are made of the cards and rows in `Views/Controls.swift`. The quick-link form uses them too.
- **Icons** of Sol's own are SF Symbols; those of commands are pictures in `Resources/icons`.
- **To see the real glass**, start the E2E app with `SOL_E2E_VISIBLE=1`: the test bridge's own screenshot
  doesn't draw it. That app's window never has focus, and glass looks different in a focused one, so check the
  debug or installed app as well.

## 2. Where features live

In `app/Sources/`:

| Feature | Where |
|---|---|
| Search history (Up in an empty field) | `up()` in `AppModel+Keys`, `Memory.remember` |
| Calculator, units, time zones | `SolCore/`: `Answer`, `Calculator`, `UnitConversion`, `TimezoneConversion`, `TypedNumber` |
| Opening a typed address, web search | `SolCore/WebSearch` |
| Translation (Google, two or three languages) | `SolCore/Translation` (the requests of Google's own web page), `System/Translator`, `TranslationView` |
| Quick links: an address, or AppleScript with `isApplescript` in `config.json` | `SolCore/QuickLink`, `AppModel+Actions`, `QuickLinkFormView` |
| Scripts | `Model/Scripts`, `System/ScriptRun` (`zsh -l`), `System/AppleScripts` |
| Item shortcuts, disabling items | `SolCore/Shortcut`, `AppModel+Settings`, `System/ShortcutRecorder` |
| Emoji | `SolCore/Emoji` with `Resources/emoji.json`, `EmojiPicker` |
| Commands: folders, sleep, lock, trash, *Paste as JSON*, Wi-Fi password, quit, ... | `Model/Command`, `AppModel+Actions`, `SolCore/FormatJSON` |
| Launch at login | `System/LoginItem`, `applyLoginItem` in `AppModel+Settings` |
| Access and onboarding | `System/Access`, `SettingsView`, `OnboardingView` |

`emoji.json` holds the emoji, their keywords and Slack's shortcodes (iamcal's emoji-data, MIT; notice in
`emoji-license.txt`). It was made once from the old app's data: for newer emoji, add them there.

## 3. Recipes

- **A command:** a case in `Command` (its raw value is the id that usage, shortcuts and disabling go by, so it must
  never change), its name and icon in `item`, `keepsOpen` if it shows something in Sol, and what it does in
  `run(_ command:)`. A default shortcut goes in `Shortcut.defaults`. A command you remove goes in
  `removedCommands` in the same file.
- **A search source:** a `Kind` of `Item` if the row must look different, and the items added in `updateIndex`.
- **An inline result:** a parser in `SolCore` with a unit test, tried in `Answer`: the first match wins.
- **A screen:** a case of `AppModel.Screen`, a view in `RootView`, and its keys in `AppModel+Keys`: the compiler
  names every `switch` that needs it. Its text field needs `.takesKeyboard()`.
- **A setting:** a field in `Settings` (`config.json`: what the user chooses) or `Memory` (`state.json`: what Sol
  remembers) in `SolCore/SavedValues`, with its key and how it is read; add it to `SavedFilesTests` and a row to
  `SettingsView`. What a change must do goes in `settingsChanged`, for a load in `loadFiles`.
- **Something outside the app** needs an `E2E.intercept`, and what reads the machine a fixture, or the e2e tests
  would do it for real ([`e2e/PROTOCOL.md`](../../e2e/PROTOCOL.md)). An entitlement or usage text: `app/Bundle/`.
- **A user script (no code):** `foo.sh` or `foo.applescript` in `~/.config/sol/scripts/`, with the lines
  `# name: Foo` and `# icon: 🚀`.

## 4. What Sol saves

| Data | Where |
|---|---|
| Settings: languages, hotkey, search engine, shortcuts, quick links, disabled items, ... | `~/.config/sol/config.json` |
| What Sol remembers: usage, the last 10 openings per item, the last 500 searches, onboarding, the last app list, frequently used emoji | `~/.config/sol/state.json` |
| Scripts | `~/.config/sol/scripts/` |
| Launch at login | macOS. `launchAtLogin` in `config.json` is the user's choice: Sol registers a missing login item again at launch, but leaves one alone that was switched off in System Settings |
| Accessibility, Location, Full Disk Access, Automation | macOS, by bundle ID and signing certificate |

`config.json` can be edited by hand, synced or kept with dotfiles; `state.json` belongs to one Mac. The debug and
the installed app use the same folder. The files are those of version 2, in the same format.

- **Loading** (`SavedFiles.load`): at launch, with *Reload config*, and when Sol opens or an item's shortcut is
  pressed and a file isn't as Sol last read or wrote it. So Sol has edits by hand before anything can change in
  it. Loading by itself writes nothing, except to move old values from `config.json` to `state.json`.
- **Saving** (`SavedFiles.save`): a file is written only when a value of its own changed, and only those values go
  into what is on disk at that moment. If one was changed there too, Sol's replaces it after a copy of the file,
  with a toast; without a copy it isn't replaced. A symbolic link stays one, and only the user can read the files.
- **A file that can't be read** is copied, and a toast says so. `config.json` is then left alone until it is
  repaired; `state.json` starts anew once there is a copy. A value of the wrong type gets its default and a wrong
  entry in a list is left out, also after a copy; without one they stay in the file.
- **Copies** are `config.backup-<time>.json` and `state.backup-<time>.json` next to the file. The same text is
  copied once, and the newest five per file stay.
- **Shortcuts** of commands Sol no longer has and of deleted quick links are dropped when `config.json` loads.
  Others stay: an app, script or bookmark can be missing for a moment.

## 5. Build

`./scripts/build.sh <kind>`, each in about 10 seconds from nothing:

| | `debug` | `release` | `e2e` |
|---|---|---|---|
| App | `build/debug/sol-debug.app` | `build/release/Sol.app` | `build/e2e/sol-e2e.app` |
| Bundle ID | `com.ospfranco.sol.debug` | `com.ospfranco.sol` | `com.weaselandfox.sol.e2e` |
| Signing | Apple Development, or ad hoc without one | Apple Development | ad hoc |

- macOS 26 or later, Swift 6. Not sandboxed: Accessibility and the browsers' files need that. All have the hardened
  runtime, and none `get-task-allow`.
- macOS ties the access it gave to the bundle ID and the certificate, so it stays after a new build.
- The version is in `app/Bundle/Info.plist`.
- Biome lints the tests' TypeScript (`biome.json`). Swift has no lint or format check.

## 6. Known rough edges

- **The main hotkey** can only be ⌘, ⌥ or ⌃ with Space. ⌘Space is also Spotlight's, ⌃Space the input source's.
- **A new shortcut is only compared with those of other items,** not with the main hotkey or macOS' own. The
  default for the emoji picker, ⌃⌘Space, is also macOS' emoji viewer.
- **Anything that takes the keyboard hides Sol,** such as a permission prompt.
- **Sizes are fixed:** `AppModel.height` must be told of anything that makes the search higher.
- **Bookmarks** come from the `Default` profile only, and not from Arc or Firefox.
- **`ip` shows the address of `en0` only.**
- **Links to the original's site:** the getting-started page and Settings → About.
