# CLAUDE.md

The Weasel & Fox fork of [ospfranco/sol](https://github.com/ospfranco/sol), a macOS launcher. Read
[`FORK.md`](FORK.md) first (what the fork is, remotes, keeping it safe in public) and
[`docs/fork/analysis.md`](docs/fork/analysis.md) for the architecture, extension recipes and known
rough edges.

## Rules

- **The repo is public.** No secrets, tokens, personal paths or private data in commits; the gitleaks hooks and CI enforce it. Never bypass them (`--no-verify`).
- **Don't name the maintainer.** Files, commit messages, PR titles and PR bodies never name the
  person who maintains this fork or call them he/his. Write "the maintainer" or "the user", or
  leave the person out ("Decided on 2026-12-19").
- **Stay mergeable with upstream.** Keep fork changes small and local; don't reformat files you
  don't otherwise change (upstream mixes prettier and biome styles). Mark fork-only behaviour with a
  short `// Fork:` comment.
- Don't run `bun release`, `bun bump` (commits, tags and pushes) or `bun pods` (deletes
  `Podfile.lock`); `bun dev` is broken upstream (no such fastlane lane).

## Build and run

One time: `./scripts/setup.sh`, then `bun install` and `cd macos && LANG=en_US.UTF-8 pod install`
(CocoaPods fails under a non-UTF-8 locale). If pod install bumps the `COCOAPODS:` line in
`Podfile.lock`, keep upstream's line and run `cp macos/Podfile.lock macos/Pods/Manifest.lock`.

- **Dev:** `bun start` (Metro) and `bun macos`, or build the `debug` scheme in Xcode
  (`macos/sol.xcworkspace`). The debug app is `sol-debug` (`com.ospfranco.sol.debug`).
- **Check a build from the shell:**
  `xcodebuild -workspace macos/sol.xcworkspace -scheme debug -configuration Debug -derivedDataPath build -allowProvisioningUpdates build`
- **Install for daily use:** `./scripts/install-local.sh` builds Release and replaces
  `/Applications/Sol.app` (old one to the Trash).
- **Tests and checks:** `bun test src/lib`, `bun typecheck` (4 errors upstream at fork time),
  `bunx biome lint src`.
- **E2E (spec 0, being built):** `./scripts/e2e-build.sh` builds `sol-e2e.app` (own bundle id,
  JS bundled, never key, never active, private pasteboard, temp config root), then
  `bun test e2e`. Tests talk to the app only through `e2e/driver/` and the protocol in
  `e2e/PROTOCOL.md`. That build records what would act outside it (URLs, apps, scripts,
  window manager, notch, alerts) and replays the network; what still reads the machine is in
  `PROTOCOL.md` → *Not yet isolated* (process list, preference panes, media info).
  `bun test e2e -t @smoke` runs the smoke set. `./scripts/test-affected.sh` (which
  `check.sh` runs) picks what a change affects through a per-test coverage map and burns in
  new or changed tests; `--plan` shows what it would run and why (`docs/fork/e2e-step4.md`).
  Acceptance tests of specs not built yet
  (`e2e/acceptance/`) fail by design, so `bunfig.toml` leaves them out; run them with
  `bun test e2e/acceptance --path-ignore-patterns=`, and drop a spec's line from `bunfig.toml`
  in its PR. How to write tests: `docs/fork/e2e-step3.md`. Random order, burn-in, quarantine,
  failure artifacts (`build/e2e-artifacts/`) and the e2e gates: `docs/fork/e2e-step5.md`. CI
  (`.github/workflows/e2e.yml`, pushes to `fork/**`) runs the suite and the OS smoke
  (`e2e/os/`: real keyboard input, CI only, never run it locally): `docs/fork/e2e-step7.md`.

Settings live in `~/.config/sol/` whatever the bundle id, so any Sol build on this Mac shares
them; don't run two at once.

## Parallel sessions

Work comes from the specs in [`docs/fork/specs/`](docs/fork/specs/README.md): one spec per
session, several sessions at once. **Spec 0 (the e2e suite) comes first**; once it's in, "done"
also means green affected e2e tests and, for features, the red→green proof (see spec 0).

- **Branch** `fork/<spec-file-name>` from `origin/main` (e.g. `fork/01-calculator-separators`).
- **Worktree** in `../sol-worktrees/<branch with / replaced by ->` (e.g.
  `../sol-worktrees/fork-01-calculator-separators`), never in the main checkout `../sol`, which
  stays on `main`.
- **Setup** in the new worktree: `./scripts/worktree-setup.sh` (hooks, `src/env.ts`, bun, pods;
  about a minute). Each worktree has its own `node_modules`, `macos/Pods` and `build/`.
- **Done means** `./scripts/check.sh` passes (tests, no new type errors, biome on changed files,
  debug build), the spec's acceptance criteria are met with tests where they can be, and the
  spec's **Status** says `done (PR #n)` in the same PR.
- **PRs** go to `weaselandfox/sol` `main` (`gh repo set-default` is set to it; never open a PR
  on `ospfranco/sol`). One spec per PR; rebase on `main` before opening it.
- **Running the app** is one session at a time: `./scripts/run-debug.sh` builds with the JS
  bundled in and quits any other running Sol first. Don't start Metro (`bun start`) in parallel
  sessions: every debug build loads JS from whatever Metro runs on port 8081.
- **Stay in your spec's area.** The specs index lists which files each spec touches and where
  they overlap; keep shared files' changes in small, separate functions so merges stay easy.
  Found a problem outside your spec? Note it in the PR, don't fix it there.
