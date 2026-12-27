/**
 * macOS sleep control for DSH Keep Awake.
 *
 * Ordinary power assertions stop idle sleep but not clamshell sleep. The only
 * reliable way to keep an Apple Silicon Mac awake with the lid closed is the
 * root-only `pmset -a disablesleep 1` setting. This controller turns it on
 * through one native authorization prompt, then leaves a detached root helper
 * watching a lease and the DSH process so the setting is restored when DSH
 * stops managing it.
 */

import { execFile } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'

const PMSET = '/usr/bin/pmset'
const OSASCRIPT = '/usr/bin/osascript'
const SUDO = '/usr/bin/sudo'
const BIOUTIL = '/usr/bin/bioutil'
const PGREP = '/usr/bin/pgrep'
const PAM_SUDO_FILES = ['/etc/pam.d/sudo', '/etc/pam.d/sudo_local']
const HELPER_DIRECTORY = '/private/var/run'
const LEASE_INTERVAL_MS = 2_000
const LEASE_STALE_SECONDS = 120
const ENABLE_TIMEOUT_MS = 12_000
const DISABLE_TIMEOUT_MS = 10_000
const DISPOSE_TIMEOUT_MS = 2_500
const SUDO_COMMAND_TIMEOUT_MS = 15_000
const ADMIN_TIMEOUT_MS = 5 * 60 * 1_000
const PREVIEW_DELAY_MS = 650
const PREVIEW_RESTORE_DELAY_MS = 260
const PREVIEW_LEFTOVER_SCENARIO = 'keep-awake-leftover'

const HELPER_END = 'DSH_KEEP_AWAKE_HELPER_SCRIPT'

const CONTROLLER_CODES = new Set([
  'state-read-failed',
  'authorization-cancelled',
  'authorization-failed',
  'authorization-timeout',
  'power-command-failed',
  'enable-timeout',
  'disable-timeout',
  'helper-failed',
  'unsupported',
])

/** Quote one value as a POSIX shell word. */
function shellQuote(value) {
  return `'${String(value).replaceAll("'", "'\\''")}'`
}

/** Wait a short time without holding up process exit. */
function delay(milliseconds) {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, milliseconds)
    timer.unref?.()
  })
}

/**
 * Read the SleepDisabled line macOS prints. macOS 27 always prints the line,
 * with 0 while sleep is allowed and 1 while sleep is disabled.
 * @param {string} output - stdout of `/usr/bin/pmset -g`.
 * @returns {boolean} whether system sleep is disabled.
 */
export function parseSleepDisabled(output) {
  const match = /^\s*SleepDisabled\s+([01])\s*$/m.exec(String(output))
  if (match === null) {
    throw Object.assign(new Error('macOS pmset output did not include SleepDisabled'), { code: 'state-read-failed' })
  }
  return match[1] === '1'
}

/**
 * Whether a PAM service file enables Touch ID for sudo. Comments do not count.
 * @param {string} contents - contents of a PAM service file.
 * @returns {boolean} whether an active line loads pam_tid.so.
 */
export function pamUsesTouchId(contents) {
  return String(contents).split(/\r?\n/).some((line) => {
    const trimmed = line.trim()
    return trimmed !== '' && !trimmed.startsWith('#') && /\bpam_tid\.so\b/.test(trimmed)
  })
}

/**
 * Whether `bioutil -r` reports usable biometric unlock for the current user.
 * Macs without Touch ID hardware print no unlock line at all.
 * @param {string} output - stdout of `/usr/bin/bioutil -r`.
 * @returns {boolean} whether Touch ID can authenticate this user.
 */
export function biometricsUsable(output) {
  const text = String(output)
  const effective = /^\s*Effective biometrics for unlock:\s*(\d+)\s*$/m.exec(text)
  if (effective !== null) return effective[1] !== '0'
  const enabled = /^\s*Biometrics for unlock:\s*(\d+)\s*$/m.exec(text)
  return enabled !== null && enabled[1] !== '0'
}

/**
 * Encode a shell script for `sudo /bin/sh -c`. The script travels as base64
 * so no escaping depends on its text.
 * @param {string} shellScript - root script to run.
 * @returns {string} command for `/bin/sh -c`.
 */
export function buildSudoCommand(shellScript) {
  const encoded = Buffer.from(shellScript, 'utf8').toString('base64')
  return `printf %s ${encoded} | /usr/bin/base64 -D | /bin/sh -s`
}

