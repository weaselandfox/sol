# Spec 0, step 7 (part 1): GitHub Actions and the OS smoke

Done on 2026-12-20 (branch `fork/00-e2e-ci`). Part 1 of step 7 of
[spec 0](specs/00-e2e-test-suite.md): the first e2e workflow, on pushes to `fork/**` branches,
and the OS smoke tests in `e2e/os/`. Pull requests, `main` and the nightly run are Phase 2
(*Still open*). How tests are written and run locally: [`e2e-step3.md`](e2e-step3.md).

## Result

- **`.github/workflows/e2e.yml`** runs on every push to a `fork/**` branch and by hand
  (`workflow_dispatch`). A newer push to the same branch cancels the older run
  (`concurrency: e2e-<ref>`). It calls the jobs in **`e2e-jobs.yml`**, a reusable
  (`workflow_call`) workflow, so the Phase 2 triggers call the same jobs. Two jobs run side by
  side, each on its own runner:

  | Job | What it does |
  |---|---|
  | **E2E suite** | builds the E2E app (`./scripts/e2e-build.sh`), then `bun test e2e`: the contract suite, acceptance and OS smoke left out by `bunfig.toml` as locally (109 tests since steps 4–6; 95 before); a JUnit report goes with the failure artifacts |
  | **OS smoke** | proves the OS smoke's guard (below), builds the Debug app with its JS bundled, grants it Accessibility, then `bun test e2e/os` (4 tests; by hand, `--rerun-each N` and random order: *OS smoke*) |

