#!/bin/sh
# The checks a change must pass before its PR: tests, types, lint on changed files, a few rules, debug
# build, the whole e2e suite.
# Usage: ./scripts/check.sh [--no-build]
#   --no-build: without the debug build, and with the E2E app that is there; without one no e2e test
#   runs, which the last line says.
set -u
cd "$(dirname "$0")/.."
export LANG=en_US.UTF-8 LC_ALL=en_US.UTF-8
TSC_BASELINE=0   # type errors allowed
fail=0
build=1
e2e_ran=1
for arg in "$@"; do
  case $arg in
    --no-build) build=0 ;;
    *) echo "usage: $0 [--no-build]"; exit 2 ;;
  esac
done

echo "== bun test"
bun test src || fail=1
echo "== tests of the e2e tooling"; bun test e2e/tools --path-ignore-patterns= || fail=1
echo "== native tests"; ./scripts/native-tests.sh || fail=1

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

# Outside the test-mode folders only these files know the E2E build: the app never branches on it.
echo "== E2E test mode only where it is hooked in"
hooks='index.js|src/config.ts|macos/sol-macOS/(AppDelegate|views/Panel|managers/(HotKey|Panel)Manager|lib/(ApplicationSearcher|BookmarkHelper|ClipboardHelper|JSIBindings|KeyboardShortcutRecorder|ShellHelper|SolNative))\.(swift|mm)'
if grep -rnIE "SOL_E2E|SolE2E|\bE2E(\.[a-z]|Bridge|Seams|Process)|\be2e[A-Z]|\.e2e\b|[\"'](\.\.?/|src/)*testing/" \
    index.js src macos/sol-macOS | grep -vE "^(src/testing/|macos/sol-macOS/Testing/|($hooks):)"; then
  echo "test mode outside the files listed in scripts/check.sh"; fail=1
else
  echo "ok"
fi

# e2e tests wait by polling through the driver, drive Sol only through it (never src/, so a
# native rewrite can run them too) and never assert on its debug `state`. A forgotten .only would
# leave out the other tests without a word.
echo "== e2e tests: no sleeps, no src/ imports, no state, no skips"
e2e_tests=$(find e2e -name '*.ts' -not -path 'e2e/driver/*' -not -path 'e2e/tools/*')
e2e_bad=0
# shellcheck disable=SC2086
if grep -nE 'setTimeout|setInterval|Bun\.sleep|(^|[^A-Za-z0-9_.])sleep\(' $e2e_tests; then
  echo "sleeps in e2e tests: wait with the driver's expectations or waitFor instead"; e2e_bad=1
fi
if grep -rnE "(from|import|require\() *\(?[\"'](\.\./)*src/|[\"']\.\./+src[\"'/]" e2e --include='*.ts'; then
  echo "e2e/ imports src/: tests and the driver see Sol only through the protocol"; e2e_bad=1
fi
# shellcheck disable=SC2086
if grep -nE "debugState|[\"'\`]state[\"'\`]" $e2e_tests; then
  echo "e2e tests use the debug state dump: assert on the tree, clipboard or effects"; e2e_bad=1
fi
# shellcheck disable=SC2086
if grep -nE '\b(test|it|describe)\.(only|skip|todo|failing|if|skipIf|todoIf)\b|\bretry:' $e2e_tests; then
  echo "skipped, singled out or retried e2e tests"; e2e_bad=1
fi
[ $e2e_bad -eq 0 ] && echo "ok" || fail=1

if [ $build -eq 1 ]; then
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

  # The debug binaries must not contain the bridge (the flag check above covers Release).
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

echo "== e2e tests"
old_app=""
if [ $build -eq 1 ]; then
  ./scripts/e2e-build.sh || { e2e_ran=0; fail=1; }
else
  old_app=--old-app  # the app that is there; the run warns when it is an old one
  [ -d build/Build/Products/E2E/sol-e2e.app ] || e2e_ran=0
fi
# shellcheck disable=SC2086
[ $e2e_ran -eq 0 ] || ./scripts/e2e-run.sh $old_app || fail=1
result="all checks passed"
[ $e2e_ran -eq 1 ] || result="the other checks passed"
[ $fail -eq 0 ] || result="checks failed"
[ $e2e_ran -eq 1 ] || result="$result; the e2e tests did NOT run (no E2E app: ./scripts/e2e-build.sh builds one)"
echo "== $result"
exit $fail
