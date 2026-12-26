/**
 * Preview-only check of the Windows toast activation inbox.
 *
 * No toast is shown and no registry entry is written: the scenario constructs
 * the real bridge with its platform forced to win32, a private state directory
 * inside the preview DSH home, and a no-op focus callback. Writing one
 * activation file must reach onClick with the session id from the URI and
 * raise focus once. This exercises the click half that replaced the broken
 * protocol handler, without producing a real OS notification.
 */

import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const wait = ms => new Promise(resolve => setTimeout(resolve, ms))

async function until(predicate, message, timeoutMs = 5000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (predicate()) return
    await wait(20)
  }
  if (!predicate()) throw new Error(message)
}

export default async function apply(preview) {
  const moduleUrl = pathToFileURL(join(preview.pluginDir, 'host', 'local', 'windows.js')).href
  const { WINDOWS_PROTOCOL, WindowsNativeToasts } = await import(moduleUrl)

  const stateDir = join(preview.dshHome, 'local-notify-click')
  const actions = join(stateDir, 'actions')
  await mkdir(actions, { recursive: true })

  const clicks = []
  let focused = 0
  const bridge = new WindowsNativeToasts({
    platform: 'win32',
    stateDir,
    pollMs: 20,
    conhostPath: join(stateDir, 'no-conhost.exe'),
    onClick: target => { clicks.push(target) },
    focus: () => { focused += 1 },
  })
  preview.cleanup(() => bridge.dispose())

  const sessionId = 'preview-session-1'
  const activation = `${WINDOWS_PROTOCOL}://open?session=${encodeURIComponent(sessionId)}`
  await writeFile(join(actions, '001-preview-activation'), activation)

  await until(() => clicks.length === 1, 'the activation inbox did not deliver a click')
  if (clicks[0]?.sessionId !== sessionId) {
    throw new Error(`unexpected session target: ${JSON.stringify(clicks[0])}`)
  }
  await until(() => focused === 1, 'the activation inbox did not raise focus')
  if (focused !== 1) {
    throw new Error(`unexpected focus count: ${focused}`)
  }
  preview.log(`activation delivered for session ${clicks[0].sessionId}`)
}
