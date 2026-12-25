/**
 * Relay plugin settings: the server address, pairing state, and the credential
 * namespace. This row owns its settings; the notification hub never reads them.
 */

/** Default relay server address. */
export const DEFAULT_RELAY_URL = 'https://dsh.ryohai.fun'

/** Default field values for a freshly installed profile. */
export const DEFAULT_CONFIG = Object.freeze({
  relayUrl: DEFAULT_RELAY_URL,
  relayEnabled: false,
  relayLabel: '',
  /** Random namespace for this profile's relay credentials; never a secret. */
  relaySlot: '',
})

/**
 * Resolve a relay base URL, tolerating a trailing slash and a reverse-proxy path.
 * @param {unknown} value - candidate relay address.
 * @returns {{ url: string } | { error: string }} the normalized address or a reason.
 */
export function normalizeRelayUrl(value) {
  if (typeof value !== 'string' || value.trim() === '') {
    return { error: 'a relay server URL is required' }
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
    return { error: 'the relay URL cannot carry a query or fragment' }
  }
  const path = url.pathname.replace(/\/+$/, '')
  return { url: `${url.origin}${path}` }
}

/**
 * Validate the plugin row configuration.
 * @param {unknown} raw - candidate configuration.
 * @param {{ strict?: boolean }} [options] - strict when serving a page submission.
 * @returns {{ config: typeof DEFAULT_CONFIG, errors: { field: string, message: string }[], warnings: string[] }} resolved state.
 */
export function resolveConfig(raw, { strict = false } = {}) {
  const errors = []
  const warnings = []
  const input = raw !== null && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}

  const reject = (field, message) => {
    if (strict) errors.push({ field, message })
    else warnings.push(`${field}: ${message} (falling back to the default)`)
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

  const config = {}
  if (input.relayUrl === undefined) config.relayUrl = DEFAULT_CONFIG.relayUrl
  else {
    const relay = normalizeRelayUrl(input.relayUrl)
    if ('url' in relay) config.relayUrl = relay.url
    else {
      reject('relayUrl', relay.error)
      config.relayUrl = DEFAULT_CONFIG.relayUrl
    }
  }
  config.relayEnabled = bool('relayEnabled', input.relayEnabled, DEFAULT_CONFIG.relayEnabled)
  config.relayLabel = text('relayLabel', input.relayLabel, DEFAULT_CONFIG.relayLabel, 120)
  config.relaySlot = text('relaySlot', input.relaySlot, DEFAULT_CONFIG.relaySlot, 64)
  return { config, errors, warnings }
}

/**
 * Strip internal fields before configuration reaches a page.
 * @param {object} config - resolved configuration.
 * @returns {object} public fields only.
 */
export function publicConfig(config) {
  const { relaySlot: _relaySlot, ...rest } = config
  return rest
}
