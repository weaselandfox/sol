# CLAUDE.md

Sol, a macOS launcher in Swift (SwiftUI, with AppKit for the window and the keyboard). It began as a fork of
[ospfranco/sol](https://github.com/ospfranco/sol) and is now an app of its own: change what the task
needs, without regard for merging with the original. Read
[`docs/fork/analysis.md`](docs/fork/analysis.md) before changing code (architecture, recipes, known
rough edges); [`FORK.md`](FORK.md) has the origin and *Keeping it safe in public*.

## Rules

- **The repo is public.** No secrets, tokens, personal paths or private data in commits; the gitleaks
  hooks enforce it, and CI again for secrets. Never bypass them (`--no-verify`).
- **Don't name the maintainer.** Files, commit messages, PR titles and PR bodies never name the person
  who maintains this version or call them he/his. Write "the maintainer" or "the user", or leave the
  person out ("Decided on 2026-12-19").
- **Leave what Sol removed out:** the features of [spec 6](docs/fork/specs/06-lean.md), an updater, crash
  reporting. Sol sends nothing over the network but a translation the user asks for.
- **A command you remove** goes in `removedCommands` (`app/Sources/SolCore/Shortcut.swift`), so a shortcut saved for it is dropped.
- **Input is handled on the main actor, at once and in order.** No `Task`, `DispatchQueue.main.async` or timer
  between a key or typed text and what it does: that is what made the old app racy.
- Don't reformat files you don't otherwise change.

## Build and run

`./scripts/worktree-setup.sh` prepares a clone or worktree: git hooks, `bun install` (only for the e2e tests) and
the one Swift package. It needs Xcode, gitleaks and bun (the version in `mise.toml`).

- **Build:** `./scripts/build.sh debug|release|e2e`, about 10 s each from nothing; the app is in `build/<kind>/`, the log in
  `build/<kind>.log`. There is no Xcode project: open `app/Package.swift` for Xcode's editor.
- **Run this worktree's app:** `./scripts/run-debug.sh` builds `sol-debug`, quits any other running
  Sol and starts it.
- **Install for daily use:** `./scripts/install-local.sh` builds Release and replaces
  `/Applications/Sol.app` (old one to the Trash). `--build-only` builds and checks it without
  installing.

The debug and the installed app share `~/.config/sol/` and the global hotkeys: never run two at once.
The E2E app uses neither and can always run.

## Tests

How to write, run and debug them, and the races in the app: [`docs/fork/testing.md`](docs/fork/testing.md).

- **Where:** behaviour the user can see goes in `e2e/characterization/<area>.test.ts` (a new
  `describe` in the area's file); what
  `SolCore` works out gets a unit test in `app/Tests/`, which is also where a table of cases belongs.
- **Only through the driver:** e2e tests import `e2e/driver/` only, never look at `state`, and wait with `expect…`/`waitFor`, never a sleep or a retry. Tag a core flow that runs
  in well under a second `@smoke`.
- **While working:** `./scripts/unit-tests.sh`; `./scripts/build.sh e2e`, then `./scripts/e2e-run.sh [files]
  [-t pattern]` (the whole suite takes about 25 s). `./scripts/check.sh --no-mac`: types, lint, rules and the
  tests of the scripts.
- **Before a PR:** `./scripts/check.sh` must pass: all of that and the release build.
- **Never run `e2e/os/` locally:** it types on the real keyboard.
- **Flaky:** find the cause; `./scripts/e2e-run.sh --repeat 20 <file>` shows whether it is gone.
  Failure artifacts: `build/e2e-artifacts/`.
- **After a change to the driver, the bridge or the scripts:** `./scripts/sabotage.sh` shows that the
  suite can still fail. It takes about 35 s per patch and needs a clean tree.
- **CI** (`.github/workflows/ci.yml`) is a backup of `check.sh`: on pull requests what needs no Mac, and
  the OS smoke when the app, the smoke or the test driver changed; on `main` also the unit and e2e tests.

## Branches and pull requests

- **Branch** `fork/<name>` from `origin/main`, in a worktree of its own:
  `../sol-worktrees/<branch with / replaced by ->`. The main checkout `../sol` stays on `main`. Each
  worktree has its own `node_modules` and `build/`. A worktree that T3 Code made is fine
  too: work there and keep its branch name, `t3/<name>`.
- **PRs** go to `main` of `weaselandfox/sol`, never of `ospfranco/sol`. They are squash- or
  rebase-merged, never with a merge commit. Rebase on `main` before opening one.
- **Several sessions at once:** e2e runs don't disturb each other, but only one session at a time runs
  the debug app. Found a problem outside your task? Note it in the PR, don't fix it there.
- **A larger feature** can get a spec first ([`docs/fork/specs/`](docs/fork/specs/README.md)); its PR
  sets the spec's **Status**. Correct the docs in the PR that makes them wrong.
