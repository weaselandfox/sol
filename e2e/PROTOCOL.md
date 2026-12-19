# Sol test protocol

**Version 2.** The contract between the e2e tests and any implementation of
Sol. The tests in `e2e/` drive Sol only through this protocol (via `e2e/driver/`), so a
rewrite (for example a native Swift app) passes the same suite by implementing it. Spec:
[`docs/fork/specs/00-e2e-test-suite.md`](../docs/fork/specs/00-e2e-test-suite.md).

Version 2 (spec 0, step 2) adds `reset`, `settled`, `screenshot`, `clock`, `errors`,
`state`, fixtures, the stable element identifiers, ⌘ key equivalents, `parent` in the tree,
and records everything that would act outside the app. `coverage` comes with step 4.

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

The driver copies the `default` fixture (below) into the config root before launching, so
the app starts from the same state `reset` gives.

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
  window-manager commands, *Hide/Restore Notch*, Do Not Disturb, killing processes, pasting
  or typing into the frontmost app, toasts, reloading or restarting itself, the
  Accessibility prompt (reported as granted; the Calendar prompt is skipped and answered
  "denied");
- keep its files under the config root (config, state, scripts, clipboard images and the
  file index), and secrets in memory instead of the Keychain;
- read its inputs from the fixture, never the machine: the app list, browser bookmarks
  (under the fixture's home directory), the clock, network responses (an HTTP request
  without a recording fails and is reported as a test error), the OS version and appearance;
- report no crashes or analytics (Sentry is off), never forward media keys, never check for
  updates;
- exit when the process that launched it exits.

**Not yet isolated:** read-only things that depend on the machine and that no test may
depend on:

- the process list (`ps`, for the *kill process* search; killing is recorded);
- the IP address shown by the Wi-Fi item (reading the Wi-Fi password is recorded and fails);
- system preference panes listed from `/System/Library/PreferencePanes` and
  `/Library/PreferencePanes` (the user's own come from the fixture's home);
- now-playing media info (MediaRemote).

Once listening, the app writes `<configRoot>/e2e-bridge.json`:
`{"port": 51234, "pid": 4242, "protocol": 2}`.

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
| `hello` | `token`, `protocol` | `{"protocol": 2, "app": "sol", "pid": n}` |
| `reset` | optional `fixture` (absolute path of a fixture directory), optional `files` (`{relativePath: content}`) | `{"ms": n}`, once the app is back in the ready state. See *Reset*. |
| `settled` | | `{"ms": n}`, once the app has handled everything sent before and shows the result. See *Settled*. |
| `show` | | `{}`. Shows the panel as the global hotkey would. |
| `hide` | | `{}`. Hides the panel. |
| `key` | `code` (macOS virtual key code), `mods` (`cmd`, `shift`, `ctrl`, `alt`), optional `chars` | `{}`. Delivers one key press the way the keyboard would reach the panel: modifier changes first (as `flagsChanged`), then with ⌘ the window's key equivalents and the main menu (so ⌘A, ⌘C, ⌘V, ⌘Z work in the field), then the app's key handling and the focused view. |
| `type` | `text`, optional `via` (`keys`, default, or `insert`) | `{}`. Types text into the focused field: key by key through the app's key handling (`keys`), or as one text input (`insert`). |
| `tree` | | Visible view tree as a flat list in document order: `[{"id"?: string, "text"?: string, "class": string, "hidden": bool, "parent": n}]`. `parent` is the index of the nearest listed ancestor, `-1` for none. |
| `clipboard` | | `{"string": string \| null}`: the string on the app's (private) clipboard. |
| `effects` | `since` (sequence number, default 0) | Side effects recorded after `since`: `[{"kind": string, "seq": n, ...}]`. |
| `errors` | optional `clear` (bool) | Test errors since the last reset or clear: `[{"kind": string, "message": string, ...}]`. |
| `clock` | optional `set` (ISO 8601 time, or `null` for the real clock), optional `advance` (ms) | `{"now": ISO 8601}`. The app's clock stays frozen at the time set. |
| `screenshot` | | `{"png": base64, "width": n, "height": n}`: the panel's content, drawn by the app itself (no Screen Recording permission needed). |
| `window` | | `{"visible", "key", "alpha", "appActive", "inputFocused", "firstResponder"}`. `inputFocused`: the first responder takes text input. The rest is diagnostics. |
| `state` | | Internal state, implementation-defined, **for debugging a failure only**. Tests must not use it (`scripts/check.sh` fails if one outside `e2e/driver/` does). |
| `quit` | | `{}`, then the app exits. |

### Reset

`reset` returns the running app to the state right after launch, with the given fixture,
without relaunching it:

1. its in-memory state goes (query, history, selection counts, clipboard history, emoji
   use, the file index, pressed modifiers);
2. the config root is emptied (except `e2e-bridge.json`, the logs and the file index's
   database) and the fixture directory is copied in, then `files` are written over it;
3. the app loads the fixture as it does at launch (config, state, scripts, apps, bookmarks,
   clock);
4. effects, test errors, the clipboard and in-memory secrets are cleared, the panel is
   shown with an empty search field, and it has the focus.

A file in `files` outside the config root is an error.

### Settled

