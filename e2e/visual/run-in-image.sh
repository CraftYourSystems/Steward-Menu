#!/usr/bin/env bash
# Runs the visual tests inside the pinned Playwright image, on a clean copy of the
# last commit, so the host's node_modules is never used or changed. Pass
# --update-snapshots to write new baselines. Usage: docs/visual-regression.md.
set -euo pipefail

repo=$(cd "$(dirname "$0")/../.." && pwd)
work=$(mktemp -d)
git config --global --add safe.directory '*'
git clone --quiet "$repo" "$work"
cd "$work"
npm install --global --silent "$(node -p "require('./package.json').packageManager")"
pnpm install --frozen-lockfile

status=0
pnpm test:visual "$@" || status=$?

rm -rf "$repo/playwright-report"
cp -r playwright-report "$repo/"
if [[ " $* " == *" --update-snapshots "* ]]; then
  cp -r e2e/visual/__screenshots__ "$repo/e2e/visual/"
fi
exit $status
