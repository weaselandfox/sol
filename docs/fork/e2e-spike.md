# Spec 0, step 1: spike result

Done on 2026-12-19 on an Apple Silicon Mac (10 cores, macOS 27.2.1, Xcode 27.3). Decides the
test bridge's input path for [spec 0](specs/00-e2e-test-suite.md).

## Result

**The bridge's input path is the native key handler.** A synthesized `NSEvent` goes to the
same handler the app's local keyDown monitor uses (`HotKeyManager.keyDownHandler`), then,
unless that handler swallows it, to `panel.sendEvent`. That reaches the real
`RCTUITextField`'s field editor even though the panel is **never key and the app never
active**. `insertText` on the first responder also works and stays as the path for text
outside the US-ANSI key table (emoji, accented letters).

Proved by `e2e/spike.test.ts` (6 tests, 30 of 30 runs green; an earlier burn-in caught a race
in one test's wait, see below):

| Check | Result |
|---|---|
| E2E build: config `E2E`, scheme `e2e`, `sol-e2e.app`, bundle id `com.weaselandfox.sol.e2e`, JS bundled, ad-hoc signed | yes |
| Panel shown, not key, app not active | yes (`key: false`, `appActive: false`) |
| `2+2` typed key by key into the real search field; `4` read back from the view tree | yes |
| Escape through the native handler hides the panel (`hide` effect) | yes |
| Two instances side by side, independent (`2+2` → 4 in one, `3*3` → 9 in the other) | yes |
| Enter on `4` copies to the instance's private clipboard (the other instance's stays empty), shows a recorded toast, hides | yes |
| Neither instance was ever the frontmost app (sampled every 50 ms) or had a key window | yes |
| No orphan processes or temp config roots left after the run; killing the runner ends the app | yes |

## Timings (30 runs)

| Step | min / median / max |
|---|---|
| Launch to ready (search field focused), two instances in parallel | 734 / 772 / 1735 ms (cold first run ~1.5 s) |
| `type("2+2")`, 3 keys, bridge round trip | 13 / 26 / 68 ms |
| From typed to `4` in the tree (polling every 10 ms) | 85 / 151 / 275 ms |
| Whole spike file (2 launches, 6 tests, 2 quits) | ~1.5 s |

Clean first build of the E2E app (debug pods for the new configuration): about 3 minutes;
incremental: 15–35 s.

## What the spike found that the research didn't expect

1. **The app activated and its panel became key at launch**, even with `makeKeyAndOrderFront`
   replaced by `orderFrontRegardless`. A key non-activating panel takes the user's
   keystrokes, so this had to be fixed before anything else. Fix: the E2E build sets the
   activation policy to `.prohibited` in the app delegate's `init`, and the panel's
   `canBecomeKey`/`canBecomeMain` are false. The field editor still becomes first responder
   and takes input.
2. **Typing right after launch is lost** until the UI has rendered and focused the search
   field (the first responder is the panel itself for a moment). The driver waits until the
   first responder is a text input (`window.inputFocused`) before a test starts.
3. **Launching at all needed safety seams first**, so the spike pulled some of step 2
   forward: at startup the JS calls `setLaunchAtLogin(true)` (would add a login item),
   `setGlobalShortcut` (would grab ⌥Space from the running Sol), `setHyperKeyEnabled` and
   `updateHotkeys`, and the native side registers ⌘Space and ⌘, while `HotKeyManager`
   initializes. The file index writes `~/Library/Application Support/Sol/filesearch.db`,
   which is shared with the real Sol. The JS config paths were hard-coded to
   `/Users/<name>/.config/sol`, and clipboard history uses the real Keychain service `Sol`.
   The review found more: React Native's `Clipboard.setString` and the paste/insert paths
   write the user's general pasteboard, and paste/insert post ⌘V or unicode keystrokes to the
   frontmost app (which work whenever the launching terminal holds Accessibility, since macOS
   charges the child to it); Enter on an empty query asks for Calendar and Accessibility
   permission; copies show a toast window. In the E2E build these are now recorded as effects
   or redirected (the Calendar prompt is skipped and answered "denied"): `NSPasteboard.general` returns a private pasteboard process-wide, the rest
   goes under the config root (see `macos/sol-macOS/Testing/E2E.swift`). The app refuses to
   start with the real config root and exits when its launcher does.
4. The Swift bridging header import in `JSIBindings.mm` is keyed on `DEBUG`, so the E2E
   configuration (a copy of Debug) sets `SWIFT_OBJC_INTERFACE_HEADER_NAME` to
   `sol_debug-Swift.h` rather than touching that file.
5. **The burn-in works**: 19 of 20 runs passed once; the Enter test waited for `hide` and
   then expected `toast`, but the toast is recorded from React Native's module queue and
   can arrive after the hide. The test now waits for both, and effects are recorded under a
   lock at the moment they happen.
6. Debug builds put the code in `sol-debug.debug.dylib`, not the main binary: the "no
   bridge outside E2E" check in `scripts/check.sh` scans every Mach-O file in
   `Contents/MacOS`, with `HotKeyManager` as a positive control.

## Decisions

- **The clipboard seam is native**, not the JS wrapper `src/lib/clipboard.ts` that
  `e2e-research.md` § 3.2 proposed: in the E2E build `+[NSPasteboard generalPasteboard]`
  returns the instance's private pasteboard (a method exchange in `Testing/E2E.swift`, at
  app-delegate init). One place covers native code and React Native's `Clipboard`, and no
  JS file needs a test-mode branch. Step 2 shouldn't add the wrapper.

## Still open (for step 2)

- `settled`: today the driver polls the tree; a JS-side "reactions flushed and committed"
  signal will make waits tighter than the ~100–175 ms seen here.
- The rest of the isolation seams: opening URLs/files/apps and AppleScript/bash recorded,
  window-manager commands recorded, fixture apps (today `/Applications` is read), browser
  bookmarks, *Hide/Restore Notch* (`NotchHelper` sets the desktop wallpaper on every screen and
  writes the real Application Support), clock, network replay, locale/OS
  pins, the appearance restart; `reset` and `testID`s; the scripts settings page still shows
  `/Users/<name>/.config/sol/scripts`.
- ⌘ shortcuts (⌘A, ⌘C, ⌘V in the field) skip `performKeyEquivalent` and the main menu,
  because the bridge calls `panel.sendEvent` only; send ⌘ keys through
  `panel.performKeyEquivalent` and `NSApp.mainMenu` first.
- A run killed with SIGKILL leaves its temp config root behind (the app itself exits);
  step 5 can sweep stale `sol-e2e-*` roots. On SIGTERM or a `fatalError` the private
  pasteboard isn't released (it stays in the pasteboard server until logout); a SIGTERM
  handler calling `E2EProcess.exit()` would close most of that.
- `FORK.md` (*What the fork changes*) to list the E2E configuration and the upstream hooks
  once step 2 settles them.
- Not verified: Fabric mounting with the panel off-screen on a runner without a display;
  GitHub runners have one, so step 7 checks it there.