- **Shared setup** in `.github/actions/setup-sol` (a composite action), like
  `scripts/worktree-setup.sh`: bun 1.4.5, `src/env.ts` from the example (Sentry off),
  `node_modules` and `macos/Pods` from the cache, `pod install`, then `Podfile.lock` and
  `project.pbxproj` back as committed (the image's CocoaPods 1.17.0 rewrites the
  `COCOAPODS:` line and reorders the project, as brew's does locally).
- **Hardening:** `permissions: contents: read`, no secrets, `persist-credentials: false`,
  45-minute job timeouts, standard GitHub-hosted runners only. Every action is pinned to a
  commit, with its version in a comment: `actions/checkout` v7.0.1, `actions/cache`
  (`restore`, `save`) v6.1.0, `actions/upload-artifact` v7.0.2, `oven-sh/setup-bun` v2.2.0.
- **Failure artifacts** (`actions/upload-artifact`, kept 14 days): for the suite, the E2E build
  log, `sol*` crash reports from `~/Library/Logs/DiagnosticReports`, the JUnit report and
  `build/e2e-artifacts` (step 5's failure artifacts); for the OS smoke, a
  screenshot, Sol's unified log, crash reports, `~/.config/sol` and the Debug build log.
- **Green runs:** <https://github.com/weaselandfox/sol/actions/runs/50626568730> (the first),
  <https://github.com/weaselandfox/sol/actions/runs/50627446156> (and its rerun, attempt 2).

## The image: `xcode-27`, Xcode 27.3

The fork is developed with Xcode 27.3 (27C47) on macOS 27.2. GitHub's macOS images on
2026-12-20:

| Label | macOS | Xcode | Builds the E2E app |
|---|---|---|---|
| `macos-latest`, `macos-26` | 26.7 (arm64) | 26.0.1–26.6 (default 26.6) | yes, Xcode 26.6 (17F113), tried once |
| `macos-15` | 15 (arm64) | 16.x–26.3 (default 16.4) | not tried: older than both, deprecated from August 2027 |
| **`xcode-27`** | 27.0.1 (arm64) | 27.0–27.3 (default 27.1) | **yes, Xcode 27.3 (27C47), every run** |

The workflow uses **`xcode-27`** (generally available since 2026-11; a standard runner, so free
for this public repo) and selects 27.3 with `DEVELOPER_DIR`: the same Xcode build as the
maintainer's, so CI and local builds don't differ by compiler. `xcode-27` names a major
version, not `-latest`, so the image moves only within Xcode 27; 27.3 sits at
`/Applications/Xcode_27.3_Release_Candidate.app` with `Xcode_27.3.app` as a link, which stays
when the final 27.3 replaces it. If `xcode-27` ever fails, `macos-26` with Xcode 26.6 is the
tested fallback.

## Timings

Per job, from GitHub's step times (setup = bun, caches, `pod install`).

| | Cold (DerivedData missed) | Warm (all caches hit), 3 runs |
|---|---|---|
| **E2E suite** job | 14.0–14.5 min | 5.3–6.0 min |
| setup | 0.8–1.9 min | 0.7–1.0 min |
| restore DerivedData | | 0.7–1.0 min |
| E2E build | 10.5–10.7 min | 2.2–2.4 min |
| `bun test e2e` (95 tests, before step 5) | 74–90 s | 80–94 s |
| **OS smoke** job | 10.8 min | 3.3–5.3 min |
| setup + guard check | 0.9 min | 0.6–1.0 min |
| restore DerivedData | | 0.6–1.0 min |
| Debug build | 8.5 min (14.2 before compilation caching) | 1.6–2.6 min |
| `bun test e2e/os` (4 tests) | | 20–29 s |

A run takes as long as its slower job: about 15 min cold, 5–6 min warm.

**Caches** (`actions/cache`, saved right after the step that fills them, so a later failure
doesn't lose them):

| Cache | Key | Size |
|---|---|---|
| `node_modules` | `bun.lock`, `package.json`, `patches/` | 96 MB |
| `macos/Pods` | `Podfile`, `Podfile.lock`, `bun.lock`, `patches/` | 105 MB |
| DerivedData (`build/`), one per configuration | Xcode's build number (`xcodebuild -version`, 27C47), the month, `Podfile.lock`, `bun.lock`, `project.pbxproj` | 1.4–1.5 GB each |

**Where caches come from.** GitHub scopes caches per branch: a run restores caches saved on
its own branch or on the default branch (`main`), never another branch's. So:

- **DerivedData is saved only on `main`**, and every branch restores `main`'s. Per-branch
  saves would put two 1.5 GB caches on each branch: four spec-0 branches in parallel would
  pass the repository's 10 GB budget and evict each other.
- **`node_modules` and Pods are saved on any branch** (about 100 MB each, 0.2 GB per branch):
  a branch's second run then sets up in under a minute, and they fit the budget many times.
- **Seeding:** this workflow doesn't run on `main` yet, so today there is no DerivedData to
  restore: **every branch run is cold** (about 15 min), and that is accepted. Once this lands,
  the coordinator dispatches the workflow on `main` (`gh workflow run e2e.yml --ref main`) to
  seed both DerivedData caches; Phase 2's `push` to `main` trigger keeps them fresh. From then
  on a branch run is warm (5–6 min). Other dependencies than `main`'s still restore `main`'s
  cache of the same month by prefix (partly warm); only another Xcode build or a new month
  builds cold.
- **Refresh:** an exact key hit never saves again, so the key holds the month: the first
  `main` run of a month builds cold and saves anew, which keeps the restored build from
  drifting too far behind `main`'s sources. The month also limits the seed: `restore-keys`
  never match across months, so until Phase 2 runs on `main`, dispatch the workflow on `main`
  again at the start of each month, or branch runs go cold.

The warm timings above were measured while this branch still saved its own DerivedData
(before the change above): run 1 missed all; run 2 hit all; run 3 missed DerivedData on
purpose (new `v2` key, for compilation caching); runs 4 to 6 hit all. They are what a branch
run gets from `main`'s caches. DerivedData holds the dependencies' build; app sources compile
again on every run, mostly from the compilation cache below.

**Compilation caching.** A plain DerivedData cache didn't help: the second run restored it and
still built for 9.5 min, because a fresh checkout and restored caches give files new times,
and Xcode rebuilds by time. CI therefore builds with `COMPILATION_CACHE_ENABLE_CACHING=YES`
(Xcode 26+), which keys each compile by its inputs' content and keeps the results in
`build/CompilationCache.noindex`: the E2E build fell from 10.5 to 2.4 min. `e2e-build.sh` now
passes extra build settings on to `xcodebuild` for that; local builds don't use it (untried
there).

## OS smoke (`e2e/os/`)

Four tests, through real macOS input, in one file (`os-smoke.test.ts`; one Sol and one TextEdit
document per pass of the file). Each test stands alone: before it, `resetScene` hides the
panel, brings TextEdit to the front and empties its document (⌘A, Delete, then reads it back
as empty), so they pass in any order and under `--rerun-each`. `launchSol` writes a marker in
the `~/.config/sol` it seeds and `quitAll` removes that folder again; a folder without the
marker is still refused. By hand, `workflow_dispatch` takes `os_rerun_each` (passes of the
file, default 1) and `os_random` (random order, seed printed), for a CI burn-in (*Still
open*).

| Test | Proves |
|---|---|
| ⌥Space, the global hotkey, shows and hides the panel | the global hotkey (Carbon `RegisterEventHotKey`, from the seeded settings) toggles the panel; TextEdit stays frontmost |
| typed keys reach the search field; Enter copies the result to the system clipboard | System Events typing lands in the non-activating panel's field (read back from the Accessibility tree), Enter copies `3702` for `1234*3` to the general pasteboard (`pbpaste`), the panel hides, and TextEdit's document got none of the keys |
| another app coming to the front hides the panel | focus loss (`windowDidResignKey`) hides the panel |
| Paste as JSON pastes into TextEdit, the frontmost app | Sol posts ⌘V as a CGEvent into another app: TextEdit's text becomes the clipboard's JSON, pretty-printed |

The last one needs the Accessibility grant (below); the others need none for Sol itself.

### How it works

- **Input: System Events, through JavaScript for Automation** (`osascript -l JavaScript`,
  in `e2e/driver/os.ts`): `keyCode` and `keystroke` post key events into the login session as
  a keyboard would, so Carbon hotkeys fire and the key window gets the keys. Chosen because
  the runner image already grants `osascript` (and the runner agent) Accessibility and Apple
  Events to System Events in its TCC databases (`configure-tccdb-macos*.sh` in
  `actions/runner-images`): nothing extra to build, sign or grant for the driving side.
  Not chosen: **XCUITest** (a UI-test target in the upstream Xcode project, its runner app
  and its own grants, for the same events), **Appium** (its Mac driver is XCUITest plus a
  server), a **CGEvent helper** (a compiled tool with its own TCC identity: what System
  Events already is).
- **Observing, from outside:** Sol's text fields through the Accessibility tree (System
  Events: role, value and `AXPlaceholderValue`, whose placeholder tells the search screen from
  the others; the panel counts as hidden when Sol runs and shows no field), the system
  clipboard (`pbpaste`), TextEdit's text (its `AXTextArea`), and the frontmost app. React
  Native's `Text` isn't in the macOS Accessibility tree (`RCTParagraphComponentView`
  answers `isAccessibilityElement` with NO), so rows can't be read.
- **The build under test** behaves like the real Sol, unlike the E2E build: the `debug`
  scheme's Debug configuration with `FORCE_BUNDLING=YES` (JS in the app, no Metro),
  `RCT_NO_LAUNCH_PACKAGER=1`, and ad-hoc signing through an xcconfig (`CODE_SIGN_IDENTITY
  = -`, also per SDK, which the command line can't set; no team; hardened runtime off, as in
  the E2E configuration). No new app seams. `~/.config/sol/config.json` is seeded (the
  runner is a fresh VM; the helper refuses a folder it didn't seed): ⌥Space, onboarding
  skipped, no login item, calendar, media keys, hyper key or file index. Sol is opened with
  `open -g`, and the tests wait until it writes `state.json`, which it does right after
  loading its settings and registering the hotkeys.
- Waits poll (100 ms) for up to 10 s through the driver's `waitFor`; there are no sleeps.

### Permissions on the hosted runner

What was found, on `xcode-27` (macOS 27.0.1):

- **SIP is off** (`csrutil status`), and root may write the system TCC database
  (`/Library/Application Support/com.apple.TCC/TCC.db`), as the image's own setup does.
- `scripts/e2e-os.sh grant` inserts rows for `com.ospfranco.sol.debug` (client type bundle
  id, allowed, reason "system set") for **Accessibility**, **Post Event** and **Input
  Monitoring** (`kTCCServiceListenEvent`), with a `csreq` that pins the build: an ad-hoc
  signature has only an implicit designated requirement, its code hash
  (`codesign -d -r-` prints it behind `# `), compiled with `csreq -b`. Then it restarts
  `tccd`, which launchd starts again on demand. On macOS 27 the per-user TCC database moved
  under `/private/var/containers/Data/ProtectedSystem/…`; the services here are system-wide,
  so the user database isn't touched.
- With that, Sol's posted ⌘V reaches TextEdit (the paste test passes). Without the grant,
  posted events are dropped silently.
- What needs no grant: the global hotkeys (Carbon), showing and hiding the panel, reading
  the general pasteboard; and for the driving side, System Events typing and Accessibility
  reads, `pbcopy`, `pbpaste`, `open` (all pre-granted by the image).
- Not exercised: the CGEvent **tap** (`HotKeyManager.swift:298`), which serves only the hyper
  key (Caps Lock); the grant includes Input Monitoring for it, but no test turns the hyper
  key on (below).

### The guard: never on a developer's Mac

The OS smoke takes over the keyboard, the frontmost app, the clipboard and
`~/.config/sol`, so it runs only on a GitHub-hosted runner. Three layers, all greppable as
`OS-SMOKE-GUARD`:

1. `bunfig.toml` leaves `e2e/os/**` out of every normal run (`bun test e2e`, `-t @smoke`,
   the burn-in).
2. `scripts/e2e-os.sh`, the only way CI runs it, prints `OS smoke SKIPPED (OS-SMOKE-GUARD)`
   and does nothing unless `CI=true`, `GITHUB_ACTIONS=true` and
   `RUNNER_ENVIRONMENT=github-hosted` are all set: a visible skip, not a pass. On a
   developer's machine the skip exits 0; inside GitHub Actions (`GITHUB_ACTIONS=true`, say
   on a self-hosted runner) it exits 1, so a job can't go green with nothing run.
3. `e2e/driver/os.ts` throws on import unless the same three are set, before any of its code
   can run, so `bun test e2e/os --path-ignore-patterns=` anywhere else fails with the reason
   and drives nothing (a failure, not a silent pass). So `bun test e2e --path-ignore-patterns=`
   (everything) fails on `e2e/os/` by design; run the acceptance tests with their path,
   `bun test e2e/acceptance --path-ignore-patterns=`, as `CLAUDE.md` says.

The skip lives in the script and the helper, not in the tests (`test.skip`), which step 5's
guard-rails reject. **CI proves the guard** on every run before it builds anything
(`scripts/e2e-os.sh check-guard`): with the three variables unset, and every tool the smoke
drives the machine with (`osascript`, `open`, `pbcopy`, `pbpaste`, `pgrep`, `pkill`,
`defaults`, `screencapture`, `sqlite3`, `sudo`) replaced by a stub that logs its call, it
checks that the script skips with exit 0, that it fails its skip inside Actions
(`RUNNER_ENVIRONMENT=self-hosted`, or unset), that `bun test e2e/os` finds no test, that
lifting the ignore list fails on the helper's refusal, and that no stub was called. It was
never run locally.

### What it doesn't cover, and why

- **Pasting from the clipboard history** (⌘⌥V, Enter): Sol adds a copy to its history from
  a 1 s poller, and the history's rows aren't in the Accessibility tree, so a test couldn't
  wait for the copy without sleeping. The paste itself is the same `pasteToFrontmostApp`
  that Paste as JSON exercises; the history flow stays covered by the contract tests
  (recorded paste).
- **Inserting an emoji** (`insertToFrontmostApp`, a CGEvent with a Unicode string) and the
  **hyper key** (an event tap plus `hidutil`, which changes the system keyboard mapping):
  possible on the runner, but each would be a fifth test for a less central path.
- **Mouse clicks:** focus loss comes from bringing another app to the front (`open -a
  Finder`, as the Dock or ⌘Tab would), not a click on another window.
- Release builds, notarization, updates (off in the fork), several screens or Spaces.

## Decisions and deviations

- **Two parallel jobs**, each building its own configuration, instead of one build job
  handing an app to test jobs: no artifact round trip, and a run takes as long as its slower
  job.
- **A reusable workflow plus a composite setup action**, so Phase 2 adds triggers without
  copying steps.
- **The OS smoke drives the Debug build**, not the E2E build: the E2E build has no global
  hotkeys, never becomes key, uses a private pasteboard and records pastes, so it can't show
  any of this. Debug is the closest to the real Sol that CI can sign (Release would need the
  team's certificate).
- **Paste as JSON instead of the clipboard history** for the paste test (*What it doesn't
  cover*). It reads the clipboard when it runs, so its result is known exactly.
- **DerivedData saved per dependency set and month, from `main` only** (*Timings*), not per
  commit or branch: a per-commit save would upload 1.5 GB twice per push, and per-branch
  saves would overflow the repository's 10 GB cache budget.
- **Xcode chosen once:** `DEVELOPER_DIR` names it; the cache keys take its build number
  from `xcodebuild -version`, so no code states the version twice (comments name it).
- `scripts/e2e-build.sh` passes extra arguments to `xcodebuild` (CI's compilation caching);
  without arguments it is unchanged.
- A temporary workflow built the E2E app on `macos-26` once to answer the image question; it
  was removed in the next commit.

## OS smoke burn-in on CI (2026-12-20)

<https://github.com/weaselandfox/sol/actions/runs/50633043789> (head `75a4489`, dispatched
with `os_rerun_each=20`, `os_random=true`): **80 of 80 passed** (4 tests × 20 passes), seed
`466729439`, 286 s for the test step, OS smoke job 13.2 min (cold build). Per test: median
2.5 s, 95th percentile 4.4 s, max 6.3 s. Each pass relaunched TextEdit and Sol with a freshly
seeded config. bun draws the random order once per process, so all 20 passes ran in the same
order, not the file's: typed keys, Paste as JSON, another app, ⌥Space. Other orders need
other seeds (a later dispatch, or the nightly).

## What CI caught that the local burn-in didn't (2026-12-20)

The suite's sixth CI run failed 1 test of 95 on a doc-only commit
([50634438069](https://github.com/weaselandfox/sol/actions/runs/50634438069)): in
`calculator.test.ts`, "Today: units of length…", `result("5 kg to lb")` returned the previous
query's row (`100 km` → `62.137121 mi`). The test's `result()` helper reads the temporary
result right after `settled()`; on the runner `settled` returned before the conversion
re-rendered. The race is step 3's, not this track's, and the local burn-ins never hit it: 1900
of 1900 in step 3 and again here, on a 10-core Mac. The hosted runner is slower (the suite
takes 80–94 s there, 31–56 s here), which widens the window between `settled` and the
render enough to show it.

That is what CI is for: a second, slower machine finds timing assumptions a fast one hides.
The failure was not rerun to green (a pass after a retry counts as a flake under spec 0 § E).
The anti-flake step fixed the root cause in the bridge (`settled` no longer overtakes typed
text; protocol 4; `docs/fork/e2e-step5.md` → *The settled flake*), and this track was rebased
onto that fix, to land only on a first-run green.

It happened once more after the rebase onto step 4: run
[50652972028](https://github.com/weaselandfox/sol/actions/runs/50652972028) failed 1 test of
105, `search.test.ts`, "prefix matches list alphabetically until one is used", waiting for
`Calendar` in row 0 after `show()` and `search("cal")`. It did not reproduce locally (18 good
local burn-in runs). Again not rerun; step 5 fixed it in the driver and the bridge (the panel's
show and hide wait until the app has caught up; protocol 6), and this track was rebased onto
that fix.

## Local runs (2026-12-20)

On the final head, rebased onto main `da7da65` (steps 4–6):

- `RCT_NO_LAUNCH_PACKAGER=1 ./scripts/check.sh` (full, with the debug build): all checks
  passed (unit tests, type check at baseline, e2e gates, affected tests); its e2e run passed
  109 of 109 in 51.5 s, median 221 ms per test.
- **Burn-in:** `./scripts/e2e-burnin.sh 20` (random order, a new seed per run, under the shared
  lock): **20 of 20 runs passed, 2180 of 2180 tests**, 47–49 s per run. Per run, the median
  per test was 185–201 ms and the slowest test 2.0–2.3 s. Other sessions may have been building
  at the same time, so the timings are noisy.
- Earlier, before steps 4–6: `bun test e2e --rerun-each 20` passed 1900 of 1900 (95 × 20),
  about 56 s per full run, median 255 ms per test.

## Still open

For Phase 2 (the rest of step 7):

- **Triggers:** `pull_request` (PRs from forks get a read-only token and need approval for
  outside contributors, both already set), `push` to `main`, and a nightly `schedule`, each
  calling `e2e-jobs.yml`. Requiring the jobs as status checks is a repository setting for the
  maintainer.
- **Affected tests in CI:** run `./scripts/test-affected.sh` (step 4) on PRs, and
  `./scripts/test-affected.sh --full` on `main`, which runs everything and rebuilds the
  coverage map (keep the map as an artifact), as spec 0 § G says; today CI runs everything.
  Both need `origin/main` and the merge base: check out with `fetch-depth: 0` (a shallow
  checkout exits 2).
- **Nightly:** the full suite in random order with the seed printed, and the sabotage set
  (steps 5 and 6).
- **Run wrapper:** the suite step runs `bun test e2e` in file order. Switch it to
  `./scripts/e2e-run.sh` (step 5: random order with the seed printed, quarantined tests apart
  and non-blocking, JUnit and failure artifacts in `build/e2e-artifacts/`, which the upload
  already includes). Until then a quarantined test still runs, and can fail the job.
- **The e2e gates** (`scripts/e2e-gates.sh`) don't run in CI yet. On PRs they need
  `fetch-depth: 0` for the acceptance lock's merge base (step 5 → *Still open*).
- **Seed the caches on `main`** after landing: `gh workflow run e2e.yml --ref main`, and again
  each month until Phase 2 runs on `main` (the key holds the month). Until then branch runs
  build cold.
- **Cache budget:** `main` holds two 1.5 GB DerivedData caches per dependency set and month;
  old ones age out after 7 days unused (this branch's own `derived-data-v1-*` and `v2-*`
  will). If the 10 GB budget gets tight, drop `ModuleCache.noindex` and `Index.noindex` from
  the cached path.
- **OS smoke burn-in:** one CI run of 20 passes (*OS smoke burn-in on CI* above); the nightly
  can pass the same inputs, each night with a new seed and so a new order.
- **Step 5's preload wraps `e2e/os` too** (`bunfig.toml` → `preload`). Its artifact code
  uses only `node:fs`, so `check-guard`'s stubs still cover every tool that could drive the
  machine. If it ever calls a tool (`screencapture`, say), add that tool to the stubs.
- **Shared file:** `scripts/e2e-build.sh` (now forwarding build settings to `xcodebuild`) is
  touched by this track; other tracks changing it should keep that.
- **`scripts/check.sh` can start Metro:** its debug build runs the project's "Start Packager"
  phase, which opens Metro in Terminal when nothing listens on port 8081, unless
  `RCT_NO_LAUNCH_PACKAGER` is set (CLAUDE.md says not to start Metro in parallel sessions).
  Setting it in `check.sh` belongs with the step that owns that script.
- Compilation caching for local builds (`e2e-build.sh COMPILATION_CACHE_ENABLE_CACHING=YES`)
  is untried; it might speed up rebuilds across worktrees.
