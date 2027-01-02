# Testing Sol

| Tests | Where | Run |
|---|---|---|
| Unit tests, for what needs no app (`SolCore`) | `app/Tests/` | `./scripts/unit-tests.sh` |
| e2e: what a user can see, in the real app | `e2e/` | `./scripts/e2e-run.sh` |
| OS smoke: real keys, focus, the system clipboard | `e2e/os/` | GitHub Actions only, **never on your Mac** |
| The test scripts themselves | `e2e/tools/` | `bun test e2e/tools --path-ignore-patterns=` |

`./scripts/check.sh` runs all of these but the OS smoke, with types, lint, a few rules and the release build.
`--no-mac` runs only what needs no Mac.

## Running e2e tests

```sh
./scripts/build.sh e2e                                     # after every change to the app
./scripts/e2e-run.sh                                       # everything, about 25 s
./scripts/e2e-run.sh e2e/characterization/search.test.ts -t "web-search"
./scripts/e2e-run.sh --seed 1234                           # the order of that run again
./scripts/e2e-run.sh --repeat 20 e2e/settled.test.ts       # is it flaky? names the failing seeds
bun test e2e/characterization/search.test.ts               # quick, in file order; any app
```

You can keep working meanwhile, and several sessions can run tests at once: the app never takes the
focus or your keys, has a clipboard of its own and never touches `~/.config/sol`.

- **Order:** random within a file, from the printed seed. Files run side by side, one per three cores and at
  most four; which ones overlap differs per run, so a seed doesn't repeat that.
- **The app must be built from the sources as they are,** or `e2e-run.sh` refuses to start. It compares
  their content (`scripts/e2e-sources.sh`) with what `build.sh` noted. `--old-app` runs anyway, and
  `$SOL_E2E_APP` names another app. A plain `bun test` doesn't check.
