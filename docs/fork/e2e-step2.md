# Spec 0, step 2: seams, protocol 2, driver, testIDs

Done on 2026-12-20 (PR #4, stacked on the spike's PR #2). Step 2 of
[spec 0](specs/00-e2e-test-suite.md); step 1 is in [`e2e-spike.md`](e2e-spike.md). The
contract itself is [`e2e/PROTOCOL.md`](../../e2e/PROTOCOL.md): read it before writing tests.

## Result

The E2E build (`./scripts/e2e-build.sh`) can be driven by tests without acting on the user's
session:

- **What reaches outside the app is recorded instead of performed.** That covers opening
  URLs/files/apps, AppleScript and shell scripts, window-manager commands, the notch and the
  wallpaper, Do Not Disturb, killing processes, the Wi-Fi password, modal alerts and file
  panels, the shortcut recorder's event tap, and JS reload/restart. Each is an effect kind in
  `PROTOCOL.md`. Sentry, media keys and the Metro packager/inspector connection are off.
- **Fixtures are plain files** (`e2e/fixtures/default/`), in the format given in
  `PROTOCOL.md` → *Fixtures*:
  - the app list;
  - a fake home directory (bookmarks, preference panes);
  - a frozen clock, applied at launch and on each reset;
  - recorded network responses, where an unknown request is a test error.
  Locale, timezone, appearance and OS version are pinned by launch arguments.
- **Protocol 2:**
  - `reset(fixture)` without a relaunch;
  - `settled`;
  - `screenshot`;
  - `key` that routes ⌘ through the window's key equivalents and the main menu;
  - `clock`, `errors`;
  - a `state` dump for debugging only.
- **Element identifiers:** `search-input`, `search-row-<n>`, `search-temporary-result`,
  `search-footer`.

## Writing a test

```ts
import { describe, test } from "bun:test";
import { setupSol } from "./driver";

const sol = setupSol();            // one app per file; reset before each test

test("2+2 copies 4", async () => {
	await sol().type("2+2");
	await sol().expectRow(0, { text: "4" });
	await sol().press("enter");
	await sol().expectEffects([{ kind: "toast" }, { kind: "hide" }]);
});
```

- Import only `./driver` (check.sh refuses `src/` imports, sleeps and `state`). Every wait
  polls (2 s default).
- `setupSol(fixture)` takes the fixture as an object (`Fixture` in the driver): `apps`,
  `clock`, `network`, `scripts`, `config`, `state`, and `files` for anything else, such as the
  fake home under `e2e/home/`. Look at `e2e/protocol.test.ts` for each kind.
- A test that triggers a test error (an unknown request, a JS exception) must consume it with
  `expectErrors`. Otherwise the test fails at its end.
- Keys by name: `press("enter")`, `press("cmd+a")`, `press("down")`. Use
  `type(text, "insert")` when key-by-key typing would fire intermediate work (see
  below).
- Burn-in before a PR: `bun test e2e --rerun-each 20`, which must pass every time.

## Timings (20× burn-in, 29 tests, Apple Silicon, 10 cores)

| | median | max |
|---|---|---|
| `reset` | 64 ms | 143 ms |
| `settled` | 16 ms | 49 ms |
| Per test | 119 ms | 2.1 s |
| Two instances launched to ready | ~0.7 s | |
| Typed `2+2` to `4` in the tree | ~125 ms | |

The 2.1 s test is the clipboard-history test: it waits twice for the app's 1 s clipboard
poller.

## Decisions and deviations

- The OS version reaches JS by overriding `Platform.__constants.osVersion` (a private React
  Native API); natively, the `OSVersion` constant reads `-SolOSVersion`.
- `src/testing/` is in every JS bundle (Metro has no build configurations). It stays inert
  unless the native side reports E2E; the native bridge is E2E-only.
- Clipboard item ids stay on `Date.now()` (upstream). Only the displayed time uses the
  clock: an id from a frozen clock collides in MiniSearch.
- `reset` first lets in-flight work finish. Test errors that arrive late fail the next
  `reset`, so they can't leak into the next test.
- Still not isolated, listed in `PROTOCOL.md`: the process list, system preference panes, and
  now-playing info, which are read-only; and JS `WebSocket`, which Sol doesn't use.

## Still open

For step 3 (characterization tests):

- Typing a flight number key by key fires one request per prefix (`KL1`, `KL12`, …). That is
  upstream behaviour. Under replay each prefix is an unknown request, so the protocol tests
  use `via: "insert"`. Pin this behaviour in a characterization test.
- Clipboard-history tests wait for the 1 s clipboard poller. A bridge command that triggers
  the check would make them fast.
- `reload`, `restart` and `filePicker` are recorded but untested: no UI path reaches them and
  the protocol has no click. The folder picker in Settings → General may be reachable with
  Tab/Enter.

Small review suggestions, not done:

- `src/testing/bridge.ts` has a stale JSDoc above `idle`.
- The `beforeEach` limit in `setupSol` equals the driver's reset timeout (30 s). On a hang,
  the hook's generic timeout can hide the step that `reset` names; make the hook longer.
- The JS idle deadline equals native's, so native times out first and loses the pending
  count. Make the JS deadline a little shorter.

Not for step 3: coverage (step 4); sweeping temp roots left by SIGKILL and failure artifacts
(step 5); a display-less runner (step 7).
