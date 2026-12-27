import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, readdirSync } from 'node:fs'
import { chmod, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import {
  KeepAwakeController,
  buildAdminAppleScript,
  buildHelperScript,
  buildLaunchScript,
  buildSudoCommand,
  biometricsUsable,
  helperProcessRunning,
  pamUsesTouchId,
  parseSleepDisabled,
} from '../host/power.js'

async function waitFor(check, message, timeoutMs = 5_000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (await check()) return
    await new Promise(resolve => setTimeout(resolve, 25))
  }
  throw new Error(message)
}

function hasStopMarker(runRoot) {
  for (const entry of readdirSync(runRoot, { withFileTypes: true })) {
    if (entry.isDirectory() && existsSync(join(runRoot, entry.name, 'stop'))) return true
  }
  return false
}

async function fakePmset(directory) {
  const state = join(directory, 'sleep-state')
  const path = join(directory, 'pmset')
  await writeFile(path, `#!/bin/sh
if [ "$1" = "-a" ] && [ "$2" = "disablesleep" ]; then
  printf '%s' "$3" > ${JSON.stringify(state)}
  exit 0
fi
if [ "$1" = "-g" ]; then
  value=0
  [ -f ${JSON.stringify(state)} ] && value=$(cat ${JSON.stringify(state)})
  printf 'SleepDisabled %s\\n' "$value"
  exit 0
fi
exit 1
`)
  await chmod(path, 0o755)
  return { path, state }
}

