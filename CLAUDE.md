# CLAUDE.md

The Weasel & Fox fork of [ospfranco/sol](https://github.com/ospfranco/sol), a macOS launcher. Read
[`FORK.md`](FORK.md) first (what the fork is, remotes, the go-public rule) and
[`docs/fork/analysis.md`](docs/fork/analysis.md) for the architecture, extension recipes and known
rough edges.

## Rules

- **Nothing that couldn't be public.** No secrets, tokens, personal paths or private data in
  commits; the gitleaks hooks and CI enforce it. Never bypass them (`--no-verify`).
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

Settings live in `~/.config/sol/` whatever the bundle id, so any Sol build on this Mac shares
them; don't run two at once.
