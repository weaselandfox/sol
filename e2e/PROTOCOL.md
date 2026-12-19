# Sol test protocol

**Version 1 (draft, spike).** The contract between the e2e tests and any implementation of
Sol. The tests in `e2e/` drive Sol only through this protocol (via `e2e/driver/`), so a
rewrite (for example a native Swift app) passes the same suite by implementing it. Spec:
[`docs/fork/specs/00-e2e-test-suite.md`](../docs/fork/specs/00-e2e-test-suite.md).

This draft covers what the spike (spec 0, step 1) needs. Step 2 adds `reset`, `settled`,
`coverage`, `screenshot`, fixtures and the stable element identifiers.

## Launching

The implementation is an app binary started directly (not through `open`, so several run at
once) with these arguments:

| Argument | Meaning |
|---|---|
| `-SolConfigRoot <dir>` | Required. Everything the app persists lives under this directory. The app refuses the user's real config root (`~/.config/sol`). |
| env `SOL_E2E_TOKEN` | Required. The client must present it in `hello`. (The environment, not argv: other users can read argv.) |
| `-SolBridgePort <port>` | Port to listen on; `0` (default) picks a free one. |
| `-AppleLanguages (en) -AppleLocale en_US`, env `TZ` | Pinned locale and timezone. |

In test mode the app must:

- **never activate and never make a window key** (it never takes the user's focus or
  keystrokes); its panel is invisible and click-through unless the environment has
  `SOL_E2E_VISIBLE=1`;
- register **no global hotkeys**, change no system keyboard mapping, add no login item and
  no status bar item;
- use a **private pasteboard** for everything it would put on or read from the general
  one;
- **record instead of performing** what reaches into other apps or the user's session:
  pasting or typing into the frontmost app, toasts, the Accessibility prompt (the Calendar
  prompt is skipped and answered "denied");
- keep its files under the config root (config, state, scripts, clipboard images and the
  file index), and secrets in memory instead of the Keychain;
- exit when the process that launched it exits.

**Not yet isolated (step 2):** opening URLs, files and apps; window-manager commands (they
act on the frontmost app's windows); running scripts and AppleScript; *Hide/Restore Notch*
(changes the desktop wallpaper and writes the real Application Support); the app list (read
from `/Applications`); browser bookmarks; the clock and the network (real time, real
requests); locale and OS version pins. Until then tests must not trigger the ones that act
outside the app, and must not depend on the others.

Once listening, the app writes `<configRoot>/e2e-bridge.json`:
`{"port": 51234, "pid": 4242, "protocol": 1}`.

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
| `hello` | `token`, `protocol` | `{"protocol": 1, "app": "sol", "pid": n}` |
| `show` | | `{}`. Shows the panel as the global hotkey would. |
| `hide` | | `{}`. Hides the panel. |
| `key` | `code` (macOS virtual key code), `mods` (`cmd`, `shift`, `ctrl`, `alt`), optional `chars` | `{}`. Delivers one key press the way the keyboard would reach the panel: the app's key handling, then the focused view. Not yet for ⌘ key equivalents that the main menu or `performKeyEquivalent` handle (⌘A, ⌘C, ⌘V in the field); step 2. |
| `type` | `text`, optional `via` (`keys`, default, or `insert`) | `{}`. Types text into the focused field: key by key through the app's key handling (`keys`), or as text input (`insert`). |
| `tree` | | Visible view tree as a flat list in document order: `[{"id"?: string, "text"?: string, "class": string, "hidden": bool}]`. |
| `clipboard` | | `{"string": string \| null}`: the string on the app's (private) clipboard. |
| `effects` | `since` (sequence number, default 0) | Side effects recorded after `since`: `[{"kind": string, "seq": n, ...}]`. |
| `window` | | `{"visible", "key", "alpha", "appActive", "inputFocused", "firstResponder"}`. `inputFocused`: the first responder takes text input; the app is ready for a test once it's true. The rest is diagnostics. |
| `quit` | | `{}`, then the app exits. |

### Effects

Kinds recorded so far: `show`, `hide`, and what the test build records instead of doing:
`paste` (`text`), `pasteImage` (`path`), `insert` (`text`), `toast` (`text`, `variant`),
`requestAccessibilityAccess`, `setGlobalShortcut` (`key`), `setLaunchAtLogin` (`enabled`),
`setHyperKeyEnabled` (`enabled`), `updateHotkeys` (`hotkeys`), `setStatusBarItemTitle`
(`title`), `setUpcomingEventEnabled` (`enabled`).

### Key codes used by the tests

Enter 36, Tab 48, Space 49, Backspace 51, Escape 53, Left 123, Right 124, Down 125, Up 126.

## What tests may observe

Only what a user could: the view tree (identifiers and text), recorded effects and the
clipboard. `class` in the tree is for debugging; tests must not depend on it.
