import { renderPreviewControlPage } from './page.mjs'

const JSON_BODY_LIMIT = 64 * 1024

function messageOf(error) {
  return error instanceof Error ? error.message : String(error)
}

export function isPreviewControlPath(pathname) {
  return pathname === '/__preview' || pathname.startsWith('/__preview/')
}

function readJsonBody(request) {
  return new Promise((resolve, reject) => {
    let body = ''
    let size = 0
    let settled = false
    const fail = (error) => {
      if (settled) return
      settled = true
      reject(error)
    }
    request.setEncoding('utf8')
    request.on('data', (chunk) => {
      if (settled) return
      size += Buffer.byteLength(chunk)
      if (size > JSON_BODY_LIMIT) {
        fail(new Error('request body is too large'))
        return
      }
      body += chunk
    })
    request.on('end', () => {
      if (settled) return
      try {
        const value = body.trim() === '' ? {} : JSON.parse(body)
        if (value === null || typeof value !== 'object' || Array.isArray(value)) {
          throw new Error('request body must be a JSON object')
        }
        settled = true
        resolve(value)
      } catch (error) {
        fail(error instanceof Error ? error : new Error(String(error)))
      }
    })
    request.on('error', fail)
  })
}

function sendJson(response, status, value) {
  if (response.headersSent) return
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  })
  response.end(`${JSON.stringify(value)}\n`)
}

function sendText(response, status, value, extraHeaders = {}) {
  if (response.headersSent) return
  response.writeHead(status, {
    'content-type': 'text/plain; charset=utf-8',
    'cache-control': 'no-store',
    ...extraHeaders,
  })
  response.end(value)
}

function isSameOrigin(request) {
  const origin = request.headers.origin
  if (!origin) return true
  try { return new URL(origin).host === request.headers.host } catch { return false }
}

/**
 * Shared loopback scenario control endpoint. Previews supply their own
 * lifecycle controller and view adapter; method handling, request queuing,
 * rendering and the browser-side interaction are common to every preview.
 */
export function createPreviewControl({ controller, view }) {
  let queue = Promise.resolve()
  const inflight = new Map()

  const enqueue = (task) => {
    const run = queue.then(task)
    queue = run.catch(() => {})
    return run
  }

  const activate = (id, restart) => {
    if (!restart && inflight.has(id)) return inflight.get(id)
    const promise = enqueue(() => controller.activate(id, { restart }))
    inflight.set(id, promise)
    promise.finally(() => {
      if (inflight.get(id) === promise) inflight.delete(id)
    }).catch(() => {})
    return promise
  }

  const stop = () => enqueue(() => controller.stop())

  const activeSummary = (state) => state
    ? { scenarioId: state.scenarioId, status: view.phase(state) }
    : null

  const render = (catalog, actionError) => renderPreviewControlPage(view.model({
    meta: controller.meta(),
    catalog,
    active: controller.getActive(),
    actionError,
  }))

  async function handleAction(request, response, action) {
    if (!isSameOrigin(request)) {
      sendJson(response, 403, { ok: false, error: 'cross-origin requests are not allowed' })
      return
    }
    const contentType = String(request.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase()
    if (contentType !== 'application/json') {
      sendJson(response, 415, { ok: false, error: 'content-type must be application/json' })
      return
    }
    let payload
    try {
      payload = await readJsonBody(request)
    } catch (error) {
      sendJson(response, 400, { ok: false, error: messageOf(error) })
      return
    }

    let actionError = ''
    let focusId = ''
    if (action === 'stop') {
      try { await stop() } catch (error) { actionError = messageOf(error) }
    } else {
      const id = typeof payload.scenario === 'string' ? payload.scenario : ''
      if (!id) {
        sendJson(response, 400, { ok: false, error: 'scenario must be a non-empty string' })
        return
      }
      focusId = id
      try {
        await activate(id, payload.restart === true)
      } catch (error) {
        actionError = messageOf(error)
      }
      const after = controller.getActive()
      if (after?.scenarioId === id && after.error) actionError = ''
    }

    const state = controller.getActive()
    const catalog = controller.scan()
    const scenario = focusId ? catalog.scenarios.find(item => item.id === focusId) : undefined
    sendJson(response, 200, {
      ok: !actionError && !state?.error,
      error: actionError || state?.error || null,
      active: activeSummary(state),
      title: scenario?.title || state?.scenarioId || '',
      html: render(catalog, actionError),
    })
  }

  async function handle(request, response) {
    const url = new URL(request.url ?? '/', 'http://127.0.0.1')
    if (!isPreviewControlPath(url.pathname)) return false

    try {
      if (url.pathname === '/__preview/activate' || url.pathname === '/__preview/stop') {
        if (request.method !== 'POST') {
          sendJson(response, 405, { ok: false, error: 'method not allowed' })
          return true
        }
        await handleAction(request, response, url.pathname.endsWith('/stop') ? 'stop' : 'activate')
        return true
      }

      if (url.pathname !== '/__preview') {
        sendText(response, 404, 'not found')
        return true
      }
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        sendText(response, 405, 'method not allowed', { allow: 'GET, HEAD' })
        return true
      }

      const id = (url.searchParams.get('scenario') || '').trim()
      const restart = url.searchParams.get('restart') === '1'
      let actionError = ''

      if (id) {
        const active = controller.getActive()
        const same = active?.scenarioId === id
        const ready = same && view.phase(active) === 'ready' && !restart
        if (!ready) {
          try {
            await activate(id, restart)
            response.writeHead(303, {
              location: `/__preview?scenario=${encodeURIComponent(id)}`,
              'cache-control': 'no-store',
            })
            response.end()
            return true
          } catch (error) {
            actionError = messageOf(error)
            const after = controller.getActive()
            if (after?.scenarioId === id && after.error) actionError = ''
          }
        }
      }

      const html = render(controller.scan(), actionError)
      response.writeHead(200, {
        'content-type': 'text/html; charset=utf-8',
        'cache-control': 'no-store',
        'x-content-type-options': 'nosniff',
        'referrer-policy': 'no-referrer',
      })
      if (request.method === 'HEAD') {
        response.end()
      } else {
        response.end(html)
      }
      return true
    } catch (error) {
      if (!response.headersSent) {
        response.writeHead(500, {
          'content-type': 'text/plain; charset=utf-8',
          'cache-control': 'no-store',
        })
      }
      response.end(error instanceof Error ? error.stack ?? error.message : String(error))
      return true
    }
  }

  return { handle }
}
