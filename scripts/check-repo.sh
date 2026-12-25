#!/bin/sh
# Check the repository before regenerating the market index.
set -eu

root=$(CDPATH= cd -- "$(dirname "$0")/.." && pwd)
cd "$root"

fail=0

if [ -e .gitmodules ]; then
  echo 'FAIL .gitmodules still exists' >&2
  fail=1
fi

gitlinks=$(git ls-files --stage | awk '$1 == "160000" { print $4 }')
if [ -n "$gitlinks" ]; then
  echo 'FAIL submodule gitlinks remain:' >&2
  printf '%s\n' "$gitlinks" | sed 's/^/  /' >&2
  fail=1
fi

for dir in plugins/*; do
  [ -d "$dir" ] || continue
  if [ -e "$dir/.git" ]; then
    echo "FAIL $dir still has its own .git entry" >&2
    fail=1
  fi
done

branch=$(git symbolic-ref --quiet --short HEAD 2>/dev/null || true)
if [ -z "$branch" ]; then
  echo 'FAIL detached HEAD' >&2
  fail=1
else
  upstream=$(git rev-parse --abbrev-ref --symbolic-full-name '@{u}' 2>/dev/null || true)
  if [ -z "$upstream" ]; then
    echo "FAIL $branch has no upstream" >&2
    fail=1
  else
    if ! git fetch --quiet origin; then
      echo 'FAIL cannot fetch origin' >&2
      fail=1
    fi
    ahead=$(git rev-list --count "$upstream..HEAD")
    behind=$(git rev-list --count "HEAD..$upstream")
    if [ "$ahead" -ne 0 ]; then
      echo "FAIL $branch has $ahead unpushed commit(s)" >&2
      fail=1
    fi
    if [ "$behind" -ne 0 ]; then
      echo "WARN $branch is $behind commit(s) behind $upstream" >&2
    fi
  fi
fi

dirty=$(git status --porcelain)
if [ -n "$dirty" ]; then
  echo 'FAIL working tree has uncommitted changes' >&2
  printf '%s\n' "$dirty" | sed 's/^/  /' | head -20 >&2
  fail=1
fi

market_url=$(git remote get-url origin 2>/dev/null \
  | sed -e 's#^git@github.com:#https://github.com/#' -e 's#\.git$##' || true)
if [ -z "$market_url" ]; then
  echo 'FAIL cannot derive the repository HTTPS URL from origin' >&2
  fail=1
else
  count=$(grep -Fxc "$market_url" plugins.txt 2>/dev/null || true)
  if [ "$count" -ne 1 ]; then
    echo "FAIL plugins.txt must contain $market_url exactly once" >&2
    fail=1
  fi
  others=$(grep -Ev '^[[:space:]]*(#|$)' plugins.txt 2>/dev/null \
    | grep -E '^[[:space:]]*https?://' | grep -Fvx "$market_url" || true)
  if [ -n "$others" ]; then
    echo 'FAIL plugins.txt still lists other Git repositories:' >&2
    printf '%s\n' "$others" | sed 's/^/  /' >&2
    fail=1
  fi
fi

if ! REPO_ROOT="$root" node <<'NODE'
const fs = require('node:fs')
const path = require('node:path')

const root = process.env.REPO_ROOT
const plugins = path.join(root, 'plugins')
const names = new Map()
let failed = false
let found = 0

for (const entry of fs.readdirSync(plugins, { withFileTypes: true })) {
  if (!entry.isDirectory()) continue
  const manifest = path.join(plugins, entry.name, 'package.json')
  if (!fs.existsSync(manifest)) continue
  found += 1

  let pkg
  try {
    pkg = JSON.parse(fs.readFileSync(manifest, 'utf8'))
  } catch (error) {
    console.error(`FAIL plugins/${entry.name}/package.json is not valid JSON: ${error.message}`)
    failed = true
    continue
  }

  const bundle = pkg.dsh && pkg.dsh.bundle
  const patch = bundle && bundle.patch
  const patchOk = typeof patch === 'string'
    ? patch.length > 0
    : Array.isArray(patch) && patch.length > 0 && patch.every(item => typeof item === 'string' && item.length > 0)
  const label = typeof pkg.name === 'string' && pkg.name.length > 0 ? pkg.name : `plugins/${entry.name}`

  if (typeof pkg.name !== 'string' || pkg.name.length === 0) {
    console.error(`FAIL ${label} has no package name`)
    failed = true
  } else if (names.has(pkg.name)) {
    console.error(`FAIL ${pkg.name} is declared by plugins/${names.get(pkg.name)} and plugins/${entry.name}`)
    failed = true
  } else {
    names.set(pkg.name, entry.name)
  }
  if (typeof pkg.version !== 'string' || pkg.version.length === 0) {
    console.error(`FAIL ${label} has no version`)
    failed = true
  }
  if (pkg.private === true) {
    console.error(`FAIL ${label} is private`)
    failed = true
  }
  if (typeof bundle !== 'object' || bundle === null || !patchOk) {
    console.error(`FAIL ${label} does not declare dsh.bundle.patch`)
    failed = true
  }
}

if (found === 0) {
  console.error('FAIL no plugins found under plugins/')
  failed = true
}
if (failed) process.exit(1)
console.log(`check-repo: ${found} plugin package(s) valid`)
NODE
then
  fail=1
fi

if [ "$fail" -ne 0 ]; then
  echo 'check-repo: fix the failures above before running build-index.sh' >&2
  exit 1
fi

echo 'check-repo: ok'
