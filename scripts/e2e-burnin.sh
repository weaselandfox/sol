#!/bin/sh
# Burn-in: consecutive full e2e runs in random order (spec 0 § E: 20, all green), each through
# scripts/e2e-run.sh with its own seed. Runs them all, failures included, then prints each run's
# seed and result and fails if any run failed; the failing seeds reproduce the order
# (./scripts/e2e-run.sh --seed N). Holds the shared-Mac lock $TMPDIR/sol-e2e-burnin.lock while it
# runs and refuses to start while someone else holds it. Logs: build/e2e-burnin/<time>/run-N.log
# (or $SOL_E2E_BURNIN_LOGS).
# Usage: ./scripts/e2e-burnin.sh [runs] [e2e-run args …]   (runs: default 20)
set -u
cd "$(dirname "$0")/.."
runs=20
case ${1:-} in
  ''|-*) ;;
  *[!0-9]*) echo "usage: $0 [runs] [e2e-run args …]"; exit 2 ;;
  *) runs=$1; shift ;;
esac

tmp=${TMPDIR:-/tmp}
lock="${tmp%/}/sol-e2e-burnin.lock"
take_lock() {
  mkdir "$lock" 2>/dev/null && echo $$ >"$lock/pid"
}
if ! take_lock; then
  holder=$(cat "$lock/pid" 2>/dev/null || true)
  # A burn-in killed with SIGKILL leaves its pid behind; anyone else's lock (a plain mkdir) has none.
  if [ -n "$holder" ] && ! kill -0 "$holder" 2>/dev/null; then
    echo "burn-in: removing the lock of a burn-in that is gone (pid $holder)"
    rm -f "$lock/pid" && rmdir "$lock" 2>/dev/null
    take_lock || { echo "burn-in: $lock is taken; try again later"; exit 2; }
  else
    echo "burn-in: $lock is taken (${holder:+pid $holder, }another session is burning in or measuring); try again later"
    exit 2
  fi
fi
release() { rm -f "$lock/pid"; rmdir "$lock" 2>/dev/null; }
trap release EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
trap 'exit 129' HUP

logs="${SOL_E2E_BURNIN_LOGS:-build/e2e-burnin/$(date +%Y%m%d-%H%M%S)}"
mkdir -p "$logs"
echo "burn-in: $runs runs in random order; logs in $logs"
passed=0
failed=""
summary=""
i=1
while [ "$i" -le "$runs" ]; do
  seed=$(od -An -N4 -tu4 /dev/urandom | tr -d ' \n')
  start=$(date +%s)
  if ./scripts/e2e-run.sh --seed "$seed" "$@" >"$logs/run-$i.log" 2>&1; then
    result=pass; passed=$((passed + 1))
  else
    result=FAIL; failed="$failed $seed"
  fi
  line="run $i/$runs seed $seed: $result ($(($(date +%s) - start)) s; $(grep -E '^tests: ' "$logs/run-$i.log" | head -1))"
  echo "$line"
  summary="$summary
$line"
  if [ $result = FAIL ]; then
    grep -E "^  failed|^artifacts|^quarantine:|^e2e-run:" "$logs/run-$i.log" | sed 's/^/    /'
  fi
  i=$((i + 1))
done
echo "$summary" | sed '/^$/d' >"$logs/summary.txt"
if [ -z "$failed" ]; then
  echo "burn-in: all $runs runs passed"
  exit 0
fi
echo "burn-in: FAILED: $passed of $runs runs passed; failing seeds:$failed (reproduce: ./scripts/e2e-run.sh --seed N)"
exit 1
