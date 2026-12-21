# 0. End-to-end test suite (before everything else)

**Status:** done (on `main`, 2026-12-21). Acceptance evidence: [`../e2e-step7.md`](../e2e-step7.md) → *Acceptance evidence*. Not fully met: 9 of 11 sabotage patches turn the suite red (two known survivors no black-box test catches reliably). Steps: spike result in [`../e2e-spike.md`](../e2e-spike.md), step 2 in [`../e2e-step2.md`](../e2e-step2.md), step 3 in [`../e2e-step3.md`](../e2e-step3.md), step 4 in [`../e2e-step4.md`](../e2e-step4.md), step 5 in [`../e2e-step5.md`](../e2e-step5.md), step 6 in [`../e2e-step6.md`](../e2e-step6.md), step 7 in [`../e2e-step7.md`](../e2e-step7.md), protocol in [`../../../e2e/PROTOCOL.md`](../../../e2e/PROTOCOL.md). Specs 1–5 can start.

## Goal

A fast, stable and effective end-to-end suite for Sol that agents use to verify their own work,
so they can work autonomously. It tests behaviour the way a user sees it, runs only what a
change can affect, never flakes, and proves it catches regressions.

The tests must **outlive the implementation**: Sol may be rebuilt natively in Swift later.
The same suite must then verify the native app unchanged. Tests and docs are the durable part
of this product; the implementation is replaceable.