async function startHelper(t, { staleSeconds = 30, hostPid = process.pid } = {}) {
  const directory = await mkdtemp(join(tmpdir(), 'dsh-keep-awake-helper-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const { path: pmset, state } = await fakePmset(directory)
  const stopFile = join(directory, 'stop')
  const leaseFile = join(directory, 'lease')
  const helperPath = join(directory, 'helper.sh')
  await writeFile(leaseFile, 'test\n')
  await writeFile(helperPath, buildHelperScript({
    pmsetPath: pmset,
    stopFile,
    leaseFile,
    hostPid,
    staleSeconds,
  }))
  const child = spawn('/bin/sh', [helperPath], { stdio: 'ignore' })
  t.after(() => {
    if (child.exitCode === null) child.kill('SIGTERM')
  })
  const exited = new Promise(resolve => child.once('exit', resolve))
  await waitFor(async () => existsSync(state) && (await readFile(state, 'utf8')) === '1', 'helper did not disable sleep')
  return { directory, state, stopFile, leaseFile, helperPath, child, exited }
}

test('parseSleepDisabled reads the macOS 27 line', () => {
  assert.equal(parseSleepDisabled('System-wide power settings:\n SleepDisabled\t\t0\n'), false)
  assert.equal(parseSleepDisabled('SleepDisabled 1\n'), true)
  assert.throws(() => parseSleepDisabled('sleep 1\n'), { code: 'state-read-failed' })
})

test('pamUsesTouchId counts only active pam_tid lines', () => {
  assert.equal(pamUsesTouchId('auth sufficient pam_tid.so\n'), true)
  assert.equal(pamUsesTouchId('# auth sufficient pam_tid.so\n'), false)
  assert.equal(pamUsesTouchId('auth include sudo_local\nauth required pam_opendirectory.so\n'), false)
})

test('biometricsUsable reads usable unlock biometrics', () => {
  assert.equal(biometricsUsable('User Touch ID configuration:\n\tEffective biometrics for unlock: 1\n'), true)
  assert.equal(biometricsUsable('Effective biometrics for unlock: 0\n'), false)
  assert.equal(biometricsUsable('Biometrics for unlock: 1\n'), true)
  assert.equal(biometricsUsable('Operation performed successfully.\n'), false)
})

test('the sudo command carries the script as base64', () => {
  const script = '#!/bin/sh\necho "it\'s safe; $(not run)"\n'
  const command = buildSudoCommand(script)
  const encoded = /printf %s ([A-Za-z0-9+/=]+)/.exec(command)?.[1]
  assert.ok(encoded, 'sudo command contains the encoded script')
  assert.equal(Buffer.from(encoded, 'base64').toString('utf8'), script)
  assert.match(command, /\/bin\/sh -s/)
})

test('the sudo command runs the encoded script', { skip: process.platform !== 'darwin' }, () => {
  const result = spawnSync('/bin/sh', ['-c', buildSudoCommand('printf ok')], { encoding: 'utf8' })
  assert.equal(result.status, 0, result.stderr)
  assert.equal(result.stdout, 'ok')
})

test('helper restores sleep when the stop file appears', { skip: process.platform !== 'darwin' }, async (t) => {
  const helper = await startHelper(t)
  await writeFile(helper.stopFile, 'stop\n')
  await waitFor(async () => (await readFile(helper.state, 'utf8')) === '0', 'helper did not restore sleep')
  await helper.exited
  assert.equal(existsSync(helper.helperPath), false, 'helper removes its root-owned script')
})

test('helper restores sleep when its DSH process exits', { skip: process.platform !== 'darwin' }, async (t) => {
  const host = spawn('/bin/sh', ['-c', 'exec sleep 30'], { stdio: 'ignore' })
  t.after(() => {
    if (host.exitCode === null) host.kill('SIGTERM')
  })
  const helper = await startHelper(t, { hostPid: host.pid })
  host.kill('SIGTERM')
  await new Promise(resolve => host.once('exit', resolve))
  await waitFor(async () => (await readFile(helper.state, 'utf8')) === '0', 'helper did not restore sleep after its DSH process exited')
  await helper.exited
})

test('helper restores sleep when its lease goes stale', { skip: process.platform !== 'darwin' }, async (t) => {
  const helper = await startHelper(t, { staleSeconds: 1 })
  await waitFor(async () => (await readFile(helper.state, 'utf8')) === '0', 'helper did not restore sleep after the lease expired', 6_000)
  await helper.exited
})

test('the privileged wrapper base64-encodes arbitrary shell text', () => {
  const script = '#!/bin/sh\necho "it\'s safe; $(not run)"\n'
  const apple = buildAdminAppleScript(script)
  const encoded = /printf %s ([A-Za-z0-9+/=]+)/.exec(apple)?.[1]
  assert.ok(encoded, 'AppleScript contains the encoded command')
  assert.equal(Buffer.from(encoded, 'base64').toString('utf8'), script)
  assert.match(apple, /with administrator privileges/)
})

test('the launch script writes a detached root helper', { skip: process.platform !== 'darwin' }, async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'dsh-keep-awake-launch-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const helperScript = '#!/bin/sh\necho ok\n'
  const launch = buildLaunchScript({
    helperPath: join(directory, "helper's script.sh"),
    helperScript,
  })
  const checked = spawnSync('/bin/sh', ['-n'], { input: launch, encoding: 'utf8' })
  assert.equal(checked.status, 0, checked.stderr)
  assert.match(launch, /POSIX::setsid/)
  assert.match(launch, /chmod 700/)
})

test('the launch script starts its helper outside the authorization session', { skip: process.platform !== 'darwin' }, async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'dsh-keep-awake-launch-run-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const helperPath = join(directory, 'helper.sh')
  const marker = join(directory, 'started')
  const helperScript = `#!/bin/sh
/bin/sleep 0.1
printf 'started' > ${JSON.stringify(marker)}
`
  const launchPath = join(directory, 'launch.sh')
  await writeFile(launchPath, buildLaunchScript({ helperPath, helperScript }))
  const result = spawnSync('/bin/sh', [launchPath], { encoding: 'utf8' })
  assert.equal(result.status, 0, result.stderr)
  await waitFor(async () => existsSync(marker), 'launch script did not start the helper')
})

test('the administrator AppleScript compiles for osascript', { skip: process.platform !== 'darwin' }, async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'dsh-keep-awake-applescript-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const source = join(directory, 'request.applescript')
  const compiled = join(directory, 'request.scpt')
  await writeFile(source, buildAdminAppleScript('#!/bin/sh\necho ok\n'))
  const result = spawnSync('/usr/bin/osacompile', ['-o', compiled, source], { encoding: 'utf8' })
  assert.equal(result.status, 0, result.stderr)
  assert.equal(existsSync(compiled), true)
})

test('preview mode toggles a simulated state without touching macOS', async () => {
  const controller = new KeepAwakeController({
    platform: 'win32',
    preview: true,
    env: {},
    previewDelayMs: 5,
    previewRestoreDelayMs: 5,
  })
  let status = await controller.status()
  assert.equal(status.supported, true)
  assert.equal(status.simulated, true)
  assert.equal(status.enabled, false)
  const enabling = controller.enable()
  assert.equal(controller.pending, 'enabling')
  await enabling
  status = await controller.status()
  assert.equal(status.enabled, true)
  assert.equal(status.managed, true)
  await controller.disable()
  status = await controller.status()
  assert.equal(status.enabled, false)
  await controller.dispose()
})

