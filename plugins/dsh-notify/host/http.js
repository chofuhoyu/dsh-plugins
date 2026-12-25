/**
 * Authenticated page routes for the notification hub and the Bark channel.
 *
 * Everything runs below `/api`, so Connection admits only the owner peer; the
 * pages themselves are served from the same origin and need no token handling.
 * A save answers before persistence starts: writing through `configEditor`
 * restarts the plugin fiber, and the restart would otherwise cut the response
 * the page is waiting for.
 */

import {
  DEFAULT_CONFIG as DEFAULT_NOTIFY_CONFIG, publicConfig as publicNotifyConfig, resolveConfig as resolveNotifyConfig,
} from './notify-config.js'
import {
  DEFAULT_CONFIG as DEFAULT_BARK_CONFIG, DEVICE_KEY_REF, MAX_TEMPLATE_LENGTH, publicConfig as publicBarkConfig,
  resolveConfig as resolveBarkConfig,
} from './bark-config.js'
import { TEMPLATE_VARIABLES } from './messages.js'

/** Route prefix of the notification hub. */
export const NOTIFY_ROUTE_PREFIX = '/api/notify'
/** Route prefix of the Bark channel component. */
export const BARK_ROUTE_PREFIX = '/api/bark'

const MAX_BODY_BYTES = 64 * 1024
const PERSIST_DELAY_MS = 40
const MAX_DEVICE_KEY_LENGTH = 512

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

/**
 * Persist a row's configuration through the profile config editor after the
 * response has been produced.
 */
function schedulePersist(ctx, config, label) {
  const entry = ctx.fiber?.entry
  const editor = ctx.get('configEditor')
  if (entry === undefined || editor === undefined) {
    ctx.logger.warn(`${label}: no config editor in this profile; settings apply until restart only`)
    return
  }
  const timer = setTimeout(() => {
    editor.edit(entry, current => ({ ...current, ...config })).catch((error) => {
      ctx.logger.warn(`${label}: could not save settings: ${error instanceof Error ? error.message : String(error)}`)
    })
  }, PERSIST_DELAY_MS)
  timer.unref?.()
}

/**
 * Build the route table for the notification hub.
 * @param {import('@deepseek-ai/cordis').Context} ctx - plugin context.
 * @param {import('./hub.js').NotificationHub} hub - active hub.
 * @returns {Array<object>} Connection fetch routes.
 */
export function createNotifyRoutes(ctx, hub) {
  const readConfig = async () => json({
    ok: true,
    version: 1,
    config: publicNotifyConfig(hub.config),
    defaults: publicNotifyConfig(DEFAULT_NOTIFY_CONFIG),
    status: hub.statusSnapshot(),
  })

  const saveConfig = async (request) => {
    const body = await readJson(request)
    if (!body.ok) return body.response
    const incoming = { ...(body.value?.config ?? {}) }
    const { config, errors } = resolveNotifyConfig(incoming, { strict: true })
    if (errors.length > 0) return json({ code: 'invalid-config', errors }, 422)
    hub.applyConfig(config)
    schedulePersist(ctx, config, 'notify')
    return json({ ok: true, config: publicNotifyConfig(config) })
  }

  const sendTest = async (request) => {
    const body = await readJson(request)
    if (!body.ok) return body.response
    const channelId = typeof body.value?.channelId === 'string' && body.value.channelId !== '' ? body.value.channelId : undefined
    const result = await hub.sendTest(channelId)
    if (result.ok) return json({ ok: true })
    return json({ code: result.error === 'no-device-key' ? 'no-device-key' : 'delivery-failed', message: result.error ?? 'delivery failed' }, 400)
  }

  const preview = async (request) => {
    const body = await readJson(request)
    if (!body.ok) return body.response
    const kind = typeof body.value?.kind === 'string' && body.value.kind !== '' ? body.value.kind : 'review'
    const vars = body.value?.vars !== null && typeof body.value?.vars === 'object' && !Array.isArray(body.value.vars) ? body.value.vars : {}
    return json({ ok: true, ...await hub.preview(kind, vars) })
  }

  return [
    {
      path: `${NOTIFY_ROUTE_PREFIX}/config`,
      methods: ['GET', 'POST'],
      requestBody: 'buffered',
      fetch: request => guard(() => request.method === 'GET' ? readConfig() : saveConfig(request)),
    },
    {
      path: `${NOTIFY_ROUTE_PREFIX}/status`,
      methods: ['GET'],
      requestBody: 'buffered',
      fetch: () => guard(async () => json({ ok: true, status: hub.statusSnapshot() })),
    },
    {
      path: `${NOTIFY_ROUTE_PREFIX}/test`,
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: request => guard(() => sendTest(request)),
    },
    {
      path: `${NOTIFY_ROUTE_PREFIX}/preview`,
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: request => guard(() => preview(request)),
    },
  ]
}

