import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const PLUGIN_ROOT = fileURLToPath(new URL('..', import.meta.url))
const MACOS_DESKTOP_CLI = '/Applications/DeepSeek Harness.app/Contents/Resources/runtime/cli/bin/dsh'
const TARGET_MODEL = 'volcengine/deepseek-v4.1-flash'

function resolveDshBin(env = process.env, platform = process.platform) {
  if (env.DSH_BIN) return env.DSH_BIN
  if (platform === 'darwin' && fs.existsSync(MACOS_DESKTOP_CLI)) return MACOS_DESKTOP_CLI
  if (platform === 'win32') {
    const candidates = []
    for (const executable of [env.DSH_NODE_EXECUTABLE, env.DSH_DESKTOP_NODE_EXECUTABLE]) {
      if (typeof executable === 'string' && executable !== '') {
        candidates.push(path.join(path.dirname(executable), 'resources', 'runtime', 'cli', 'bin', 'dsh.cmd'))
      }
    }
    const roots = [
      env.LOCALAPPDATA ? path.join(env.LOCALAPPDATA, 'Programs', 'DeepSeek Harness') : undefined,
      env.ProgramFiles ? path.join(env.ProgramFiles, 'DeepSeek Harness') : undefined,
      env['ProgramFiles(x86)'] ? path.join(env['ProgramFiles(x86)'], 'DeepSeek Harness') : undefined,
    ]
    for (const root of roots) {
      if (root !== undefined) candidates.push(path.join(root, 'resources', 'runtime', 'cli', 'bin', 'dsh.cmd'))
    }
    const found = candidates.find(candidate => fs.existsSync(candidate))
    if (found !== undefined) return found
  }
  return 'dsh'
}

function windowsLongPath(target) {
  if (process.platform !== 'win32') return target
  const absolute = path.resolve(target)
  if (absolute.startsWith('\\\\?\\')) return absolute
  return absolute.startsWith('\\\\') ? `\\\\?\\UNC\\${absolute.slice(2)}` : `\\\\?\\${absolute}`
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
    try { child.kill(signal) } catch { /* already gone */ }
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
        try { child.kill(signal) } catch { /* already gone */ }
        finish()
      })
      taskkill.once('exit', finish)
    } catch {
      try { child.kill(signal) } catch { /* already gone */ }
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
      void killProcessTree(child, 'SIGKILL')
      reject(new Error(`${command} ${args.join(' ')} timed out after ${timeoutMs}ms\n${stdout.slice(-4000)}\n${stderr.slice(-4000)}`))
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
      resolveResult({
        code,
        signal,
        stdout: stdout.replace(/\u001b\[[0-?]*[ -/]*[@-~]/g, ''),
        stderr: stderr.replace(/\u001b\[[0-?]*[ -/]*[@-~]/g, ''),
      })
    })
  })
}

function cleanEnvironment(root, dshHome) {
  const env = {}
  for (const [name, value] of Object.entries(process.env)) {
    if (typeof value !== 'string') continue
    if (/(?:API_KEY|ACCESS_KEY|SECRET|TOKEN|PASSWORD|CREDENTIAL)/i.test(name)) continue
    if (/^DSH_/i.test(name)) continue
    if (/^(?:DEEPSEEK|OPENAI|ANTHROPIC|GOOGLE|GEMINI|VOLCENGINE|ARK|OPENROUTER|XAI|MISTRAL|GROQ|TOGETHER)_/i.test(name)) continue
    if (name === 'ELECTRON_RUN_AS_NODE') continue
    env[name] = value
  }
  return {
    ...env,
    DSH_HOME: dshHome,
    DSH_AGENTS_HOME: path.join(root, 'agents-home'),
    DSH_TELEMETRY_DISABLED: '1',
    NO_COLOR: '1',
  }
}

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, 'utf8')
}

function formatRun(run, result) {
  return [
    '--- stdout ---',
    run.stdout.slice(-6000),
    '--- stderr ---',
    run.stderr.slice(-6000),
    '--- probe result ---',
    JSON.stringify(result, null, 2),
  ].join('\n')
}