test('preview leftover starts unmanaged and can be reset', async () => {
  const controller = new KeepAwakeController({
    platform: 'win32',
    env: { DSH_PREVIEW_SCENARIO_ID: 'keep-awake-leftover' },
    previewDelayMs: 5,
    previewRestoreDelayMs: 5,
  })
  let status = await controller.status()
  assert.equal(status.simulated, true)
  assert.equal(status.enabled, true)
  assert.equal(status.managed, false)
  await controller.disable()
  status = await controller.status()
  assert.equal(status.enabled, false)
  assert.equal(status.managed, false)
  await controller.enable()
  status = await controller.status()
  assert.equal(status.enabled, true)
  assert.equal(status.managed, true)
  await controller.dispose()
})

test('non-macOS platforms are reported without starting a helper', async () => {
  const controller = new KeepAwakeController({ platform: 'win32', preview: false, env: {} })
  const status = await controller.status()
  assert.equal(status.supported, false)
  await controller.enable()
  assert.equal((await controller.status()).errorCode, 'unsupported')
  await controller.disable()
  await controller.dispose()
})

test('a canceled administrator prompt leaves the switch off and reports it', async (t) => {
  const runRoot = await mkdtemp(join(tmpdir(), 'dsh-keep-awake-runs-'))
  t.after(() => rm(runRoot, { recursive: true, force: true }))
  const controller = new KeepAwakeController({
    platform: 'darwin',
    preview: false,
    env: {},
    runRoot,
    readSleepDisabled: async () => false,
    runPrivileged: async () => {
      const error = new Error('execution error: User canceled. (-128)')
      error.stderr = 'execution error: User canceled. (-128)'
      throw error
    },
    enableTimeoutMs: 50,
  })
  await controller.enable()
  const status = await controller.status()
  assert.equal(status.errorCode, 'authorization-cancelled')
  assert.equal(status.enabled, false)
  assert.equal(status.managed, false)
  assert.equal(status.pending, null)
  await controller.dispose()
})

test('a managed helper disables sleep and restores it on disable', async (t) => {
  const runRoot = await mkdtemp(join(tmpdir(), 'dsh-keep-awake-runs-'))
  t.after(() => rm(runRoot, { recursive: true, force: true }))
  let sleepDisabled = false
  const controller = new KeepAwakeController({
    platform: 'darwin',
    preview: false,
    env: {},
    runRoot,
    readSleepDisabled: async () => sleepDisabled,
    runPrivileged: async () => { sleepDisabled = true },
    helperAlive: async () => true,
    enableTimeoutMs: 500,
    disableTimeoutMs: 500,
  })
  await controller.enable()
  let status = await controller.status()
  assert.equal(status.enabled, true)
  assert.equal(status.managed, true)
  assert.equal(status.pending, null)

  let stopped = false
  const watcher = setInterval(() => {
    if (stopped) return
    for (const entry of readdirSync(runRoot, { withFileTypes: true })) {
      if (entry.isDirectory() && existsSync(join(runRoot, entry.name, 'stop'))) {
        sleepDisabled = false
        stopped = true
      }
    }
  }, 10)
  t.after(() => clearInterval(watcher))
  await controller.disable()
  clearInterval(watcher)
  assert.equal(stopped, true, 'disable wrote the helper stop marker')
  status = await controller.status()
  assert.equal(status.enabled, false)
  assert.equal(status.managed, false)
  await controller.dispose()
})

