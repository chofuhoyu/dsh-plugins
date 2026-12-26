/**
 * Preview-only layout scenario for the dsh-notify Bark settings page.
 *
 * prepare() runs in the preview runner before DSH starts. It binds a plain TCP
 * listener on an ephemeral loopback port and substitutes that port into the
 * scenario patch, so the Bark channel's `server` points at the listener. After
 * a short delay the listener ends every connection during the TLS handshake,
 * which reproduces the long "fetch failed: Client network socket
 * disconnected..." message and leaves the "Sending…" state observable,
 * without contacting Bark or any other external address.
 */
import { createServer } from 'node:net'

const listeners = (globalThis.__dshPreviewBarkListeners ??= new Map())

/** Hold each connection briefly so the page's "Sending…" state is visible. */
const FAILURE_DELAY_MS = 400

/**
 * Stop a fake endpoint without waiting on half-closed TLS sockets.
 *
 * A client that gives up during the handshake can leave its socket open, and
 * net.Server#close only calls back once every connection has ended. Awaiting
 * that callback would block the next activation forever.
 */
function release(entry) {
  for (const [socket, timer] of entry.sockets) {
    clearTimeout(timer)
    socket.destroy()
  }
  entry.sockets.clear()
  if (entry.server.listening) entry.server.close()
}

async function listen() {
  const sockets = new Map()
  const server = createServer((socket) => {
    const timer = setTimeout(() => {
      if (!socket.destroyed) socket.end()
    }, FAILURE_DELAY_MS)
    sockets.set(socket, timer)
    socket.once('close', () => {
      clearTimeout(timer)
      sockets.delete(socket)
    })
  })
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  return { server, sockets }
}

export async function prepare(context) {
  // The runner activates one scenario at a time. Release every previous fake
  // endpoint so reactivating this scenario cannot strand it on a dead socket.
  for (const [key, entry] of listeners) {
    listeners.delete(key)
    release(entry)
  }
  const entry = await listen()
  listeners.set(context.scenarioDir, entry)
  const { server } = entry
  const { port } = server.address()
  const patch = context.manifest.patch ?? []
  for (const item of patch) {
    if (item?.id === 'notify-bark' && item.config !== null && typeof item.config === 'object') {
      item.config.server = `https://127.0.0.1:${port}`
    }
  }
  context.log(`fake Bark endpoint: https://127.0.0.1:${port}`)
}

export default function apply(preview) {
  preview.log('Bark feedback preview is ready; the fake endpoint closes every TLS connection.')
}
