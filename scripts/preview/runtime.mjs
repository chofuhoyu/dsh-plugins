import { spawn, execFileSync } from 'node:child_process'
import {
  existsSync, mkdirSync, readFileSync, rmSync, writeFileSync,
} from 'node:fs'
import { createHash } from 'node:crypto'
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

function runtimeKey(root) {
  const branch = pluginBranch(root).replace(/[^a-zA-Z0-9._-]+/g, '-').slice(0, 48) || 'detached'
  const hash = createHash('sha1').update(resolve(root)).digest('hex').slice(0, 8)
  return `${branch}-${hash}`
}

export function previewRuntimeRoot(root) {
  return join(root, '.preview')
}

function assertLocalPath(root, target) {
  const base = resolve(previewRuntimeRoot(root))
  const full = resolve(target)
  if (full !== base && !full.startsWith(base + sep)) {
    throw new Error(`refusing to touch a path outside ${base}: ${full}`)
  }
  return full
}

export function scenarioRuntimePath(root, scenarioId) {
  return join(previewRuntimeRoot(root), runtimeKey(root), scenarioId)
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
    return
  }
  try {
    const taskkill = spawn('taskkill.exe', ['/pid', String(child.pid), '/t', '/f'], {
      stdio: 'ignore',
      windowsHide: true,
    })
    taskkill.on('error', () => {
      try { child.kill(signal) } catch {}
    })
  } catch {
    try { child.kill(signal) } catch {}
  }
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

function previewEnv(pluginDir, dshHome, runtimeDir, scenarioDir) {
  const env = { ...process.env }
  for (const name of [...SENSITIVE_ENV, ...SNAPSHOT_ENV]) delete env[name]
  Object.assign(env, {
    DSH_HOME: dshHome,
    DSH_TELEMETRY_DISABLED: '1',
    NO_COLOR: '1',
    DSH_PREVIEW_PLUGIN_DIR: pluginDir,
    DSH_PREVIEW_WORKSPACE_DIR: join(runtimeDir, 'workspace'),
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

async function installLinks({ dshBin, dshHome, pluginDir, kitDir }) {
  const env = { ...process.env, DSH_HOME: dshHome, DSH_TELEMETRY_DISABLED: '1', NO_COLOR: '1' }
  const result = await runProcess(dshBin, [
    'plugin', '--profile', 'web', 'add', `link:${pluginDir}`, `link:${kitDir}`, '--offline',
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
 * workspace and status file live under .preview and are never shared with the
 * user's DSH or another branch.
 */
export class DshPreviewRuntime {
  constructor({ root, pluginDir, pluginName, kitDir, dshBin, scenario, branch, dshVersion, pluginVersion, build = true }) {
    this.root = root
    this.pluginDir = pluginDir
    this.pluginName = pluginName
    this.kitDir = kitDir
    this.dshBin = dshBin
    this.scenario = scenario
    this.branch = branch
    this.dshVersion = dshVersion
    this.pluginVersion = pluginVersion
    this.build = build
    this.child = undefined
    this.runtimeDir = scenarioRuntimePath(root, scenario.id)
    this.dshHome = join(this.runtimeDir, 'dsh-home')
    this.workspaceDir = join(this.runtimeDir, 'workspace')
    this.statusFile = join(this.runtimeDir, 'status.json')
    this.warning = ''
  }

  async start() {
    assertLocalPath(this.root, this.runtimeDir)
    rmSync(this.runtimeDir, { recursive: true, force: true })
    mkdirSync(this.dshHome, { recursive: true })
    mkdirSync(this.workspaceDir, { recursive: true })
    if (this.build) await runBuild(this.pluginDir, this.pluginName)
    await installLinks({
      dshBin: this.dshBin,
      dshHome: this.dshHome,
      pluginDir: this.pluginDir,
      kitDir: this.kitDir,
    })
    await prepareScenario(this.scenario, {
      pluginDir: this.pluginDir,
      runtimeDir: this.runtimeDir,
      dshHome: this.dshHome,
      workspaceDir: this.workspaceDir,
    })

    const args = ['--profile', 'web']
    if (this.scenario.patch !== undefined) {
      const patchFile = join(this.runtimeDir, 'patch.json')
      writeFileSync(patchFile, `${JSON.stringify(this.scenario.patch, null, 2)}\n`)
      args.push('--patch', patchFile)
    }
    args.push('--host', '127.0.0.1', '--port', '0', '--no-open')

    const env = previewEnv(this.pluginDir, this.dshHome, this.runtimeDir, this.scenario.dir)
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
    if (!child || child.exitCode !== null) return
    await new Promise((resolveStop) => {
      const timer = setTimeout(() => {
        killProcessTree(child, 'SIGKILL')
        resolveStop()
      }, 3000)
      child.once('exit', () => {
        clearTimeout(timer)
        resolveStop()
      })
      try {
        killProcessTree(child, 'SIGTERM')
      } catch {
        clearTimeout(timer)
        resolveStop()
      }
    })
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
