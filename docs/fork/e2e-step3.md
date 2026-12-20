# Spec 0, step 3: characterization, smoke set, acceptance tests

Done on 2026-12-20 (stacked on step 2's PR #4). Step 3 of
[spec 0](specs/00-e2e-test-suite.md); step 2 is in [`e2e-step2.md`](e2e-step2.md). The
contract is [`e2e/PROTOCOL.md`](../../e2e/PROTOCOL.md), now version 3.

## Result

- **Characterization tests** (`e2e/characterization/`, 63 tests) pin today's behaviour, bugs
  included, for every area in spec 0 § C. A test whose name starts with "Today:" pins
  something a spec or a bug fix is expected to change; that PR updates the test.

  | Area | File | Tests |
  |---|---|---|
  | App search and launch | `search.test.ts` | 5 |
  | Keyboard navigation (arrows, Ctrl+N/P, Enter, Esc, history, ⌘1–9) | `search.test.ts` | 6 |
  | Web-search fallback | `search.test.ts` | 6 |
  | Calculator | `calculator.test.ts` | 4 |
  | Unit and timezone conversion | `calculator.test.ts` | 5 |
  | Copying a result | `calculator.test.ts` | 4 |
  | Quick links (create, open, edit, delete) | `quick-links.test.ts` | 7 |
  | Scripts | `scripts.test.ts` | 3 |
  | Clipboard history | `clipboard.test.ts` | 4 |
  | Emoji picker | `emoji.test.ts` | 5 |
  | Scratchpad | `scratchpad.test.ts` | 2 |
  | Settings, persisted under the config root (`@relaunch`) | `settings.test.ts` | 3 |
  | File search over a fixture folder | `file-search.test.ts` | 3 |
  | Translate and the flight lookup (replayed network) | `network.test.ts` | 3 |
  | Window-manager commands (recorded effects) | `window-manager.test.ts` | 3 |

- **Smoke set:** 11 tests tagged `@smoke` (one or more per core area).
  `bun test e2e -t @smoke` takes about 10 s wall time (9.4–9.8 s measured), launches included:
  bun starts an app only for files that have a smoke test.
- **Acceptance tests** (`e2e/acceptance/spec-0N.test.ts`, one per spec 1–5, 35 tests) from each
  spec's acceptance criteria. They fail for the right reason today (below) and are kept out of
  normal runs by `bunfig.toml`.
- **Protocol 3:** `click` (an element by identifier or exact text, once settled; a text
  field takes the focus instead); `settled` runs the app's clipboard check, so clipboard tests
  no longer wait for the 1 s poller; `reset` shows a hidden panel before it waits (a fix,
  below); identifiers `quick-link-name` and `quick-link-link`.
- **Driver:** `click`, `relaunch()` for `@relaunch` tests, and `SOL_E2E_TIMINGS=<file>`, which
  logs each command's round trip for timing tables like the one below.
- The step-2 leftovers: the flight lookup's one-request-per-prefix behaviour is pinned
  (`network.test.ts`); clipboard history is fast; the stale JSDoc, the `beforeEach` limit
  (now 40 s, above reset's own) and the JS idle deadline (100 ms under native's) are fixed.
  `filePicker` is now tested (Settings → Add folder).

## Writing a test

As in step 2 (`e2e-step2.md` → *Writing a test*), plus:

- Put a test in the file of its area under `e2e/characterization/`; one app runs per file
  (~0.8 s to start), so prefer a new `describe` in an existing file over a new file.
- **Wait for what you act on.** After opening a screen, wait for an element of it
  (`expectElement`, `waitForText`) and, before typing into a field that takes the focus by
  itself, `settled()`. `click` settles first on its own, so a button's handler sees what was
  typed just before.
- `click("quick-link-link")` focuses a field by identifier; `click({ text: "Create" })`
  clicks the first visible element with that exact text (a button, a dropdown option).
- Read lists through identifiers (`search-row-<n>`), not tree order: recycled rows can come
  in any order in the tree.
- A query that should give "nothing": `expect(await sol().textsOf(id) ?? []).not.toContain(x)`
  after `settled()`; never wait for an absence.
- Tag a test `@smoke` in its name when it guards a core flow and runs in well under a second.
  Tag `@relaunch` when it restarts the app (`sol().relaunch()`, same config root), and give
  it its own time limit.
- `bun test e2e/characterization/<file>` while working; `bun test e2e` before a commit;
  burn-in before a PR: `bun test e2e --rerun-each 20`.

## Acceptance tests

`e2e/acceptance/spec-0N.test.ts` hold each spec's acceptance criteria as tests. Until a spec
is built its file fails by design, so the root `bunfig.toml` lists it under
`[test] pathIgnorePatterns`: `bun test e2e` and the burn-in skip it, and a broken acceptance
test can't hide inside a passing run (no `test.failing`, no skips in the files).

- Run them: `bun test e2e/acceptance --path-ignore-patterns=` (the empty value lifts the
  ignore list), or one spec: `bun test e2e/acceptance/spec-03.test.ts --path-ignore-patterns=`.
- **A spec's PR** removes its line from `bunfig.toml` and makes the file pass; from then on it
  runs with everything else. It doesn't edit the test file (spec 0's guard-rails; step 4's
  check must allow that one `bunfig.toml` change).
