#!/bin/sh
# Builds the phone app for browsers (ADR-051) and puts it into the built website, under /app/.
# Usage: tool/web.sh, after `npm run build` in web/. api/scripts/deploy.mjs does this.
set -e
cd "$(dirname "$0")/.."
[ -d ../web/dist ] || { echo "Build the website first: npm run build in web/"; exit 1; }
flutter build web --release --no-web-resources-cdn --no-wasm-dry-run
node tool/web.mjs
