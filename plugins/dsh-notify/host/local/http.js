/**
 * Authenticated page routes for the local notification channel: the delivery
 * long-poll, acknowledgement, focus state, and the best-effort Desktop window
 * activation. Everything runs below `/api`, so Connection admits only the owner
 * peer.
 */

import { focusPrimaryWindow } from './focus.js'
import { copyTarget, truncate } from './util.js'

/** Route prefix of the local notification channel. */
export const LOCAL_ROUTE_PREFIX = '/api/notify-local'

const CLIENT_ID = /^[A-Za-z0-9_-]{1,64}$/
const MAX_BODY_BYTES = 16 * 1024

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  })
}

function empty() {
  return new Response(null, { status: 204, headers: { 'cache-control': 'no-store' } })
}

async function readJson(request) {
  const essence = (request.headers.get('content-type') ?? '').split(';', 1)[0]?.trim().toLowerCase()
  if (essence !== 'application/json') {
    return { ok: false, response: json({ ok: false, code: 'unsupported-media-type', message: 'content-type must be application/json' }, 415) }
  }
  let text
  try {
    text = await request.text()
  } catch {
    return { ok: false, response: json({ ok: false, code: 'bad-request', message: 'request body is unreadable' }, 400) }
  }
  if (Buffer.byteLength(text, 'utf8') > MAX_BODY_BYTES) {
    return { ok: false, response: json({ ok: false, code: 'payload-too-large', message: `request body exceeds ${MAX_BODY_BYTES} bytes` }, 413) }
  }
  try {
    return { ok: true, value: text === '' ? {} : JSON.parse(text) }
  } catch {
    return { ok: false, response: json({ ok: false, code: 'bad-request', message: 'request body must be valid JSON' }, 400) }
  }
}

async function guard(handler) {
  try {
    return await handler()
  } catch (error) {
    return json({ ok: false, code: 'internal-error', message: error instanceof Error ? error.message : String(error) }, 500)
  }
}

function stateFromQuery(search) {
  return {
    visible: search.get('visible') === '1',
    focused: search.get('focused') === '1',
    permission: search.get('permission') ?? 'unsupported',
    desktop: search.get('desktop') === '1',
  }
}

function stateFromBody(value) {
  return {
    visible: value.visible === true,
    focused: value.focused === true,
    permission: typeof value.permission === 'string' ? value.permission : 'unsupported',
    desktop: value.desktop === true,
  }
}

/**
 * Build the local channel's route table.
 * @param {import('./notifier.js').LocalNotifier} notifier - delivery broker.
 * @param {{ focus?: typeof focusPrimaryWindow, windows?: { show: (payload: object) => Promise<object>, unregister?: () => Promise<object> } }} [options] - focus and Windows toast overrides for tests.
 * @returns {Array<object>} Connection fetch routes.
 */
export function createLocalRoutes(notifier, options = {}) {
  const focus = options.focus ?? focusPrimaryWindow
  const windows = options.windows

  const poll = async (request) => {
    const search = new URL(request.url).searchParams
    const client = search.get('client') ?? ''
    if (!CLIENT_ID.test(client)) {
      return json({ ok: false, code: 'invalid-client', message: 'client must be 1-64 letters, digits, underscores or hyphens' }, 400)
    }
    const delivery = await notifier.poll(client, stateFromQuery(search), request.signal)
    if (delivery === null) return empty()
    if (delivery.click !== undefined) return json({ ok: true, click: delivery.click })
    return json({ ok: true, id: delivery.id, notification: delivery.notification })
  }

  const ack = async (request) => {
    const body = await readJson(request)
    if (!body.ok) return body.response
    const value = body.value
    if (typeof value.client !== 'string' || !CLIENT_ID.test(value.client)) {
      return json({ ok: false, code: 'invalid-client', message: 'client must be 1-64 letters, digits, underscores or hyphens' }, 400)
    }
    if (typeof value.id !== 'string' || value.id === '') {
      return json({ ok: false, code: 'invalid-id', message: 'id must be a non-empty string' }, 400)
    }
    if (typeof value.ok !== 'boolean') {
      return json({ ok: false, code: 'invalid-result', message: 'ok must be true or false' }, 400)
    }
    const result = notifier.ack(value.client, value.id, value.ok, value.error)
    if (result.ok !== true) return json({ ok: false, code: result.error ?? 'client-mismatch' }, 409)
    return json({ ok: true, settled: result.settled === true })
  }

  const state = async (request) => {
    const body = await readJson(request)
    if (!body.ok) return body.response
    const value = body.value
    if (typeof value.client !== 'string' || !CLIENT_ID.test(value.client)) {
      return json({ ok: false, code: 'invalid-client', message: 'client must be 1-64 letters, digits, underscores or hyphens' }, 400)
    }
    return json({ ok: true, updated: notifier.updateState(value.client, stateFromBody(value)) })
  }

  const focusRoute = async (request) => {
    const body = await readJson(request)
    if (!body.ok) return body.response
    if (body.value.desktop !== true) {
      return json({ ok: false, code: 'not-desktop', message: 'desktop must be true' }, 400)
    }
    const result = await focus()
    return json({
      ok: result?.ok === true,
      ...(typeof result?.error === 'string' ? { error: result.error } : {}),
    })
  }

  const toastRoute = async (request) => {
    const body = await readJson(request)
    if (!body.ok) return body.response
    if (windows === undefined) return json({ ok: false, error: 'not-supported' })
    const value = body.value
    const payload = {
      title: truncate(typeof value.title === 'string' ? value.title : '', 200),
      body: truncate(typeof value.body === 'string' ? value.body : '', 1800),
      target: copyTarget(value.target),
    }
    if (payload.title === '') return json({ ok: false, error: 'toast-failed' })
    const result = await windows.show(payload)
    if (result?.ok === true) return json({ ok: true })
    return json({
      ok: false,
      error: typeof result?.error === 'string' && result.error !== '' ? result.error : 'toast-failed',
    })
  }

  const windowsCleanupRoute = async (request) => {
    const body = await readJson(request)
    if (!body.ok) return body.response
    if (windows === undefined || typeof windows.unregister !== 'function') {
      return json({ ok: false, error: 'not-supported' })
    }
    try {
      const result = await windows.unregister()
      if (result?.ok === true) return json({ ok: true })
      return json({
        ok: false,
        error: typeof result?.error === 'string' && result.error !== '' ? result.error : 'cleanup-failed',
      })
    } catch (error) {
      return json({
        ok: false,
        error: error instanceof Error ? error.message : 'cleanup-failed',
      })
    }
  }

  return [
    {
      path: `${LOCAL_ROUTE_PREFIX}/poll`,
      methods: ['GET'],
      requestBody: 'buffered',
      fetch: request => guard(() => poll(request)),
    },
    {
      path: `${LOCAL_ROUTE_PREFIX}/ack`,
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: request => guard(() => ack(request)),
    },
    {
      path: `${LOCAL_ROUTE_PREFIX}/state`,
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: request => guard(() => state(request)),
    },
    {
      path: `${LOCAL_ROUTE_PREFIX}/focus`,
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: request => guard(() => focusRoute(request)),
    },
    {
      path: `${LOCAL_ROUTE_PREFIX}/toast`,
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: request => guard(() => toastRoute(request)),
    },
    {
      path: `${LOCAL_ROUTE_PREFIX}/windows-cleanup`,
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: request => guard(() => windowsCleanupRoute(request)),
    },
  ]
}