`settled` replies once everything the app received before it has been handled and is on
screen: the app's state reactions have run, the UI has rendered and committed, and the
main thread has drained, so `tree` shows the result. Work that waits on something outside
the app (a network response, a timer) may finish later: wait for its result instead.

### Test errors

What a test must not do, reported by the app; the driver fails the test unless it expects
them (`expectErrors`):

| Kind | When | Fields |
|---|---|---|
| `network` | An HTTP(S) request without a recording. The request fails. | `method`, `url`, `body` |
| `js` | An uncaught JavaScript exception. | `stack`, `fatal` |

### Effects

`show`, `hide`, and what the test build records instead of doing:

| Kind | Fields | Instead of |
|---|---|---|
| `openURL` | `url`, `app`? | Opening a URL (in its default app, or `app`) |
| `openFile` | `path`, `app`? | Opening a file or app bundle |
| `openApp` | `path` | Launching an app |
| `revealInFinder` | `path` | Showing a file in Finder |
| `setDesktopImage` | `url` | Changing the wallpaper |
| `appleScript` | `source` | Running an AppleScript |
| `shell` | `script` | Running a shell script (in its output window) |
| `windowManager` | `command`, `argument`? | Moving or resizing the frontmost app's window (`moveHalf` `left`/`right`/`top`/`bottom`, `moveQuarter`, `moveThird`, `moveTwoThirds`, `fullscreen`, `center`, `moveToNextScreen`, `moveToPrevScreen`, `moveToNextSpace`, `moveToPreviousSpace`; `argument` is the Swift enum case name) |
| `hideNotch` | | Hiding or restoring the notch (a wallpaper per screen) |
| `toggleDoNotDisturb` | | Toggling Do Not Disturb |
| `killProcess` | `pid` | Killing a process |
| `getWifiPassword` | | Reading the Wi-Fi password (the call then fails) |
| `reload` | `reason`? | Reloading the JS |
| `restart` | | Restarting the JS after an appearance change |
| `paste` | `text` | Pasting into the frontmost app |
| `pasteImage` | `path` | Pasting an image |
| `insert` | `text` | Typing into the frontmost app |
| `toast` | `text`, `variant` | Showing a toast |
| `requestAccessibilityAccess` | | The Accessibility prompt |
| `setGlobalShortcut` | `key` | Registering the global shortcut |
| `setLaunchAtLogin` | `enabled` | Adding a login item |
| `setHyperKeyEnabled` | `enabled` | Remapping Caps Lock |
| `updateHotkeys` | `hotkeys` | Registering item hotkeys |
| `setStatusBarItemTitle` | `title` | Changing the status bar item |
| `setUpcomingEventEnabled` | `enabled` | Showing the upcoming event |

## Fixtures

A fixture is a directory copied into the config root, so any implementation can load it
with plain file reads. `e2e/fixtures/default/` is the one tests start from; a test can
write single files over it (`reset`'s `files`).

| Path | Format |
|---|---|
| `config.json`, `state.json`, `scripts/*` | Sol's own files, as in `~/.config/sol`. |
| `e2e/apps.json` | The installed apps, instead of scanning `/Applications`: `[{"name": string, "path": string, "localizedName"?: string, "isRunning"?: bool}]`. |
| `e2e/clock.json` | `{"now": ISO 8601}`: the time the clock is frozen at after launch or reset. Absent or `{}`: the real clock. |
| `e2e/network.json` | Recorded HTTP responses, first match wins, each usable any number of times: `[{"method"?: string, "url"?: string, "urlRegex"?: string, "bodyRegex"?: string, "status"?: n, "headers"?: {}, "body"?: string, "bodyBase64"?: string}]`. `url` (exact) or `urlRegex` is required; the status defaults to 200; without a `Content-Type` header one is chosen from the body (JSON, HTML or plain text). |
| `e2e/home/` | The user's home directory: browser bookmarks (`Library/Application Support/Google/Chrome/Default/Bookmarks` and the other Chromium browsers, `Library/Safari/Bookmarks.plist`), preference panes (`Library/PreferencePanes`) and the default search folders. |

## Element identifiers

Stable identifiers, the `id` in `tree`. Rows count from 0 at the top of the list.

| Id | Element |
|---|---|
| `search-input` | The main search field |
| `search-row-<n>` | Result row `n` of the main search, including the calculator/temporary row |
| `search-temporary-result` | The calculator, conversion, timezone or flight result inside its row |
| `search-footer` | The footer with the actions for the selected row |

### Key codes used by the tests

The driver's `press` takes names (`enter`, `escape`, `cmd+a`, `cmd+1`) and maps them to
macOS virtual key codes for a US layout: Enter 36, Tab 48, Space 49, Backspace 51, Escape
53, Left 123, Right 124, Down 125, Up 126, A 0, C 8, V 9, 1–9 18 19 20 21 23 22 26 28 25.

## What tests may observe

Only what a user could: the view tree (identifiers and text), recorded effects, test
errors, the clipboard and screenshots. `class` in the tree and `state` are for debugging;
tests must not depend on them. Tests import only `e2e/driver/`, never `src/`, and wait by
polling (the driver's expectations), never by sleeping (`scripts/check.sh` enforces all
three).
