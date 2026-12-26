#!/usr/bin/env node

import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { scanScenarios } from './catalog.mjs'

const PREVIEW_DIR = dirname(fileURLToPath(import.meta.url))
const ROOT = resolve(PREVIEW_DIR, '..')
const { scenarios, problems } = scanScenarios(join(PREVIEW_DIR, 'scenarios'))

let failed = false
for (const problem of problems) {
  console.error(`preview:check: scenario ${problem.id}: ${problem.message}`)
  failed = true
}

const dockerignore = readFileSync(join(ROOT, '.dockerignore'), 'utf8')
if (!dockerignore.split(/\r?\n/).some(line => line.trim() === 'preview')) {
  console.error('preview:check: .dockerignore must exclude preview')
  failed = true
}
const dockerfile = readFileSync(join(ROOT, 'Dockerfile'), 'utf8')
if (/COPY\s+[^\n]*\bpreview\b/.test(dockerfile)) {
  console.error('preview:check: Dockerfile must not copy preview into the production image')
  failed = true
}
const server = readFileSync(join(ROOT, 'src', 'server.js'), 'utf8')
if (/from\s+['"][^'"]*preview|import\s*\(\s*['"][^'"]*preview/.test(server)) {
  console.error('preview:check: src/server.js must not import preview code')
  failed = true
}

const gateway = readFileSync(join(PREVIEW_DIR, 'gateway.mjs'), 'utf8')
if (!gateway.includes('scripts/preview/control/server.mjs')) {
  console.error('preview:check: preview/gateway.mjs must use the shared control page')
  failed = true
}
if (/<!doctype html>|<style>/i.test(gateway)) {
  console.error('preview:check: preview/gateway.mjs must not render its own control page')
  failed = true
}

function filesUnder(dir) {
  const files = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) files.push(...filesUnder(path))
    else files.push(path)
  }
  return files
}

for (const dir of ['src', 'public']) {
  for (const file of filesUnder(join(ROOT, dir))) {
    if (!/\.(?:mjs|js|json|html|css)$/.test(file)) continue
    if (readFileSync(file, 'utf8').includes('scripts/preview/control')) {
      console.error(`preview:check: ${file.slice(ROOT.length + 1)} must not reference the shared preview control page`)
      failed = true
    }
  }
}

if (failed) process.exitCode = 1
else console.log(`${scenarios.length} preview scenario(s) valid; production excludes preview`)