- Some criteria hold already; those tests pass today and guard against a regression (listed
  below).

Today's failures, all for the missing feature:

| Spec | Fails | Passes today | Why the failures are the right ones |
|---|---|---|---|
| 1 | 7 of 14 | 1.234,5; 1,5 × 2; 1,5 + 1; 1.5 + 1; 0,125 × 8; max(1, 2); the timezone | `1,234.5 + 1` and `1.000.000 / 4` show no result; `1.000 * 3` shows `3`; `2,500 / 2` shows `1,25`; `1.000 + 2,5` shows `3,5`; `1,5 m to ft` reads 15 m (`49.2126`); `1.5 m to ft` shows `4.92126`, not `4.92` |
| 2 | 4 of 4 | | The clipboard gets `4 (2+2)`, `1 m = 3.28084 ft`, `Sat 19 Dec 15:00 CET = Sat 19 Dec 23:00 JST`, `192.0.2.1 (IP)` |
| 3 | 4 of 4 | | No row at all for `qwxzv` (the list shows `[ ]`), so no "Search … for" row to find |
| 4 | 4 of 6 | `nc`; the exact match `Calculator` | `cal` lists Calculator first; `ncal` lists nothing; `calnedar` finds Calendar and Notion Calendar; the item opened once yesterday ranks first |
| 5 | 7 of 7 | | `:thu`, `:+1`, `:joy`, `:tada:`, `:ok`, `:wave` give no rows in the search bar (no emoji mode) |

Notes:

- Spec 2's `1 m to ft` → `3.28 ft` assumes spec 1's two-decimal display; build spec 1 first.
- Spec 3's "the row's icon follows the engine" isn't tested: the icon has no text in the tree.
  Spec 4's "typing stays instant with ~500 items" isn't an e2e test.
- Spec 4's usage data is today's `state.json` format (`frequencies`, `selectionTimestamps`),
  which the spec must migrate, or openings made through the UI with the clock moved.
- A missing row waits the full 2 s, so the acceptance run takes about 35 s while it fails.

## Timings (20× burn-in, 96 tests, Apple Silicon, 10 cores)

Burn-in: `bun test e2e --rerun-each 20`, **1920 of 1920 passed**, 620 s (31 s per full run of
96 tests, 14 app launches included). Per-test times from bun's JUnit report; command round
trips from `SOL_E2E_TIMINGS` over 13 further full runs.

| | median | max |
|---|---|---|
| Per test, all 96 | 159 ms | 1.7 s |
| Per test, characterization (63) | 186 ms | 1.7 s |
| Per test, `@smoke` (11) | 250 ms | 1.0 s |
| `reset` | 80 ms | 451 ms |
| `settled` | 18 ms | 165 ms |
| `click` (settle included) | 7 ms | 13 ms |
| Full suite (`bun test e2e`) | ~32 s | |
| `@smoke` set | ~10 s | |

The slowest tests: the `@relaunch` test (1.5 s median: quit and relaunch), and the three
window-manager tests (0.65–0.9 s: they run 5–7 commands each).

One more failure was seen outside the burn-in: 1 test of 288 in a 3× timing run right after
it, whose output was not kept. The 3× and 10× runs after it (1248 tests) passed. Which test
failed is unknown; see *Still open*.

## Decisions and deviations