/**
 * Build the root helper shell script.
 *
 * The helper changes only the disablesleep setting. It exits and restores
 * sleep when its lease goes stale, the stop file appears, or the DSH process
 * that requested it disappears.
 * @param {object} options - helper paths and process identity.
 * @param {string} [options.pmsetPath] - pmset executable (overridable in tests).
 * @param {string} options.stopFile - file whose appearance asks the helper to stop.
 * @param {string} options.leaseFile - file DSH refreshes while it still wants the switch on.
 * @param {number} options.hostPid - DSH process id that owns the helper.
 * @param {number} [options.staleSeconds] - lease age that restores sleep.
 * @returns {string} shell script suitable for `/bin/sh`.
 */
export function buildHelperScript({
  pmsetPath = PMSET,
  stopFile,
  leaseFile,
  hostPid,
  staleSeconds = LEASE_STALE_SECONDS,
}) {
  return `#!/bin/sh
set -u
PMSET=${shellQuote(pmsetPath)}
STOP=${shellQuote(stopFile)}
LEASE=${shellQuote(leaseFile)}
HOST_PID=${Number(hostPid)}
STALE_SECONDS=${Number(staleSeconds)}
restored=0
restore() {
  if [ "$restored" -eq 1 ]; then return; fi
  restored=1
  "$PMSET" -a disablesleep 0 >/dev/null 2>&1 || true
  rm -f "$0" >/dev/null 2>&1 || true
}
trap restore EXIT
trap 'exit 0' HUP INT TERM
"$PMSET" -a disablesleep 1 >/dev/null 2>&1 || exit 1
missing_lease=0
while :; do
  if [ -e "$STOP" ]; then break; fi
  if ! kill -0 "$HOST_PID" 2>/dev/null; then break; fi
  if [ -f "$LEASE" ]; then
    missing_lease=0
    modified=$(/usr/bin/stat -f %m "$LEASE" 2>/dev/null || echo 0)
    now=$(/bin/date +%s)
    if [ "$modified" -gt 0 ] && [ $((now - modified)) -gt "$STALE_SECONDS" ]; then break; fi
  else
    missing_lease=$((missing_lease + 1))
    if [ "$missing_lease" -gt 5 ]; then break; fi
  fi
  /bin/sleep 1
done
exit 0
`
}

/**
 * Build the root launch script: write the root-owned helper, detach it in its
 * own session so the administrator authorization context cannot reap it, and
 * return from the prompt.
 * @param {object} options - helper content and destination.
 * @param {string} options.helperPath - root-owned helper path.
 * @param {string} options.helperScript - helper shell script.
 * @returns {string} launch script suitable for `/bin/sh -s`.
 */
export function buildLaunchScript({ helperPath, helperScript }) {
  if (helperScript.includes(HELPER_END)) {
    throw new Error('helper script contains its heredoc terminator')
  }
  return `#!/bin/sh
set -eu
HELPER=${shellQuote(helperPath)}
cat > "$HELPER" <<'${HELPER_END}'
${helperScript}
${HELPER_END}
/bin/chmod 700 "$HELPER"
/usr/bin/perl -MPOSIX -e 'POSIX::setsid(); exec @ARGV' /bin/sh "$HELPER" </dev/null >/dev/null 2>&1 &
exit 0
`
}

/**
 * Wrap a shell script in a native macOS administrator request. The script is
 * base64 encoded so no shell or AppleScript quoting is derived from its text.
 * @param {string} shellScript - root script to run.
 * @returns {string} AppleScript source for osascript.
 */
export function buildAdminAppleScript(shellScript) {
  const encoded = Buffer.from(shellScript, 'utf8').toString('base64')
  const command = `printf %s ${encoded} | /usr/bin/base64 -D | /bin/sh -s`
  return `with timeout of ${Math.floor(ADMIN_TIMEOUT_MS / 1_000)} seconds
  do shell script ${JSON.stringify(command)} with administrator privileges
end timeout`
}

/** Run a local executable and collect its output. */
function collect(command, args, options = {}) {
  return new Promise((resolve, reject) => {
    execFile(command, args, {
      encoding: 'utf8',
      maxBuffer: 128 * 1024,
      timeout: 5_000,
      ...options,
    }, (error, stdout, stderr) => {
      if (error !== null) {
        error.stdout = stdout
        error.stderr = stderr
        reject(error)
        return
      }
      resolve({ stdout, stderr })
    })
  })
}

