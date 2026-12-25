/**
 * Configuration surface of the Bark channel component: Bark push transport
 * settings and view templates. Delivery policy and event routing belong to the
 * notification hub, not to this channel.
 */

/** Credential reference holding the Bark device key; also honoured as an environment variable. */
export const DEVICE_KEY_REF = 'DSH_NOTIFY_BARK_DEVICE_KEY'

/**
 * Default notification icon, served from this repository's raw address.
 * Bark downloads the URL on the device and hands the bytes to iOS, which does
 * not decode SVG, so this points at the full-bleed PNG rendering of the bell.
 */
export const DEFAULT_ICON_URL = 'https://raw.githubusercontent.com/chofuhoyu/dsh-plugins/main/plugins/dsh-notify/icon.png'

/** Bark interruption levels, from quietest to most prominent. */
export const LEVELS = ['passive', 'active', 'timeSensitive', 'critical']

/** The longest template the page may store, in characters. */
export const MAX_TEMPLATE_LENGTH = 4000

/** Bounds of the channel's own transport setting. */
export const LIMITS = Object.freeze({
  maxPerMinute: { min: 1, max: 120 },
})

/** Default field values; also the copy the page's "restore" action writes. */
export const DEFAULT_CONFIG = Object.freeze({
  server: 'https://api.day.app',
  // The title identifies the product and the session; the body carries only the
  // generated detail. iOS already shows the delivery time, so the default omits
  // it.
  titleTemplate: '[DSH] {sessionTitle}',
  bodyTemplate: '{detail}',
  level: 'active',
  sound: '',
  group: 'DSH',
  // An empty value resolves to the repository artwork rather than Bark's native
  // icon, keeping icons consistent for profiles that saved an older default.
  icon: DEFAULT_ICON_URL,
  /** Fallback tap target when the hub supplies no relay link (or relay links are disabled). */
  urlTemplate: '',
  /** Prefer a relay link from the hub's link providers when one is available. */
  useRelayLink: true,
  call: false,
  isArchive: true,
  maxPerMinute: 12,
  /**
   * Fallback device key for profiles that compose no credential store. It is
   * never returned by the settings routes; only its presence is exposed.
   */
  deviceKey: '',
})

/**
 * Resolve a Bark base URL, tolerating a trailing slash and a reverse-proxy path.
 * @param {unknown} value - candidate server address.
 * @returns {{ url: string } | { error: string }} the normalized address or a reason.
 */
export function normalizeServer(value) {
  if (typeof value !== 'string' || value.trim() === '') {
    return { error: 'a Bark server URL is required' }
  }
  let url
  try {
    url = new URL(value.trim())
  } catch {
    return { error: 'not a valid URL' }
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return { error: 'only http and https URLs are supported' }
  }
  if (url.search !== '' || url.hash !== '') {
    return { error: 'the server URL cannot carry a query or fragment' }
  }
  const path = url.pathname.replace(/\/+$/, '')
  return { url: `${url.origin}${path}` }
}

/**
 * Validate the Bark channel row configuration.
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
  const text = (field, value, fallback, maxLength) => {
    if (value === undefined) return fallback
    if (typeof value !== 'string') {
      reject(field, 'must be a string')
      return fallback
    }
    if (value.length > maxLength) {
      reject(field, `must be at most ${maxLength} characters`)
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
  if (input.server === undefined) config.server = DEFAULT_CONFIG.server
  else {
    const server = normalizeServer(input.server)
    if ('url' in server) config.server = server.url
    else {
      reject('server', server.error)
      config.server = DEFAULT_CONFIG.server
    }
  }
  config.titleTemplate = text('titleTemplate', input.titleTemplate, DEFAULT_CONFIG.titleTemplate, MAX_TEMPLATE_LENGTH)
  config.bodyTemplate = text('bodyTemplate', input.bodyTemplate, DEFAULT_CONFIG.bodyTemplate, MAX_TEMPLATE_LENGTH)
  if (input.level === undefined) config.level = DEFAULT_CONFIG.level
  else if (LEVELS.includes(input.level)) config.level = input.level
  else {
    reject('level', `must be one of ${LEVELS.join(' / ')}`)
    config.level = DEFAULT_CONFIG.level
  }
  config.sound = text('sound', input.sound, DEFAULT_CONFIG.sound, 120)
  config.group = text('group', input.group, DEFAULT_CONFIG.group, 120)
  if (input.icon === undefined) config.icon = DEFAULT_CONFIG.icon
  else if (typeof input.icon !== 'string') {
    reject('icon', 'must be a string')
    config.icon = DEFAULT_CONFIG.icon
  } else if (input.icon.trim() === '') config.icon = DEFAULT_ICON_URL
  else {
    try {
      const icon = new URL(input.icon.trim())
      config.icon = icon.protocol === 'http:' || icon.protocol === 'https:' ? icon.toString() : ''
      if (config.icon === '') reject('icon', 'only http and https image URLs are supported')
    } catch {
      reject('icon', 'not a valid URL')
      config.icon = DEFAULT_CONFIG.icon
    }
  }
  config.urlTemplate = text('urlTemplate', input.urlTemplate, DEFAULT_CONFIG.urlTemplate, MAX_TEMPLATE_LENGTH)
  config.useRelayLink = bool('useRelayLink', input.useRelayLink, DEFAULT_CONFIG.useRelayLink)
  config.call = bool('call', input.call, DEFAULT_CONFIG.call)
  config.isArchive = bool('isArchive', input.isArchive, DEFAULT_CONFIG.isArchive)
  config.maxPerMinute = integer('maxPerMinute', input.maxPerMinute, DEFAULT_CONFIG.maxPerMinute, LIMITS.maxPerMinute)
  // Internal fallback secret: read from the patch, never accepted from the page.
  config.deviceKey = typeof input.deviceKey === 'string' && input.deviceKey.length <= 512
    ? input.deviceKey.trim()
    : ''
  return { config, errors, warnings }
}

/**
 * Strip the fallback secret before a configuration document reaches the page.
 * @param {object} config - resolved configuration.
 * @returns {object} the public fields only.
 */
export function publicConfig(config) {
  const { deviceKey: _deviceKey, ...rest } = config
  return rest
}
