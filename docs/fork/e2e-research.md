# Sol fork: a fast, stable, effective e2e suite with change-based selection

Research for the design decision. Written 2026-12-19 against this repo at `3b5ae6d`.
Nothing was built or launched, and the repo was not modified. Per-test speeds below are **estimates** from the architecture, not measurements; the first spike should measure them.

---

## 0. Recommendation in one paragraph

Build **three layers that share one test language (TypeScript, `bun test`)**, plus a tiny OS-level smoke check:

1. **Unit** (exists): pure helpers in `bun test`. Takes milliseconds.
2. **Store integration ("headless e2e")**: the real MobX root store (`src/store.ts`) running in bun with a **fake native layer** (fake `solNative`, a fake `react-native` `Clipboard`/`Linking`, a fake clock, a fixture app list). Tests drive it the way the native side does: `keystroke.keyDown({keyCode: 36, …})` and the query text. They assert on `ui.searchItems`, the clipboard, opened URLs, toasts and hide/show. Each test takes about 1–20 ms, so hundreds run in seconds. They are deterministic and run in parallel sessions without starting the app. **Most of what the five specs need is verified here.**
3. **App e2e via an in-app test bridge**: an **E2E build** of the real app (its own build configuration and bundle id, compiled-in `SOL_E2E` flag, never in Release) launched with a per-worker temp config root. In this build global hotkeys, the hyper key, media keys, status bar items, the network and real OS side effects are off. A **localhost WebSocket bridge** injects key events into the *same native function the NSEvent monitor calls*, types text into the real native text field, and reads back three things: the rendered view tree (`accessibilityIdentifier` + text), a JS store snapshot, and a log of recorded side effects. These tests exercise native → JS → Fabric → native for real, **without focus, Accessibility/TCC permissions or the user's clipboard**. That makes them usable by agents on the maintainer's Mac while it is in use, in parallel, and on GitHub-hosted runners. Estimate: about 1–2 s app start per worker, then 0.1–0.5 s per test.
4. **OS-level smoke** (5 or fewer tests, nightly or before installing a build, not per change): XCUITest or a small AX/CGEvent script in a **tart VM** or a dedicated macOS user session. It covers what only the real OS can show: the global hotkey opens the panel, real typing works, resign-key hides the panel, Enter pastes into TextEdit.

**Selection:** for layers 1–2, `bun test --changed` (bun 1.4.5 has it built in, using the import graph). For layer 3, a **per-test coverage map** (JS via istanbul in the E2E bundle, Swift via LLVM profiling) that a nightly or on-main full run writes. Three things always apply: a smoke subset always runs, new or changed tests always run, and an unmapped code file triggers a full run.

**Anti-flake:** no sleeps (wait on a bridge "settled" signal plus polling), hermetic fixtures, zero retries in gating runs, and burn-in of new tests with `--rerun-each 20`. Randomized order nightly, quarantine with a deadline.

**Effectiveness:** a red→green proof per PR (new tests must fail on the base commit), Stryker mutation testing on changed JS lines (layers 1–2), and a curated **"sabotage" patch set** for the native and e2e layers that must turn the suite red. Agents may not weaken existing acceptance tests in feature PRs.

The rest of this document gives the reasoning, the options considered and the details.

---

## 1. What makes Sol hard to test end to end (from the code)

