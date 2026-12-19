# About this fork

This is **the [Weasel & Fox](https://github.com/weaselandfox) fork** of
[**ospfranco/sol**](https://github.com/ospfranco/sol), the macOS launcher and command palette by
Oscar Franco. All credit for Sol goes to Oscar and its contributors; this fork adds personal fixes
and experiments on top. Sol is MIT-licensed and so is this fork: [`LICENSE`](LICENSE) keeps the
original copyright notice, which must stay in every copy.

- Forked from `ospfranco/sol` at `6b8ebd5` (v2.1.365) on 2026-12-19, with full history.
- Lives at `weaselandfox/sol`, **private for now**. It is kept safe to make public at any moment
  (see below).
- It is not a GitHub "fork" (GitHub forks of public repos can't be private), so GitHub doesn't show
  the link: this file and the note at the top of the README do.

If you want Sol itself, use the original: <https://github.com/ospfranco/sol>.

## Remotes and syncing with upstream

| Remote     | Points to             | Use                                      |
|------------|-----------------------|------------------------------------------|
| `origin`   | `weaselandfox/sol`    | This fork. `main` is the fork's main.    |
| `upstream` | `ospfranco/sol`       | Fetch only (push URL is `DISABLED`).     |

```bash
git fetch upstream
git merge upstream/main      # or rebase a feature branch onto it
```

Fork changes are kept small and separate where possible, so upstream merges stay easy. Fixes that
would help everyone can go back to Oscar as a PR from a public fork.

## What the fork changes

Kept small, so upstream merges stay easy:

- **Updates are off.** Sparkle is never started (`AppDelegate.swift`): its feed is upstream's, so
  an update would replace the fork with Oscar's release. *Check for updates* shows a note instead.
  To get upstream's changes, merge `upstream/main` and rebuild.
- **Signing** uses the fork's own Apple team (`DEVELOPMENT_TEAM`), and **Sentry uploads are off**
  (`SENTRY_DISABLE_AUTO_UPLOAD`); with an empty DSN in `src/env.ts`, Sentry sends nothing.
- `scripts/setup.sh`, `scripts/install-local.sh`, `CLAUDE.md`, `docs/fork/`, this file, and the
  secret-scanning setup below.

## Developing

First time after cloning:

```bash
./scripts/setup.sh
```

It turns on the git hooks (secret scan), adds the `upstream` remote and creates `src/env.ts` from
`src/env.example.ts` (Sentry off). Then install the toolchain the upstream project expects
(`mise.toml`: bun and Ruby 3.3; CocoaPods through Bundler) and build; see *Build and run* in
[`CLAUDE.md`](CLAUDE.md).

**Don't use** `bun release` / `fastlane release`: that lane is Oscar's (his Apple ID, team, paths
and GitHub release on `ospfranco/sol`).

## Keeping it safe to make public

The rule: **nothing goes in this repo that couldn't be on the public internet.** Then "make it
public" is a single visibility switch, with no history to rewrite.

What enforces it:

- **Pre-commit hook** (`.githooks/pre-commit`): gitleaks scans what you stage; a secret blocks the
  commit. The hook refuses to commit when gitleaks isn't installed (`brew install gitleaks`).
- **Pre-push hook** (`.githooks/pre-push`): scans every commit you're about to push, also ones made
  with `--no-verify`.
- **CI** (`.github/workflows/secret-scan.yml`): scans the full history on every push and PR.
- **`.gitignore`**: `src/env.ts`, `sentry.properties`, `.env*`, signing material (`*.p8`, `*.p12`,
  certificates, provisioning profiles).
- `.gitleaks.toml` allowlists only `Podfile.lock` (CocoaPods checksums trip the generic rule).
  The upstream history was scanned at fork time: that was the only finding.

Where things that must stay secret go instead:

- Local config: `src/env.ts` (gitignored), shell environment, or the macOS Keychain.
- CI: GitHub Actions secrets (never echoed), in workflows that don't run for PRs from forks.
- Signing: your own Keychain, never the repo.

Commits in this clone use the GitHub noreply address, so going public exposes no email.

### Checklist for going public

1. `gitleaks git . --config .gitleaks.toml` on a fresh clone: 0 findings (CI is green).
2. Read the issues, PR descriptions and Actions logs of the repo: they become public too.
3. Settings → General → Danger zone → *Change visibility* → Public.
4. Then turn on (free for public repos): secret scanning, push protection, Dependabot security
   updates, and *Require approval for all outside collaborators* for Actions on fork PRs.
5. Keep this file and the README note: they are the attribution.
