#!/bin/sh
# Builds Sol as build/<kind>/<app>. Usage: ./scripts/build.sh e2e|debug|release
#   e2e      sol-e2e.app, for the e2e tests: the only build with the test mode in it
#   debug    sol-debug.app, to run a worktree's Sol (./scripts/run-debug.sh)
#   release  Sol.app, for daily use (./scripts/install-local.sh)
# The log is build/<kind>.log. Signed with the Apple Development certificate, so that macOS still knows the
# app, and its access, after the next build; ad hoc for e2e, and for debug on a Mac without one.
set -eu
cd "$(dirname "$0")/.."
kind=${1:-}
case $kind in
  e2e) name=sol-e2e id=com.weaselandfox.sol.e2e configuration=debug; export SOL_E2E=1 ;;
  debug) name=sol-debug id=com.ospfranco.sol.debug configuration=debug ;;
  release) name=Sol id=com.ospfranco.sol configuration=release ;;
  *) echo "usage: $0 e2e|debug|release" >&2; exit 2 ;;
esac
[ "$kind" = e2e ] || unset SOL_E2E

build=build/$kind
app=$build/$name.app
log=build/$kind.log
mkdir -p "$build"
# Taken before the build: a file edited during it leaves an app that counts as old (e2e-run.sh).
sources=$(./scripts/e2e-sources.sh)
rm -rf "$app" "$build/sources"

set -- --package-path app --scratch-path "$build" --configuration $configuration --product Sol
if ! swift build "$@" >"$log" 2>&1 </dev/null; then
  grep -E "error:" "$log" | sort -u | head -20 >&2
  echo "BUILD FAILED (full log: $log)" >&2
  exit 1
fi
products=$(swift build "$@" --show-bin-path)

contents=$app/Contents
mkdir -p "$contents/MacOS" "$contents/Resources"
cp "$products/Sol" "$contents/MacOS/$name"
cp -R "$products"/Sol_*.bundle app/Bundle/AppIcon.icns "$contents/Resources/"
cp app/Bundle/Info.plist "$contents/Info.plist"
plutil -insert CFBundleExecutable -string $name "$contents/Info.plist"
plutil -insert CFBundleIdentifier -string $id "$contents/Info.plist"
plutil -insert CFBundleName -string $name "$contents/Info.plist"

identity="Apple Development"
if [ $kind = e2e ]; then
  identity=-
elif ! security find-identity -v -p codesigning | grep -q "$identity"; then
  [ $kind = debug ] || { echo "no $identity certificate to sign with (Xcode -> Settings -> Accounts)" >&2; exit 1; }
  identity=-
fi
# The hardened runtime: no other program can get into Sol, and so use the access macOS gives it.
codesign --force --sign "$identity" --options runtime --timestamp=none --entitlements app/Bundle/Sol.entitlements "$app" \
  >>"$log" 2>&1 || { tail -5 "$log" >&2; echo "could not sign $app" >&2; exit 1; }
echo "$sources" >"$build/sources"
echo "BUILT $app"
