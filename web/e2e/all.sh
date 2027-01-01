#!/bin/bash
# All the browser tests. Each file gets a server and a database of its own, as they
# change the same made-up people, and JOBS files run at the same time.
# With arguments it is Playwright itself: npm run e2e -- cards
cd "$(dirname "$0")/.."
[ $# -gt 0 ] && exec npx playwright test "$@"
npx vite build >/dev/null || exit 1 # The servers show what is in dist.
mkdir -p tmp
port=8100
for file in e2e/*.spec.ts; do echo "$((port++)) $file"; done |
  xargs -P "${JOBS:-3}" -L 1 bash -c '
    if E2E_PORT=$0 npx playwright test "$1" >"tmp/$0.log" 2>&1; then echo "✓ $1:$(grep -E "^ +[0-9]+ passed" "tmp/$0.log")"
    else cat "tmp/$0.log"; echo "✘ $1, in tmp/$0.log"; exit 1; fi'
