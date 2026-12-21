#!/bin/sh
# Burn-in: consecutive full e2e runs in random order (spec 0 § E: 20, all green), each through
# scripts/e2e-run.sh with its own seed. Runs them all, failures included, then prints each run's
# seed and result and fails if any run failed; the failing seeds reproduce the order
# (./scripts/e2e-run.sh --seed N). Holds the shared-Mac lock $TMPDIR/sol-e2e-burnin.lock while it
# runs and refuses to start while someone else holds it. Logs: build/e2e-burnin/<time>/run-N.log
# (or $SOL_E2E_BURNIN_LOGS). Each run counts in the stability ledger, as any e2e-run.sh run does, if
# the app was built by scripts/test-affected.sh (--build-only) from these sources.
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
# Takes over the lock of a burn-in that is gone ($1: its pid). Two burn-ins may find the same
# stale lock: the takeover is done under a second lock, so only one of them removes it, and only
# after checking again, under that lock, that the pid in it is still the dead one.
take_over() {
  mkdir "$lock.takeover" 2>/dev/null || return 1
  ok=1
  if [ "$(cat "$lock/pid" 2>/dev/null)" = "$1" ] && ! kill -0 "$1" 2>/dev/null; then
    echo "burn-in: removing the lock of a burn-in that is gone (pid $1)"
    rm -f "$lock/pid" && rmdir "$lock" 2>/dev/null && take_lock && ok=0
  fi
  rmdir "$lock.takeover"
  return $ok
}
if ! take_lock; then
  holder=$(cat "$lock/pid" 2>/dev/null || true)
  # A burn-in killed with SIGKILL leaves its pid behind; anyone else's lock (a plain mkdir) has none.
  if [ -n "$holder" ] && ! kill -0 "$holder" 2>/dev/null; then
    take_over "$holder" || {
      echo "burn-in: $lock is taken (another burn-in took it over just now; if no burn-in runs, remove $lock.takeover); try again later"
      exit 2
    }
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
