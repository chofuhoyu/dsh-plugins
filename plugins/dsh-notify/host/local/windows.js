/**
 * Windows native toast bridge.
 *
 * Windows delivers a toast click to the COM activator registered for the
 * toast's AppUserModelID. The DSH shell owns its activator, so a toast posted
 * under the shell's AUMID can only be handled by the shell; and a custom
 * protocol activation is not dispatched reliably for unpackaged desktop apps.
 * The local channel therefore owns an AUMID and a COM local server
 * (`windows-activator.ps1`). The activator writes each clicked launch URI into
 * an inbox directory; the Host drains that inbox, hands the session target to
 * the page long-poll, and asks DSH Desktop to raise its primary window.
 */

import { execFile, spawn } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, unlinkSync, watch } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { focusPrimaryWindow } from './focus.js'
import { copyTarget, truncate, validSessionId } from './util.js'

/** Launch URI scheme carried by a toast activation. */
export const WINDOWS_PROTOCOL = 'dsh-notify-local'

/** AppUserModelID owned by this channel, separate from the DSH shell's. */
export const WINDOWS_AUMID = 'dsh-notify-local'

/** CLSID of the COM local server that receives toast activations. */
export const WINDOWS_ACTIVATOR_CLSID = '{7B6E4D3A-2C5F-4E8A-9D1B-6A0C3F2E8D74}'

const DISPLAY_NAME = 'DSH Notify'
const MAX_ACTION_BYTES = 4 * 1024
const MAX_ACTIONS_PER_DRAIN = 20
const ACTION_POLL_MS = 250
const TOAST_TIMEOUT_MS = 15_000
const SETUP_TIMEOUT_MS = 15_000
const KILL_TIMEOUT_MS = 2_000

function runExecFile(command, args, options) {
  return new Promise((resolve, reject) => {
    execFile(command, args, options, (error, stdout, stderr) => {
      if (error !== null) {
        error.stdout = String(stdout ?? '')
        error.stderr = String(stderr ?? '')
        reject(error)
        return
      }
      resolve({ stdout: String(stdout ?? ''), stderr: String(stderr ?? '') })
    })
  })
}

function defaultStateDir() {
  const override = process.env.DSH_NOTIFY_LOCAL_STATE_DIR
  if (typeof override === 'string' && override !== '') return override
  const base = process.env.LOCALAPPDATA ?? join(process.env.USERPROFILE ?? '', 'AppData', 'Local')
  return join(base, 'dsh-notify-local')
}

