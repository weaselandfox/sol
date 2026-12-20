#!/bin/sh
# The e2e guard-rails, called from scripts/check.sh; static, no app needed (spec 0 § E, § F):
# forbidden patterns (skips, .only, retries), test-mode code only in the listed seams, every test
# asserts, the acceptance lock ([acceptance-change]), the quarantine's expiry, the sweep of config
# roots abandoned by killed runs, and the tests of this tooling (e2e/tools/*.test.ts).
# Usage: ./scripts/e2e-gates.sh [check …]
#   checks: patterns seams asserts acceptance quarantine sweep tools (default: all)
set -u
cd "$(dirname "$0")/.."
checks=${*:-"patterns seams asserts acceptance quarantine sweep tools"}
fail=0
static=""
for check in $checks; do
  case $check in
    patterns|seams|asserts|acceptance|quarantine) static="$static $check" ;;
    sweep|tools) ;;
    *) echo "unknown check: $check (patterns seams asserts acceptance quarantine sweep tools)"; exit 2 ;;
  esac
done
if [ -n "$static" ]; then
  # shellcheck disable=SC2086
  bun e2e/tools/gates.ts $static || fail=1
fi
for check in $checks; do
  case $check in
    sweep)
      echo "-- sweep"
      bun e2e/driver/sweep.ts || fail=1 ;;
    tools)
      # The tooling's own tests run the gate on fixtures; they set this so they don't recurse.
      if [ -z "${SOL_E2E_GATES_NESTED:-}" ]; then
        echo "-- tools (bun test e2e/tools)"
        out=$(bun test e2e/tools --path-ignore-patterns= 2>&1) || { echo "$out"; fail=1; }
        echo "$out" | grep -E "^ *[0-9]+ (pass|fail)$|^Ran " | sed 's/^ */  /'
      fi ;;
  esac
done
exit $fail
