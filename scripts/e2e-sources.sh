#!/bin/sh
# Prints a hash of everything the app is built from, uncommitted and new files included. build.sh keeps it
# next to the app; e2e-run.sh compares it, so an old app can't pass for this one.
cd "$(dirname "$0")/.." || exit 1
export LC_ALL=C
git ls-files -z --cached --others --exclude-standard -- app scripts/build.sh ':!app/Tests' |
  xargs -0 shasum 2>/dev/null | sort | shasum | cut -d' ' -f1
