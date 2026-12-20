#!/bin/sh
# The OS smoke (spec 0, step 7; docs/fork/e2e-step7.md): e2e/os/ drives a Debug build of Sol
# with real macOS input. It takes over the keyboard, the frontmost app, the clipboard and
# ~/.config/sol, and grants the app Accessibility in the TCC database, so it runs ONLY on a
# GitHub-hosted runner (an ephemeral VM). Anywhere else every subcommand prints a skip and
# does nothing (OS-SMOKE-GUARD; e2e/driver/os.ts refuses to load as well).
#
# Usage (CI, in this order):
#   scripts/e2e-os.sh check-guard   proves the guard: with the runner's variables unset, the
#                                   smoke skips and its helpers refuse, and no OS tool is called
#   scripts/e2e-os.sh build         Debug build with the JS bundled, signed ad hoc
#   scripts/e2e-os.sh grant         Accessibility, Post Event, Input Monitoring for that build
#   scripts/e2e-os.sh test          bun test e2e/os
#   scripts/e2e-os.sh artifacts     screenshot, Sol's log, crash reports into build/ci-artifacts/os
set -u
cd "$(dirname "$0")/.."
export LANG=en_US.UTF-8 LC_ALL=en_US.UTF-8

# OS-SMOKE-GUARD: all three, as only a GitHub-hosted runner sets them (same check in e2e/driver/os.ts).
if [ "${CI:-}" != "true" ] || [ "${GITHUB_ACTIONS:-}" != "true" ] || [ "${RUNNER_ENVIRONMENT:-}" != "github-hosted" ]; then
  echo "OS smoke SKIPPED (OS-SMOKE-GUARD): it takes over the keyboard and mouse, so it runs only on a"
  echo "GitHub-hosted runner (CI=true, GITHUB_ACTIONS=true, RUNNER_ENVIRONMENT=github-hosted). Nothing was run."
  exit 0
fi

APP=build/Build/Products/Debug/sol-debug.app
BUNDLE_ID=com.ospfranco.sol.debug
ARTIFACTS=build/ci-artifacts/os

check_guard() {
  shims=$(mktemp -d)
  calls="$shims/calls.log"
  # Every tool the OS smoke drives the machine with: a call would land in calls.log.
  for tool in osascript open pbcopy pbpaste pkill screencapture sqlite3 sudo; do
    printf '#!/bin/sh\necho "%s $*" >> "%s"\nexit 1\n' "$tool" "$calls" > "$shims/$tool"
    chmod +x "$shims/$tool"
  done
  fail=0
  expect() { # expect <what> <exit: zero|nonzero> <output pattern> -- command...
    what=$1 want=$2 pattern=$3; shift 4
    out=$(env -u CI -u GITHUB_ACTIONS -u RUNNER_ENVIRONMENT PATH="$shims:$PATH" "$@" 2>&1); code=$?
    if { [ "$want" = zero ] && [ $code -ne 0 ]; } || { [ "$want" = nonzero ] && [ $code -eq 0 ]; } \
        || ! printf '%s\n' "$out" | grep -q "$pattern"; then
      echo "FAIL: $what (exit $code)"; printf '%s\n' "$out" | tail -20; fail=1
    else
      echo "ok: $what"
    fi
  }
  expect "the script skips" zero "OS smoke SKIPPED (OS-SMOKE-GUARD)" -- sh scripts/e2e-os.sh test
  expect "the script skips on a self-hosted runner" zero "OS smoke SKIPPED (OS-SMOKE-GUARD)" -- \
    env CI=true GITHUB_ACTIONS=true RUNNER_ENVIRONMENT=self-hosted sh scripts/e2e-os.sh grant
  expect "bunfig.toml leaves e2e/os out" nonzero "did not match any test files" -- bun test e2e/os
  expect "the helpers refuse to load" nonzero "OS-SMOKE-GUARD: refusing to load" -- \
    bun test e2e/os --path-ignore-patterns=
  if [ -s "$calls" ]; then
    echo "FAIL: OS tools were called:"; cat "$calls"; fail=1
  else
    echo "ok: no OS tool was called"
  fi
  rm -rf "$shims"
  [ $fail -eq 0 ] && echo "OS-SMOKE-GUARD holds" || exit 1
}

