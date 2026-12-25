/**
 * Small text helpers shared by the local notification channel. DSH limits
 * its own copy already; the channel repeats the bound because a notification
 * body can also arrive from another compatible hub implementation.
 */

/**
 * Bound a value for a notification title or body.
 * @param {unknown} value - candidate text.
 * @param {number} max - maximum characters in the returned string.
 * @returns {string} text no longer than `max`.
 */
export function truncate(value, max) {
  const text = typeof value === 'string' ? value : value === undefined || value === null ? '' : String(value)
  if (text.length <= max) return text
  return `${text.slice(0, Math.max(0, max - 1))}…`
}

/** Fields of a notification target that may reach a page or a toast. */
const TARGET_KEYS = ['sessionId', 'callId', 'requestKind', 'turn', 'step']

/**
 * Copy only the notification target fields the local channel uses.
 * @param {unknown} target - hub notification target.
 * @returns {Record<string, string | number>} plain target copy.
 */
export function copyTarget(target) {
  const copy = {}
  if (target === null || typeof target !== 'object') return copy
  for (const key of TARGET_KEYS) {
    const value = target[key]
    if (typeof value === 'string' || Number.isInteger(value)) copy[key] = value
  }
  return copy
}

/**
 * Whether a target value can be carried as a DSH session id.
 * @param {unknown} value - candidate session id.
 * @returns {boolean} true for a bounded string without control characters.
 */
export function validSessionId(value) {
  return typeof value === 'string' && value.length > 0 && value.length <= 512 && !/[\u0000-\u001f\u007f]/.test(value)
}