/**
 * Whether a process is still running with this helper script path. The path is
 * unique to one enable request, so PID reuse cannot keep a dead helper looking
 * alive.
 * @param {string} helperPath - root helper script passed to /bin/sh.
 * @returns {Promise<boolean>} whether pgrep finds a process with that script path.
 */
export async function helperProcessRunning(helperPath) {
  if (typeof helperPath !== 'string' || helperPath === '') return false
  const pattern = helperPath.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  try {
    const { stdout } = await collect(PGREP, ['-f', pattern], { timeout: 5_000 })
    return stdout.trim() !== ''
  } catch (error) {
    if (error?.code === 1) return false
    throw error
  }
}

/** Map an administrator-command failure to a stable client code. */
function adminErrorCode(error) {
  const text = `${error?.message ?? ''}\n${error?.stderr ?? ''}`
  if (/User canceled|User cancelled|\(-128\)/i.test(text)) return 'authorization-cancelled'
  if (error?.killed === true || error?.signal !== null && error?.signal !== undefined) return 'authorization-timeout'
  if (error?.code === 'ENOENT') return 'power-command-failed'
  return 'authorization-failed'
}

/** Attach a stable code to a controller failure. */
function controllerError(code, message, cause) {
  const error = new Error(message)
  error.code = code
  if (cause !== undefined) error.cause = cause
  return error
}

/**
 * Whether Touch ID can authorize sudo on this Mac.
 * @param {string} [platform] - current platform (overridable in tests).
 * @returns {Promise<boolean>} whether pam_tid and usable biometrics are present.
 */
async function detectTouchIdSudo(platform = process.platform) {
  if (platform !== 'darwin') return false
  let configured = false
  for (const path of PAM_SUDO_FILES) {
    try {
      if (pamUsesTouchId(await readFile(path, 'utf8'))) {
        configured = true
        break
      }
    } catch {
      // A missing sudo_local is normal on older macOS releases.
    }
  }
  if (!configured) return false
  try {
    const { stdout } = await collect(BIOUTIL, ['-r'], { timeout: 5_000 })
    return biometricsUsable(stdout)
  } catch {
    return false
  }
}

/** Whether sudo failed because it could not obtain credentials without a prompt. */
function sudoNeedsAuthorization(error) {
  const text = `${error?.stderr ?? ''}\n${error?.message ?? ''}`
  return /a password is required|a terminal is required|no askpass program/i.test(text)
}

/**
 * The DSH Keep Awake controller.
 *
 * One instance owns one DSH process's view of the system setting. Enabling
 * starts an authorization request in the background; the client polls
 * `status()` while the native prompt is open. When sudo is configured for
 * Touch ID, that authorization prompt is macOS's Touch ID dialog; otherwise
 * it is the system administrator password dialog. Disabling uses the detached
 * helper when this instance started it, and falls back to another
 * authorization request when the setting was enabled outside this instance.
 */
