/**
 * Small text and error helpers shared by the notification modules.
 */

/**
 * Bounds a template-derived field before it reaches a channel, so one
 * pathological session title cannot produce an unreadable notification.
 * @param {string} value - rendered text.
 * @param {number} limit - maximum characters to keep.
 * @returns {string} the shortened text.
 */
export function truncate(value, limit) {
  const trimmed = String(value).trim()
  if (trimmed.length <= limit) return trimmed
  return `${trimmed.slice(0, Math.max(0, limit - 1))}…`
}

/**
 * Turn an unknown thrown value into one line of text.
 * @param {unknown} error - thrown value.
 * @returns {string} message text.
 */
export function errorMessage(error) {
  if (error instanceof Error) return error.message
  if (typeof error === 'string') return error
  try { return JSON.stringify(error) } catch { return String(error) }
}

/**
 * Read the session id an event's agent carries.
 * @param {unknown} agent - event agent.
 * @returns {string | undefined} the id when present.
 */
export function sessionIdOf(agent) {
  const id = agent?.session?.id ?? agent?.id
  return typeof id === 'string' && id !== '' ? id : undefined
}