test('turning off an externally enabled setting requests a direct restore', async (t) => {
  const runRoot = await mkdtemp(join(tmpdir(), 'dsh-keep-awake-runs-'))
  t.after(() => rm(runRoot, { recursive: true, force: true }))
  let sleepDisabled = true
  const scripts = []
  const controller = new KeepAwakeController({
    platform: 'darwin',
    preview: false,
    env: {},
    runRoot,
    readSleepDisabled: async () => sleepDisabled,
    runPrivileged: async (script) => {
      scripts.push(script)
      sleepDisabled = false
    },
    disableTimeoutMs: 500,
  })
  const before = await controller.status()
  assert.equal(before.enabled, true)
  assert.equal(before.managed, false)
  await controller.disable()
  assert.match(scripts[0], /pmset' -a disablesleep 0/)
  assert.equal((await controller.status()).enabled, false)
  await controller.dispose()
})

test('Touch ID authorization is used when sudo supports it', async (t) => {
  const runRoot = await mkdtemp(join(tmpdir(), 'dsh-keep-awake-runs-'))
  t.after(() => rm(runRoot, { recursive: true, force: true }))
  let sleepDisabled = false
  const calls = []
  const controller = new KeepAwakeController({
    platform: 'darwin',
    preview: false,
    env: {},
    runRoot,
    readSleepDisabled: async () => sleepDisabled,
    helperAlive: async () => true,
    canUseTouchId: async () => true,
    runWithTouchId: async () => {
      calls.push('touch-id')
      sleepDisabled = true
    },
    runAsAdministrator: async () => {
      calls.push('password')
      sleepDisabled = true
    },
    enableTimeoutMs: 500,
    disposeTimeoutMs: 50,
  })
  await controller.enable()
  const status = await controller.status()
  assert.deepEqual(calls, ['touch-id'])
  assert.equal(status.enabled, true)
  assert.equal(status.managed, true)
  await controller.dispose()
})

test('a failed Touch ID authorization falls back to the administrator prompt', async (t) => {
  const runRoot = await mkdtemp(join(tmpdir(), 'dsh-keep-awake-runs-'))
  t.after(() => rm(runRoot, { recursive: true, force: true }))
  let sleepDisabled = false
  const calls = []
  const controller = new KeepAwakeController({
    platform: 'darwin',
    preview: false,
    env: {},
    runRoot,
    readSleepDisabled: async () => sleepDisabled,
    canUseTouchId: async () => true,
    runWithTouchId: async () => {
      calls.push('touch-id')
      throw Object.assign(new Error('Touch ID failed'), { code: 'authorization-failed' })
    },
    runAsAdministrator: async () => {
      calls.push('password')
      sleepDisabled = true
    },
    enableTimeoutMs: 500,
  })
  await controller.enable()
  assert.deepEqual(calls, ['touch-id', 'password'])
  assert.equal((await controller.status()).enabled, true)
  await controller.dispose()
})

test('a Touch ID timeout does not fall back to the password prompt', async (t) => {
  const runRoot = await mkdtemp(join(tmpdir(), 'dsh-keep-awake-runs-'))
  t.after(() => rm(runRoot, { recursive: true, force: true }))
  let sleepDisabled = false
  const calls = []
  const controller = new KeepAwakeController({
    platform: 'darwin',
    preview: false,
    env: {},
    runRoot,
    readSleepDisabled: async () => sleepDisabled,
    canUseTouchId: async () => true,
    runWithTouchId: async () => {
      throw Object.assign(new Error('Touch ID timed out'), { code: 'authorization-timeout' })
    },
    runAsAdministrator: async () => {
      calls.push('password')
      sleepDisabled = true
    },
    enableTimeoutMs: 50,
  })
  await controller.enable()
  const status = await controller.status()
  assert.deepEqual(calls, [])
  assert.equal(status.enabled, false)
  assert.equal(status.errorCode, 'authorization-timeout')
  await controller.dispose()
})

test('the administrator prompt is used directly when Touch ID is unavailable', async (t) => {
  const runRoot = await mkdtemp(join(tmpdir(), 'dsh-keep-awake-runs-'))
  t.after(() => rm(runRoot, { recursive: true, force: true }))
  let sleepDisabled = false
  const calls = []
  const controller = new KeepAwakeController({
    platform: 'darwin',
    preview: false,
    env: {},
    runRoot,
    readSleepDisabled: async () => sleepDisabled,
    canUseTouchId: async () => false,
    runWithTouchId: async () => {
      calls.push('touch-id')
    },
    runAsAdministrator: async () => {
      calls.push('password')
      sleepDisabled = true
    },
    enableTimeoutMs: 500,
  })
  await controller.enable()
  assert.deepEqual(calls, ['password'])
  assert.equal((await controller.status()).enabled, true)
  await controller.dispose()
})

test('helper liveness follows the helper script path', { skip: process.platform !== 'darwin' }, async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'dsh-keep-awake-live-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const helperPath = join(directory, 'helper.sh')
  const child = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 30000)', helperPath], { stdio: 'ignore' })
  t.after(() => {
    if (child.exitCode === null) child.kill('SIGTERM')
  })
  await waitFor(() => helperProcessRunning(helperPath), 'the helper probe did not find the live process')
  child.kill('SIGTERM')
  await new Promise(resolve => child.once('exit', resolve))
  await waitFor(async () => !(await helperProcessRunning(helperPath)), 'the helper probe still found the exited process')
})

