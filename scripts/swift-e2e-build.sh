#!/bin/sh
# Builds the Swift app with its test mode (build/swift-e2e/sol-e2e.app). Run the tests against it with
#   SOL_E2E_APP=build/swift-e2e/sol-e2e.app/Contents/MacOS/sol-e2e ./scripts/e2e-run.sh --old-app <files>
set -eu
cd "$(dirname "$0")/.."
export SOL_E2E=1
build=build/swift-e2e
swift build --package-path app --scratch-path "$build" --product Sol
products=$(swift build --package-path app --scratch-path "$build" --show-bin-path)
app=$build/sol-e2e.app
rm -rf "$app"
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources"
cp "$products/Sol" "$app/Contents/MacOS/sol-e2e"
cp -R "$products"/Sol_*.bundle "$app/Contents/Resources/"
cat >"$app/Contents/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleExecutable</key><string>sol-e2e</string>
  <key>CFBundleIdentifier</key><string>com.weaselandfox.sol.swift.e2e</string>
  <key>CFBundleName</key><string>sol-e2e</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>0</string>
  <key>LSMinimumSystemVersion</key><string>26.0</string>
  <key>LSUIElement</key><true/>
  <key>NSHighResolutionCapable</key><true/>
</dict>
</plist>
PLIST
codesign --force --sign - "$app"
echo "BUILT $app"
