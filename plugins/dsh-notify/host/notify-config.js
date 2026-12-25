/**
 * Configuration surface of the notification hub: global policy and the
 * event-by-channel routing table. Channel transports keep their own rows and
 * their own configuration; the hub only records whether a channel receives an
 * event family.
 */

/** Event families the hub can announce. */
export const TRIGGER_KINDS = ['approval', 'review', 'escalation', 'question', 'idle', 'error']

/** Languages the semantic push copy itself is written in. */
export const MESSAGE_LOCALES = ['zh', 'en']

/** Bounds shared by the hub's numeric settings. */
export const LIMITS = Object.freeze({
  idleDelayMs: { min: 0, max: 10 * 60_000 },
  dedupeWindowMs: { min: 0, max: 10 * 60_000 },
})

const ALL_KINDS_ENABLED = Object.freeze(Object.fromEntries(TRIGGER_KINDS.map(kind => [kind, true])))

/** Default field values; also the copy the page's "restore" action writes. */
export const DEFAULT_CONFIG = Object.freeze({
  enabled: true,
  messageLocale: 'zh',
  /** Per-channel overrides. Missing channels and kinds default to enabled. */
  routes: Object.freeze({
    bark: ALL_KINDS_ENABLED,
  }),
  notifySubagents: false,
  idleDelayMs: 60_000,
  dedupeWindowMs: 3000,
})

/**
 * Validate one page submission or a patch-layer config object.
 * @param {unknown} raw - candidate configuration.
 * @param {{ strict?: boolean }} [options] - strict when serving a page submission.
 * @returns {{ config: object, errors: { field: string, message: string }[], warnings: string[] }} resolved state.
 */
export function resolveConfig(raw, { strict = false } = {}) {
  const errors = []
  const warnings = []
  const input = raw !== null && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}

  const reject = (field, message) => {
    if (strict) errors.push({ field, message })
    else warnings.push(`${field}: ${message} (falling back to the default)`)
    return strict
  }
  const bool = (field, value, fallback) => {
    if (value === undefined) return fallback
    if (typeof value !== 'boolean') {
      reject(field, 'must be true or false')
      return fallback
    }
    return value
  }
  const integer = (field, value, fallback, { min, max }) => {
    if (value === undefined) return fallback
    if (typeof value !== 'number' || !Number.isFinite(value) || !Number.isInteger(value)) {
      reject(field, 'must be an integer')
      return fallback
    }
    if (value < min || value > max) {
      reject(field, `must be between ${min} and ${max}`)
      return fallback
    }
    return value
  }

  const config = {}
  config.enabled = bool('enabled', input.enabled, DEFAULT_CONFIG.enabled)
  config.notifySubagents = bool('notifySubagents', input.notifySubagents, DEFAULT_CONFIG.notifySubagents)
  config.idleDelayMs = integer('idleDelayMs', input.idleDelayMs, DEFAULT_CONFIG.idleDelayMs, LIMITS.idleDelayMs)
  config.dedupeWindowMs = integer('dedupeWindowMs', input.dedupeWindowMs, DEFAULT_CONFIG.dedupeWindowMs, LIMITS.dedupeWindowMs)
  if (input.messageLocale === undefined) config.messageLocale = DEFAULT_CONFIG.messageLocale
  else if (MESSAGE_LOCALES.includes(input.messageLocale)) config.messageLocale = input.messageLocale
  else {
    reject('messageLocale', 'must be zh or en')
    config.messageLocale = DEFAULT_CONFIG.messageLocale
  }

  config.routes = {}
  const incomingRoutes = input.routes
  if (incomingRoutes !== undefined && (incomingRoutes === null || typeof incomingRoutes !== 'object' || Array.isArray(incomingRoutes))) {
    reject('routes', 'must be an object keyed by channel id')
  } else {
    const source = incomingRoutes !== null && typeof incomingRoutes === 'object' ? incomingRoutes : DEFAULT_CONFIG.routes
    for (const [channelId, value] of Object.entries(source)) {
      if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(channelId)) {
        reject(`routes.${channelId}`, 'channel id must contain lowercase letters, digits or hyphens')
        continue
      }
      if (value === null || typeof value !== 'object' || Array.isArray(value)) {
        reject(`routes.${channelId}`, 'must be an object keyed by event family')
        continue
      }
      const routes = {}
      for (const kind of TRIGGER_KINDS) {
        routes[kind] = bool(`routes.${channelId}.${kind}`, value[kind], true)
      }
      config.routes[channelId] = routes
    }
    if (incomingRoutes === undefined && !('bark' in config.routes)) config.routes.bark = { ...ALL_KINDS_ENABLED }
  }
  return { config, errors, warnings }
}

/**
 * Return the config document a page may read. The hub stores no secrets.
 * @param {object} config - resolved configuration.
 * @returns {object} the public fields.
 */
export function publicConfig(config) {
  return {
    enabled: config.enabled,
    messageLocale: config.messageLocale,
    routes: Object.fromEntries(Object.entries(config.routes ?? {}).map(([id, routes]) => [id, { ...routes }])),
    notifySubagents: config.notifySubagents,
    idleDelayMs: config.idleDelayMs,
    dedupeWindowMs: config.dedupeWindowMs,
  }
}

/**
 * Whether a channel should receive one event family. Missing entries are on,
 * so a newly installed channel starts with every event family enabled.
 * @param {object} config - resolved configuration.
 * @param {string} channelId - registered channel id.
 * @param {string} kind - event family.
 * @returns {boolean} routed state.
 */
export function isRouted(config, channelId, kind) {
  return config.routes?.[channelId]?.[kind] !== false
}
