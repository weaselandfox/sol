#!/bin/sh
# Rules that a search of the sources can check: the app stays free of the test mode, and the e2e tests
# stay honest. Needs no build and no Mac.
# Usage: ./scripts/e2e-rules.sh [folder]   (default: this repo; e2e/tools/rules.test.ts gives another)
#
# They catch mistakes, not intent. Known to get past them: execSync("sleep 1"), scheduler.wait and
# Atomics.wait; anything imported under another name (`test as t`).
set -u
cd "${1:-$(dirname "$0")/..}" || exit 2
bad=0

fail() { echo "NOT ALLOWED: $*"; bad=1; }

# forbid MESSAGE PATTERN GREP-ARGUMENTS...: fails on a match, and when grep itself can't do its work.
forbid() {
  message=$1 pattern=$2
  shift 2
  grep -nHE "$pattern" "$@"
  case $? in
    0) fail "$message" ;;
    1) ;;
    *) fail "grep failed, so this was not checked: $message" ;;
  esac
}

# grep doesn't always fail without it.
[ -d app/Sources/Sol/Views ] && [ -d app/Sources/SolCore ] || fail "the app's sources aren't where this looks for them"

# The test mode is compiled only into the E2E build, and only these files know that it exists. Everything else
# goes through `E2E` (app/Sources/Sol/Testing/E2E.swift), and what shows never does.
found=$(grep -rnHI "SOL_E2E" app --include='*.swift' --exclude-dir=.build)
[ $? -le 1 ] || fail "grep failed, so the test mode in the app was not checked"
found=$(echo "$found" | grep -vE "^(app/Package\.swift|app/Sources/Sol/Testing/[^:]*|app/Sources/Sol/System/Translator\.swift):|^$")
[ -z "$found" ] || { echo "$found"; fail "SOL_E2E outside the files listed in scripts/e2e-rules.sh"; }
forbid "the test mode in what Sol shows or knows: only Model/ and System/ may ask E2E" \
  '\bE2E\b' -r --include='*.swift' app/Sources/Sol/Views app/Sources/SolCore

tests=$(find e2e -name '*.ts' -not -path 'e2e/driver/*' -not -path 'e2e/tools/*')
[ -n "$tests" ] || { fail "no e2e tests found"; tests=/dev/null; }
# shellcheck disable=SC2086 # one word per file
{
  forbid "sleeps in e2e tests: wait with the driver's expectations or waitFor instead" \
    'setTimeout|setInterval|Bun\.sleep|(^|[^A-Za-z0-9_.])sleep(Sync)?\(' $tests
  forbid "e2e tests use the debug state dump: assert on the tree, clipboard or effects" \
    "debugState|[\"'\`]state[\"'\`]" $tests
  # .skip, .only and the like leave tests out without a word; .each, .concurrent and .serial leave no
  # failure artifacts (docs/fork/testing.md, "Bun"). So: only plain test, it and describe. For `it` only
  # bun's own modifiers count, because it is also a usual parameter: rows.find((it) => it.text).
  modifiers='(only|skip|todo|failing|concurrent|serial|if|each)(If)?'
  forbid "only plain test(), it() and describe(), and no retries, in e2e tests" \
    "(^|[^.A-Za-z0-9_\$\"'/-])((test|describe)(\.[A-Za-z]|\[)|it(\.|\[[\"'\`])$modifiers\b|x(test|it|describe)\b)|\bretry:" $tests
}

[ $bad -eq 0 ] && echo "ok"
exit $bad
