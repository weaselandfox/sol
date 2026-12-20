#!/bin/sh
# Builds the E2E app (build/Build/Products/E2E/sol-e2e.app): JS bundled, test bridge
# compiled in, ad-hoc signed, own bundle id. Never starts Metro, never touches other Sols.
# Usage: ./scripts/e2e-build.sh [BUILD_SETTING=value ...]   (log in build/e2e-build.log)
# CI adds COMPILATION_CACHE_ENABLE_CACHING=YES (docs/fork/e2e-step7.md).
set -u
cd "$(dirname "$0")/.."
export LANG=en_US.UTF-8 LC_ALL=en_US.UTF-8
mkdir -p build
log=build/e2e-build.log
if xcodebuild -workspace macos/sol.xcworkspace -scheme e2e -configuration E2E \
    -derivedDataPath build "$@" build >"$log" 2>&1; then
  echo "E2E BUILD SUCCEEDED: build/Build/Products/E2E/sol-e2e.app"
else
  grep -E "error:" "$log" | grep -v "CoreSimulator\|CoreDevice" | sort -u | head -20
  echo "E2E BUILD FAILED (full log: $log)"
  exit 1
fi
