/**
 * Preview-only DSH plugin. It is installed into an isolated preview profile by
 * scripts/preview/runner.mjs and never belongs to a published plugin package.
 *
 * The runner passes the selected scenario directory and status path in the
 * environment. This plugin imports the scenario entry only when one is
 * selected, applies its fake data through the API below, and reports the
 * result to the runner-owned control page.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import { seedPreviewHistory } from './seed.js'

export const name = 'preview-kit'

function writeStatus(file, value) {
  if (!file) return
  try {
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, `${JSON.stringify({ at: Date.now(), ...value }, null, 2)}\n`)
  } catch (error) {
    console.error(`preview-kit: could not write status: ${error instanceof Error ? error.message : String(error)}`)
  }
}

function messageOf(error) {
  return error instanceof Error ? error.message : String(error)
}

function scenarioEntry(scenarioDir) {
  try {
    const manifest = JSON.parse(readFileSync(join(scenarioDir, 'scenario.json'), 'utf8'))
    const entry = typeof manifest.entry === 'string' && manifest.entry ? manifest.entry : './scenario.mjs'
    const full = resolve(scenarioDir, entry)
    if (!full.startsWith(resolve(scenarioDir) + sep) && full !== resolve(scenarioDir)) {
      throw new Error('scenario entry leaves the scenario directory')
    }
    return full
  } catch (error) {
    throw new Error(`invalid scenario manifest: ${messageOf(error)}`)
  }
}

function waitFor(ctx, name, timeoutMs = 15_000) {
  return new Promise((resolveService, rejectService) => {
    const deadline = Date.now() + timeoutMs
    const timer = setInterval(() => {
      let found
      try { found = ctx.get(name) } catch { found = undefined }
      if (found !== undefined) {
        clearInterval(timer)
        resolveService(found)
        return
      }
      if (Date.now() >= deadline) {
        clearInterval(timer)
        rejectService(new Error(`service ${JSON.stringify(name)} did not appear within ${timeoutMs}ms`))
      }
    }, 50)
  })
}

function previewApi(ctx, scenarioDir, cleanups) {
  return {
    ctx,
    scenarioDir,
    pluginDir: resolve(scenarioDir, '..', '..', '..'),
    dshHome: process.env.DSH_HOME,
    waitFor: (serviceName, timeoutMs) => waitFor(ctx, serviceName, timeoutMs),
    waterfall: (event, payload, fallback) => ctx.waterfall(event, payload, fallback),
    emit: (event, payload) => {
      if (typeof ctx.emit !== 'function') throw new Error('this DSH Context has no emit()')
      return ctx.emit(event, payload)
    },
    readFixture: (file) => readFileSync(join(scenarioDir, 'fixtures', file)),
    readJson: (file) => JSON.parse(readFileSync(join(scenarioDir, 'fixtures', file), 'utf8')),
    cleanup: (dispose) => {
      if (typeof dispose === 'function') cleanups.push(dispose)
    },
    log: (message) => console.log(`[preview-kit] ${message}`),
  }
}

export function apply(ctx) {
  const scenarioDir = process.env.DSH_PREVIEW_SCENARIO
  const statusFile = process.env.DSH_PREVIEW_STATUS
  const scenarioId = process.env.DSH_PREVIEW_SCENARIO_ID || null
  const cleanups = []

  ctx.effect(() => {
    void (async () => {
      if (process.env.DSH_PREVIEW_WORKSPACE_DIR) {
        await seedPreviewHistory(ctx, {
          waitFor: (name, timeoutMs) => waitFor(ctx, name, timeoutMs),
          log: (message) => console.log(`[preview-kit] ${message}`),
        })
      }
      if (!scenarioDir) {
        writeStatus(statusFile, { ok: true, scenarioId: null, applied: false, message: 'no scenario selected' })
        return
      }
      if (!existsSync(scenarioDir)) throw new Error(`scenario directory does not exist: ${scenarioDir}`)
      const entry = scenarioEntry(scenarioDir)
      const module = await import(`${pathToFileURL(entry).href}?preview=${Date.now()}`)
      const applyScenario = typeof module.apply === 'function' ? module.apply : module.default
      if (typeof applyScenario !== 'function') {
        writeStatus(statusFile, { ok: true, scenarioId, applied: false, message: 'scenario has no apply step' })
        return
      }
      const api = previewApi(ctx, scenarioDir, cleanups)
      await applyScenario(api)
      writeStatus(statusFile, { ok: true, scenarioId, applied: true, message: 'scenario applied' })
    })().catch((error) => {
      writeStatus(statusFile, { ok: false, scenarioId, applied: false, error: messageOf(error) })
      console.error(`[preview-kit] scenario failed: ${messageOf(error)}`)
    })
    return () => {
      for (const dispose of cleanups.splice(0)) {
        try { dispose() } catch {}
      }
    }
  }, 'preview-kit: scenario')
}