export class KeepAwakeController {
  /**
   * @param {object} [options] - runtime and test overrides.
   */
  constructor(options = {}) {
    const env = options.env ?? process.env
    this.platform = options.platform ?? process.platform
    this.arch = options.arch ?? process.arch
    this.home = options.home ?? env.DSH_HOME ?? join(homedir(), '.dsh')
    this.runRoot = options.runRoot ?? join(this.home, 'plugins', 'dsh-keep-awake', 'runs')
    this.previewScenario = options.previewScenario ?? env.DSH_PREVIEW_SCENARIO_ID ?? null
    this.preview = options.preview ?? Boolean(this.previewScenario)
    this.previewDelayMs = options.previewDelayMs ?? PREVIEW_DELAY_MS
    this.previewRestoreDelayMs = options.previewRestoreDelayMs ?? PREVIEW_RESTORE_DELAY_MS
    this.enableTimeoutMs = options.enableTimeoutMs ?? ENABLE_TIMEOUT_MS
    this.disableTimeoutMs = options.disableTimeoutMs ?? DISABLE_TIMEOUT_MS
    this.disposeTimeoutMs = options.disposeTimeoutMs ?? DISPOSE_TIMEOUT_MS
    this.leaseIntervalMs = options.leaseIntervalMs ?? LEASE_INTERVAL_MS
    this.leaseStaleSeconds = options.leaseStaleSeconds ?? LEASE_STALE_SECONDS
    this.now = options.now ?? Date.now
    this.logger = options.logger
    this.disposed = false
    this.disposePromise = undefined
    this.pending = null
    this.operation = null
    this.helper = null
    this.errorCode = null
    this.error = null
    this.errorAt = null
    this.previewEnabled = this.preview && this.previewScenario === PREVIEW_LEFTOVER_SCENARIO
    this.previewManaged = false

    this.readSleepDisabled = options.readSleepDisabled ?? (() => this.#readSleepDisabledFromSystem())
    this.helperAlive = options.helperAlive ?? (helper => helperProcessRunning(helper.path))
    this.canUseTouchId = options.canUseTouchId ?? (() => detectTouchIdSudo(this.platform))
    this.runWithTouchId = options.runWithTouchId ?? (script => this.#runWithTouchId(script))
    this.runAsAdministrator = options.runAsAdministrator ?? (script => this.#runAsAdministrator(script))
    this.runPrivileged = options.runPrivileged ?? (script => this.#runPrivileged(script))
  }

  /** Whether this installation can control macOS sleep. */
  get supported() {
    return this.preview || this.platform === 'darwin'
  }

  /** Snapshot for the Client; always reads the actual system setting when supported. */
  async status() {
    if (!this.supported) {
      return this.#snapshot({ enabled: false, managed: false })
    }
    if (this.preview) {
      return this.#snapshot({
        enabled: this.previewEnabled,
        managed: this.previewManaged,
        simulated: true,
      })
    }

    let enabled
    try {
      enabled = await this.readSleepDisabled()
      if (this.errorCode === 'state-read-failed') this.#clearError()
    } catch (error) {
      this.#recordError('state-read-failed', error?.message ?? String(error))
      enabled = null
    }

    if (enabled === false && this.helper !== null && this.pending === null) {
      this.#releaseHelper()
    }

    const helper = this.helper
    let managed = helper !== null && enabled !== false
    if (managed && this.pending !== 'enabling') {
      managed = await this.#isHelperAlive(helper)
    }

    return this.#snapshot({
      enabled,
      managed,
    })
  }

  /** Begin enabling sleep prevention. The administrator prompt runs out of band. */
  enable() {
    if (this.disposed) return Promise.resolve()
    if (this.previewEnabled) return Promise.resolve()
    if (!this.supported) {
      this.#recordError('unsupported', 'macOS is required to prevent sleep')
      return Promise.resolve()
    }
    if (this.operation !== null) return this.operation
    this.pending = 'enabling'
    this.#clearError()
    const operation = this.#runEnable()
      .catch((error) => this.#fail(error))
      .finally(() => {
        this.pending = null
        this.operation = null
      })
    this.operation = operation
    return operation
  }

  /** Begin restoring normal sleep. */
  disable() {
    if (this.disposed) return Promise.resolve()
    if (!this.supported) return Promise.resolve()
    if (this.operation !== null) return this.operation
    this.pending = 'disabling'
    this.#clearError()
    const operation = this.#runDisable()
      .catch((error) => this.#fail(error))
      .finally(() => {
        this.pending = null
        this.operation = null
      })
    this.operation = operation
    return operation
  }

  /**
   * Release a helper this DSH process owns and wait for sleep to be restored.
   * A helper that is already gone is left alone: the switch is then showing a
   * leftover setting that may belong to another program, and exiting DSH must
   * not change it.
   * @returns {Promise<void>} completion of the bounded emergency release.
   */
  dispose() {
    if (this.disposePromise !== undefined) return this.disposePromise
    if (this.disposed) return Promise.resolve()
    this.disposed = true
    const helper = this.helper
    const pendingEnabling = this.pending === 'enabling'
    if (this.preview) {
      this.previewEnabled = false
      this.previewManaged = false
    }
    this.disposePromise = (async () => {
      if (helper !== null) {
        const alive = pendingEnabling || await this.#isHelperAlive(helper)
        if (alive) {
          this.#releaseHelper({ keepDirectory: pendingEnabling })
          if (!this.preview && !await this.#waitForEnabled(false, this.disposeTimeoutMs)) {
            this.logger?.warn?.('keep-awake: helper did not restore sleep before DSH exited')
          }
        } else {
          this.#abandonHelper(helper)
        }
      }
      if (this.operation !== null) this.operation = null
      this.errorCode = null
      this.error = null
      this.errorAt = null
      this.pending = null
    })()
    return this.disposePromise
  }

  #snapshot({ enabled, managed, simulated = false }) {
    return {
      supported: this.supported,
      platform: this.platform,
      arch: this.arch,
      enabled,
      managed,
      pending: this.pending,
      simulated,
      errorCode: this.errorCode,
      error: this.error,
      errorAt: this.errorAt,
    }
  }

  #recordError(code, message) {
    if (this.errorCode === code && this.error === message) return
    this.errorCode = code
    this.error = message
    this.errorAt = this.now()
  }