| Constraint | Where | Consequence for testing |
|---|---|---|
| Non-activating `NSPanel` that **hides on resign key** | `macos/sol-macOS/views/Panel.swift:46-50` | Any tool that clicks elsewhere or activates another app hides Sol. OS-driven tools must keep it key. |
| Navigation keys come from an **NSEvent local monitor**, not the TextInput | `managers/HotKeyManager.swift:35-110` (swallows Esc/arrows/Enter/Tab, Ctrl+J/K/N/P, Cmd+1-9) | Driving `ui.setQuery` alone skips the keyboard path. Real events or an injection into the monitor's logic are needed. |
| **Global hotkeys registered at init**: `mainHotKey` Cmd+Space and `settingsHotKey` Cmd+, are created when `HotKeyManager.shared` is first touched | `HotKeyManager.swift:18-32` | A test instance would grab Cmd+Space or Option+Space from the maintainer's running Sol. Test mode must not create them. |
| **Hyper key** shells out to `/usr/bin/hidutil` and installs a CGEventTap | `HotKeyManager.swift:245-363` | It changes the system keyboard mapping. It must never run in tests. |
| Persistence hard-coded to the real user | `src/stores/config.ts:3` (`/Users/${userName}/.config/sol`), `scripts.store.tsx:7`, `clipboard.store.tsx:11`, `ui.store.tsx:134-142` (default search folders), `AppDelegate.swift:11-17` (images dir), `FileSearchIndex.swift:20` + `FileConstants.swift:6` (Application Support), `SolNative.swift:5` (`Keychain(service: "Sol")`) | Tests would read and write the maintainer's real config, state, clipboard history and index. A config-root override is needed. |
| Clipboard = `NSPasteboard.general`, polled every 1 s | `ClipboardHelper.swift:7-25`; JS writes via RN `Clipboard.setString` (`keystroke.store.ts:252`, `items.tsx:724,745`) | Tests would clobber the user's clipboard, race each other in parallel, and wait up to 1 s for the poller. |
| Paste/insert = **CGEvent posting at `cghidEventTap`** (Cmd+V or unicode keystrokes into whatever is frontmost) | `ClipboardHelper.swift:38-118` | In a test run on the dev Mac this would type into the maintainer's editor. It must be recorded, not posted, except in the OS-level smoke layer inside a VM. |
| Opening things: RN `Linking.openURL`, `SolNative.openFile` (`NSWorkspace.openFile`), AppleScript, bash | `keystroke.store.ts` (many), `SolNative.swift:72-76,98-122` | These would open browsers and apps for real. Record them in test mode. |
| Panel shown and made key at launch | `AppDelegate.swift:85` → `PanelManager.showWindow` → `makeKeyAndOrderFront` (`PanelManager.swift:23-40`) | A test instance steals keyboard focus from the user. Test mode: order front without key (or offscreen / alpha 0). |
| App list = live scan of `/Applications` on **every show** | `ui.store.tsx:872-878`, `ApplicationSearcher.swift:264-338` | Ranking tests become machine-dependent ("cal" depends on what's installed). Use a fixture app list. |
| Network: flight scraping per keystroke, Google Translate | `ui.store.helpers.ts:376-488`, `lib/translator.ts` | Non-deterministic and leaks queries. Block it or replay fixtures. |
| Time: `Date.now()` in ranking (frecency spec 4), timezone conversion, calendar | `ui.store.tsx:624`, helpers | A fixed and injectable clock is needed (spec 4 already asks for "inject now"). |
| Locale/OS-dependent output: decimal style, `OSVersion` emoji filtering, appearance restart | `SolNative.swift:20-27`, `emoji.store.tsx`, `ui.store.tsx:1105-1127` | Pin locale, timezone and OS version in test mode, and disable the appearance restart. |
| Bundle id shared by debug builds; `run-debug.sh` quits other Sols | `scripts/run-debug.sh` | Today only one Sol can run. That blocks parallel agent sessions. |

**Good news from `node_modules`:**
- On Fabric macOS, `testID` maps to `accessibilityIdentifier`. See `node_modules/react-native-macos/React/Fabric/Mounting/ComponentViews/View/RCTViewComponentView.mm:544-554` (`testId` → `setAccessibilityIdentifier:`); TextInput copies it too (`TextInput/RCTTextInputUtils.mm:34`).
- A view with a `testID` is **never flattened away**: `ReactCommon/react/renderer/components/view/ViewShadowNode.cpp:68-70`, where `formsView` includes `!viewProps.testId.empty()`.
- Text is readable: `RCTParagraphComponentView.mm:331-337` returns the attributed string as `accessibilityLabel`.

So XCUITest, Appium and an in-app tree walker can all find `testID`s and read row text. Today the app has **no `testID`s at all** (`grep testID src` finds nothing), so adding them is step one for any option.

---

## 2. Tooling options for driving a react-native-macos app (2026)

### 2.1 XCUITest (a macOS UI-test target in the Xcode project)
- **How:** add a `sol-macOSUITests` target, `XCUIApplication(bundleIdentifier:)`, query `app.descendants(matching: .any)["result-row-0"]`, `typeText`, `typeKey(.enter, modifierFlags: [])`.
- **RN Fabric:** works through accessibility. `testID` becomes `accessibilityIdentifier` (§1).
- **Speed:** slow-ish. Each query snapshots the AX tree through testmanagerd, often 100–500 ms per interaction; launching per test costs seconds. Typical suites run seconds per test.
- **Flakiness sources:** XCUITest **needs the target app frontmost and an unlocked session**. Apple's forum answer: XCUITest relies on Accessibility and the app being frontmost, and cannot run with a locked screen ([Apple forum 840965](https://developer.apple.com/forums/thread/840965)). Sol is an `LSUIElement` agent app with a non-activating panel. Activation semantics differ from a normal app ([agent/status-bar app quirks, forum 773715](https://developer.apple.com/forums/thread/773715); [panels/popovers missing from the tree, forum 110856](https://developer.apple.com/forums/thread/110856)). Any focus change (a notification, the user clicking) triggers `windowDidResignKey`, which hides Sol mid-test.
- **Keystrokes to a non-activating panel:** possible while the panel is key. They are real HID-level events, which is exactly what makes them unusable while the maintainer types.
- **Clipboard / paste target:** the clipboard can be read from the test process (`NSPasteboard.general`; shared with the user). Paste can be checked against a second app such as TextEdit via `XCUIApplication(bundleIdentifier: "com.apple.TextEdit")`.
- **CI:** needs `automationmodetool enable-automationmode-without-authentication` (admin) to avoid the password prompt ([forum 793307](https://developer.apple.com/forums/thread/793307), [forum 693850](https://developer.apple.com/forums/thread/693850)). TCC prompts (Accessibility, Automation) can't be clicked through by XCUITest. Pre-granting by editing the user `TCC.db` is fragile and broke on newer images ([CircleCI macOS testing](https://circleci.com/docs/guides/test/testing-macos/index.md), [forum 834560](https://developer.apple.com/forums/thread/834560)). GitHub-hosted runners are logged-in GUI sessions, so it is *possible*, but I found no official statement that they grant Accessibility by default.
- **Maintenance:** Swift tests in a second language; Xcode project churn (upstream merge conflicts in `project.pbxproj`).
- **Verdict:** right for the **OS-level smoke layer only**, and only in a VM or a separate user session.

### 2.2 Appium Mac2 driver
- XCTest-based WebDriverAgentMac behind WebDriver. Requires Xcode, Accessibility for "Xcode Helper", and optionally `automationmodetool …` ([Getting Started](https://appium.github.io/appium-mac2-driver/latest/getting-started/)). Driver 5.x needs Appium 4. It supports the latest two macOS/Xcode majors (Xcode 27.2+ needs driver ≥ 4.6.1). Known startup issue: "WebDriverAgentRunner-Runner is from unidentified developer", fixed by signing WDA ([Troubleshooting](https://appium.github.io/appium-mac2-driver/latest/troubleshooting/)). Repo: [appium/appium-mac2-driver](https://github.com/appium/appium-mac2-driver) (active, ~190 stars).
- It inherits **all** XCUITest constraints (frontmost app, unlocked session, TCC) **plus** an Appium server, WebDriver round trips (slower) and a Node/Appium version matrix to maintain. Its one advantage is writing tests in TS/JS.
- **Verdict:** no. More moving parts than XCUITest, same limits.

### 2.3 Detox
- Detox targets iOS simulators and Android emulators. Its README lists macOS only as the **host** OS ([wix/Detox](https://github.com/wix/detox/)). I found no support for react-native-macos desktop targets; issue-tracker hits about macOS are all about running iOS tests on Mac runners ([#4415](https://redirect.github.com/wix/Detox/issues/4415)). Its gray-box idea (sync with the JS thread, wait for idle) is worth copying in the bridge.
- **Verdict:** not available for this app.

### 2.4 Maestro
- Supported targets: "Android, iOS, React Native, Flutter, and web applications" ([supported platforms](https://docs.maestro.dev/platform-support/supported-platforms)). Maestro **Studio** is a macOS app, but macOS desktop apps are **not** a test target ([Studio desktop](https://docs.maestro.dev/getting-started/maestro-studio-desktop)).
- **Verdict:** not available.

### 2.5 In-app test bridge (debug/E2E build only)
- **How:** a compiled-in (`#if SOL_E2E`) server on `127.0.0.1:<port>` (WebSocket; random port and token passed at launch). Commands: `key`, `type`, `state`, `tree`, `clipboard`, `effects`, `reset`, `settled`, `coverage`, `screenshot`. Details in §3.
- **RN Fabric:** it reads the real mounted NSView tree (`accessibilityIdentifier`, `accessibilityLabel`) and the real stores.
- **Speed:** no AX snapshots and no HID. Estimate: ~5–30 ms per command round trip, ~16–50 ms for a key to show up rendered, ~50–100 ms to reset between tests, ~1–2 s app start per worker with the bundle embedded (`FORCE_BUNDLING=YES`).
- **Flakiness:** low if every wait is on a "settled" signal (§5). There is no focus and no window server in the loop.
- **Non-activating panel:** irrelevant. Events are injected into the app's own handler, so no key window is needed (see the spike item in §3.3).
- **Clipboard / paste:** a private named pasteboard per instance, and a recorded `paste`/`insert` effect with the exact string. This **verifies what Sol would paste, not that the other app received it**. That last hop belongs to the OS-level smoke.
- **CI:** no Accessibility or TCC needed, since the bridge uses no AX and no CGEvent posting. It runs on GitHub-hosted macOS runners as an ordinary app process, and several instances run in parallel on one machine.
- **Maintenance:** you own a small piece of infrastructure, estimated at 300–600 lines of Swift + TS, plus seams in upstream files (§3.2). The test-mode branches can drift from real behaviour if the seams are drawn too high, so keep them at the lowest OS boundary.
- **Verdict:** the core of the suite.

### 2.6 Comparison

| | XCUITest | Appium Mac2 | Detox | Maestro | In-app bridge | Store harness (bun) |
|---|---|---|---|---|---|---|
| Works on RN macOS Fabric | yes (AX) | yes (AX) | **no** | **no** | yes | n/a (no UI) |
| Per test (est.) | 1–5 s | 2–8 s | – | – | 0.1–0.5 s | 1–20 ms |
| Needs focus / steals keyboard | **yes** | **yes** | – | – | no | no |
| Runs while the maintainer works / parallel agents | no | no | – | – | **yes** (N instances) | **yes** |
| Needs TCC / automation mode | yes | yes | – | – | no | no |
| Real OS boundary (hotkey, paste into app) | **yes** | yes | – | – | no (recorded) | no |
| Real native→JS→render path | yes | yes | – | – | **yes** | no |
| Language | Swift | TS/any | – | – | TS | TS |
| GitHub-hosted CI | possible, fiddly | fiddly | – | – | easy | trivial |

**Hybrid = store harness (breadth, speed) + bridge e2e (truth of the integrated app) + XCUITest-in-VM smoke (OS boundary).**

---

## 3. The in-app test mode and bridge: what to change and where

### 3.1 Activation (never in Release)
- A new build configuration **`E2E`** (copy of Debug) with `SWIFT_ACTIVE_COMPILATION_CONDITIONS += SOL_E2E`, `GCC_PREPROCESSOR_DEFINITIONS += SOL_E2E=1`, `FORCE_BUNDLING=YES`, its own **bundle id `com.weaselandfox.sol.e2e`** and product name `sol-e2e`. A shared scheme `e2e` goes in `macos/sol.xcodeproj/xcshareddata/xcschemes/`. The separate bundle id keeps TCC, Keychain and the `open` handling apart from Debug and Release.
- Launch: run the binary directly, `build/…/sol-e2e.app/Contents/MacOS/sol-e2e`. Don't use `open`: launching the binary lets N copies run. Arguments: `-SolE2E YES -SolConfigRoot /tmp/sol-e2e/<worker> -SolBridgePort <p> -SolBridgeToken <t> -AppleLanguages '(en)' -AppleLocale en_US` and env `TZ=Europe/Amsterdam`.
- The JS side learns test mode from a native constant (add to `constantsToExport`, `SolNative.swift:21-27`): `{e2e: true, configRoot, osVersionOverride}`. The bridge code and fakes live in **new files** (`macos/sol-macOS/Testing/*.swift`, `src/testing/*`) so upstream merges stay small.
- A guard test: a Release build must not contain the bridge symbols (`nm` check in `check.sh`). The bridge binds to `127.0.0.1` only and requires the token. That keeps the fork public-safe: it ships no secrets and isn't reachable in shipped builds.

### 3.2 Isolation seams (file pointers)

| Seam | Change | Files |
|---|---|---|
| Config root | One `configRoot` from the native constant (default `$HOME/.config/sol`; also fixes the `/Users/<name>` bug). All JS paths derive from it. | `src/stores/config.ts:3-4`, `scripts.store.tsx:7`, `clipboard.store.tsx:11`, `ui.store.tsx:134-142`, `widgets/settings/scripts.tsx:10`; native `AppDelegate.swift:11-17` (images dir) |
| Application Support | Under the config root in test mode | `lib/FileSearchIndex.swift:20`, `lib/FileConstants.swift:6` |
| Keychain | Service `"Sol"` → in-memory dictionary in test mode (or service `Sol-E2E-<run>`) | `lib/SolNative.swift:5,352-369` |
| Global hotkeys | Don't create `mainHotKey`/`settingsHotKey` in test mode (make them lazy); `updateHotkeys`, `setGlobalShortcut` and `setHyperKeyEnabled` record the call instead of registering | `managers/HotKeyManager.swift:18-32,183-266`, `SolNative.swift:164-185,444-456` |
| Key events | Extract the local-monitor closure into `HotKeyManager.handleKeyDown(_ e: NSEvent) -> NSEvent?` and `handleFlagsChanged`. Production calls them from the monitor; the bridge calls them with synthesized `NSEvent.keyEvent(…)` | `HotKeyManager.swift:35-178` |
| Panel | Test mode: `orderFrontRegardless()` without `makeKey`, offscreen or `alphaValue = 0` unless `SOL_E2E_VISIBLE=1`; `hideWindow`/`showWindow` still emit `onHide`/`onShow` and log an effect | `managers/PanelManager.swift:23-46`, `views/Panel.swift:46` |
| Pasteboard | `ClipboardHelper` uses `NSPasteboard(name: "com.weaselandfox.sol.e2e.<run>")` in test mode. The poller interval is bridge-controllable, or the bridge triggers a check directly (no 1 s wait). JS `Clipboard.setString` goes through one wrapper, `src/lib/clipboard.ts`, that calls native, so it lands on the same pasteboard. *(Superseded by the spike: the E2E build redirects `+[NSPasteboard generalPasteboard]` natively, no JS wrapper; see [`e2e-spike.md`](e2e-spike.md) → Decisions.)* | `lib/ClipboardHelper.swift:7-118`, `AppDelegate.swift:98+`, `keystroke.store.ts:252`, `items.tsx:724,745` |
| Paste / insert to frontmost | In test mode, **record** `{kind: "paste"|"insert"|"pasteImage", text}` instead of posting CGEvents | `ClipboardHelper.swift:38-118` |
| Open URL / file / AppleScript / bash | Record `{kind:"openURL", url}` etc. JS: wrap `Linking.openURL` in `src/lib/open.ts` | `SolNative.swift:72-122`, `keystroke.store.ts` (Linking calls), `items.tsx:491-563` |
| Toasts | Record `{kind:"toast", text, variant}` (optionally still show) | `SolNative.swift:371-376` |
| Apps | `getApplications` returns `<configRoot>/fixtures/apps.json` in test mode (names, localized names, paths, bundle ids, icons optional) | `JSIBindings.mm` `getApplications`, `SolNative.swift:64-70`, `ApplicationSearcher.swift:264-338` |
| Clock | `src/lib/clock.ts` `now()`; the bridge sets/advances it. Spec 4's "inject now" uses the same function | `ui.store.tsx:624` and the new frecency code, the timezone helpers |
| Network | Test mode: axios/fetch adapter that **replays recorded fixtures** (VCR, like Ramp) or fails loudly on an unknown request | `ui.store.helpers.ts:376-488`, `lib/translator.ts` |
| Calendar / EventKit | Disabled, or fixture events | `stores/calendar.store.tsx`, `CalendarHelper.mm` |
| Never run in test mode | Sparkle (already off), Sentry, `MediaKeyForwarder` (`AppDelegate.swift:83`), status bar items, LaunchAtLogin, `hidutil`, appearance-restart (`ui.store.tsx:1105-1127`), `DevSettings.reload` on logo click | as listed |
| OS version / emoji filtering | `osVersionOverride` constant so emoji results don't change with the CI image | `SolNative.swift:20-27`, `emoji.store.tsx` |

These seams also make the **store harness (layer 2)** trivial. It uses the same fakes, but in bun.

### 3.3 Bridge protocol (sketch)

```
→ {id, cmd:"reset", fixture:{config, state, apps, clock, network}}   // writes files, calls ui.reloadJsonConfig + store resets; no relaunch
→ {id, cmd:"show"}  / {cmd:"hide"}                                    // PanelManager.show/hide as the hotkey would
→ {id, cmd:"key", code:36, mods:["cmd"]}                              // HotKeyManager.handleKeyDown(synth); if not swallowed, panel.sendEvent
→ {id, cmd:"type", text:"1,5 + 1"}                                    // per-char key events → field editor → RN onChangeText (real native path)
→ {id, cmd:"settled"}                                                 // JS: wait for MobX reactions + 2 rAF/commit; native: main queue drained
→ {id, cmd:"tree"}            ← [{id:"result-row-0", label:"2,5", role, frame, hidden}]   // walk panel.contentView
→ {id, cmd:"state"}           ← {query, focusedWidget, selectedIndex, items:[{id,name}], temporaryResult}
→ {id, cmd:"clipboard"}       ← {string:"2,5", types:[…]}
→ {id, cmd:"effects", since}  ← [{kind:"hide"}, {kind:"toast", text:"Copied to clipboard"}, {kind:"paste", text:"👍"}]
→ {id, cmd:"coverage", reset:true} ← {js: __coverage__ delta, swiftProfile: path}   // for selection (§4)
→ {id, cmd:"screenshot"}      ← PNG of the panel's contentView (cacheDisplay; own window, no Screen Recording permission)
```

- **Native ↔ JS** inside the bridge: native emits an `e2eRequest` event through the existing `SolEmitter`/RCTEventEmitter (`SolNative.swift:47-60`), and JS answers with a new `e2eRespond(id, json)` method. JS registers handlers in `src/testing/bridge.ts`, which is only imported when `e2e` is true.
- **Spike risks to settle first (half a day):**
  1. Does `panel.sendEvent(keyDown)` reach the RN text field's field editor when the panel is **not key**? If not, `type` falls back to calling `insertText(_:replacementRange:)` on the first responder. That is still the real native → JS `onChangeText` path. Second fallback: make the panel key in test mode and run app e2e in a VM or a separate user session only.
  2. Fabric mounts and `onLayout` fire with the panel offscreen or at alpha 0. Expected yes; verify.
  3. Two `sol-e2e` instances side by side: unique ports, config roots and pasteboards, no hotkeys.

### 3.4 Test API (what agents write)

One driver interface, implemented twice: `InProcessDriver` for the bun store harness and `AppDriver` over the bridge. **The same acceptance file can run in both modes**: fast locally, true e2e in the gate.

```ts
test("calc: 1,5 + 1 copies 2,5 (spec 1+2)", async () => {
  const sol = await driver({ apps: "default", clock: "2026-12-19T10:00:00Z" });
  await sol.show();
  await sol.type("1,5 + 1");
  await sol.expectRow(0, { text: "2,5" });     // polls tree/state until match or 2 s
  await sol.press("enter");
  expect(await sol.clipboard()).toBe("2,5");
  await sol.expectEffects([{ kind: "toast", text: /Copied/ }, { kind: "hide" }]);
});
```

Spec coverage check: spec 1 (calc table rows, data-driven), spec 2 (clipboard exact string), spec 3 (fallback row text, Enter → `openURL` with the engine URL, settings change → row follows), spec 4 (seeded `state.json` usage + fixed clock → order; migration from old `frequencies`/`selectionTimestamps`; "instant with ~500 items" as a timing assertion in the store harness), spec 5 (`:thu` → row, Enter → `insert`/`paste` effect with "👍", ⌘Enter → clipboard, ⌥Enter → `:tada:`, skin-tone fixture). All are expressible. The only thing not checked e2e is that TextEdit actually received the text, which is the OS-smoke layer.

### 3.5 Runner

`bun test` for all layers. bun 1.4.5 (installed) has `--parallel=N`, `--shard`, `--timings`, `--rerun-each`, `--retry`, `--randomize --seed`, `--changed[=<base>]`, `--isolate`, junit reporter (`bun test --help`). For layer 3, a worker-scoped fixture starts one `sol-e2e` per worker (a lazily started instance per process plus `reset` in `beforeEach`). Use `--parallel` at about cores/2 to keep the Mac usable. Playwright Test as a generic runner is the alternative (worker fixtures, `--repeat-each`, `--fail-on-flaky-tests`, `--only-changed`, traces). It is mature but adds Node and a second runner. Recommendation: stay on bun unless worker fixtures prove awkward.

---

## 4. How fast, reliable e2e suites are built in practice

- **Ramp: ~3,500 e2e tests in ~5 minutes at ~0.1% flakiness.** The enabler named is **record-and-replay of HTTP** (VCR-style): tests are recorded once against a real environment, then replayed. The suite gates AI review and merge bots ("Review Buddy" waits for static checks, unit tests and e2e). Separately, an adversarial agent, "Testo", writes **throwaway** tests from the diff and **does not add them to the suite** to avoid overfitting ([The Pragmatic Engineer, "Inside Ramp's AI Transformation", Orosz/Salmon/Klaric, 2026-12-01](https://newsletter.pragmaticengineer.com/p/inside-ramps-ai-transformation)). The article doesn't detail parallelism. Numbers are self-reported. (Side note for the coordinator: yes, Gergely Orosz writes *The Pragmatic Engineer* newsletter and hosts its podcast. The X thread itself couldn't be fetched (X returned 402), so its content is unverified here.)
- Ramp's older public posts on its **Python** suite show the same playbook (profile, parallelize, remove shared state), going from ~45 min to <5 min ([Ramp: Faster Python Tests](https://engineering.ramp.com/faster-python-tests), [part two](https://engineering.ramp.com/faster-python-tests-part-two)). There's also a vendor case study on a different "Ramp" (Ramp Network) migrating Cypress → Playwright and cutting flakiness ([Currents](https://currents.dev/posts/currents-and-ramp)).
- **Google:** flakiness grows with test size. Reported: 0.5% of small, 1.6% of medium and **14% of large** tests flaky in a week. Mitigations include re-running only failing tests and automatic re-runs to *detect* flakes ([Google Testing Blog, Micco 2016](https://testing.googleblog.com/2016/05/)). Lesson: keep e2e tests as "medium" as possible (hermetic, one process, no network). That's the bridge design.
- **Slack:** automatic flaky-test detection and **suppression/quarantine** for mobile suites at 550+ PRs/week ([Slack Engineering](https://slack.engineering/handling-flaky-tests-at-scale-auto-detection-suppression)). Also [Atlassian's flakiness tool](https://www.atlassian.com/blog/atlassian-engineering/taming-test-flakiness-how-we-built-a-scalable-tool-to-detect-and-manage-flaky-tests) and [GitLab's quarantine process](https://handbook.gitlab.com/handbook/engineering/testing/quarantine-process/): quarantine with an owner and a deadline, still run non-blocking.
- **Burn-in of new or changed tests:** run new tests N times before accepting them (`playwright test --only-changed=main --repeat-each N`, `--fail-on-flaky-tests` so a pass-on-retry counts as a failure) ([Checkly](https://www.checklyhq.com/blog/five-playwright-cli-features-you-should-know), [playwright-utils burn-in, dependency-graph based](https://seontechnologies.github.io/playwright-utils/burn-in.html)). bun: `--rerun-each`.
- **Cypress guidance:** serial 200–500 tests ≈ 15–30 min, under 10 min with ≥4 parallel machines ([Cypress test performance](https://docs.cypress.io/app/guides/test-performance)). That shows why per-test cost (bridge ≈ 0.1–0.5 s, not 3–5 s) matters more than parallelism.

**Rules distilled (applied in §5):** hermetic fixtures, recorded network, wait on state not time, parallel workers with isolated state, reset instead of relaunch, zero retries in the gate, burn-in for new tests, quarantine with a deadline, rich failure artifacts.

---

## 5. Anti-flake rules for this suite

1. **No sleeps.** A lint rule or grep in `check.sh` forbids `setTimeout`/`Bun.sleep`/`sleep(` in `e2e/**` outside the driver. Waits use `settled` (JS reactions flushed + 2 animation frames + main queue drained), then `expect.poll`-style polling with a 2 s default timeout.
2. **Hermetic per worker:** temp config root, fixture `config.json`/`state.json`/`apps.json`, fixed clock, recorded network (unknown request = test error), private pasteboard, recorded side effects, pinned locale/TZ/OS version/appearance, in-memory Keychain.
3. **Reset, don't relaunch:** `reset(fixture)` between tests. Relaunch only for persistence and migration tests (spec 4 migration), which are tagged `@relaunch`.
4. **Zero retries in gating runs.** Retries exist only in the nightly to *classify* a failure as flaky. Any pass-after-retry is reported as flaky, not green. (bun reports pass-on-retry as pass, so wrap it with a reporter or don't use `--retry` in the gate.)
5. **Burn-in:** every new or modified test runs `--rerun-each 20` (store harness: 100) and must pass every time before merge.
6. **Randomized order nightly** (`--randomize`, seed printed) to catch cross-test coupling.
7. **Quarantine:** a flaky test gets the `@quarantine` tag plus a Things to-do or issue with a date. It runs non-blocking nightly. Fix or delete within 7 days.
8. **Failure artifacts** to `e2e/artifacts/<test>/`: `state.json`, `tree.json`, effects log, app stdout/stderr, panel PNG, last 50 bridge commands. These let agents debug autonomously.
9. **Budget:** e2e default 10 s per test and 2 s per wait. The full layer-3 suite targets under 2 min locally; the store harness targets under 10 s.
10. **Resource etiquette:** `--parallel` ≤ cores/2, kill orphans (`--no-orphans`), never touch `~/.config/sol`. A guard in the driver fails if `configRoot` resolves inside `$HOME/.config/sol`.

---

## 6. Change-based test selection

### 6.1 Options

| Option | How | Precision | Cost | Fit |
|---|---|---|---|---|
| **Static import graph (TS)** | `bun test --changed[=origin/main]`: runs test files whose import graph contains a changed file | good for layers 1–2; blind to black-box e2e (tests don't import src) and to native code | zero, built in | **yes for layers 1–2** |
| **Per-test coverage map** | Record the files each e2e test executes: JS via `babel-plugin-istanbul` in the E2E bundle (Hermes runs the instrumented code; read and reset `global.__coverage__` via the bridge after each test). Swift/ObjC via `-profile-generate -profile-coverage-mapping` in the E2E config, with `__llvm_profile_reset_counters()`/`__llvm_profile_write_file()` per test called from the bridge, then `llvm-profdata merge` + `llvm-cov export`. Select tests whose file set ∩ diff ≠ ∅. | high, covers native too, doesn't rot | moderate: a coverage build plus a nightly map job | **yes for layer 3** (phase 2) |
| Feature tags → path globs | `e2e/map.ts`: `{ "src/stores/ui.store.helpers.ts": ["@calc","@copy"], … }` | ok initially, **rots** as agents add files | low | phase-1 stopgap |
| Predictive / ML selection | Meta-style learned selection ([Predictive Test Selection, Machalica et al., arXiv 1810.05286](https://arxiv.org/abs/1810.05286)) | probabilistic, can miss | high, needs history | no (overkill for one developer) |
| Commercial TIA | Datadog Test Impact Analysis: per-test coverage, skip a test only if it passed on a commit with identical covered files; `ITR:NoSkip` override; run everything when >5,000 files change ([Datadog how it works](https://docs.datadoghq.com/tests/test_impact_analysis/how_it_works/)) | high | paid, sends data out | no, but **copy its rules** |

### 6.2 Recommended algorithm (`scripts/test-affected.sh`)

```
base = merge-base(HEAD, origin/main); changed = diff(base..HEAD) ∪ uncommitted
1. Layers 1–2: bun test --changed=$base src e2e/harness           # import graph
2. Always: smoke set (@smoke, ~10 app-e2e tests, < 15 s)
3. Always: new/modified test files (+ burn-in --rerun-each 20)
4. Layer 3: tests whose coverage set ∩ changed ≠ ∅                  # from e2e/.cache/coverage-map.json
5. Full layer 3 if ANY of:
   - map missing or older than main's last native/JS change by > N commits
   - a changed code file (src/**, macos/sol-macOS/**, patches/**, package.json, bun.lock,
     macos/Podfile*, babel/metro/tsconfig, *.xcconfig, project.pbxproj, e2e/driver/**) is in no coverage set
   - commit message contains [full-e2e]
6. Docs-only (docs/**, *.md): smoke only
```

- **Full run** on every push to `main` (it also refreshes the map) and nightly with randomized order.
- **For a single-developer repo:** start with steps 1–3 + 5 (a full layer-3 run whenever code changes). If layer 3 stays under ~2 min that is enough; add the coverage map (step 4) when the full app suite passes ~2–3 min. Selection mostly saves time for agents iterating, so the speed of the bridge matters more than selection precision.

---

## 7. Effectiveness: catching regressions, and agents writing tests that just pass

1. **Red → green proof per PR (cheap, strongest).** For a feature or bug-fix PR, the new or changed tests must **fail on the base** and pass on the head. Layers 1–2: check out base `src/` into a temp worktree, run the head's tests, expect failures. Layer 3: cache built `sol-e2e.app` per commit SHA (`build/e2e-cache/<sha>`) and run the new tests against the base build. `check.sh --prove` prints the before/after table into the PR.
2. **Mutation testing on JS (layers 1–2).** StrykerJS with the generic **command runner** (`bun test …`; StrykerJS supports any runner via its command runner, see [Stryker docs](https://stryker-mutator.io/docs/stryker-js/guides/nodejs/)). The community `stryker-mutator-bun-runner` ([pkg](https://www.pkgstats.com/pkg:stryker-mutator-bun-runner)) is unofficial; use it only if it proves stable. Scope `--mutate` to files and lines changed in the PR, use `--incremental`, and gate at a **mutation score ≥ 70% on changed lines** (advisory first, blocking once it's stable). That stays fast because the store harness runs in milliseconds.
3. **Sabotage set for native and e2e (mutation testing, curated).** `e2e/sabotage/*.patch`, one per critical behaviour: drop decimal-comma normalization; Enter copies `value (query)` again; HotKeyManager stops swallowing Enter; frecency sort ignores recency; the emoji `insert` path pastes the shortcode; panel `hideWindow` no longer emits `onHide`; `configRoot` ignored. Nightly: apply each, build, run the selected tests, and **each patch must turn ≥ 1 test red**. A surviving sabotage gets a to-do. Each spec PR adds 1–2 sabotage patches for its own behaviour.
4. **Acceptance tests from specs, written first.** Turn each spec's acceptance table into a data-driven test (`e2e/acceptance/spec-0N.test.ts`) **before** the build session, marked `test.todo` or failing. Feature sessions make them green. **Feature PRs may not edit `e2e/acceptance/**` or the driver.** `check.sh` fails if they do, unless the commit says `[acceptance-change]` and the maintainer OKs it.
5. **Agent guard-rails (lint or grep in `check.sh`, plus TARS review):**
   - No `.skip`, `.only`, `{retry}`, `test.todo` additions or `--update-snapshots` in a feature PR without being listed.
   - App e2e tests may only use the driver API, with **no imports from `src/`**, so they stay black-box.
   - `isE2E`/`SOL_E2E` may only appear in `src/testing/**`, `src/lib/{clock,clipboard,open}.ts` and `macos/sol-macOS/Testing/**` plus the listed seams. No feature logic may branch on test mode.
   - Every test must assert something user-visible (row text, clipboard, effect). Reject tests whose only expectation is "didn't throw".
   - TARS reviews test diffs separately from implementation diffs ("would this test fail if the feature were removed?").
6. **Adversarial, non-persistent agent tests** (Ramp's Testo idea, optional later): an agent probes the PR through the bridge without trusting the PR description. Its tests are not added to the suite.

---

## 8. Main risks

1. **The bridge doesn't exercise the OS boundary.** It can't prove that the global hotkey registers, that real key events route through the window server, that resign-key hides the panel, that TCC works, or that paste lands in another app. Mitigation: the OS-smoke layer (XCUITest in a tart VM; Apple's license allows 2 macOS VMs per Mac), run nightly or before `install-local.sh`.
2. **Test-mode drift.** Fakes at too high a level mean tests pass while the real path breaks. Mitigation: seams at the lowest OS call only (CGEvent post, NSWorkspace, pasteboard name, hotkey registration). The JS and most native code run unchanged.
3. **The key-injection spike may fail** (sendEvent without a key window). Fallback: `insertText` on the first responder, or key-window mode in a VM/user session (loses parallel-on-dev-Mac).
4. **Upstream merge friction.** The seams touch `HotKeyManager.swift`, `ClipboardHelper.swift`, `PanelManager.swift`, `config.ts`, `keystroke.store.ts` and `project.pbxproj` (new config and scheme). Keep the diffs small, put logic in new files, mark with `// Fork:`. `testID`s added to widgets are tiny but touch many files.
5. **CI cost and safety.** macOS runner minutes count at a premium on private repos (check current pricing; they're free for public repos on standard runners). Builds take minutes, so run CI e2e on `main` and nightly and let agents run locally per change. **Never attach a self-hosted runner on the maintainer's Mac to this repo if it goes public**: PRs from forks could execute code on that machine.
6. **Maintenance budget (estimates).** Store harness about 1 day, bridge MVP 2–3 days, coverage map 1–2 days, sabotage set and Stryker about 1 day, OS smoke in a VM 1–2 days.

---

## 9. Suggested order of work (the "before everything else" project)

1. Spike (half a day): E2E config and bundle id, panel non-key, `handleKeyDown` injection, one round trip `type("2+2") → tree`.
2. Store harness + fakes (`src/testing/fakes`, bun preload mocking `react-native`, `@sentry/react-native`, `react-native-restart-newarch`, assets), with acceptance tests for specs 1–5 written as failing tests.
3. Bridge MVP: `reset/show/key/type/settled/tree/state/clipboard/effects/screenshot`, the isolation seams from §3.2, `testID`s on MainInput, result rows, the temporary result row and the footer.
4. `scripts/e2e.sh` (build once, cached by source hash; `--parallel`), `scripts/test-affected.sh` (steps 1–3 + 5), wired into `scripts/check.sh` and the CLAUDE.md "Done means".
5. Anti-flake gates (burn-in, no-retry, grep rules), failure artifacts.
6. Effectiveness: red→green proof, sabotage set, Stryker on changed lines.
7. Later: coverage map (when layer 3 exceeds ~2–3 min), OS smoke in tart, GitHub nightly workflow.

---

## 10. Open decisions

1. **Architecture:** hybrid (bun store harness + in-app bridge e2e + tiny OS smoke in a VM), or pure black-box XCUITest? Black-box would be slower, steal focus, need TCC, and couldn't run while they work or in parallel agent sessions.
2. **Test mode inside the app:** OK to add a debug-only `E2E` build configuration with its own bundle id, a localhost bridge and isolation seams in upstream files (hotkeys, clipboard, panel, config paths)? It means more merge surface with upstream, and the side benefit is a config-root override.
3. **Where e2e runs:** locally only (agents on the maintainer's Mac; free, fast) vs GitHub-hosted CI too (on main/nightly; costs macOS minutes while private) vs a tart VM for the OS smoke.
4. **Gate strictness for agent PRs:** a mandatory red→green proof? Burn-in count (20)? Mutation threshold on changed lines (start advisory at 70%)? "Feature PRs can't edit acceptance tests"?
5. **Selection depth now:** start with import graph + smoke + full app suite on code changes, and add the coverage map later (recommended), or build the coverage map up front.