Background and sources: [`../e2e-research.md`](../e2e-research.md) (options considered, isolation
seams with file pointers, anti-flake practice, Ramp's ~3,500 e2e tests in ~5 minutes).

## Decisions (2026-12-19)

1. **Hybrid**, built so that **the tests don't depend on React Native**:
   - **Contract e2e (the gate):** black-box tests drive the real app through a small, documented
     **test protocol**, served by a test bridge compiled only into an E2E build. A native Swift
     rewrite implements the same protocol and the same tests run against it.
   - **OS smoke:** five tests or fewer that use real macOS input (global hotkey, real typing,
     focus loss hides the panel, Enter pastes into TextEdit), on a GitHub macOS runner.
   - **Unit tests** stay for pure helpers (implementation-level, may be rewritten with the code).
   - An in-process driver that runs the same contract tests against the JS stores in bun is
     allowed later as a fast local mode, **not** as part of the gate.
2. **Where:** locally on every change (`scripts/check.sh`), and GitHub Actions on every PR. The
   repo is public, so standard macOS runners are free.
3. **Strict gate:** red→green proof, burn-in, zero retries, acceptance tests locked in feature
   PRs, mutation testing reported (advisory).
4. **Change-based selection with a per-test coverage map from day one**, Swift and JS.

## What to build

### A. E2E build and isolation (in the app)

- Build configuration `E2E` (copy of Debug, JS bundled, `SOL_E2E` compile flag), bundle id
  `com.weaselandfox.sol.e2e`, product `sol-e2e`, shared scheme `e2e`. A check fails the build if
  the bridge's symbols end up in Release.
- Launched directly as a binary with a per-worker **config root**, bridge port and token; several
  instances run side by side without touching the maintainer's Sol, its config or their session.
- Isolation seams, at the lowest OS call only (details and file pointers in
  `e2e-research.md` § 3.2): config root for all persistence (also fixes the hard-coded
  `/Users/<name>` paths), in-memory Keychain, no global hotkeys or hyper key, panel shown without
  becoming key, private pasteboard, paste/insert/open/AppleScript/toasts **recorded** instead of
  performed, fixture app list, controllable clock, recorded network replay (unknown request =
  test error), pinned locale, timezone, appearance and OS version, and Sentry, media keys, status
  bar, launch-at-login and the appearance restart off.
- Test-mode code lives in new files (`macos/sol-macOS/Testing/`, `src/testing/`); upstream files
  only get small `// Fork:` hooks. Feature code never branches on test mode.

### B. The test protocol (the contract)

- Documented in `e2e/PROTOCOL.md`; versioned. Commands, roughly: `reset(fixture)`, `show`,
  `hide`, `key(code, mods)`, `type(text)`, `settled`, `tree`, `clipboard`, `effects(since)`,
  `coverage(reset)`, `screenshot`. `e2e-research.md` § 3.3 has a sketch.
- **What tests may observe is the contract:** the visible tree (stable element identifiers plus
  text), the clipboard, and recorded effects (`hide`, `toast`, `paste`, `insert`, `openURL`,
  ...). Identifiers are listed in `PROTOCOL.md` and added to the UI as `testID`s.
- A `state` dump of internal stores may exist for **debugging failures only**: tests must not
  assert on it (a check enforces this), because a rewrite won't have the same stores.
- Fixtures (config, state, apps, clock, network recordings) are plain files in a documented
  format, so a native app can load the same ones.

### C. Test API and suite

- `bun test` runner. Tests import only the driver (`e2e/driver/`), **never `src/`**:
  `sol.show()`, `sol.type("1,5 + 1")`, `sol.expectRow(0, {text: "2,5"})`, `sol.press("enter")`,
  `sol.clipboard()`, `sol.expectEffects([...])`. Waits poll until a condition holds or time out:
  no sleeps.
- Coverage of today's important behaviour (characterization tests, before any feature work):
  app search and launch, keyboard navigation (arrows, Enter, Esc, ⌘1–9), calculator, unit and
  timezone conversion, copying a result, web-search fallback, quick links (create, edit, delete),
  scripts, clipboard history, emoji picker, scratchpad, settings persisted under the config root,
  file search over a fixture folder, translate (replayed network), window-manager commands
  (recorded effects). Tag about ten of them `@smoke`.
- **Acceptance tests for specs 1–5** are written in this project as failing tests
  (`e2e/acceptance/spec-0N.test.ts`, one per spec, from each spec's acceptance criteria), so the
  feature sessions only have to make them green.
- OS smoke (`e2e/os/`): at most five tests through macOS UI automation, run in CI only (they
  take over the keyboard).

### D. Change-based selection (`scripts/test-affected.sh`)

- A **per-test coverage map** from day one: each contract test records which source files it
  executed (JS via istanbul instrumentation in the E2E bundle, Swift/ObjC via LLVM coverage,
  both reset and collected per test through the protocol). The map is rebuilt by every full run
  (on `main` and in CI) and cached locally.
- Selection for a change (diff against the merge base, plus uncommitted files): unit tests via
  `bun test --changed`; contract tests whose covered files intersect the diff; always the
  `@smoke` set and new or changed tests. **Full run** when a changed code file isn't in the map,
  when build or test infrastructure changes (package.json, bun.lock, Podfile, pbxproj, babel,
  metro, tsconfig, `e2e/driver/`, `macos/sol-macOS/Testing/`), or when the commit message says
  `[full-e2e]`. Docs-only changes run smoke only.

### E. Anti-flake rules (enforced, not just written)

- No sleeps in tests (a check rejects them); wait on `settled`, then poll.
- Hermetic per worker; reset between tests instead of relaunching (relaunch only for
  persistence tests, tagged).
- Zero retries in the gate; a pass-after-retry counts as flaky.
- **Burn-in:** a new or changed test must pass 20 times in a row, once: a ledger keeps it as stable
  until it changes or fails. One that passed and failed on the same build needs 100
  (`docs/fork/e2e-step5.md` → *Proving a test stable*).
- Nightly full run in random order (seed printed).
- A flaky test is quarantined with an issue and a date, runs non-blocking, and is fixed or
  removed within 7 days.
- Every failure leaves artifacts: tree, effects, clipboard, app logs, the last bridge commands and
  a panel screenshot, so an agent can debug without asking.

### F. Effectiveness (prove the tests catch things)

- **Red→green proof:** for a feature or fix PR, its new tests must fail on the base commit and
  pass on the head (`scripts/check.sh --prove`; E2E builds cached per commit).
- **Sabotage set:** `e2e/sabotage/*.patch`, one per critical behaviour (e.g. Enter copies
  `value (query)` again, Enter no longer swallowed, `onHide` not emitted, config root ignored).
  Nightly, each patch must turn at least one test red. Every spec PR adds a patch for its own
  behaviour.
- **Mutation testing** (StrykerJS) on changed JS lines, reported in the PR; advisory at 70% for
  now.
- **Guard-rails in `check.sh`:** feature PRs may not edit `e2e/acceptance/`, `e2e/driver/` or
  the sabotage set without `[acceptance-change]` and the maintainer's OK; no `.skip`, `.only`, retries or
  test-mode branches outside the listed seams; every test asserts something user-visible.

### G. Wiring

- `scripts/check.sh` runs the affected tests (and the burn-in of new ones); **"done" for every
  spec now includes green affected e2e and, for features, the red→green proof.**
- GitHub Actions on PRs and `main`: build the E2E app (cached), run the affected tests on PRs and
  everything on `main` (refreshing the coverage map), and the OS smoke; nightly: full random-order
  run plus the sabotage set. Never a self-hosted runner on the maintainer's Mac (public repo: PRs from forks
  could run code on it).
- `CLAUDE.md` and `docs/fork/specs/README.md` explain how to write and run tests.

## Order of work

1. **Spike (half a day), decides the bridge's input path:** E2E config and bundle id; panel shown
   without becoming key; inject a key through the native key handler and type `2+2` into the real
   text field; read `4` back from the tree; two instances at once. If key events don't reach a
   non-key panel, fall back to `insertText` on the first responder; if that fails too, stop and
   report to the maintainer.
2. Isolation seams + protocol MVP + driver + `testID`s on the main search screen.
3. Characterization tests for today's behaviour, smoke set, acceptance tests for specs 1–5
   (failing).
4. Coverage map and `test-affected.sh`; wire into `check.sh`.
5. Anti-flake gates and failure artifacts.
6. Red→green proof, sabotage set, Stryker report.
7. OS smoke and the GitHub Actions workflows.

Each step can land as its own PR; specs 1–5 can start after step 4.

## Acceptance criteria

- `scripts/check.sh` on a change selects tests through the coverage map and runs them; an
  unmapped code file triggers a full run; a docs-only change runs smoke only.
- The full contract suite runs **under 2 minutes** locally with parallel workers on the maintainer's
  Mac, median **under 0.5 s per test** after app start, while they keep working (no focus taken,
  no keystrokes in their apps, their `~/.config/sol` and clipboard untouched; a guard fails a run that
  points at them).
- **Zero flakes:** the full suite passes 20 consecutive full runs in random order.
- Every sabotage patch turns the suite red; acceptance tests for specs 1–5 exist and fail for the
  right reason (missing feature, not a broken test).
- Characterization tests cover every area listed in C, with `@smoke` under 15 s.
- No test imports `src/` or asserts on the `state` dump; `PROTOCOL.md` describes everything a
  native implementation needs to run the suite.
- CI runs on PRs and `main`, and nightly, and is green; the bridge isn't present in a Release build.

## Out of scope

The native Swift rewrite itself (a separate decision; this suite is what would make it safe).
