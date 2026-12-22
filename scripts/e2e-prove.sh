#!/bin/sh
# The red→green proof (spec 0 § F): the new or changed e2e tests must fail on an E2E build of the
# base commit and pass on HEAD's. `./scripts/check.sh --prove` runs it after the other checks. It
# needs a clean tree: to build the base's app it swaps the app's sources to the base in place, and
# puts them back on every exit (Ctrl-C and kill included). Like check.sh, it needs no shared e2e
# lock: sessions may run it at once, each in its own worktree. Exit: 0 proved, 1 not proved, 2 could
# not tell (the message says why).
# The logic is in e2e/affected/prove.ts; how and why: docs/fork/e2e-step7.md, "Part 2".
# Usage: ./scripts/e2e-prove.sh [--base <ref>] [--no-build]
set -u
cd "$(dirname "$0")/.."
export LANG=en_US.UTF-8 LC_ALL=en_US.UTF-8
exec bun e2e/affected/prove.ts "$@"
