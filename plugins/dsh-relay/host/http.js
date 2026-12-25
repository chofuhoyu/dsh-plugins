/**
 * Authenticated page routes for the relay settings and the session-panel link
 * controls. Everything runs below `/api`, so Connection admits only the owner
 * peer; the pages themselves live on the same origin.
 */

/** Shared route prefix; the client resolves the same relative path. */
export const ROUTE_PREFIX = '/api/relay'

const MAX_BODY_BYTES = 64 * 1024

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  })
}

async function readJson(request) {
  const essence = (request.headers.get('content-type') ?? '').split(';', 1)[0]?.trim().toLowerCase()
  if (essence !== 'application/json') {
    return { ok: false, response: json({ code: 'unsupported-media-type', message: 'content-type must be application/json' }, 415) }
  }
  let text
  try {
    text = await request.text()
  } catch {
    return { ok: false, response: json({ code: 'bad-request', message: 'request body is unreadable' }, 400) }
  }
  if (Buffer.byteLength(text, 'utf8') > MAX_BODY_BYTES) {
    return { ok: false, response: json({ code: 'payload-too-large', message: `request body exceeds ${MAX_BODY_BYTES} bytes` }, 413) }
  }
  try {
    return { ok: true, value: text === '' ? {} : JSON.parse(text) }
  } catch {
    return { ok: false, response: json({ code: 'bad-request', message: 'request body must be valid JSON' }, 400) }
  }
}

async function guard(handler) {
  try {
    return await handler()
  } catch (error) {
    return json({ code: 'internal-error', message: error instanceof Error ? error.message : String(error) }, 500)
  }
}

function relayError(error, fallbackStatus = 400) {
  const code = typeof error?.code === 'string' ? error.code : 'relay-error'
  const status = code === 'offline' ? 503 : code === 'unauthorized' || code === 'revoked' ? 403 : fallbackStatus
  return json({ code, message: error instanceof Error ? error.message : String(error) }, status)
}

/**
 * Build the route table for one relay bridge.
 * @param {import('@deepseek-ai/cordis').Context} ctx - plugin context.
 * @param {import('./relay.js').RelayBridge} relay - active relay bridge.
 * @returns {Array<object>} Connection fetch routes.
 */
export function createRelayRoutes(ctx, relay) {
  const status = async () => json({ ok: true, status: await relay.status() })

  const pair = async (request) => {
    const body = await readJson(request)
    if (!body.ok) return body.response
    try {
      return json({ ok: true, status: await relay.pair(body.value?.code, body.value?.relayUrl ?? relay.config.relayUrl) })
    } catch (error) {
      ctx.logger.warn(`relay: pairing failed: ${error instanceof Error ? error.message : String(error)}`)
      return relayError(error)
    }
  }

  const unpair = async () => {
    try { return json({ ok: true, status: await relay.unpair() }) } catch (error) { return relayError(error) }
  }

  const reconnect = async () => {
    try { return json({ ok: true, status: await relay.reconnect() }) } catch (error) { return relayError(error) }
  }

  const sessionLink = async (request) => {
    const sessionId = new URL(request.url, 'http://local').searchParams.get('sessionId') ?? ''
    if (sessionId === '' || sessionId.length > 256) return json({ code: 'bad-request', message: 'sessionId is required' }, 400)
    try {
      return json({ ok: true, ...await relay.ensureLink(sessionId) })
    } catch (error) {
      return relayError(error)
    }
  }

  const sessionReset = async (request) => {
    const body = await readJson(request)
    if (!body.ok) return body.response
    const sessionId = typeof body.value?.sessionId === 'string' ? body.value.sessionId : ''
    if (sessionId === '' || sessionId.length > 256) return json({ code: 'bad-request', message: 'sessionId is required' }, 400)
    try {
      return json({ ok: true, ...await relay.resetLink(sessionId) })
    } catch (error) {
      return relayError(error)
    }
  }

  return [
    {
      path: `${ROUTE_PREFIX}/status`,
      methods: ['GET'],
      requestBody: 'buffered',
      fetch: () => guard(() => status()),
    },
    {
      path: `${ROUTE_PREFIX}/pair`,
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: request => guard(() => pair(request)),
    },
    {
      path: `${ROUTE_PREFIX}/unpair`,
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: () => guard(() => unpair()),
    },
    {
      path: `${ROUTE_PREFIX}/reconnect`,
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: () => guard(() => reconnect()),
    },
    {
      path: `${ROUTE_PREFIX}/session-link`,
      methods: ['GET'],
      requestBody: 'buffered',
      fetch: request => guard(() => sessionLink(request)),
    },
    {
      path: `${ROUTE_PREFIX}/session-link/reset`,
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: request => guard(() => sessionReset(request)),
    },
  ]
}
