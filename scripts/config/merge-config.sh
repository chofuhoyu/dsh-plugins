#!/bin/sh
# Merge dsh-cost-meter user settings with local credentials for import.
set -eu

script_dir=$(CDPATH= cd -- "$(dirname "$0")" && pwd)
root=$(CDPATH= cd -- "$script_dir/../.." && pwd)

usage() {
  cat <<'EOF'
Usage: merge-config.sh [settings.json] [token.json]

Merge dsh-cost-meter user settings with local credentials and print the
resulting JSON document to stdout. The output contains credentials.
EOF
}

case "${1:-}" in
  -h|--help)
    usage
    exit 0
    ;;
esac

if [ "$#" -gt 2 ]; then
  usage >&2
  exit 2
fi

settings_file=${1:-"$root/config/dsh-cost-meter.settings.json"}
token_file=${2:-"$root/config/dsh-cost-meter.token.json"}

node - "$settings_file" "$token_file" <<'NODE'
'use strict'

const fs = require('node:fs')
const [settingsFile, tokenFile] = process.argv.slice(2)

function fail(message) {
  console.error(`merge-config: ${message}`)
  process.exit(1)
}

function readJson(file, label) {
  let text
  try {
    text = fs.readFileSync(file, 'utf8')
  } catch (error) {
    fail(`cannot read ${label} file ${file} (${error.code || 'read error'})`)
  }
  try {
    return JSON.parse(text.replace(/^\uFEFF/, ''))
  } catch (error) {
    if (label === 'token') fail(`${label} file ${file} is not valid JSON`)
    fail(`${label} file ${file} is not valid JSON: ${error.message}`)
  }
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

const settings = readJson(settingsFile, 'settings')
if (!isPlainObject(settings)) fail('settings file must contain a JSON object')
for (const key of ['schemaVersion', 'plugin', 'config', 'credentials']) {
  if (Object.hasOwn(settings, key)) {
    fail(`settings file must contain only dsh-cost-meter config fields, not "${key}"`)
  }
}

const token = readJson(tokenFile, 'token')
if (!isPlainObject(token)) fail('token file must contain a JSON object')
for (const [key, value] of Object.entries(token)) {
  if (key.length === 0 || ['__proto__', 'constructor', 'prototype'].includes(key)) {
    fail('token file contains an invalid credential name')
  }
  if (typeof value !== 'string' || value.trim().length === 0) {
    fail(`token file credential ${key} must be a non-empty string`)
  }
}
for (const key of ['VOLC_ACCESSKEY', 'VOLC_SECRETKEY']) {
  if (!Object.hasOwn(token, key)) fail(`token file is missing ${key}`)
}

const merged = {
  schemaVersion: 1,
  plugin: 'dsh-cost-meter',
  config: settings,
  credentials: token,
}

process.stdout.write(`${JSON.stringify(merged, null, 2)}\n`)
NODE
