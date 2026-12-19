#!/bin/sh
# The checks a change must pass before its PR: tests, types, lint on changed files, debug build.
# Usage: ./scripts/check.sh [--no-build]
set -u
cd "$(dirname "$0")/.."
export LANG=en_US.UTF-8 LC_ALL=en_US.UTF-8
TSC_BASELINE=4   # type errors upstream had at fork time (see docs/fork/analysis.md § 5.2)
fail=0

echo "== bun test"
bun test src || fail=1

echo "== typecheck (baseline $TSC_BASELINE errors)"
errors=$(bunx tsc --noEmit 2>&1 | grep -c "error TS")
echo "$errors type errors"
[ "$errors" -gt "$TSC_BASELINE" ] && { bunx tsc --noEmit 2>&1 | grep "error TS"; fail=1; }

echo "== typecheck e2e"
bunx tsc -p e2e || fail=1

echo "== biome lint (changed files vs origin/main)"
changed=$(git diff --name-only --diff-filter=ACMR origin/main...HEAD -- 'src/*.ts' 'src/*.tsx' 'e2e/*.ts'; git diff --name-only --diff-filter=ACMR -- 'src/*.ts' 'src/*.tsx' 'e2e/*.ts')
changed=$(echo "$changed" | sort -u | grep . || true)
if [ -n "$changed" ]; then
  # shellcheck disable=SC2086
  bunx biome lint --diagnostic-level=error $changed || fail=1
else
  echo "no changed source files"
fi

# The e2e test bridge is compiled only into the E2E build: SOL_E2E must be set in the E2E
# configuration only.
echo "== SOL_E2E only in the E2E configuration"
e2e_flag_configs=$(awk '/isa = XCBuildConfiguration/ { flag = 0 } /SOL_E2E/ { flag = 1 }
  /name = / && flag { gsub(/[;\t ]/, ""); print; flag = 0 }' macos/sol.xcodeproj/project.pbxproj | sort -u)
if [ "$e2e_flag_configs" = "name=E2E" ]; then
  echo "ok"
else
  echo "SOL_E2E set outside the E2E configuration: $e2e_flag_configs"; fail=1
fi

if [ "${1:-}" != "--no-build" ]; then
  echo "== debug build"
  log=build/check-build.log
  mkdir -p build
  if xcodebuild -workspace macos/sol.xcworkspace -scheme debug -configuration Debug \
      -derivedDataPath build -allowProvisioningUpdates build >"$log" 2>&1; then
    echo "BUILD SUCCEEDED"
  else
    grep -E "error:" "$log" | grep -v "CoreSimulator\|CoreDevice" | sort -u | head -20
    echo "BUILD FAILED (full log: $log)"
    fail=1
  fi

  # The debug binaries must not contain the bridge (Debug and Release share the flag check).
  echo "== no test bridge in the debug build"
  symbols=$(nm build/Build/Products/Debug/sol-debug.app/Contents/MacOS/* 2>/dev/null)
  if ! echo "$symbols" | grep -q HotKeyManager; then
    echo "could not read the debug build's symbols"; fail=1
  elif echo "$symbols" | grep -q E2EBridge; then
    echo "E2EBridge symbols found in the debug build"; fail=1
  else
    echo "ok"
  fi
fi

[ $fail -eq 0 ] && echo "== all checks passed" || echo "== checks failed"
exit $fail