  #clearError() {
    this.errorCode = null
    this.error = null
    this.errorAt = null
  }

  #fail(error) {
    const code = CONTROLLER_CODES.has(error?.code) ? error.code : adminErrorCode(error)
    const message = error instanceof Error ? error.message : String(error)
    this.#recordError(code, message)
    this.logger?.warn?.(`keep-awake: ${code}: ${message}`)
    if (this.helper !== null) this.#releaseHelper()
  }

  async #runEnable() {
    if (this.preview) {
      await delay(this.previewDelayMs)
      if (!this.disposed) {
        this.previewEnabled = true
        this.previewManaged = true
      }
      return
    }
    if (!this.supported) throw controllerError('unsupported', 'macOS is required to prevent sleep')
    if (await this.#readStateForAction()) return

    if (this.helper !== null) this.#releaseHelper()
    const run = this.#createRun()
    const helperPath = join(HELPER_DIRECTORY, `dsh-keep-awake-${randomBytes(12).toString('hex')}.sh`)
    const helper = { ...run, path: helperPath, alive: true, leaseTimer: null }
    this.helper = helper
    this.#touchLease(helper)
    helper.leaseTimer = setInterval(() => { this.#touchLease(helper) }, this.leaseIntervalMs)
    helper.leaseTimer.unref?.()

    const helperScript = buildHelperScript({
      stopFile: helper.stopFile,
      leaseFile: helper.leaseFile,
      hostPid: process.pid,
      staleSeconds: this.leaseStaleSeconds,
    })
    const launchScript = buildLaunchScript({ helperPath, helperScript })
    try {
      await this.runPrivileged(launchScript)
      if (this.disposed) {
        this.#releaseHelper({ keepDirectory: true })
        return
      }
      if (!await this.#waitForEnabled(true, this.enableTimeoutMs)) {
        throw controllerError('helper-failed', 'macOS did not disable sleep after the helper started')
      }
    } catch (error) {
      this.#releaseHelper()
      if (CONTROLLER_CODES.has(error?.code)) throw error
      const code = adminErrorCode(error)
      throw controllerError(code, error?.stderr?.trim?.() || error?.message || String(error), error)
    }
  }

  async #runDisable() {
    if (this.preview) {
      await delay(this.previewRestoreDelayMs)
      this.previewEnabled = false
      this.previewManaged = false
      return
    }
    if (!this.supported) throw controllerError('unsupported', 'macOS is required to prevent sleep')

    const helper = this.helper
    if (helper !== null) {
      const alive = await this.#isHelperAlive(helper)
      this.#releaseHelper()
      if (alive) {
        if (await this.#waitForEnabled(false, this.disableTimeoutMs)) return
        this.logger?.warn?.('keep-awake: the DSH helper did not restore sleep; asking for administrator approval')
      } else if (!await this.#readStateForAction()) {
        return
      }
    } else if (!await this.#readStateForAction()) {
      return
    }

    try {
      await this.runPrivileged(`#!/bin/sh\nset -eu\n${shellQuote(PMSET)} -a disablesleep 0\n`)
      if (!await this.#waitForEnabled(false, this.disableTimeoutMs)) {
        throw controllerError('disable-timeout', 'macOS did not restore sleep after the administrator command finished')
      }
    } catch (error) {
      if (CONTROLLER_CODES.has(error?.code)) throw error
      const code = adminErrorCode(error)
      throw controllerError(code, error?.stderr?.trim?.() || error?.message || String(error), error)
    }
  }

  async #runPrivileged(script) {
    if (await this.canUseTouchId()) {
      try {
        await this.runWithTouchId(script)
        return
      } catch (error) {
        if (error?.code !== 'authorization-failed') throw error
        this.logger?.info?.(`keep-awake: Touch ID authorization unavailable, asking for the administrator password: ${error.message}`)
      }
    }
    await this.runAsAdministrator(script)
  }

  /**
   * Probe the helper on disk. A probe failure keeps the last known answer so a
   * broken probe cannot turn a live helper into a leftover state.
   * @param {object} helper - one helper record.
   * @returns {Promise<boolean>} whether the helper process is still running.
   */
  async #isHelperAlive(helper) {
    try {
      helper.alive = (await this.helperAlive(helper)) === true
      return helper.alive
    } catch (error) {
      this.logger?.warn?.(`keep-awake: helper liveness check failed: ${error instanceof Error ? error.message : String(error)}`)
      return helper.alive !== false
    }
  }

  async #runWithTouchId(script) {
    await this.#ensureSudoAuthorization()
    try {
      await collect(SUDO, ['-n', '/bin/sh', '-c', buildSudoCommand(script)], { timeout: SUDO_COMMAND_TIMEOUT_MS })
    } catch (error) {
      if (sudoNeedsAuthorization(error)) {
        throw controllerError('authorization-failed', error?.stderr?.trim?.() || error?.message || String(error), error)
      }
      throw controllerError('power-command-failed', error?.stderr?.trim?.() || error?.message || String(error), error)
    }
  }

  async #ensureSudoAuthorization() {
    try {
      await collect(SUDO, ['-v'], { timeout: ADMIN_TIMEOUT_MS + 10_000 })
    } catch (error) {
      const timedOut = error?.killed === true || (error?.signal !== null && error?.signal !== undefined)
      throw controllerError(
        timedOut ? 'authorization-timeout' : 'authorization-failed',
        error?.stderr?.trim?.() || error?.message || String(error),
        error,
      )
    }
  }

  async #readSleepDisabledFromSystem() {
    const { stdout } = await collect(PMSET, ['-g'])
    return parseSleepDisabled(stdout)
  }

  async #readStateForAction() {
    try {
      return await this.readSleepDisabled()
    } catch (error) {
      throw controllerError('state-read-failed', error?.message ?? String(error), error)
    }
  }

  async #runAsAdministrator(script) {
    const appleScript = buildAdminAppleScript(script)
    await collect(OSASCRIPT, ['-e', appleScript], { timeout: ADMIN_TIMEOUT_MS + 10_000 })
  }

  async #waitForEnabled(wanted, timeoutMs) {
    const deadline = Date.now() + timeoutMs
    while (Date.now() <= deadline) {
      try {
        if (await this.readSleepDisabled() === wanted) return true
      } catch {
        // The helper may be applying the setting; poll until the deadline.
      }
      await delay(150)
    }
    return false
  }

  #createRun() {
    mkdirSync(this.runRoot, { recursive: true, mode: 0o700 })
    const directory = join(
      this.runRoot,
      `${process.pid}-${Date.now().toString(36)}-${randomBytes(6).toString('hex')}`,
    )
    mkdirSync(directory, { recursive: true, mode: 0o700 })
    return {
      directory,
      stopFile: join(directory, 'stop'),
      leaseFile: join(directory, 'lease'),
    }
  }

  #touchLease(helper) {
    try {
      writeFileSync(helper.leaseFile, `${this.now()}\n`, { mode: 0o600 })
    } catch (error) {
      this.logger?.warn?.(`keep-awake: could not refresh helper lease: ${error instanceof Error ? error.message : String(error)}`)
    }
  }

  #releaseHelper({ keepDirectory = false } = {}) {
    const helper = this.helper
    if (helper === null) return
    if (helper.leaseTimer !== null) {
      clearInterval(helper.leaseTimer)
      helper.leaseTimer = null
    }
    try {
      writeFileSync(helper.stopFile, `${this.now()}\n`, { mode: 0o600 })
    } catch (error) {
      this.logger?.warn?.(`keep-awake: could not write helper stop file: ${error instanceof Error ? error.message : String(error)}`)
    }
    this.helper = null
    if (keepDirectory) return
    const timer = setTimeout(() => {
      try { rmSync(helper.directory, { recursive: true, force: true }) } catch {}
    }, 10_000)
    timer.unref?.()
  }

  /**
   * Drop a helper whose ownership can no longer be proved. No stop marker is
   * written and the running helper is not asked to change the sleep setting.
   * @param {object} helper - one helper record.
   */
  #abandonHelper(helper) {
    if (helper.leaseTimer !== null) {
      clearInterval(helper.leaseTimer)
      helper.leaseTimer = null
    }
    if (this.helper === helper) this.helper = null
  }
}

/** Exported for tests and diagnostics. */
export const internals = Object.freeze({
  PMSET,
  OSASCRIPT,
  SUDO,
  BIOUTIL,
  PGREP,
  HELPER_DIRECTORY,
  LEASE_STALE_SECONDS,
  ENABLE_TIMEOUT_MS,
  DISABLE_TIMEOUT_MS,
  DISPOSE_TIMEOUT_MS,
  ADMIN_TIMEOUT_MS,
})