- **Time limit:** 15 s per test (bun's own 5 s with a plain `bun test`). It guards against a hang; the
  driver's limits (2 s for an expectation, 5 s for a command, 12 s for `show` and `hide`) should fail first.
  At the limit bun kills the app, so the file's next tests fail as well: look at the first one.

## How it works

`build.sh e2e` builds `sol-e2e.app`, with its own bundle id and
a test bridge, a WebSocket server on 127.0.0.1. The driver (`e2e/driver/`) starts the app on a temporary
config folder and talks to the bridge. [`e2e/PROTOCOL.md`](../../e2e/PROTOCOL.md) has every command, launch
knob, effect, fixture file and element id. Tests see Sol only through it. That is how
the rewrite from React Native to Swift was checked: by the same tests.

- **Keys** go to the panel and the menu, as AppKit would send them.
- **What reaches outside the app is recorded, not done** (an *effect*): opening apps and URLs, scripts,
  pasting, toasts, prompts. Global hotkeys aren't registered; `hotkey` does what pressing one does.
- **What the app reads comes from the fixture** (`e2e/fixtures/`): apps, clock, network answers, home
  folder, permissions. A request without a recorded answer is a *test error*, which fails the test.
- **`reset`** puts the running app back at the fixture before each test, which is much faster than a launch.
- **The bridge is only in the E2E build** (`SOL_E2E`). `check.sh` checks this, and that no other code asks for it.

## Writing a test

```ts
import { describe, expect, test } from "bun:test";
import { setupSol } from "../driver";

const sol = setupSol({ clock: "2026-12-19T10:00:00Z" }); // one app for the file, reset before each test

describe("calculator", () => {
	test("Enter copies the result and hides Sol", async () => {
		await sol().type("2+2");
		await sol().expectRow(0, { text: "4" });
		await sol().press("enter");
		await sol().expectEffects([{ kind: "toast" }, { kind: "hide" }]); // in any order
		expect(await sol().clipboard()).toBe("4");
	});
});
```

- Put it in the file of its area in `e2e/characterization/`; a new file costs an app launch (about 1 s).
  "Today: …" marks behaviour that is pinned but not wanted. `@smoke` marks a fast test of a core flow,
  `@relaunch` one that restarts the app, which only tests of what is saved need.
- Import only the driver. Assert on what a user sees: rows, texts, effects, the clipboard.
- See it fail once without your change. For behaviour that matters, add a patch to `e2e/sabotage/`.
- A table of cases belongs in a unit test.

**Waiting**
- Never sleep. `expect…` and `waitFor…` poll for 2 s. `settled()` returns once everything sent before it is
  on screen, in a window of the height that goes with it; after it, `textsOf`, `tree`,
  `clipboard` and `screenshot` can be read directly.
- `settled` doesn't wait for what takes time outside the main actor: the app scan (`show` and `reset` do), a
  script, a network answer, a timer, views that still move. Wait for what those show.
- Don't wait for something to stay away. Wait for what comes instead, or `settled()`, then check.
- Effects come from several threads: a toast can be recorded after the hide that follows it. Expect both.
- Input has been handled when its command replies, so the next key acts on it without a `settled`.
  `type(text, "insert")` enters text at once, without a reaction (a request, say) to each letter.
- Work a test leaves behind that goes wrong later fails the *next* test's `reset`, which says so.

**Reading**
- Read rows by id (`search-row-0`). The tree is the one a screen reader gets, so an element without an
  accessibility id or text isn't in it.
- The tree has no colours and the screenshot no glass.
- An expected test error must be taken with `expectErrors`, or the test fails at its end.
- An id made from the time repeats while the fixture's clock stands still.

**Bun**
- `test.each`, `.concurrent` and `.serial` leave no failure artifacts, and `.each` can throw: the preload
  (`e2e/driver/preload.ts`) wraps only plain `test`, `it` and `describe`. `scripts/e2e-rules.sh` refuses
  them, like `.skip` and `.only`. Use a loop.
- `--rerun-each` repeats one order; `--repeat` takes a new seed for each run.

## When a test fails

The output names a folder in `build/e2e-artifacts/<run>/<file>/<test>/` with the error, tree, effects,
clipboard, test errors, window, a screenshot, the app's logs and state, and its last 50 commands with their
answers (`commands.json`: often the best start). A killed app leaves only logs and commands. `reset-failed`
and `launch-failed` are failures outside a test. Runs older than 7 days are deleted.

**A test that fails now and then has a cause; find it.** There are no retries. Run the file with
`--repeat 20`: that catches a test failing 1 time in 7 with 95% certainty, rarer ones need more runs. Load
from other programs often doesn't bring a race back, since what matters is *which* thread is busy. These
knobs make it certain, through `setupSol(fixture, { env })`:

| Knob | Makes |
|---|---|
| `SOL_E2E_BUSY_AFTER_INPUT_MS` | the main thread busy after each input: it handles what comes in, but never rests |
| `SOL_E2E_BUSY_LOGIC_AFTER_INPUT_MS` | the main thread blocked after each input: everything waits |
| `SOL_E2E_RESIZE_AFTER_INPUT_MS` | the window lay out its content over and over after each input |
| `SOL_E2E_INPUT_AT_ONCE` | `show` and `hide` reply at once, without settling |
| `SOL_E2E_APPLESCRIPT_MS` | each AppleScript take that long |

A test of a race passes for nothing when the race isn't there. Check that it was, as `settled.test.ts` does with
the time `settled` took.

If CI fails and your Mac doesn't, believe CI: a slower machine shows timing a fast one hides.

## Races and traps in the app

**Why there are few races.** Typed text, keys, showing and hiding are all handled on the main actor when they
arrive ([analysis](analysis.md), 1.2), so nothing can overtake anything. Before version 3 text and keys reached
the JavaScript by different roads, and the bridge had to hide that from the tests. Now it only sends the input. What is
left to watch:

- **Work that comes back after an `await`** finds another state than it left: the user typed on, hid Sol or
  changed the setting again. Check that before using the result, as `translate` and `applyLoginItem` do.
- **SwiftUI draws later than the model changes.** The panel has it draw before each key, and when it hides
  (`drawNow`), so a key goes to the right field and the field is empty before the user can type again.
  `reopen.test.ts` has the tests.
- **Focus:** `FocusState` comes a moment late, and is lost when the focused field goes or the window hides.
  Use `.takesKeyboard(when:)`.

**SwiftUI and AppKit**
- **Anything to click outside a scroll view is a `Button`, not `onTapGesture`:** the window can be dragged by its
  background, and on macOS 26 that takes the click. macOS 27 doesn't show it, so a test there proves nothing.
- `onKeyPress` works only while something has SwiftUI's focus. Keys go through `AppModel.press`.
- ⌫ arrives as `\u{7F}`; `KeyEquivalent.delete` is another character.
- A text field doesn't report an undo to its binding (`PanelManager.takeOverText`).
- A binding made from an optional (`Binding($model.form)`) crashes when the value goes while its field is still there.
- A `LazyVStack` in a dropdown has no height yet when it opens: use a `VStack`.
- `#selector(NSText.copy)` is `NSObject.copy`; `#selector(NSText.copy(_:))` is ⌘C.
- SwiftUI hears of ⌘ held down only from the app's queue of events, so the bridge posts it there.
- An app started without a window can still take the focus: the E2E build sets the activation policy
  `.prohibited` before it launches, and its panel can't become key.

**By reading, never seen in a test:** the E2E panel never has the keyboard, so losing it (a click elsewhere), the
global shortcuts themselves and the recorder's event tap run only in the OS smoke or by hand.

## Sabotage: can the tests fail?

`./scripts/sabotage.sh` applies each patch of `e2e/sabotage/`, builds and expects a red suite; with names,
only those. It takes about 35 s per patch, needs a clean tree and leaves no E2E app behind. Run it after a
change to the driver, the bridge or the scripts. A patch may only change the contents of files, not add, delete or
rename them. One that no longer applies is an ERROR: make it again with `git diff -U1` under its comment.
Started with `&` from a script it ignores Ctrl-C's signal (INT): stop it with TERM, which works once the
build or test run it is in has ended. The script's comment has the last counts.

## CI and the OS smoke

CI is a backup: `check.sh` on your Mac is the full check, and GitHub's Macs are scarce. `.github/workflows/ci.yml`:

| Job | Runner | Pull request | `main`, by hand |
|---|---|---|---|
| `check.sh --no-mac`: tooling tests, types, lint, rules | Ubuntu | yes | yes |
| unit tests and the whole e2e suite | Mac | no | yes |
| OS smoke | Mac | when the app, the smoke, the test driver or the workflow changed, after the first job passed | yes |

A newer run on the same branch cancels the older one, on `main` too. A pull request that conflicts with
`main` starts no run.

The Macs run macOS 26, the oldest that Sol supports, and are several times slower than a developer's: both show
what a fast Mac with a newer macOS hides. Before merging a larger change, run the whole suite there:
`gh workflow run ci.yml --ref <branch>`.

The OS smoke (`e2e/os/`, `scripts/e2e-os.sh`) drives a Debug build with System Events: the global hotkey,
typing, losing the focus, pasting into TextEdit. The E2E build can't show those. It takes over the keyboard,
the clipboard and `~/.config/sol`, so `bunfig.toml` leaves it out, and the script and its helpers refuse to
run anywhere but on a GitHub-hosted runner (search for `OS-SMOKE-GUARD`). It grants the app Accessibility
in the runner's TCC database; without it macOS drops pasted keys silently.
