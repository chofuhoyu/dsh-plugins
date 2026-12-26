#!/usr/bin/env node

import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { scanScenarios, scenarioRoot, selectScenario } from './catalog.mjs'
import { createPortal } from './portal.mjs'
import {
  DshPreviewRuntime, branchName, dshVersion, pluginVersion, resolveDshBin,
} from './runtime.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const KIT_DIR = join(ROOT, 'scripts', 'preview', 'kit')
const USAGE = `Usage: npm run preview -- <plugin> [options]

Boot an isolated DSH instance with the plugin from this worktree installed.

Options:
  --scenario <id>   activate one scenario from this worktree
  --no-build        do not run the plugin's build script
  --port <port>     control page port (default: an ephemeral port)
  --help            show this message

The control page lists scenarios. A scenario is executed only when explicitly
selected by this command or by its control-page URL.`

function parseArgs(argv) {
  const options = { plugin: '', scenario: '', port: 0, build: true }
  const args = [...argv]
  while (args.length > 0) {
    const arg = args.shift()
    if (arg === '--help' || arg === '-h') {
      console.log(USAGE)
      process.exit(0)
    }
    if (arg === '--no-build') {
      options.build = false
      continue
    }
    if (arg === '--scenario') {
      const value = args.shift()
      if (!value) throw new Error('--scenario requires a scenario id')
      options.scenario = value
      continue
    }
    if (arg === '--port') {
      const value = Number(args.shift())
      if (!Number.isInteger(value) || value < 0 || value > 65535) throw new Error('--port must be an integer from 0 to 65535')
      options.port = value
      continue
    }
    if (arg.startsWith('-')) throw new Error(`unknown option ${arg}`)
    if (options.plugin) throw new Error(`unexpected argument ${arg}`)
    options.plugin = arg
  }
  if (!options.plugin) throw new Error('a plugin directory name is required')
  return options
}

function pluginManifest(pluginDir) {
  const manifestPath = join(pluginDir, 'package.json')
  if (!existsSync(manifestPath)) throw new Error(`no package.json under ${pluginDir}`)
  return JSON.parse(readFileSync(manifestPath, 'utf8'))
}

async function main() {
  const options = parseArgs(process.argv.slice(2))
  const pluginDir = resolve(ROOT, 'plugins', options.plugin)
  if (!pluginDir.startsWith(join(ROOT, 'plugins') + sep)) throw new Error('plugin must be a directory under plugins/')
  if (!existsSync(pluginDir)) throw new Error(`plugin directory not found: plugins/${options.plugin}`)
  const manifest = pluginManifest(pluginDir)
  if (!manifest.dsh?.bundle?.patch) throw new Error(`${manifest.name ?? options.plugin} is not a DSH bundle`)
  if (!existsSync(KIT_DIR)) throw new Error(`preview kit not found at ${KIT_DIR}`)

  const dshBin = resolveDshBin()
  const version = await dshVersion(dshBin)
  const branch = branchName(ROOT)
  const pluginName = manifest.name ?? options.plugin
  const pkgVersion = pluginVersion(pluginDir)

  let active = undefined
  let runtime
  const scan = () => scanScenarios(pluginDir)

  const controller = {
    meta: () => ({
      pluginName,
      branch,
      dshVersion: version,
      pluginVersion: pkgVersion,
      root: ROOT,
      scenarioRoot: scenarioRoot(pluginDir),
    }),
    scan,
    getActive: () => active,
    async stop() {
      const previous = runtime
      runtime = undefined
      active = undefined
      if (previous) await previous.stop()
    },
    async activate(id, { restart = false } = {}) {
      const scenario = selectScenario(pluginDir, id)
      const previous = runtime
      runtime = undefined
      active = { scenarioId: id, starting: true }
      if (previous) await previous.stop()
      try {
        const started = new DshPreviewRuntime({
          root: ROOT,
          pluginDir,
          pluginName,
          kitDir: KIT_DIR,
          dshBin,
          scenario,
          branch,
          dshVersion: version,
          pluginVersion: pkgVersion,
          build: options.build,
        })
        runtime = started
        const result = await started.start()
        active = {
          scenarioId: id,
          dshUrl: result.dshUrl,
          runtimeDir: result.runtimeDir,
          status: result.status,
          warning: result.warning,
          logFile: result.logFile,
        }
        console.log(`[preview] scenario: ${id}`)
        console.log(`[preview] dsh: ${result.dshUrl}`)
        if (result.warning) console.error(`[preview] warning: ${result.warning}`)
        return active
      } catch (error) {
        if (runtime) {
          try { await runtime.stop() } catch {}
          runtime = undefined
        }
        active = {
          scenarioId: id,
          error: error instanceof Error ? error.message : String(error),
        }
        throw error
      }
    },
  }

  const portal = createPortal({ controller })
  const address = await portal.listen('127.0.0.1', options.port)
  const base = `http://${address.host}:${address.port}`
  const control = options.scenario
    ? `${base}/__preview?scenario=${encodeURIComponent(options.scenario)}`
    : `${base}/__preview`
  console.log(`[preview] dsh version: ${version}`)
  console.log(`[preview] scenario library: ${scenarioRoot(pluginDir)}`)

  if (options.scenario) {
    try {
      await controller.activate(options.scenario)
    } catch (error) {
      console.error(`[preview] failed: ${error instanceof Error ? error.message : String(error)}`)
      await portal.close()
      if (runtime) await runtime.stop()
      process.exitCode = 1
      return
    }
    console.log(`[preview] control: ${control}`)
  } else {
    console.log(`[preview] control: ${control}`)
    console.log('[preview] no scenario selected; choose one on the control page')
  }

  let closing = false
  const shutdown = async () => {
    if (closing) return
    closing = true
    try { await portal.close() } catch {}
    if (runtime) {
      try { await runtime.stop() } catch {}
    }
    process.exit(0)
  }
  process.on('SIGINT', () => { void shutdown() })
  process.on('SIGTERM', () => { void shutdown() })
}

main().catch((error) => {
  console.error(`[preview] ${error instanceof Error ? error.stack ?? error.message : String(error)}`)
  process.exitCode = 1
})