- **Acceptance tests out of normal runs through `bunfig.toml`,** not `test.failing` or a tag:
  a broken test can't pass silently, the files stay untouched until their spec, and a spec's
  PR turns its tests on with a one-line change.
- **Reset fix:** `reset` showed a hidden panel after writing the fixture. Showing makes JS
  reload the apps and save its config, which could land after the fixture was written and
  overwrite it with the previous test's settings (1 run in 4 of the search file). It now
  shows the panel before it waits for the previous test's work.
- **`click` settles first.** Without that, a click right after typing ran the button's
  handler before React re-rendered with the typed text (the quick-link form saved the old
  name).
- **`click` focuses text fields** with `makeFirstResponder` instead of a synthetic mouse
  click: AppKit's mouse tracking inside a field froze the reply.
- **Seams reviewed** (`click`, the `settled` clipboard check): `click` sends `NSEvent`s to
  the panel only (no CGEvent, so no Accessibility or Input Monitoring prompt); the panel
  stays non-key and the app inactive (`protocol.test.ts` checks it). Modal panels a click
  can open are already recorded (`filePicker`, `alert`). A click that opened a native menu
  (NSPopUpButton, NSMenu) would block in menu tracking; no screen tested has one. Neither
  seam talks to the network or Metro. The clipboard check reads the app's private pasteboard
  only.
- Upstream files got three `// Fork:` hooks: `ClipboardHelper` (exposes its check),
  `Input.tsx` (passes `testID` on) and `createItem.widget.tsx` (two `testID`s).
- The flight test reads unrecorded requests as test errors, the only way the protocol shows
  requests; a recorded response would hide them.
- The machine's time zone doesn't matter: the driver launches with `TZ=Europe/Amsterdam`,
  and the conversion tests name both zones anyway.

## Bugs found (pinned, not fixed)

| Bug | Where | Pinned by |
|---|---|---|
| Tab in the Create Quick Link form doesn't move to the Link field: `Input` doesn't forward its ref, so `textInputRef.current` is null. | `createItem.widget.tsx`, `components/Input.tsx` | quick-links "Today: Tab…" |
| ⇧⌫ deletes a quick link without asking, and the key also deletes a query character. | `keystroke.store.ts` (key 51) | quick-links "Today: ⇧⌫…" |
| Clipboard ⇧⌫ on a filtered list deletes the unfiltered list's item at that index (the newest copy), and a query character. | `keystroke.store.ts` → `clipboard.deleteItem(selectedIndex)` | clipboard "Today: ⇧⌫…" |
| Down is bounded by all matches, disabled items included, so the selection can pass the last row; Enter then does nothing (analysis § 8.10). | `keystroke.store.ts` | search "Today: with a disabled item…" |
| ⌘1–⌘9 do nothing: native swallows them and the JS handling is commented out. | `HotKeyManager.swift`, `keystroke.store.ts` | search "Today: ⌘1–⌘9…" |
| Scripts added or edited while Sol runs are never picked up: the folder watcher's host object isn't kept, so it is garbage-collected and its FSEvents stream stops. Keeping a reference (tried, not committed) made a new script appear within a second. Likely in every build, not only E2E. | `scripts.store.tsx` (`createFolderWatcher`) | not pinned: an absence needs a wait. A fix comes with a test that waits for the new script's row. |
| Number formats (spec 1), copied text (spec 2), `[ ]` for no results (spec 3), ranking and typo matches (spec 4): known, specced. | | the "Today:" tests in `calculator.test.ts` and `search.test.ts` |

Smaller oddities, pinned as they are: `10 usd to eur` falls through to a fuzzy search
(window-manager rows); ⇧Enter in file search reveals the folder but keeps Sol open, unlike
Enter; copying a translation shows no toast, unlike copying a result; the clipboard history
shows `[ ]` when empty.

## Still open

For step 4:

- The coverage map and `test-affected.sh`. Its acceptance guard must let a spec's PR remove its
  line from `bunfig.toml`.
- A test for the scripts folder watcher once the bug is fixed (it then waits for a row).

- An unidentified flake: 1 failure in about 3,450 test runs (above). Step 5's failure
  artifacts would name it; until then, keep the output of every burn-in.

Later:

- Random test order (spec 0's "20 consecutive full runs in random order") and the other
  anti-flake gates: step 5.
- `reload` and `restart` are recorded but still untested: no UI path reaches them.