test('real DSH 0.4 loads the plugin, runs model_shift_status, and switches models on create and resume', { timeout: 300_000 }, async (t) => {
  const dshBin = resolveDshBin()
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ms-it-'))
  try {
    const dshHome = path.join(root, 'dsh-home')
    const workspace = path.join(root, 'workspace')
    fs.mkdirSync(workspace, { recursive: true })
    const env = cleanEnvironment(root, dshHome)

    let versionRun
    try {
      versionRun = await runProcess(dshBin, ['--version'], { cwd: workspace, env, timeoutMs: 30_000 })
    } catch (error) {
      t.skip(`DSH CLI not available at ${dshBin}: ${error instanceof Error ? error.message : String(error)}`)
      return
    }
    if (versionRun.code !== 0) {
      t.skip(`DSH CLI is not runnable at ${dshBin}: ${(versionRun.stderr || versionRun.stdout).trim()}`)
      return
    }
    const cliVersion = (versionRun.stdout || versionRun.stderr).trim()
    if (!/^0\.4\./.test(cliVersion)) {
      t.skip(`this integration test requires DSH 0.4.x; found ${cliVersion || 'unknown'}`)
      return
    }

    const pluginCopy = path.join(root, 'plugin')
    fs.mkdirSync(pluginCopy, { recursive: true })
    for (const entry of ['package.json', 'cordis.patch.yml', 'lib', 'locale', 'docs', 'CHANGELOG.md', 'icon.svg', 'LICENSE']) {
      const source = path.join(PLUGIN_ROOT, entry)
      if (fs.existsSync(source)) fs.cpSync(source, path.join(pluginCopy, entry), { recursive: true })
    }

    const installed = await runProcess(
      dshBin,
      ['plugin', '--profile', 'web', 'add', `link:${pluginCopy}`, '--offline'],
      { cwd: root, env, timeoutMs: 180_000 },
    )
    assert.equal(installed.code, 0, `plugin installation failed\n${formatRun(installed)}`)
    const profileDir = path.join(dshHome, 'profiles', 'web')
    const manifest = JSON.parse(fs.readFileSync(path.join(profileDir, 'package.json'), 'utf8'))
    assert.ok(manifest.dsh.profile.bundles.includes('dsh-model-shift'), 'the plugin bundle must be enabled in the isolated web profile')
    assert.equal(fs.existsSync(path.join(profileDir, 'compatibility.json')), false,
      'the plugin must load without a version-compatibility exemption')

    const overlayDir = path.join(root, 'overlay')
    fs.mkdirSync(overlayDir, { recursive: true })
    fs.copyFileSync(
      path.join(PLUGIN_ROOT, 'test', 'fixtures', 'real-dsh-probe.mjs'),
      path.join(overlayDir, 'probe.mjs'),
    )
    const patchFile = path.join(overlayDir, 'patch.json')
    writeJson(patchFile, [
      { id: 'agent-default-model', config: { provider: 'deepseek-account', model: 'deepseek-flash' } },
      {
        id: 'llm-pi-ai',
        config: {
          providers: {
            volcengine: {
              displayName: 'Volcengine Ark',
              api: 'openai-completions',
              baseURL: 'http://127.0.0.1:9/v1',
              models: [{ id: 'deepseek-v4.1-flash', name: 'DeepSeek V4.1 Flash', contextWindow: 1_000_000 }],
            },
          },
        },
      },
      { insert: [{ id: 'model-shift-integration-probe', name: './probe.mjs' }] },
    ])

    async function boot(phase, resultFile) {
      const result = await runProcess(
        dshBin,
        ['--profile', 'web', '--patch', patchFile, '--host', '127.0.0.1', '--port', '0', '--no-open'],
        {
          cwd: workspace,
          env: {
            ...env,
            DSH_MODEL_SHIFT_PROBE_FILE: resultFile,
            DSH_MODEL_SHIFT_PROBE_PHASE: phase,
            DSH_MODEL_SHIFT_CLI_VERSION: cliVersion,
          },
          timeoutMs: 120_000,
        },
      )
      let probe
      try {
        probe = JSON.parse(fs.readFileSync(resultFile, 'utf8'))
      } catch {
        probe = undefined
      }
      return { run: result, probe }
    }

    const seedFile = path.join(root, 'probe-seed.json')
    const seed = await boot('seed-resume', seedFile)
    assert.ok(seed.probe, `seed probe did not write a result\n${formatRun(seed.run, seed.probe)}`)
    assert.equal(seed.run.code, 0, `seed boot failed\n${formatRun(seed.run, seed.probe)}`)
    assert.equal(seed.probe.ok, true, `seed probe failed\n${formatRun(seed.run, seed.probe)}`)
    assert.deepEqual(seed.probe.seed.recorded, { provider: 'deepseek-official', model: 'deepseek-flash' })
    assert.deepEqual(seed.probe.seed.selections, [{ provider: 'deepseek-official', model: 'deepseek-flash' }])

    writeJson(path.join(dshHome, 'plugins', 'model-shift', 'schedule.json'), {
      schedule: {
        version: 2,
        enabled: true,
        paused: false,
        timeZone: 'UTC',
        tickSeconds: 3600,
        probeOnSwitch: true,
        guardContextWindow: true,
        chainWindows: true,
        officialFallback: false,
        rules: [{
          id: 'integration-always',
          label: 'Integration always',
          enabled: true,
          timeMode: 'custom',
          days: [0, 1, 2, 3, 4, 5, 6],
          windows: [{ start: '00:00', end: '23:59' }],
          provider: 'volcengine',
          model: 'deepseek-v4.1-flash',
          fallbacks: [],
        }],
      },
      issues: [],
    })

    const verifyFile = path.join(root, 'probe-verify.json')
    const verified = await boot('verify', verifyFile)
    const { run, probe } = verified
    const detail = formatRun(run, probe)
    assert.ok(probe, `verify probe did not write a result\n${detail}`)
    assert.equal(run.code, 0, `verify boot failed\n${detail}`)
    assert.equal(probe.ok, true, `verify probe failed\n${detail}`)
    assert.equal(probe.tools.status, true, detail)
    assert.equal(probe.tools.apply, true, detail)

    assert.ok(run.stdout.includes('[model-shift] 已挂载'), `plugin HTTP route did not mount\n${detail}`)
    assert.ok(!/incompatible-version|skipping profile bundle/i.test(`${run.stdout}\n${run.stderr}`),
      `the plugin must load without a compatibility skip\n${detail}`)

    assert.ok(probe.llm.providers.includes('deepseek-account'), detail)
    assert.ok(probe.llm.providers.includes('deepseek-official'), detail)
    assert.ok(probe.llm.providers.includes('volcengine'), detail)
    assert.deepEqual(probe.llm.listModels['deepseek-account'], { ok: true, models: [] }, detail)
    assert.deepEqual(probe.llm.listModels['deepseek-official'], { ok: true, models: [] }, detail)
    assert.deepEqual(probe.llm.listModels.volcengine, { ok: true, models: ['deepseek-v4.1-flash'] }, detail)
    assert.equal(probe.llm.resolve['deepseek-official/deepseek-flash'].ok, true, detail)
    assert.equal(probe.llm.resolve['deepseek-official/deepseek-flash'].name, 'DeepSeek-V4.1-Flash', detail)
    assert.equal(probe.llm.resolve['deepseek-official/deepseek-flash'].contextWindow, 1_048_576, detail)
    assert.equal(probe.llm.resolve['deepseek-account/deepseek-flash'].ok, true, detail)
    assert.equal(probe.llm.resolve['deepseek-account/deepseek-flash'].name, 'DeepSeek-V4.1-Flash', detail)
    assert.equal(probe.llm.resolve['deepseek-account/deepseek-flash'].contextWindow, 1_048_576, detail)
    assert.equal(probe.llm.resolve['volcengine/deepseek-v4.1-flash'].ok, true, detail)
    assert.equal(probe.llm.resolve['volcengine/deepseek-v4.1-flash'].name, 'DeepSeek V4.1 Flash', detail)
    assert.equal(probe.llm.resolve['volcengine/deepseek-v4.1-flash'].contextWindow, 1_000_000, detail)

    assert.equal(probe.statusTool.isError, false, detail)
    assert.equal(probe.statusTool.value.ok, true, detail)
    assert.equal(probe.statusTool.value.enabled, true, detail)
    assert.equal(probe.statusTool.value.current.provider, 'volcengine', detail)
    assert.equal(probe.statusTool.value.current.model, 'deepseek-v4.1-flash', detail)
    assert.equal(probe.statusTool.value.applied.key, TARGET_MODEL, detail)
    assert.equal(probe.statusTool.value.health.ok, true, detail)
    assert.equal(probe.statusTool.value.health.verified, true, detail)
    assert.equal(probe.statusTool.value.planFallback.enabled, false, detail)
    assert.equal(probe.statusTool.value.planFallback.available, false, detail)

    assert.deepEqual(probe.resume.current, { provider: 'volcengine', model: 'deepseek-v4.1-flash' }, detail)
    assert.deepEqual(probe.resume.selections, [
      { provider: 'deepseek-official', model: 'deepseek-flash' },
      { provider: 'volcengine', model: 'deepseek-v4.1-flash' },
    ], detail)
    assert.deepEqual(probe.create.current, { provider: 'volcengine', model: 'deepseek-v4.1-flash' }, detail)
    assert.deepEqual(probe.create.selections, [{ provider: 'volcengine', model: 'deepseek-v4.1-flash' }], detail)
    assert.ok(probe.agentCreatedSources.some(row => row.source === 'resume'
      && row.id === 'model-shift-integration-resume'), detail)
    assert.ok(probe.agentCreatedSources.some(row => row.source === 'startup'
      && row.id === 'model-shift-integration-fresh'), detail)
    assert.equal(probe.statusAfterAgents.isError, false, detail)
    assert.equal(probe.statusAfterAgents.value.lastApply.target.provider, 'volcengine', detail)
    assert.equal(probe.statusAfterAgents.value.lastApply.target.model, 'deepseek-v4.1-flash', detail)
  } finally {
    try {
      fs.rmSync(windowsLongPath(root), { recursive: true, force: true, maxRetries: 8, retryDelay: 100 })
    } catch {
      /* best-effort temp cleanup; never touch a path outside the mkdtemp root */
    }
  }
})