/**
 * Build the route table for the Bark channel component.
 * @param {import('@deepseek-ai/cordis').Context} ctx - plugin context.
 * @param {import('./bark-channel.js').BarkChannel} channel - Bark channel.
 * @returns {Array<object>} Connection fetch routes.
 */
export function createBarkRoutes(ctx, channel) {
  const readConfig = async () => json({
    ok: true,
    version: 1,
    config: publicBarkConfig(channel.config),
    defaults: publicBarkConfig(DEFAULT_BARK_CONFIG),
    variables: TEMPLATE_VARIABLES,
    deviceKeyRef: DEVICE_KEY_REF,
    key: await channel.keyStatus(),
  })

  const saveConfig = async (request) => {
    const body = await readJson(request)
    if (!body.ok) return body.response
    const incoming = { ...(body.value?.config ?? {}) }
    // The fallback device key is written only through the dedicated key route.
    Reflect.deleteProperty(incoming, 'deviceKey')
    const { config, errors } = resolveBarkConfig(incoming, { strict: true })
    if (errors.length > 0) return json({ code: 'invalid-config', errors }, 422)
    channel.applyConfig(config)
    schedulePersist(ctx, config, 'notify-bark')
    return json({ ok: true, config: publicBarkConfig(config) })
  }

  const saveKey = async (request) => {
    const body = await readJson(request)
    if (!body.ok) return body.response
    const value = body.value ?? {}
    if (value.clear === true) {
      const cleared = await channel.clearDeviceKey()
      if (cleared.store === 'config') schedulePersist(ctx, channel.config, 'notify-bark')
      return json({
        ok: true,
        store: cleared.store,
        ...cleared.reason === undefined ? {} : { fallbackReason: cleared.reason },
        key: await channel.keyStatus(),
      })
    }
    const key = typeof value.key === 'string' ? value.key.trim() : ''
    if (key === '' || key.length > MAX_DEVICE_KEY_LENGTH || /\s/.test(key)) {
      return json({ code: 'invalid-key', message: 'device key must be one non-empty token without whitespace' }, 422)
    }
    const stored = await channel.setDeviceKey(key)
    if (stored.store === 'config' || stored.clearedFallback === true) schedulePersist(ctx, channel.config, 'notify-bark')
    return json({
      ok: true,
      store: stored.store,
      ...stored.reason === undefined ? {} : { fallbackReason: stored.reason },
      key: await channel.keyStatus(),
    })
  }

  const preview = async (request) => {
    const body = await readJson(request)
    if (!body.ok) return body.response
    const value = body.value ?? {}
    const draft = {}
    if (typeof value.titleTemplate === 'string' && value.titleTemplate.length <= MAX_TEMPLATE_LENGTH) {
      draft.titleTemplate = value.titleTemplate
    }
    if (typeof value.bodyTemplate === 'string' && value.bodyTemplate.length <= MAX_TEMPLATE_LENGTH) {
      draft.bodyTemplate = value.bodyTemplate
    }
    return json({ ok: true, ...await channel.draftPreview(draft) })
  }

  return [
    {
      path: `${BARK_ROUTE_PREFIX}/config`,
      methods: ['GET', 'POST'],
      requestBody: 'buffered',
      fetch: request => guard(() => request.method === 'GET' ? readConfig() : saveConfig(request)),
    },
    {
      path: `${BARK_ROUTE_PREFIX}/key`,
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: request => guard(() => saveKey(request)),
    },
    {
      path: `${BARK_ROUTE_PREFIX}/preview`,
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: request => guard(() => preview(request)),
    },
  ]
}
