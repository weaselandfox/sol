#!/bin/sh
# Prepares a clone or git worktree of this fork for building. Idempotent.
# Usage (from the worktree): ./scripts/worktree-setup.sh
set -e
cd "$(dirname "$0")/.."

./scripts/setup.sh

# gh must open PRs on the fork, never on upstream (ospfranco/sol is public).
# It needs a sign-in, so without gh or a token there is nothing to set yet.
if gh auth token --hostname github.com >/dev/null 2>&1; then
  gh repo set-default weaselandfox/sol >/dev/null 2>&1 || echo "warning: run 'gh repo set-default weaselandfox/sol'"
fi

bun install --frozen-lockfile >/dev/null
echo "bun install: ok"
(cd app && swift package resolve >/dev/null)
echo "swift package resolve: ok"
