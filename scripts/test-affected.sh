#!/bin/sh
# Runs the tests a change can affect (spec 0 § D): unit tests bun finds for it, the e2e tests
# whose recorded coverage meets the changed files, the @smoke set, and a burn-in of new or changed
# tests that aren't proven stable yet (20 passes, once; docs/fork/e2e-step5.md); a full e2e run
# (which rebuilds the coverage map) when the change needs one.
# The logic is in e2e/affected/select.ts; how and why: docs/fork/e2e-step4.md.
# Usage: ./scripts/test-affected.sh [--base <ref>] [--plan] [--full] [--no-build]
#        ./scripts/test-affected.sh --changed-tests [--base <ref>]   (file TAB name TAB -t pattern)
#        ./scripts/test-affected.sh --build-only
set -u
cd "$(dirname "$0")/.."
export LANG=en_US.UTF-8 LC_ALL=en_US.UTF-8
exec bun e2e/affected/select.ts "$@"
