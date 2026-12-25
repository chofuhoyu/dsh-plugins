#!/usr/bin/env node

import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { scanScenarios } from './catalog.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const PLUGINS = join(ROOT, 'plugins')

function fail(message) {
  console.error(`preview:check: ${message}`)
  process.exitCode = 1
}

let scenarioCount = 0
for (const entry of readdirSync(PLUGINS, { withFileTypes: true })) {
  if (!entry.isDirectory()) continue
  const pluginDir = join(PLUGINS, entry.name)
  const manifestPath = join(pluginDir, 'package.json')
  let manifest
  try {
    manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
  } catch {
    continue
  }

  const files = manifest.files
  if (!Array.isArray(files)) {
    fail(`${manifest.name ?? entry.name} has no files whitelist; preview/ would be published`)
  } else if (files.some(file => typeof file === 'string' && (file === 'preview' || file.startsWith('preview/') || file.startsWith('./preview/')))) {
    fail(`${manifest.name ?? entry.name} includes preview/ in its published files`)
  }

  const { scenarios, problems } = scanScenarios(pluginDir)
  for (const problem of problems) fail(`${manifest.name ?? entry.name}/${problem.id}: ${problem.message}`)
  scenarioCount += scenarios.length
  console.log(`${manifest.name ?? entry.name}: ${scenarios.length} scenario(s)`)
}

console.log(`${scenarioCount} preview scenario(s) valid`)
