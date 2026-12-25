#!/bin/sh
# Regenerate index.json from plugins.txt with the DSH reference generator.
# The generator lives in the DeepSeek Harness source checkout, not in an npm package.
# Push this repository before running this: the generator reads the remote default branch.
# The title is the market source name shown in the Plugins page; the GitHub handle
# in it is all lowercase, and it lives here rather than in index.json because the
# next run overwrites the generated file.
set -eu

root=$(CDPATH= cd -- "$(dirname "$0")/.." && pwd)
dsh=${DSH_REPO:-/Users/ryohai/Code/deepseek-harness}

exec pnpm --dir "$dsh" --filter @deepseek-ai/dsh-plugin-market-generator start \
  --input "$root/plugins.txt" \
  --output "$root/index.json" \
  --title "chofuhoyu DSH Plugins" \
  --description "DeepSeek Harness plugin bundles curated by chofu, installed from npm and GitHub."
