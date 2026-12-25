/**
 * Windows native toast bridge.
 *
 * Windows displays a toast under the app identity registered by a Start Menu
 * shortcut. Electron's default AppUserModelID can differ from the shortcut
 * written by the NSIS installer, so this bridge sends the notification through
 * PowerShell and WinRT with the installed app's AUMID. Clicking the toast
 * activates a small
 * `dsh-notify-local:` protocol handler that posts the session target back to
 * a loopback server; the normal page long-poll opens the session.
 */

import { execFile } from 'node:child_process'
import { randomBytes, timingSafeEqual } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { mkdir, rename, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { focusPrimaryWindow } from './focus.js'
import { copyTarget, truncate, validSessionId } from './util.js'

/** Protocol registered for click activation from the native toast. */
export const WINDOWS_PROTOCOL = 'dsh-notify-local'

const DEFAULT_AUMID = 'com.deepseek.dsh'
const MAX_BODY_BYTES = 16 * 1024
const TOAST_TIMEOUT_MS = 15_000
const SETUP_TIMEOUT_MS = 15_000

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

function resolveDesktopAumid() {
  try {
    const manifest = JSON.parse(readFileSync(join(dirname(process.execPath), 'resources', 'app.asar', 'package.json'), 'utf8'))
    if (typeof manifest.dshDesktopAppId === 'string' && manifest.dshDesktopAppId !== '') return manifest.dshDesktopAppId
  } catch {
    // Not running inside the packaged Desktop shell.
  }
  return DEFAULT_AUMID
}

function defaultStateDir() {
  const base = process.env.LOCALAPPDATA ?? join(homedir(), 'AppData', 'Local')
  return join(base, 'dsh-notify-local')
}

function defaultPowershell() {
  const root = process.env.SystemRoot
  return root === undefined
    ? 'powershell.exe'
    : join(root, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
}

function tokenMatches(actual, expected) {
  if (typeof actual !== 'string' || typeof expected !== 'string') return false
  const first = Buffer.from(actual, 'utf8')
  const second = Buffer.from(expected, 'utf8')
  return first.length === second.length && timingSafeEqual(first, second)
}

/** Native toast sender and click bridge for Windows. */
export class WindowsNativeToasts {
  /**
   * @param {{ platform?: NodeJS.Platform, aumid?: string, onClick?: (target: object) => void, focus?: () => unknown, logger?: object, run?: Function }} [options] - platform, callbacks, and test seams.
   */
  constructor(options = {}) {
    this.platform = options.platform ?? process.platform
    this.aumid = options.aumid
    this.onClick = options.onClick ?? (() => {})
    this.focus = options.focus ?? focusPrimaryWindow
    this.logger = options.logger
    this.run = options.run ?? runExecFile
    this.powershell = options.powershell ?? defaultPowershell()
    this.stateDir = options.stateDir ?? defaultStateDir()
    this.scripts = {
      toast: options.toastScript ?? fileURLToPath(new URL('./windows-toast.ps1', import.meta.url)),
      register: options.registerScript ?? fileURLToPath(new URL('./windows-register.ps1', import.meta.url)),
      vbs: options.clickWrapper ?? fileURLToPath(new URL('./windows-click.vbs', import.meta.url)),
    }
    this.server = undefined
    this.port = undefined
    this.token = undefined
    this.ready = undefined
    this.resolvedAumid = undefined
    this.disposed = false
  }

  /** Whether this host runs on Windows. */
  isSupported() {
    return this.platform === 'win32'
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
      ? 'dsh://open'
      : `${WINDOWS_PROTOCOL}://open?session=${encodeURIComponent(sessionId)}`
    const payload = Buffer.from(JSON.stringify({
      aumid: this.resolvedAumid ??= this.aumid ?? resolveDesktopAumid(),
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

  /** Start the loopback click server and protocol registration once. */
  ensureReady() {
    if (!this.isSupported()) return Promise.resolve({ ok: false, error: 'not-supported' })
    if (this.disposed) return Promise.resolve({ ok: false, error: 'toast-setup-failed' })
    if (this.ready !== undefined) return this.ready
    this.ready = this.prepare().then(
      (result) => {
        if (!result.ok) this.ready = undefined
        return result
      },
      (error) => {
        this.ready = undefined
        this.warn(`windows notification setup failed: ${error instanceof Error ? error.message : String(error)}`)
        return { ok: false, error: 'toast-setup-failed' }
      },
    )
    return this.ready
  }

  /** Launch the click server, write its state, and register its protocol. */
  async prepare() {
    const token = randomBytes(24).toString('hex')
    const started = await this.startServer(token)
    if (this.disposed) {
      await closeServer(started.server)
      return { ok: false, error: 'toast-setup-failed' }
    }
    this.server = started.server
    this.port = started.port
    this.token = token
    try {
      await this.writeState(started.port, token)
      const registered = await this.registerProtocol()
      if (!registered.ok) throw new Error('protocol registration failed')
      return { ok: true }
    } catch (error) {
      this.warn(`windows notification setup failed: ${error instanceof Error ? error.message : String(error)}`)
      await this.stop()
      return { ok: false, error: 'toast-setup-failed' }
    }
  }

  /** Stop the click server, remove its state file, and keep the protocol registration. */
  async dispose() {
    if (this.disposed) return
    this.disposed = true
    this.ready = undefined
    if (!this.isSupported()) return
    await this.stop()
  }

  /** Close the loopback listener and clear this activation's state. */
  async stop() {
    const server = this.server
    this.server = undefined
    this.port = undefined
    this.token = undefined
    await closeServer(server)
    await rm(this.statePath(), { force: true }).catch(() => {})
  }

  /** Start the loopback click listener on an ephemeral port. */
  startServer(token) {
    return new Promise((resolve, reject) => {
      let listening = false
      const server = createServer((request, response) => {
        void this.handleRequest(request, response, token).catch(() => {
          this.respond(response, 500, { ok: false, code: 'internal-error' })
        })
      })
      server.on('error', (error) => {
        if (!listening) {
          reject(error)
          return
        }
        this.warn(`click server error: ${error instanceof Error ? error.message : String(error)}`)
      })
      server.once('listening', () => {
        listening = true
        const address = server.address()
        if (address === null || typeof address === 'string') {
          void closeServer(server)
          reject(new Error('click server has no TCP address'))
          return
        }
        resolve({ server, port: address.port })
      })
      server.listen(0, '127.0.0.1')
    })
  }

  /** Verify a protocol click and route its session target to the page poll. */
  async handleRequest(request, response, token) {
    let url
    try {
      url = new URL(request.url ?? '/', 'http://127.0.0.1')
    } catch {
      this.respond(response, 400, { ok: false, code: 'bad-request' })
      return
    }
    if (request.method !== 'POST' || url.pathname !== '/click') {
      this.respond(response, 404, { ok: false, code: 'not-found' })
      return
    }
    if (!tokenMatches(url.searchParams.get('token'), token)) {
      this.respond(response, 403, { ok: false, code: 'forbidden' })
      return
    }
    const essence = (request.headers['content-type'] ?? '').split(';', 1)[0].trim().toLowerCase()
    if (essence !== 'application/json') {
      this.respond(response, 415, { ok: false, code: 'unsupported-media-type' })
      return
    }
    const chunks = []
    let size = 0
    for await (const chunk of request) {
      size += chunk.length
      if (size > MAX_BODY_BYTES) {
        this.respond(response, 413, { ok: false, code: 'payload-too-large' })
        request.destroy()
        return
      }
      chunks.push(chunk)
    }
    let value
    try {
      value = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')
    } catch {
      this.respond(response, 400, { ok: false, code: 'bad-request' })
      return
    }
    const sessionId = value?.sessionId
    if (!validSessionId(sessionId)) {
      this.respond(response, 400, { ok: false, code: 'invalid-session' })
      return
    }
    try {
      this.onClick({ sessionId })
    } catch (error) {
      this.warn(`click callback failed: ${error instanceof Error ? error.message : String(error)}`)
    }
    this.triggerFocus()
    this.respond(response, 202, { ok: true })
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

  /** Write the current loopback port and token for the protocol helper. */
  async writeState(port, token) {
    const path = this.statePath()
    await mkdir(dirname(path), { recursive: true })
    const temporary = `${path}.${process.pid}.tmp`
    await writeFile(temporary, JSON.stringify({ version: 1, port, token }), { encoding: 'utf8', mode: 0o600 })
    await rename(temporary, path)
  }

  /** Path of the state file shared with windows-click.ps1. */
  statePath() {
    return join(this.stateDir, 'state.json')
  }

  /** Register the click protocol under the current user. */
  async registerProtocol() {
    try {
      const result = await this.run(this.powershell, [
        '-NoProfile',
        '-NonInteractive',
        '-ExecutionPolicy',
        'Bypass',
        '-File',
        this.scripts.register,
        '-Scheme',
        WINDOWS_PROTOCOL,
        '-VbsPath',
        this.scripts.vbs,
      ], this.execOptions(SETUP_TIMEOUT_MS))
      if (!/protocol registered/i.test(result?.stdout ?? '')) {
        this.warn('protocol registration did not confirm')
        return { ok: false }
      }
      return { ok: true }
    } catch (error) {
      this.warn(`protocol registration failed: ${error instanceof Error ? error.message : String(error)}`)
      return { ok: false }
    }
  }

  /** Options shared by every PowerShell helper call. */
  execOptions(timeout) {
    return {
      windowsHide: true,
      timeout,
      maxBuffer: 256 * 1024,
      encoding: 'utf8',
    }
  }

  /** Send one local JSON response. */
  respond(response, status, body) {
    if (response.writableEnded || response.headersSent) return
    const text = JSON.stringify(body)
    response.writeHead(status, {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'content-length': Buffer.byteLength(text),
    })
    response.end(text)
  }

  /** Log one diagnostic without leaking notification content or the token. */
  warn(message) {
    this.logger?.warn?.(`notify-local: ${message}`)
  }
}

function closeServer(server) {
  if (server === undefined) return Promise.resolve()
  return new Promise((resolve) => {
    server.close(() => resolve())
    server.closeAllConnections?.()
  })
}
