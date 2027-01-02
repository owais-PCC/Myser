#!/bin/sh
# Builds the file for Google Play, for the real version of Myserly. See docs/PLAY_STORE.md.
# Usage: MYSERLY_KEY=/path/outside/the/repository/key.properties tool/store.sh
set -e
cd "$(dirname "$0")/.."
[ -f "$MYSERLY_KEY" ] || { echo "Set MYSERLY_KEY to the key.properties of the store key."; exit 1; }
export MYSERLY_KEY="$(cd "$(dirname "$MYSERLY_KEY")" && pwd)/$(basename "$MYSERLY_KEY")"
flutter build "${1:-appbundle}" --release --target-platform android-arm,android-arm64 --dart-define=MYSERLY_SERVER=https://myserly.tezztechgroup.com