build() {
  mkdir -p build
  log=build/os-build.log
  # As scripts/run-debug.sh, without Metro or the Apple team: CI has no signing certificate,
  # so sign ad hoc as the E2E configuration does. An xcconfig, because the target sets the
  # identity per SDK too, which the command line can't override. Compilation caching as in the
  # E2E build (e2e-jobs.yml).
  xcconfig=build/os-signing.xcconfig
  cat >"$xcconfig" <<'XCCONFIG'
CODE_SIGN_IDENTITY = -
CODE_SIGN_IDENTITY[sdk=macosx*] = -
CODE_SIGN_STYLE = Manual
DEVELOPMENT_TEAM =
PROVISIONING_PROFILE_SPECIFIER =
ENABLE_HARDENED_RUNTIME = NO
COMPILATION_CACHE_ENABLE_CACHING = YES
XCCONFIG
  if xcodebuild -workspace macos/sol.xcworkspace -scheme debug -configuration Debug -derivedDataPath build \
      -xcconfig "$xcconfig" FORCE_BUNDLING=YES RCT_NO_LAUNCH_PACKAGER=1 \
      build >"$log" 2>&1; then
    echo "DEBUG BUILD SUCCEEDED: $APP"
    codesign -dv "$APP" 2>&1 | grep -E "^(Identifier|Signature|TeamIdentifier)"
  else
    grep -E "error:" "$log" | grep -v "CoreSimulator\|CoreDevice" | sort -u | head -20
    echo "DEBUG BUILD FAILED (full log: $log)"
    exit 1
  fi
}

grant() {
  # The runner image's SIP is off, so root may write the system TCC database (as its own
  # configure-tccdb-macos script does). The csreq pins the build: an ad-hoc signature has only
  # an implicit designated requirement, its code hash (cdhash H"...").
  csrutil status || true
  req=$(codesign -d -r- "$APP" 2>&1 | sed -n 's/^#* *designated => //p')
  [ -n "$req" ] || { echo "no designated requirement for $APP"; exit 1; }
  echo "designated requirement: $req"
  tmp=$(mktemp -d)
  printf '%s\n' "$req" | csreq -r- -b "$tmp/csreq.bin" || exit 1
  hex=$(xxd -p "$tmp/csreq.bin" | tr -d '\n')
  db="/Library/Application Support/com.apple.TCC/TCC.db"
  now=$(date +%s)
  for service in kTCCServiceAccessibility kTCCServicePostEvent kTCCServiceListenEvent; do
    sudo sqlite3 "$db" "INSERT OR REPLACE INTO access (service, client, client_type, auth_value,
      auth_reason, auth_version, csreq, policy_id, indirect_object_identifier_type,
      indirect_object_identifier, indirect_object_code_identity, flags, last_modified, pid,
      pid_version, boot_uuid, last_reminded) VALUES ('$service', '$BUNDLE_ID', 0, 2, 4, 1,
      X'$hex', NULL, 0, 'UNUSED', NULL, 0, $now, NULL, NULL, 'UNUSED', 0);" || exit 1
  done
  sudo sqlite3 "$db" "SELECT service, client, auth_value FROM access WHERE client = '$BUNDLE_ID';"
  # tccd caches decisions: restart it (launchd starts it again on demand).
  sudo pkill -x tccd || true
}

artifacts() {
  mkdir -p "$ARTIFACTS"
  screencapture -x "$ARTIFACTS/screen.png" || true
  log show --last 15m --style compact --predicate 'process == "sol-debug"' >"$ARTIFACTS/sol-debug.log" 2>&1 || true
  cp ~/Library/Logs/DiagnosticReports/sol* "$ARTIFACTS/" 2>/dev/null || true
  cp -R ~/.config/sol "$ARTIFACTS/config" 2>/dev/null || true
  cp build/os-build.log "$ARTIFACTS/" 2>/dev/null || true
}

case "${1:-test}" in
  check-guard) check_guard ;;
  build) build ;;
  grant) grant ;;
  test) [ $# -gt 0 ] && shift; bun test e2e/os --path-ignore-patterns= "$@" ;;
  artifacts) artifacts ;;
  *) echo "usage: scripts/e2e-os.sh check-guard|build|grant|test|artifacts"; exit 2 ;;
esac
