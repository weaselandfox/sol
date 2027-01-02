#!/bin/sh
# Runs the unit tests (app/Tests/). Usage: ./scripts/unit-tests.sh [swift test arguments, as --filter Emoji]
set -eu
cd "$(dirname "$0")/.."
unset SOL_E2E
TZ=Europe/Amsterdam exec swift test --package-path app --scratch-path build/unit-tests "$@" </dev/null
