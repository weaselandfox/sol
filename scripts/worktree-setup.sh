#!/bin/sh
# Prepares a clone or git worktree of this fork for building. Idempotent.
# Usage (from the worktree): ./scripts/worktree-setup.sh
set -e
cd "$(dirname "$0")/.."
export LANG=en_US.UTF-8 LC_ALL=en_US.UTF-8

./scripts/setup.sh

# gh must open PRs on the fork, never on upstream (ospfranco/sol is public).
gh repo set-default weaselandfox/sol >/dev/null 2>&1 || echo "warning: run 'gh repo set-default weaselandfox/sol'"

bun install --frozen-lockfile >/dev/null
echo "bun install: ok"

(cd macos && pod install >/dev/null)
# brew's CocoaPods may rewrite the COCOAPODS line: keep upstream's lock, sync the manifest.
if ! git diff --quiet -- macos/Podfile.lock; then
  git checkout -- macos/Podfile.lock
fi
cp macos/Podfile.lock macos/Pods/Manifest.lock
echo "pod install: ok"