function defaultPowershell() {
  const root = process.env.SystemRoot ?? process.env.WINDIR
  return root === undefined
    ? 'powershell.exe'
    : join(root, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
}

function defaultConhost() {
  const root = process.env.SystemRoot ?? process.env.WINDIR ?? 'C:\\Windows'
  return join(root, 'System32', 'conhost.exe')
}

/**
 * Read the session target from one activation argument.
 * @param {unknown} raw - launch URI passed by the toast activator.
 * @returns {{ sessionId?: string } | undefined} click target, or undefined when the URI is not ours.
 */
export function parseActivation(raw) {
  let url
  try {
    url = new URL(String(raw ?? '').trim())
  } catch {
    return undefined
  }
  if (url.protocol !== `${WINDOWS_PROTOCOL}:`) return undefined
  if ((url.hostname || '').toLowerCase() !== 'open') return undefined
  const session = url.searchParams.get('session') ?? ''
  if (session === '') return {}
  if (!validSessionId(session)) return undefined
  return { sessionId: session }
}

/** Native toast sender and click activator for Windows. */
export class WindowsNativeToasts {
  /**
   * @param {{ platform?: NodeJS.Platform, aumid?: string, clsid?: string, displayName?: string, iconPath?: string, onClick?: (target: object) => void, focus?: () => unknown, logger?: object, run?: Function, spawnProcess?: Function, powershell?: string, conhostPath?: string, stateDir?: string, toastScript?: string, activatorScript?: string, pollMs?: number }} [options] - platform, callbacks, and test seams.
   */
  constructor(options = {}) {
    this.platform = options.platform ?? process.platform
    this.aumid = options.aumid ?? WINDOWS_AUMID
    this.clsid = options.clsid ?? WINDOWS_ACTIVATOR_CLSID
    this.displayName = options.displayName ?? DISPLAY_NAME
    this.iconPath = options.iconPath ?? fileURLToPath(new URL('../../icon.png', import.meta.url))
    this.onClick = options.onClick ?? (() => {})
    this.focus = options.focus ?? focusPrimaryWindow
    this.logger = options.logger
    this.run = options.run ?? runExecFile
    this.spawnProcess = options.spawnProcess ?? spawn
    this.powershell = options.powershell ?? defaultPowershell()
    this.conhostPath = options.conhostPath ?? defaultConhost()
    this.stateDir = options.stateDir ?? defaultStateDir()
    this.scripts = {
      toast: options.toastScript ?? fileURLToPath(new URL('./windows-toast.ps1', import.meta.url)),
      activator: options.activatorScript ?? fileURLToPath(new URL('./windows-activator.ps1', import.meta.url)),
    }
    this.pollMs = typeof options.pollMs === 'number' && options.pollMs >= 1 ? options.pollMs : ACTION_POLL_MS
    this.ready = undefined
    this.warm = undefined
    this.watcher = undefined
    this.pollTimer = undefined
    this.inboxStarted = false
    this.disposed = false
    this.startInbox()
  }

  /** Whether this host runs on Windows. */
  isSupported() {
    return this.platform === 'win32'
  }

  /** Path of the inbox the COM activator writes activation arguments into. */
  actionsPath() {
    return join(this.stateDir, 'actions')
  }

  /** Path of the stable activator copy named by the registry command. */
  activatorPath() {
    return join(this.stateDir, 'windows-activator.ps1')
  }

  /** Path of the per-run state file written by earlier versions. */
  statePath() {
    return join(this.stateDir, 'state.json')
  }

  /** Start draining activation files, including clicks on older toasts. */
  startInbox() {
    if (!this.isSupported() || this.inboxStarted || this.disposed) return
    try {
      mkdirSync(this.actionsPath(), { recursive: true })
      this.inboxStarted = true
      this.drainActions()
      try {
        this.watcher = watch(this.actionsPath(), () => this.drainActions())
        this.watcher.on?.('error', () => {})
        this.watcher.unref?.()
      } catch {
        // Polling below still drains the inbox when a directory watch is unavailable.
      }
      this.pollTimer = setInterval(() => this.drainActions(), this.pollMs)
      this.pollTimer.unref?.()
    } catch (error) {
      this.warn(`could not open the toast activation inbox: ${error instanceof Error ? error.message : String(error)}`)
    }
  }

  /** Stop draining activation files. */
  stopInbox() {
    if (this.pollTimer !== undefined) clearInterval(this.pollTimer)
    this.pollTimer = undefined
    try {
      this.watcher?.close?.()
    } catch {}
    this.watcher = undefined
    this.inboxStarted = false
  }

  /** Consume completed activation files and route their clicks. */
  drainActions() {
    if (this.disposed || !this.inboxStarted) return
    let names
    try {
      names = readdirSync(this.actionsPath())
    } catch {
      return
    }
    names.sort()
    let consumed = 0
    for (const name of names) {
      if (consumed >= MAX_ACTIONS_PER_DRAIN) break
      // The activator writes a dot-prefixed temporary file and renames it into
      // place, so a visible file is complete.
      if (name.startsWith('.')) continue
      const path = join(this.actionsPath(), name)
      let text
      try {
        const info = statSync(path)
        if (!info.isFile()) continue
        if (info.size > MAX_ACTION_BYTES) {
          unlinkSync(path)
          continue
        }
        text = readFileSync(path, 'utf8')
      } catch {
        continue
      }
      if (text.trim() === '') continue
      try {
        unlinkSync(path)
      } catch {}
      const target = parseActivation(text)
      if (target === undefined) continue
      consumed += 1
      this.deliverClick(target)
    }
  }

  /** Forward one activation target to the page poll and raise DSH. */
  deliverClick(target) {
    if (typeof target.sessionId === 'string') {
      try {
        this.onClick({ sessionId: target.sessionId })
      } catch (error) {
        this.warn(`click callback failed: ${error instanceof Error ? error.message : String(error)}`)
      }
    }
    this.triggerFocus()
  }

  /**
   * Show one native toast.
   * @param {{ title?: string, body?: string, target?: object }} notification - content and click target.
   * @returns {Promise<{ ok: boolean, error?: string }>} display outcome.
   */
  async show(notification) {
    if (!this.isSupported()) return { ok: false, error: 'not-supported' }
    const ready = await this.ensureReady()
    if (!ready.ok) return ready

    const target = copyTarget(notification?.target)
    const sessionId = validSessionId(target.sessionId) ? target.sessionId : ''
    const launch = sessionId === ''
      ? `${WINDOWS_PROTOCOL}://open`
      : `${WINDOWS_PROTOCOL}://open?session=${encodeURIComponent(sessionId)}`
    const payload = Buffer.from(JSON.stringify({
      aumid: this.aumid,
      title: truncate(notification?.title, 200) || 'DSH',
      body: truncate(notification?.body, 1800),
      launch,
    }), 'utf8').toString('base64')

    try {
      const result = await this.run(this.powershell, [
        '-NoProfile',
        '-NonInteractive',
        '-ExecutionPolicy',
        'Bypass',
        '-File',
        this.scripts.toast,
        '-Payload',
        payload,
      ], this.execOptions(TOAST_TIMEOUT_MS))
      if (!/toast shown/i.test(result?.stdout ?? '')) {
        this.warn('toast helper did not confirm display')
        return { ok: false, error: 'toast-failed' }
      }
      return { ok: true }
    } catch (error) {
      this.warn(`toast helper failed: ${error instanceof Error ? error.message : String(error)}`)
      return { ok: false, error: 'toast-failed' }
    }
  }

  /** Register the toast app and start its warm activator once. */
  ensureReady() {
    if (!this.isSupported()) return Promise.resolve({ ok: false, error: 'not-supported' })
    if (this.disposed) return Promise.resolve({ ok: false, error: 'toast-setup-failed' })
    if (this.ready !== undefined) return this.ready
    this.ready = this.prepare().then(
      (result) => {
        if (!result.ok) {
          this.ready = undefined
          this.stopWarmActivator()
        }
        return result
      },
      (error) => {
        this.ready = undefined
        this.stopWarmActivator()
        this.warn(`windows notification setup failed: ${error instanceof Error ? error.message : String(error)}`)
        return { ok: false, error: 'toast-setup-failed' }
      },
    )
    return this.ready
  }

  /** Prepare the inbox, copy the stable activator, register COM, warm the server. */
  async prepare() {
    if (this.disposed) return { ok: false, error: 'toast-setup-failed' }
    try {
      this.startInbox()
      if (!this.inboxStarted) throw new Error('activation inbox is unavailable')
      copyFileSync(this.scripts.activator, this.activatorPath())
      // Start the server before registration so it is ready by the time the
      // toast can be clicked; the registered command remains the fallback.
      this.startWarmActivator()
      await this.registerApp()
      if (this.disposed) {
        this.stopWarmActivator()
        return { ok: false, error: 'toast-setup-failed' }
      }
      return { ok: true }
    } catch (error) {
      this.warn(`windows notification setup failed: ${describeError(error)}`)
      return { ok: false, error: 'toast-setup-failed' }
    }
  }

  /** Register this channel's AUMID, COM activator, and app icon for the current user. */
  async registerApp() {
    // The old protocol handler pointed into the installed package and was not
    // reached reliably from a toast on Windows 10/11. Remove the stale key so
    // old links cannot open a missing script after the helper files are gone.
    try {
      await this.run('reg', ['delete', `HKCU\\Software\\Classes\\${WINDOWS_PROTOCOL}`, '/f'], this.execOptions(SETUP_TIMEOUT_MS))
    } catch {
      // A fresh profile has no legacy key.
    }
    const appKey = `HKCU\\Software\\Classes\\AppUserModelId\\${this.aumid}`
    const clsidKey = `HKCU\\Software\\Classes\\CLSID\\${this.clsid}\\LocalServer32`
    const commands = [
      ['add', appKey, '/v', 'DisplayName', '/d', this.displayName, '/f'],
      ['add', appKey, '/v', 'CustomActivator', '/d', this.clsid, '/f'],
    ]
    if (existsSync(this.iconPath)) {
      commands.push(['add', appKey, '/v', 'IconUri', '/d', this.iconPath, '/f'])
    }
    commands.push(['add', clsidKey, '/ve', '/d', this.serverCommand(), '/f'])
    for (const args of commands) {
      try {
        await this.run('reg', args, this.execOptions(SETUP_TIMEOUT_MS))
      } catch (error) {
        throw new Error(`reg ${args[1]} failed: ${describeError(error)}`)
      }
    }
  }

  /** Whether `conhost --headless` can hide a console that DcomLaunch would show. */
  hasHeadlessConhost() {
    return existsSync(this.conhostPath)
  }

  /** Command line stored under the activator CLSID for cold activations. */
  serverCommand() {
    return this.activatorCommand([])
  }

  /** Quote the PowerShell activator invocation, optionally under a headless console. */
  activatorCommand(extraArgs) {
    const args = [
      '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
      '-File', `"${this.activatorPath()}"`,
      '-ActionDir', `"${this.actionsPath()}"`,
      ...extraArgs,
    ]
    const ps = this.hasHeadlessConhost()
      ? `"${this.conhostPath}" --headless "${this.powershell}"`
      : `"${this.powershell}" -WindowStyle Hidden`
    return `${ps} ${args.join(' ')}`
  }

  /** Start a hidden activator that follows this Host process. */
  startWarmActivator() {
    if (this.warm !== undefined && this.warm.killed !== true) return
    const extra = ['-WatchPid', String(process.pid)]
    let command
    let args
    if (this.hasHeadlessConhost()) {
      command = this.conhostPath
      args = ['--headless', this.powershell, ...this.activatorArgs(extra)]
    } else {
      command = this.powershell
      args = ['-WindowStyle', 'Hidden', ...this.activatorArgs(extra)]
    }
    try {
      const child = this.spawnProcess(command, args, { windowsHide: true, stdio: 'ignore' })
      this.warm = child
      child?.on?.('exit', () => { if (this.warm === child) this.warm = undefined })
      child?.on?.('error', () => { if (this.warm === child) this.warm = undefined })
      child?.unref?.()
    } catch (error) {
      this.warm = undefined
      this.warn(`could not start the toast activator: ${describeError(error)}`)
    }
  }

  /** Arguments of the warm activator invocation. */
  activatorArgs(extraArgs = []) {
    return [
      '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
      '-File', this.activatorPath(),
      '-ActionDir', this.actionsPath(),
      ...extraArgs,
    ]
  }

  /** Stop the warm activator; the registry command remains for later clicks. */
  stopWarmActivator() {
    const child = this.warm
    this.warm = undefined
    if (child === undefined || child === null) return
    if (this.hasHeadlessConhost() && typeof child.pid === 'number') {
      try {
        void Promise.resolve(this.run('taskkill', ['/PID', String(child.pid), '/T', '/F'], this.execOptions(KILL_TIMEOUT_MS))).catch(() => {})
      } catch {}
    }
    try {
      child.kill?.()
    } catch {}
  }

  /**
   * Stop the inbox watcher and warm activator. The COM registration and the
   * stable activator copy stay so clicks on existing toasts still reach DSH.
   */
  async dispose() {
    if (this.disposed) return
    this.disposed = true
    this.ready = undefined
    this.stopInbox()
    if (!this.isSupported()) return
    this.stopWarmActivator()
    try {
      rmSync(this.statePath(), { force: true })
    } catch {}
  }

  /**
   * Remove this channel's per-user registration and local files. The next
   * Windows notification prepares them again while the component stays active.
   * @returns {Promise<{ ok: boolean, error?: string }>} cleanup outcome.
   */
  async unregister() {
    if (!this.isSupported()) return { ok: false, error: 'not-supported' }
    this.ready = undefined
    this.stopWarmActivator()
    this.stopInbox()
    const keys = [
      `HKCU\\Software\\Classes\\AppUserModelId\\${this.aumid}`,
      `HKCU\\Software\\Classes\\CLSID\\${this.clsid}`,
      `HKCU\\Software\\Classes\\${WINDOWS_PROTOCOL}`,
    ]
    let ok = true
    for (const key of keys) {
      try {
        await this.run('reg', ['delete', key, '/f'], this.execOptions(SETUP_TIMEOUT_MS))
      } catch {
        // A missing key is already the desired end state.
      }
      try {
        await this.run('reg', ['query', key], this.execOptions(SETUP_TIMEOUT_MS))
        ok = false
      } catch {
        // The key is gone.
      }
    }
    try {
      rmSync(this.stateDir, { recursive: true, force: true })
    } catch (error) {
      ok = false
      this.warn(`could not remove the toast state directory: ${describeError(error)}`)
    }
    return ok ? { ok: true } : { ok: false, error: 'cleanup-failed' }
  }

  /** Call the focus helper without letting a rejection escape. */
  triggerFocus() {
    try {
      const result = this.focus()
      if (result !== null && typeof result === 'object' && typeof result.catch === 'function') result.catch(() => {})
    } catch {
      // Focus is best effort; the session still opens.
    }
  }

  /** Options shared by every external command. */
  execOptions(timeout) {
    return {
      windowsHide: true,
      timeout,
      maxBuffer: 256 * 1024,
      encoding: 'utf8',
    }
  }

  /** Log one diagnostic without leaking notification content. */
  warn(message) {
    this.logger?.warn?.(`notify-local: ${message}`)
  }
}

function describeError(error) {
  if (error instanceof Error) {
    const detail = typeof error.stderr === 'string' && error.stderr.trim() !== '' ? error.stderr.trim() : error.message
    return detail.replace(/\s+/gu, ' ').slice(0, 240)
  }
  return String(error).replace(/\s+/gu, ' ').slice(0, 240)
}
