#!/bin/sh
# The checks a change must pass before its PR: tests, types, lint, a few rules, the release build and the
# whole e2e suite.
# Usage: ./scripts/check.sh [--no-mac]
#   --no-mac: only what runs without a Mac, as on pull requests in CI (.github/workflows/ci.yml).
set -u
cd "$(dirname "$0")/.."
unset SOL_E2E_APP   # the app in build/, no other
mac=1
case "$#:${1:-}" in
  0:) ;;
  1:--no-mac) mac=0 ;;
  *) echo "usage: $0 [--no-mac]"; exit 2 ;;
esac
fail=0
logs=build/check
rm -rf "$logs"
mkdir -p "$logs"

# part <name> <command...>: starts a check next to the others. `parts` waits for them all and shows of
# each the last line, or everything when it failed.
names=""
part() {
  name=$1; shift
  names="$names $name"
  { "$@" >"$logs/$name.log" 2>&1; echo $? >"$logs/$name.status"; } &
}
parts() {
  wait
  for name in $names; do
    if [ "$(cat "$logs/$name.status" 2>/dev/null)" = 0 ]; then
      echo "== $name: ok  $(grep . "$logs/$name.log" | tail -1)"
    else
      echo "== $name: FAILED"; cat "$logs/$name.log"; fail=1
    fi
  done
}

[ $mac -eq 0 ] || part unit-tests ./scripts/unit-tests.sh
part tooling-tests bun test e2e/tools --path-ignore-patterns=
part types bunx tsc -p e2e
part lint bunx biome lint --diagnostic-level=error
part rules ./scripts/e2e-rules.sh
parts

if [ $mac -eq 0 ]; then
  [ $fail -eq 0 ] && echo "== the checks that need no Mac passed" || echo "== checks failed"
  exit $fail
fi

# The test mode is compiled only into the e2e build: the name of a variable only that reads is in the app.
has_test_mode() { LC_ALL=C grep -qa SOL_E2E_TOKEN "$1"; }

echo "== release build"
if ./scripts/install-local.sh --build-only; then
  has_test_mode build/release/Sol.app/Contents/MacOS/Sol
  [ $? -eq 1 ] || { echo "the release build has the test mode in it, or can't be read"; fail=1; }
else
  fail=1
fi

echo "== e2e tests"
if ./scripts/build.sh e2e; then
  has_test_mode build/e2e/sol-e2e.app/Contents/MacOS/sol-e2e ||
    { echo "no test mode in the e2e app either: the check of the release build no longer sees it"; fail=1; }
  ./scripts/e2e-run.sh || fail=1
else
  fail=1
fi

[ $fail -eq 0 ] && echo "== all checks passed" || echo "== checks failed"
exit $fail