test('a failed liveness probe keeps a live helper managed', async (t) => {
  const runRoot = await mkdtemp(join(tmpdir(), 'dsh-keep-awake-runs-'))
  t.after(() => rm(runRoot, { recursive: true, force: true }))
  let sleepDisabled = false
  const controller = new KeepAwakeController({
    platform: 'darwin',
    preview: false,
    env: {},
    runRoot,
    readSleepDisabled: async () => sleepDisabled,
    runPrivileged: async () => { sleepDisabled = true },
    helperAlive: async () => { throw new Error('pgrep failed') },
    enableTimeoutMs: 500,
    disposeTimeoutMs: 10,
  })
  await controller.enable()
  const status = await controller.status()
  assert.equal(status.enabled, true)
  assert.equal(status.managed, true)
  await controller.dispose()
})

test('a missing helper becomes a leftover and an explicit reset uses the administrator path', async (t) => {
  const runRoot = await mkdtemp(join(tmpdir(), 'dsh-keep-awake-runs-'))
  t.after(() => rm(runRoot, { recursive: true, force: true }))
  let sleepDisabled = false
  let alive = true
  const scripts = []
  const controller = new KeepAwakeController({
    platform: 'darwin',
    preview: false,
    env: {},
    runRoot,
    readSleepDisabled: async () => sleepDisabled,
    runPrivileged: async (script) => {
      scripts.push(script)
      sleepDisabled = scripts.length === 1
    },
    helperAlive: async () => alive,
    enableTimeoutMs: 500,
    disableTimeoutMs: 500,
    disposeTimeoutMs: 50,
  })
  await controller.enable()
  assert.equal((await controller.status()).managed, true)
  assert.equal(hasStopMarker(runRoot), false)

  alive = false
  const leftover = await controller.status()
  assert.equal(leftover.enabled, true)
  assert.equal(leftover.managed, false)
  assert.equal(hasStopMarker(runRoot), false, 'detecting a dead helper does not write a stop marker')

  const before = scripts.length
  await controller.disable()
  assert.equal(scripts.length, before + 1)
  assert.match(scripts.at(-1), /pmset' -a disablesleep 0/)
  assert.equal(sleepDisabled, false)
  await controller.dispose()
})

test('disposing a leftover leaves the sleep setting unchanged', async (t) => {
  const runRoot = await mkdtemp(join(tmpdir(), 'dsh-keep-awake-runs-'))
  t.after(() => rm(runRoot, { recursive: true, force: true }))
  let sleepDisabled = false
  let alive = true
  let calls = 0
  const controller = new KeepAwakeController({
    platform: 'darwin',
    preview: false,
    env: {},
    runRoot,
    readSleepDisabled: async () => sleepDisabled,
    runPrivileged: async () => {
      calls += 1
      sleepDisabled = true
    },
    helperAlive: async () => alive,
    enableTimeoutMs: 500,
    disposeTimeoutMs: 50,
  })
  await controller.enable()
  alive = false
  assert.equal((await controller.status()).managed, false)
  await controller.dispose()
  assert.equal(sleepDisabled, true)
  assert.equal(calls, 1)
  assert.equal(hasStopMarker(runRoot), false)
})

test('dispose waits for a live helper to restore sleep', async (t) => {
  const runRoot = await mkdtemp(join(tmpdir(), 'dsh-keep-awake-runs-'))
  t.after(() => rm(runRoot, { recursive: true, force: true }))
  let sleepDisabled = false
  const controller = new KeepAwakeController({
    platform: 'darwin',
    preview: false,
    env: {},
    runRoot,
    readSleepDisabled: async () => sleepDisabled,
    runPrivileged: async () => { sleepDisabled = true },
    helperAlive: async () => true,
    enableTimeoutMs: 500,
    disposeTimeoutMs: 500,
  })
  await controller.enable()
  let stopped = false
  const watcher = setInterval(() => {
    if (stopped) return
    if (hasStopMarker(runRoot)) {
      sleepDisabled = false
      stopped = true
    }
  }, 10)
  t.after(() => clearInterval(watcher))
  await controller.dispose()
  clearInterval(watcher)
  assert.equal(stopped, true, 'dispose wrote the helper stop marker')
  assert.equal(sleepDisabled, false)
})
