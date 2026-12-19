#!/bin/sh
# Builds this fork (Release) and installs it as /Applications/Sol.app.
# Same bundle id as upstream Sol, so settings carry over. The previous app goes
# to the Trash. macOS asks again for Accessibility etc. after the first install,
# because the build is signed with your own certificate.
set -e
cd "$(dirname "$0")/.."
export LANG=en_US.UTF-8

xcodebuild -workspace macos/sol.xcworkspace -scheme release -configuration Release \
  -derivedDataPath build -allowProvisioningUpdates build -quiet
app=build/Build/Products/Release/Sol.app
[ -d "$app" ] || { echo "build output not found: $app" >&2; exit 1; }

osascript -e 'quit app id "com.ospfranco.sol"' 2>/dev/null || true
sleep 1
if [ -d /Applications/Sol.app ]; then
  mv /Applications/Sol.app "$HOME/.Trash/Sol $(date +%Y-%m-%d-%H%M%S).app"
fi
cp -R "$app" /Applications/Sol.app
open /Applications/Sol.app
echo "installed $(defaults read /Applications/Sol.app/Contents/Info.plist CFBundleShortVersionString) from $(git rev-parse --short HEAD)"
