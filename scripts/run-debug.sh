#!/bin/sh
# Builds this worktree's debug app and runs it.
# Only one Sol may run at a time: all builds share ~/.config/sol and the global hotkeys.
# This quits any other running Sol (debug or installed) first; reopen yours afterwards.
set -e
cd "$(dirname "$0")/.."
./scripts/build.sh debug
osascript -e 'quit app id "com.ospfranco.sol.debug"' 2>/dev/null || true
osascript -e 'quit app id "com.ospfranco.sol"' 2>/dev/null || true
sleep 1
open build/debug/sol-debug.app
echo "running build/debug/sol-debug.app ($(git rev-parse --abbrev-ref HEAD))"
