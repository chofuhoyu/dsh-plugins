import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { basename, join, resolve, sep } from 'node:path'

const MANIFEST = 'scenario.json'

/** The directory that owns one plugin's preview scenarios. */
export function scenarioRoot(pluginDir) {
  return join(pluginDir, 'preview', 'scenarios')
}

function text(value, label) {
  if (value === undefined || value === null || value === '') return ''
  if (typeof value !== 'string') throw new Error(`${label} must be a string`)
  return value.trim()
}

/**
 * Read one scenario manifest without importing its entry module. Listing a
 * scenario must never run scenario code or require DSH.
 */
export function readScenario(dir) {
  const id = basename(dir)
  if (!/^[a-z0-9][a-z0-9-]*$/.test(id)) {
    throw new Error(`scenario directory "${id}" must use lowercase letters, digits or hyphens`)
  }
  const manifestPath = join(dir, MANIFEST)
  if (!existsSync(manifestPath)) throw new Error(`missing ${MANIFEST}`)
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
  if (manifest === null || typeof manifest !== 'object' || Array.isArray(manifest)) {
    throw new Error(`${MANIFEST} must contain an object`)
  }
  const declared = text(manifest.id, 'id') || id
  if (declared !== id) throw new Error(`id "${declared}" must match the directory name "${id}"`)

  const entry = text(manifest.entry, 'entry') || './scenario.mjs'
  const entryPath = resolve(dir, entry)
  if (!entryPath.startsWith(resolve(dir) + sep)) throw new Error('entry must stay inside the scenario directory')
  if (!existsSync(entryPath) || !statSync(entryPath).isFile()) throw new Error(`entry ${entry} does not exist`)

  const steps = manifest.steps === undefined ? [] : manifest.steps
  if (!Array.isArray(steps) || !steps.every(step => typeof step === 'string')) {
    throw new Error('steps must be a string array')
  }
  if (manifest.patch !== undefined && !Array.isArray(manifest.patch)) {
    throw new Error('patch must be an array of patch entries')
  }
  if (manifest.patch !== undefined) {
    try {
      JSON.stringify(manifest.patch)
    } catch {
      throw new Error('patch must be JSON-serializable')
    }
  }

  return {
    id,
    title: text(manifest.title, 'title') || id,
    description: text(manifest.description, 'description'),
    expect: text(manifest.expect, 'expect'),
    steps,
    entryPath,
    dir: resolve(dir),
    patch: manifest.patch,
    manifest,
  }
}

/**
 * Scan the current worktree's scenario library. A broken scenario is reported
 * as a listing problem; it never prevents the other scenarios from appearing.
 */
export function scanScenarios(pluginDir) {
  const root = scenarioRoot(pluginDir)
  if (!existsSync(root)) return { scenarios: [], problems: [] }
  const scenarios = []
  const problems = []
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue
    const dir = join(root, entry.name)
    try {
      scenarios.push(readScenario(dir))
    } catch (error) {
      problems.push({ id: entry.name, message: error instanceof Error ? error.message : String(error) })
    }
  }
  scenarios.sort((left, right) => left.title.localeCompare(right.title) || left.id.localeCompare(right.id))
  return { scenarios, problems }
}

/** Find one scenario in the current worktree, with a useful missing-id message. */
export function selectScenario(pluginDir, id) {
  const catalog = scanScenarios(pluginDir)
  const found = catalog.scenarios.find(scenario => scenario.id === id)
  if (!found) {
    const available = catalog.scenarios.map(scenario => scenario.id).join(', ') || '(none)'
    throw new Error(`unknown preview scenario "${id}"; available: ${available}`)
  }
  return found
}
