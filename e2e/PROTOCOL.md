# Sol test protocol

**Version 10.** The contract between the e2e tests and any implementation of
Sol. The tests in `e2e/` drive Sol only through this protocol (via `e2e/driver/`), so a
rewrite passes the same suite by implementing it, as the one in Swift did on 2027-01-02. Spec:
[`docs/fork/specs/00-e2e-test-suite.md`](../docs/fork/specs/00-e2e-test-suite.md).

Older versions are in git. With the rewrite in Swift some launch knobs went that no test used; the version stayed.

## Launching

The implementation is an app binary started directly (not through `open`, so several run at
once) with these arguments:

| Argument | Meaning |
|---|---|
| `-SolConfigRoot <dir>` | Required. Everything the app persists lives under this directory. The app refuses the user's real config root (`~/.config/sol`). |
| env `SOL_E2E_TOKEN` | Required. The client must present it in `hello`. (The environment, not argv: other users can read argv.) |
| `-SolBridgePort <port>` | Port to listen on; `0` (default) picks a free one. |
| `-AppleLanguages (en) -AppleLocale en_US`, env `TZ` | Pinned locale and timezone (the driver uses `en_US` and `Europe/Amsterdam`). |
| `-SolOSVersion <version>` | The macOS version the app reports to its own logic (emoji support, the `OSVersion` constant); default `26.0`, so results don't change with the machine's macOS. |
| `-SolAppearance light\|dark` | Pinned appearance; default `light`. The system's appearance changes don't reach the app. |
| env `SOL_E2E_BUSY_AFTER_INPUT_MS` | Optional, for tests of what a busy app does (`e2e/settled.test.ts`); default `0`. After each `key` and `type`, the main thread stays busy for this many milliseconds: it handles what comes in but never comes to rest. `settled` then takes at least about that long. |
| env `SOL_E2E_BUSY_LOGIC_AFTER_INPUT_MS` | Optional, likewise (`reopen.test.ts` too); default `0`. After each `key` and `type`, the app's logic is kept busy for this many milliseconds: what reaches it meanwhile waits. Input, `show` and `hide` must keep their order. |
| env `SOL_E2E_RESIZE_AFTER_INPUT_MS` | Optional, likewise (`search.test.ts`); default `0`. After each `key`, `type` and `hotkey`, the app lays out its window's content over and over for this many milliseconds. The window must still get the height of what it shows. |
| env `SOL_E2E_INPUT_AT_ONCE` | Optional; default off. With `1`, `show` and `hide` reply at once, without settling, and input acts when it arrives, as a user's does. An app whose logic can lag behind its input adds `logicWaits` to its replies: how many of the busy times of `SOL_E2E_BUSY_LOGIC_AFTER_INPUT_MS` it had not finished, so a test of a race can tell that it was there. Sol handles input as it arrives, so it has no such race and leaves that out. |
| env `SOL_E2E_APPLESCRIPT_MS` | Optional; default `0`. Each recorded AppleScript takes this many milliseconds, as one that waits for another app does, for tests of what still works meanwhile. |

The driver copies the fixture (by default `default`, below) into the config root before
launching, so the app starts from the same state `reset` gives, and fails the launch if the
app reported test errors while starting. The app's working directory is its config root.

In test mode the app must:

- **never activate and never make a window key** (it never takes the user's focus or
  keystrokes); its panel is invisible and click-through unless the environment has
  `SOL_E2E_VISIBLE=1`;
- register **no global hotkeys**, change no system keyboard mapping, add no login item and
  no status bar item;
- use a **private pasteboard** for everything it would put on or read from the general
  one;
- **record instead of performing** what reaches into other apps or the user's session
  (see *Effects*): opening URLs, files and apps, running scripts and AppleScript,
  pasting or typing into the frontmost app, toasts, the start of recording a shortcut (a
  session-wide key tap; `key` delivers its keys instead), quitting (the app keeps running; only
  the `quit` command ends it), and the Accessibility and Location prompts;
