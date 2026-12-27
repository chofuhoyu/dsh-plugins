import { spawn, execFileSync } from 'node:child_process'
import {
  existsSync, mkdirSync, readFileSync, rmdirSync, rmSync, writeFileSync,
} from 'node:fs'
import { createHash } from 'node:crypto'
import { tmpdir } from 'node:os'
import { dirname, join, resolve, sep } from 'node:path'
import { pathToFileURL } from 'node:url'

const MACOS_DESKTOP_CLI = '/Applications/DeepSeek Harness.app/Contents/Resources/runtime/cli/bin/dsh'
const ANSI = /\u001b\[[0-?]*[ -/]*[@-~]/g
const SENSITIVE_ENV = [
  'DEEPSEEK_API_KEY', 'DEEPSEEK_BASE_URL', 'DEEPSEEK_SEARCH_BASE_URL',
  'OPENAI_API_KEY', 'ANTHROPIC_API_KEY', 'GOOGLE_API_KEY', 'GEMINI_API_KEY',
  'ARK_API_KEY', 'VOLCENGINE_API_KEY', 'OPENROUTER_API_KEY', 'XAI_API_KEY', 'MISTRAL_API_KEY',
]
const SNAPSHOT_ENV = ['DSH_SNAPSHOT', 'DSH_SNAPSHOT_FILE', 'DSH_SNAPSHOT_OVERRIDE', 'DSH_SNAPSHOT_CHILD_FILES']
const PREVIEW_TEMP_PREFIX = 'dsh-'
const RUNTIME_HASH_LENGTH = 12

function windowsDesktopCli(env) {
  const candidates = []
  for (const executable of [env.DSH_NODE_EXECUTABLE, env.DSH_DESKTOP_NODE_EXECUTABLE]) {
    if (typeof executable === 'string' && executable !== '') {
      candidates.push(join(dirname(executable), 'resources', 'runtime', 'cli', 'bin', 'dsh.cmd'))
    }
  }
  const roots = [
    env.LOCALAPPDATA ? join(env.LOCALAPPDATA, 'Programs', 'DeepSeek Harness') : undefined,
    env.ProgramFiles ? join(env.ProgramFiles, 'DeepSeek Harness') : undefined,
    env['ProgramFiles(x86)'] ? join(env['ProgramFiles(x86)'], 'DeepSeek Harness') : undefined,
  ]
  for (const root of roots) {
    if (root === undefined) continue
    candidates.push(join(root, 'resources', 'runtime', 'cli', 'bin', 'dsh.cmd'))
  }
  return candidates.find(candidate => existsSync(candidate))
}

export function resolveDshBin(env = process.env, platform = process.platform) {
  if (env.DSH_BIN) return env.DSH_BIN
  if (platform === 'darwin' && existsSync(MACOS_DESKTOP_CLI)) return MACOS_DESKTOP_CLI
  if (platform === 'win32') {
    const desktopCli = windowsDesktopCli(env)
    if (desktopCli !== undefined) return desktopCli
  }
  return 'dsh'
}

function readText(file) {
  try { return readFileSync(file, 'utf8') } catch { return '' }
}

function cleanLog(value) {
  return String(value ?? '').replace(ANSI, '')
}

function pluginBranch(root) {
  try {
    return execFileSync('git', ['-C', root, 'rev-parse', '--abbrev-ref', 'HEAD'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() || 'detached'
  } catch {
    return 'detached'
  }
}

function previewHash(value) {
  return createHash('sha256').update(value).digest('hex').slice(0, RUNTIME_HASH_LENGTH)
}

/**
 * The per-checkout preview root. It lives in the operating system temp
 * directory so deep worktree paths never lengthen DSH's session log paths.
 * The fixed-length hash keeps the directory stable for one checkout and
 * branch while keeping branch names and the worktree path off disk.
 */
export function previewRuntimeRoot(root, branch = pluginBranch(root)) {
  return join(tmpdir(), `${PREVIEW_TEMP_PREFIX}${previewHash(`checkout\0${resolve(root)}\0${branch}`)}`)
}

/**
 * The disposable run directory for one scenario. The hash includes both the
 * plugin and the scenario so equal ids in different plugins, different
 * scenarios, and different worktrees cannot share state.
 */
export function scenarioRuntimePath(root, scenarioId, {
  branch = pluginBranch(root), pluginDir = '', pluginDirs = [],
} = {}) {
  if (typeof scenarioId !== 'string' || scenarioId === '') {
    throw new TypeError('scenario id must be a non-empty string')
  }
  const plugin = pluginDir === '' ? '' : resolve(pluginDir)
  const pluginScope = pluginDirs.length > 0
    ? pluginDirs.map(dir => resolve(dir)).join('\0')
    : plugin
  return join(previewRuntimeRoot(root, branch), previewHash(`scenario\0${pluginScope}\0${scenarioId}`))
}

/**
 * Build the preview-only `--patch` overlay. The generated workspace-controller
 * row keeps the default workspace inside this run's isolated directory; the
 * scenario's own rows follow it, so DSH's ordered patch application still lets
 * a scenario explicitly override the baseline.
 */
export function previewPatch(runtimeDir, scenarioPatch) {
  if (scenarioPatch !== undefined && !Array.isArray(scenarioPatch)) {
    throw new TypeError('scenario patch must be an array')
  }
  return [
    { id: 'workspace-controller', config: { documentsDirectory: resolve(runtimeDir) } },
    ...(scenarioPatch ?? []),
  ]
}

function windowsLongPath(target) {
  if (process.platform !== 'win32') return target
  const absolute = resolve(target)
  if (absolute.startsWith('\\\\?\\')) return absolute
  return absolute.startsWith('\\\\') ? `\\\\?\\UNC\\${absolute.slice(2)}` : `\\\\?\\${absolute}`
}

/**
 * Validate that a cleanup target is strictly inside this checkout's preview
 * temp root. The root itself and sibling paths (including the rest of the OS
 * temp directory) are always refused.
 */
export function assertPreviewRuntimePath(root, target, { branch = pluginBranch(root) } = {}) {
  const base = resolve(previewRuntimeRoot(root, branch))
  const full = resolve(target)
  if (full === base || !full.startsWith(base + sep)) {
    throw new Error(`refusing to remove a path outside preview runtime root ${base}: ${full}`)
  }
  return full
}

/**
 * Remove one preview run with Node's long-path-capable filesystem API. Besides
 * strict containment, the target must be the exact path derived for this
 * checkout, branch, plugin, and scenario, so it cannot delete another preview
 * sharing the same checkout root. The now-empty per-checkout root is then
 * pruned when no other scenario is using it.
 */
export function cleanupPreviewRuntime(root, target, {
  branch = pluginBranch(root), pluginDir = '', pluginDirs = [], scenarioId,
} = {}) {
  if (typeof scenarioId !== 'string' || scenarioId === '') {
    throw new TypeError('scenario id must be a non-empty string')
  }
  const base = resolve(previewRuntimeRoot(root, branch))
  const full = assertPreviewRuntimePath(root, target, { branch })
  const expected = scenarioRuntimePath(root, scenarioId, { branch, pluginDir, pluginDirs })
  if (full !== expected) {
    throw new Error(`refusing to remove a different preview runtime (${full}); expected ${expected}`)
  }
  rmSync(windowsLongPath(full), { recursive: true, force: true, maxRetries: 8, retryDelay: 100 })
  try {
    rmdirSync(windowsLongPath(base))
  } catch {
    // Other scenarios may still be using this checkout's preview root.
  }
}

function needsWindowsCommandShell(command) {
  return process.platform === 'win32'
    && (!/\.[^\\/]+$/.test(command) || /\.(?:cmd|bat)$/i.test(command))
}

function quoteWindowsCommandArg(arg) {
  if (/[\r\n\0"]/.test(arg)) throw new Error(`unsupported character in Windows command argument: ${JSON.stringify(arg)}`)
  if (arg === '') return '""'
  return /[\s&|<>^()%!]/.test(arg) ? `"${arg.replace(/%/g, '%%')}"` : arg
}

function spawnChild(command, args, options) {
  if (!needsWindowsCommandShell(command)) return spawn(command, args, options)
  const comspec = process.env.ComSpec ?? 'cmd.exe'
  const commandLine = `"${[`"${command}"`, ...args.map(quoteWindowsCommandArg)].join(' ')}"`
  return spawn(comspec, ['/d', '/s', '/c', commandLine], {
    ...options,
    windowsVerbatimArguments: true,
  })
}

function killProcessTree(child, signal = 'SIGTERM') {
  if (process.platform !== 'win32' || typeof child.pid !== 'number') {
    try { child.kill(signal) } catch {}
    return Promise.resolve()
  }
  return new Promise((resolveKill) => {
    let settled = false
    const finish = () => {
      if (settled) return
      settled = true
      resolveKill()
    }
    try {
      const taskkill = spawn('taskkill.exe', ['/pid', String(child.pid), '/t', '/f'], {
        stdio: 'ignore',
        windowsHide: true,
      })
      taskkill.once('error', () => {
        try { child.kill(signal) } catch {}
        finish()
      })
      taskkill.once('exit', finish)
    } catch {
      try { child.kill(signal) } catch {}
      finish()
    }
  })
}

function runProcess(command, args, { cwd, env, timeoutMs = 120_000 } = {}) {
  return new Promise((resolveResult, reject) => {
    const child = spawnChild(command, args, {
      cwd,
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    })
    let stdout = ''
    let stderr = ''
    let settled = false
    const timer = setTimeout(() => {
      if (settled) return
      settled = true
      killProcessTree(child, 'SIGTERM')
      reject(new Error(`${command} ${args.join(' ')} timed out after ${timeoutMs}ms`))
    }, timeoutMs)
    child.stdout.on('data', chunk => { stdout += chunk })
    child.stderr.on('data', chunk => { stderr += chunk })
    child.on('error', (error) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      reject(error)
    })
    child.on('exit', (code, signal) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolveResult({ code, signal, stdout: cleanLog(stdout), stderr: cleanLog(stderr) })
    })
  })
}

function previewEnv(pluginDir, dshHome, runtimeDir, workspaceDir, scenarioDir) {
  const env = { ...process.env }
  for (const name of [...SENSITIVE_ENV, ...SNAPSHOT_ENV]) delete env[name]
  Object.assign(env, {
    DSH_HOME: dshHome,
    DSH_TELEMETRY_DISABLED: '1',
    NO_COLOR: '1',
    DSH_PREVIEW_PLUGIN_DIR: pluginDir,
    DSH_PREVIEW_WORKSPACE_DIR: workspaceDir,
    // Preview must not drain or register against the user's real Windows toast state.
    DSH_NOTIFY_LOCAL_STATE_DIR: join(dshHome, 'notify-local'),
  })
  if (scenarioDir) {
    Object.assign(env, {
      DSH_PREVIEW_SCENARIO: scenarioDir,
      DSH_PREVIEW_SCENARIO_ID: scenarioDir.split(sep).pop(),
      DSH_PREVIEW_STATUS: join(runtimeDir, 'status.json'),
    })
  }
  return env
}

/**
 * Import a scenario entry in the runner and run its optional prepare step.
 * The module is trusted repository code; the nonce prevents a switch within
 * one portal process from reusing a stale module instance.
 */
export async function prepareScenario(scenario, { pluginDir, runtimeDir, dshHome, workspaceDir }) {
  const url = `${pathToFileURL(scenario.entryPath).href}?preview=${Date.now()}`
  const module = await import(url)
  if (typeof module.prepare !== 'function') return
  const context = {
    pluginDir,
    scenarioDir: scenario.dir,
    runtimeDir,
    dshHome,
    workspaceDir,
    manifest: scenario.manifest,
    readFixture: name => readFileSync(join(scenario.dir, 'fixtures', name)),
    writeText: (relative, value) => {
      const file = join(runtimeDir, relative)
      mkdirSync(dirname(file), { recursive: true })
      writeFileSync(file, String(value))
      return file
    },
    writeJson: (relative, value) => {
      const file = join(runtimeDir, relative)
      mkdirSync(dirname(file), { recursive: true })
      writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`)
      return file
    },
    log: message => console.log(`[preview] ${message}`),
  }
  await module.prepare(context)
}

async function runBuild(pluginDir, pluginName) {
  const manifest = JSON.parse(readFileSync(join(pluginDir, 'package.json'), 'utf8'))
  if (typeof manifest.scripts?.build !== 'string') return
  console.log(`[preview] building ${pluginName}...`)
  const result = await runProcess(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['run', 'build'], {
    cwd: pluginDir,
    env: { ...process.env, NO_COLOR: '1' },
    timeoutMs: 300_000,
  })
  if (result.code !== 0) {
    throw new Error(`build failed for ${pluginName}:\n${result.stderr || result.stdout}`)
  }
}

async function installLinks({ dshBin, dshHome, pluginDirs, kitDir }) {
  const env = { ...process.env, DSH_HOME: dshHome, DSH_TELEMETRY_DISABLED: '1', NO_COLOR: '1' }
  const result = await runProcess(dshBin, [
    'plugin', '--profile', 'web', 'add', ...pluginDirs.map(dir => `link:${dir}`), `link:${kitDir}`, '--offline',
  ], { env, timeoutMs: 120_000 })
  if (result.code !== 0) {
    throw new Error(`could not install the preview plugin into the isolated DSH profile:\n${result.stderr || result.stdout}`)
  }
  return result.stdout
}

function waitForStatus(file, timeoutMs) {
  return new Promise((resolveStatus) => {
    const deadline = Date.now() + timeoutMs
    const timer = setInterval(() => {
      if (existsSync(file)) {
        try {
          const status = JSON.parse(readFileSync(file, 'utf8'))
          clearInterval(timer)
          resolveStatus(status)
          return
        } catch {
          // The kit may still be writing; retry until the deadline.
        }
      }
      if (Date.now() >= deadline) {
        clearInterval(timer)
        resolveStatus(undefined)
      }
    }, 100)
  })
}

/**
 * A disposable DSH process prepared for one scenario. The DSH home, profile,
 * workspace, logs, and status file live under the OS temp preview root and are
 * never shared with the user's DSH, another scenario, or another branch.
 */
export class DshPreviewRuntime {
  constructor({
    root, pluginDir, pluginName, kitDir, dshBin, scenario, branch, dshVersion, pluginVersion,
    build = true, companionPlugins = [],
  }) {
    this.root = root
    this.pluginDir = resolve(pluginDir)
    this.pluginName = pluginName
    this.companionPlugins = companionPlugins.map(plugin => ({
      ...plugin,
      dir: resolve(plugin.dir),
    }))
    this.pluginDirs = [this.pluginDir, ...this.companionPlugins.map(plugin => plugin.dir)]
    this.kitDir = kitDir
    this.dshBin = dshBin
    this.scenario = scenario
    this.branch = branch
    this.dshVersion = dshVersion
    this.pluginVersion = pluginVersion
    this.build = build
    this.child = undefined
    this.runtimeDir = scenarioRuntimePath(root, scenario.id, {
      branch, pluginDir, pluginDirs: this.pluginDirs,
    })
    this.dshHome = join(this.runtimeDir, 'dsh-home')
    this.workspaceDir = join(this.runtimeDir, 'deepseek-harness', 'default-workspace')
    this.statusFile = join(this.runtimeDir, 'status.json')
    this.warning = ''
  }

  removeRuntimeDirectory() {
    cleanupPreviewRuntime(this.root, this.runtimeDir, {
      branch: this.branch,
      pluginDir: this.pluginDir,
      pluginDirs: this.pluginDirs,
      scenarioId: this.scenario.id,
    })
  }

  async start() {
    this.removeRuntimeDirectory()
    mkdirSync(this.dshHome, { recursive: true })
    mkdirSync(this.workspaceDir, { recursive: true })
    if (this.build) {
      await runBuild(this.pluginDir, this.pluginName)
      for (const plugin of this.companionPlugins) await runBuild(plugin.dir, plugin.name)
    }
    await installLinks({
      dshBin: this.dshBin,
      dshHome: this.dshHome,
      pluginDirs: this.pluginDirs,
      kitDir: this.kitDir,
    })
    await prepareScenario(this.scenario, {
      pluginDir: this.pluginDir,
      runtimeDir: this.runtimeDir,
      dshHome: this.dshHome,
      workspaceDir: this.workspaceDir,
    })

    const args = ['--profile', 'web']
    const patchFile = join(this.runtimeDir, 'patch.json')
    writeFileSync(patchFile, `${JSON.stringify(previewPatch(this.runtimeDir, this.scenario.patch), null, 2)}\n`)
    args.push('--patch', patchFile)
    args.push('--host', '127.0.0.1', '--port', '0', '--no-open')

    const env = previewEnv(this.pluginDir, this.dshHome, this.runtimeDir, this.workspaceDir, this.scenario.dir)
    const logFile = join(this.runtimeDir, 'dsh.log')
    let output = ''
    const append = (stream) => {
      output += cleanLog(stream)
      writeFileSync(logFile, output)
    }

    let dshUrl
    const urlReady = new Promise((resolveUrl, rejectUrl) => {
      let settled = false
      const timer = setTimeout(() => {
        if (settled) return
        settled = true
        rejectUrl(new Error(`DSH did not print a Web URL within 90s.\n${output.slice(-4000)}`))
      }, 90_000)
      const child = spawnChild(this.dshBin, args, {
        cwd: this.workspaceDir,
        env,
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
      })
      this.child = child
      const inspect = (chunk) => {
        append(chunk)
        const match = cleanLog(output).match(/dsh web:\s*(https?:\/\/\S+)/)
        if (match && !settled) {
          settled = true
          clearTimeout(timer)
          dshUrl = match[1]
          resolveUrl(dshUrl)
        }
      }
      child.stdout.on('data', inspect)
      child.stderr.on('data', inspect)
      child.on('error', (error) => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        rejectUrl(error)
      })
      child.on('exit', (code, signal) => {
        if (!settled) {
          settled = true
          clearTimeout(timer)
          rejectUrl(new Error(`DSH exited before becoming ready (${signal ?? code}).\n${output.slice(-4000)}`))
        }
      })
    })

    await urlReady
    const status = await waitForStatus(this.statusFile, 20_000)
    if (!status) this.warning = 'preview kit did not report a status within 20s; inspect the DSH log'
    return {
      dshUrl,
      runtimeDir: this.runtimeDir,
      status,
      warning: this.warning,
      logFile,
    }
  }

  async stop() {
    const child = this.child
    this.child = undefined
    try {
      if (child && child.exitCode === null && child.signalCode === null) {
        await new Promise((resolveStop) => {
          let settled = false
          const finish = () => {
            if (settled) return
            settled = true
            clearTimeout(timer)
            resolveStop()
          }
          const timer = setTimeout(() => {
            void killProcessTree(child, 'SIGKILL').finally(finish)
          }, 3000)
          child.once('exit', finish)
          void killProcessTree(child, 'SIGTERM').finally(() => {
            if (child.exitCode !== null || child.signalCode !== null) finish()
          })
        })
      }
    } finally {
      this.removeRuntimeDirectory()
    }
  }
}

export async function dshVersion(dshBin) {
  const result = await runProcess(dshBin, ['--version'], {
    env: { ...process.env, NO_COLOR: '1' },
    timeoutMs: 15_000,
  })
  return result.code === 0 ? (result.stdout || result.stderr).trim() : 'unknown'
}

export function pluginVersion(pluginDir) {
  try { return JSON.parse(readFileSync(join(pluginDir, 'package.json'), 'utf8')).version ?? 'unknown' } catch { return 'unknown' }
}

export function branchName(root) {
  return pluginBranch(root)
}
