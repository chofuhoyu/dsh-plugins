/**
 * Bring the running DSH Desktop window to the foreground after a notification
 * click. The renderer's window.focus() is the first attempt; this second
 * attempt can restore a minimized window because it runs outside the page's
 * user-activation rules.
 *
 * DSH Desktop registers the `dsh://` protocol and handles `dsh://open` by
 * restoring, showing, and focusing its primary window. Launching that address
 * therefore works on macOS and Windows without attaching to Electron's private
 * main-process APIs.
 */

import { spawn } from 'node:child_process'

function launch(spawnProcess, command, args) {
  return new Promise((resolve) => {
    let settled = false
    const settle = (result) => {
      if (settled) return
      settled = true
      resolve(result)
    }
    let child
    try {
      child = spawnProcess(command, args, { detached: true, stdio: 'ignore', windowsHide: true })
    } catch {
      settle({ ok: false, error: 'focus-failed' })
      return
    }
    child?.once?.('error', () => { settle({ ok: false, error: 'focus-failed' }) })
    child?.once?.('spawn', () => {
      child.unref?.()
      settle({ ok: true })
    })
  })
}

/**
 * Ask DSH Desktop to raise its primary window.
 * @param {{ platform?: NodeJS.Platform, spawnProcess?: typeof spawn }} [options] - platform and launcher overrides for tests.
 * @returns {Promise<{ ok: boolean, error?: string }>} launch result.
 */
export function focusPrimaryWindow(options = {}) {
  const platform = options.platform ?? process.platform
  const spawnProcess = options.spawnProcess ?? spawn
  if (platform === 'darwin') return launch(spawnProcess, 'open', ['dsh://open'])
  if (platform === 'win32') {
    const shell = process.env.ComSpec ?? 'cmd.exe'
    return launch(spawnProcess, shell, ['/d', '/c', 'start', '', 'dsh://open'])
  }
  return Promise.resolve({ ok: false, error: 'unsupported-platform' })
}