- keep its files under the config root (config, state and scripts);
- read its inputs from the fixture, never the machine: the app list, browser bookmarks
  (under the fixture's home directory), what macOS allows it (`e2e/permissions.json`),
  the clock (from launch on), network responses (an
  HTTP request without a recording fails and is reported as a test error), the OS version
  and appearance; the IP address it shows is always `192.0.2.1`;
- exit when the process that launched it exits.

**Not isolated,** so no test may depend on it: the system's own settings panes.

Once listening, the app writes `<configRoot>/e2e-bridge.json`:
`{"port": 51234, "pid": 4242, "protocol": 10}`.

## Transport

A WebSocket server on `127.0.0.1:<port>`, text frames, one JSON object per frame. Requests
carry a client-chosen `id`; each gets exactly one reply with the same `id`:

```
→ {"id": 7, "cmd": "type", "text": "2+2"}
← {"id": 7, "ok": true, "result": {}}
← {"id": 8, "ok": false, "error": "unknown command foo"}
```

A frame that isn't a JSON object gets `{"id": null, "ok": false, "error": "not a JSON
object"}`.

The first frame on a connection must be a `hello` with the right token; anything else is
answered `unauthorized` and the connection is closed. A `hello` with a protocol version the
app doesn't speak fails with an error.

## Commands

| Command | Arguments | Result |
|---|---|---|
| `hello` | `token`, `protocol` | `{"protocol": 10, "app": "sol", "pid": n}` |
| `reset` | optional `fixture` (absolute path of a fixture directory), optional `files` (`{relativePath: content}`) | `{"ms": n, "lateErrors": [...]}`, once the app is back in the ready state. See *Reset*. |
| `settled` | | `{"ms": n}`, once the app has handled everything sent before and shows the result. See *Settled*. |
| `show` | | `{}`. Shows the panel as the global hotkey would, and replies once the apps and bookmarks have been looked at and the result is on screen. |
| `hide` | | `{}`. Hides the panel, likewise. |
| `key` | `code` (macOS virtual key code), `mods` (`cmd`, `shift`, `ctrl`, `alt`), optional `chars`, optional `repeat` (bool: one of the presses a held key sends) | `{}`. Delivers one key press the way AppKit would for the panel: modifier changes first (as `flagsChanged`), then, with ⌘, the window's key equivalents and the main menu (so ⌘A, ⌘C, ⌘V, ⌘Z work in the field); otherwise, or if none took it, the window, which gives the app's key handling the key first and the focused view what that passes on. While Sol is hidden the key is dropped, as the keyboard is another app's then. While the app records a shortcut, the recording takes the key press instead, as its key tap would. |
| `type` | `text`, optional `via` (`keys`, default, or `insert`) | `{}`. Types text into the focused field: key by key through the app's key handling (`keys`), or as one text input (`insert`). |
| `hotkey` | `item` (an item's id) | `{}`. What pressing the item's global shortcut does. Works while the panel is hidden, as the shortcut does. Fails if the app's last `updateHotkeys` has no shortcut for the item. |
| `click` | `element` (an identifier) or `text` (an exact text) | `{}`. Once settled (see *Settled*: what came before, typed text included, has been handled and rendered), clicks the first visible element with that identifier or text (a button's label, say), at its centre, as a left mouse click on the panel would; a text field (or text view) instead takes the keyboard focus. The panel stays non-activating and never becomes key, so the user's focus is untouched. Fails if there is no such element. |
| `tree` | | What the window shows, as a flat list in document order (Sol's: the tree that a screen reader gets): `[{"id"?: string, "text"?: string, "class": string, "hidden": bool, "parent": n}]`. `parent` is the index of the nearest listed ancestor, `-1` for none. |
| `clipboard` | | `{"string": string \| null}`: the string on the app's (private) clipboard. |
| `effects` | `since` (sequence number, default 0) | Side effects recorded after `since`: `[{"kind": string, "seq": n, ...}]`. |
| `errors` | optional `clear` (bool) | Test errors since the last reset or clear: `[{"kind": string, "message": string, ...}]`. |
| `clock` | optional `set` (ISO 8601 time, or `null` for the real clock), optional `advance` (ms) | `{"now": ISO 8601}`. The app's clock stays frozen at the time set. |
| `screenshot` | | `{"png": base64, "width": n, "height": n}`: the panel's content, drawn by the app itself (no Screen Recording permission needed). |
| `window` | | `{"visible", "key", "alpha", "appActive", "inputFocused", "firstResponder"}`. `inputFocused`: the first responder takes text input. The rest is diagnostics. |
| `state` | | Internal state, implementation-defined, **for debugging a failure only**. Tests must not use it (`scripts/e2e-rules.sh` fails if one outside `e2e/driver/` does). |
| `quit` | | `{}`, then the app exits. |

### Reset

`reset` returns the running app to the state right after launch, with the given fixture,
without relaunching it:

1. it shows the panel if it is hidden (as the hotkey would: the app reloads its apps and
   saves its config, which must land before the fixture is written) and waits until the
   previous test's work has landed (no request pending, nothing new
   recorded over a further settle; at most 3 s). Test errors reported since the last
   `errors` check are then taken out and returned as `lateErrors`; the driver fails on them
   (the previous test left work behind that went wrong);
2. its in-memory state goes (query, history, selection counts, emoji use, pressed
   modifiers), and the effects recorded so far are dropped;
3. the config root is emptied (except `e2e-bridge.json` and the logs) and the fixture
   directory is copied in, then `files` are written over it; the clipboard is cleared;
4. the app loads the fixture as it does at launch (config, state, scripts, apps, bookmarks,
   clock);
5. once the panel is shown with an empty search field that has the focus, the effects are
   cleared again. Test errors raised during steps 2–4 (an invalid fixture, say) are kept
   for the next `errors`.

A file in `files` outside the config root is an error. A failure names the step that
failed; each step has its own time limit, about 15 s in all.

### Settled

Every command that delivers input (`key`, `type`, `hotkey`, `click`) has been handled by the app's logic when it
replies, so the next one acts on the result: `type("2+2")` then `press("enter")` copies 4. A client that sends a
command before the previous one has replied gets no order between them.

`settled` replies once what the app holds is also on screen, in a window of the height that goes with it, and the
main thread has nothing left to do. `click` settles first; `show`, `hide` and `reset` settle before they reply.

An implementation whose UI framework hands typed text to its logic later has to hide that here, as the one
in React Native did.

`settled` doesn't wait for:

- **What takes time outside the main thread:** a network response, a script, a timer. `show` and
  `reset` do await the look at apps and bookmarks they start.
- **An animation,** or views that still move. `tree` shows where things are now.

### Test errors

What a test must not do, reported by the app; the driver fails the test unless it expects
them (`expectErrors`):

| Kind | When | Fields |
|---|---|---|
| `network` | An HTTP(S) request without a recording. The request fails. | `method`, `url`, `body` |
| `js` | An invalid fixture, such as a time in `e2e/clock.json` that is none. (The name is from the app in React Native, where it was an uncaught exception.) | |

### Effects

`show`, `hide`, and what the test build records instead of doing:

| Kind | Fields | Instead of |
|---|---|---|
| `openURL` | `url`, `app`? | Opening a URL (in its default app, or `app`) |
| `openFile` | `path`, `app`? | Opening a file or app bundle |
| `openApp` | `path` | Launching an app |
| `appleScript` | `source` | Running an AppleScript |
| `shell` | `script` | Running a shell script (in its output window) |
| `getWifiPassword` | | Reading the Wi-Fi password (which then fails) |
| `recordShortcut` | | Starting the session-wide key tap that records a shortcut (its keys come from `key`) |
| `paste` | `text` | Pasting into the frontmost app |
| `insert` | `text` | Typing into the frontmost app |
| `toast` | `text`, `variant` | Showing a toast |
| `requestAccessibilityAccess` | | The Accessibility prompt |
| `clearAccessibilityEntry` | `bundleId` | Removing the app's own Accessibility entry from macOS's list, before the prompt and only while access isn't granted |
| `requestLocationAccess` | | The Location prompt |
| `quit` | | Quitting (the app keeps running) |
| `relaunch` | `path` | Quitting and opening the app again; `path` is the bundle it would open, its own |
| `setGlobalShortcut` | `key` | Registering the global shortcut |
| `setLaunchAtLogin` | `enabled` | Adding a login item |
| `updateHotkeys` | `hotkeys` | Registering item hotkeys (`hotkey` presses one) |
| `scanApplications` | | Nothing: the app went through the application folders (only with `e2e/Applications/`) |

## Fixtures

A fixture is a directory copied into the config root, so any implementation can load it
with plain file reads. `e2e/fixtures/default/` is the one tests start from; a test can
write single files over it (`reset`'s `files`). `e2e/fixtures/first-launch/` has the same apps and
clock but no saved settings, so the app starts with its onboarding.

| Path | Format |
|---|---|
| `config.json`, `state.json`, `scripts/*` | Sol's own files, as in `~/.config/sol`. |
| `e2e/apps.json` | The installed apps, instead of scanning `/Applications`: `[{"name": string, "path": string, "localizedName"?: string, "isRunning"?: bool}]`. |
| `e2e/Applications/` | Application folders for tests of the scan itself. With this folder, the app scans it and `Applications` in `e2e/home/` (which may be missing) as it does the real ones, `e2e/apps.json` doesn't count, and each scan is recorded (`scanApplications`). |
| `e2e/clock.json` | `{"now": ISO 8601}`: the time the clock is frozen at from launch on, and again after each reset. Absent or `{}`: the real clock. |
| `e2e/network.json` | Recorded HTTP responses, first match wins, each usable any number of times: `[{"method"?: string, "url"?: string, "urlRegex"?: string, "bodyRegex"?: string, "status"?: n, "headers"?: {}, "body"?: string, "bodyBase64"?: string}]`. `url` (exact) or `urlRegex` is required; the status defaults to 200; without a `Content-Type` header one is chosen from the body (JSON, HTML or plain text). |
| `e2e/permissions.json` | What macOS allows the app, read again at every check: `{"accessibility"?: status, "location"?: status, "launchAtLogin"?: login status}`, a status being `authorized`, `denied`, `restricted` or `notDetermined`. Left out: Accessibility is `authorized`, Location `notDetermined`. `launchAtLogin` is what macOS says about the login item whatever the app asks for: `enabled`, `requiresApproval`, `notRegistered` or `notFound` (so with `notRegistered`, switching it on fails). Left out, macOS does what the app last asked for since launch or the last reset. A test may rewrite the file while the app runs, as a user changes System Settings. Full Disk Access follows from `Library/Safari/Bookmarks.plist` in `e2e/home/`: granted when it can be read. |
| `e2e/home/` | The user's home directory: browser bookmarks (`Library/Application Support/Google/Chrome/Default/Bookmarks` and the other Chromium browsers, `Library/Safari/Bookmarks.plist`), their icons (`Favicons` next to `Bookmarks`, `Library/Safari/Favicon Cache/`) and preference panes (`Library/PreferencePanes`). |

## Element identifiers

Stable identifiers, the `id` in `tree`. Rows count from 0 at the top of the list.

| Id | Element |
|---|---|
| `search-input` | The main search field |
| `search-row-<n>` | Result row `n` of the main search, including the calculator/temporary row |
| `search-temporary-result` | The calculator, conversion or timezone result inside its row |
| `search-footer` | The footer: what Enter does with the selected row, and the other keys while ⌘ is held |
| `quick-link-name`, `quick-link-link` | The Name and Link fields of the Create Quick Link form (also when editing one) |
| `bookmark-icon`, `bookmark-icon-generic` | A bookmark's icon as its browser keeps it on disk, or the generic one shown without |
| `items-search` | The search field in Settings → Items |
| `dropdown-chosen` | The option with the check mark in an open dropdown |
| `item-shortcut` | Where an item's shortcut is there; a click records one |
| `item-shortcut-clear` | The cross that clears an item's shortcut there |
| `launch-at-login-on`, `launch-at-login-off` | The switch *Open at login* in Settings → General, as it is |
| `access-bar` | The bar on the empty search when access is missing |
| `access-accessibility`, `access-full-disk-access`, `access-location` | The rows in Settings → Access |

### Key codes used by the tests

The driver's `press` takes names (`enter`, `escape`, `cmd+a`, `cmd+1`) and maps them to
macOS virtual key codes for a US layout: Enter 36, Tab 48, Space 49, Backspace 51, Escape
53, Left 123, Right 124, Down 125, Up 126, A 0, C 8, V 9, 1–9 18 19 20 21 23 22 26 28 25.

## What tests may observe

Only what a user could: the view tree (identifiers and text), recorded effects, test
errors, the clipboard and screenshots. `class` in the tree and `state` are for debugging;
tests must not depend on them. Tests import only `e2e/driver/`, and wait by
polling (the driver's expectations), never by sleeping (`scripts/e2e-rules.sh` enforces all
three).
