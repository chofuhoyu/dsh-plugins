/**
 * Preview-only layout scenario for the dsh-notify Bark settings page.
 *
 * prepare() runs in the preview runner before DSH starts. It binds a plain TCP
 * listener on an ephemeral loopback port and substitutes that port into the
 * scenario patch, so the Bark channel's `server` points at the listener. The
 * listener ends every connection during the TLS handshake, which reproduces
 * the long "fetch failed: Client network socket disconnected..." message
 * without contacting Bark or any other external address.
 */
import { createServer } from 'node:net'

const listeners = (globalThis.__dshPreviewBarkListeners ??= new Map())

function close(server) {
  return new Promise((resolve) => {
    server.close(() => resolve())
  })
}

async function listen() {
  const server = createServer((socket) => { socket.end() })
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  return server
}

export async function prepare(context) {
  const previous = listeners.get(context.scenarioDir)
  if (previous !== undefined) {
    listeners.delete(context.scenarioDir)
    await close(previous)
  }
  const server = await listen()
  const { port } = server.address()
  listeners.set(context.scenarioDir, server)
  const patch = context.manifest.patch ?? []
  for (const entry of patch) {
    if (entry?.id === 'notify-bark' && entry.config !== null && typeof entry.config === 'object') {
      entry.config.server = `https://127.0.0.1:${port}`
    }
  }
  context.log(`fake Bark endpoint: https://127.0.0.1:${port}`)
}

export default function apply(preview) {
  preview.log('Bark feedback preview is ready; the fake endpoint closes every TLS connection.')
}
