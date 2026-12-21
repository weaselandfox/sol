#!/bin/sh
# Builds the E2E app (build/Build/Products/E2E/sol-e2e.app): JS bundled, test bridge
# compiled in, ad-hoc signed, own bundle id. Never starts Metro, never touches other Sols.
# Usage: ./scripts/e2e-build.sh [BUILD_SETTING=value ...]   (log in build/e2e-build.log)
# $SOL_E2E_BUILD_SETTINGS: more of them, space-separated, for callers that don't pass arguments on
# (test-affected.sh; sabotage.sh reads it too). CI sets COMPILATION_CACHE_ENABLE_CACHING=YES there
# (docs/fork/e2e-step7.md).
set -u
cd "$(dirname "$0")/.."
export LANG=en_US.UTF-8 LC_ALL=en_US.UTF-8
mkdir -p build
log=build/e2e-build.log
# shellcheck disable=SC2086 # one word per setting
if xcodebuild -workspace macos/sol.xcworkspace -scheme e2e -configuration E2E \
    -derivedDataPath build ${SOL_E2E_BUILD_SETTINGS:-} "$@" build >"$log" 2>&1; then
  echo "E2E BUILD SUCCEEDED: build/Build/Products/E2E/sol-e2e.app"
else
  grep -E "error:" "$log" | grep -v "CoreSimulator\|CoreDevice" | sort -u | head -20
  echo "E2E BUILD FAILED (full log: $log)"
  exit 1
fi
