/**
 * Optional bridge to dsh-auto-review-feedback's host service. The service is
 * read lazily so notify keeps working when the other plugin is absent or
 * older; every value is passed through unchanged so channels can use the
 * reviewer's translation without depending on that plugin.
 */

/** Cordis service name registered by dsh-auto-review-feedback. */
export const REVIEW_SERVICE = 'autoReviewFeedback'

/** Whether a value looks like the versioned review service. */
export function isReviewService(value) {
  return value !== null
    && typeof value === 'object'
    && value.protocol === 1
    && typeof value.describe === 'function'
    && typeof value.submit === 'function'
    && typeof value.delivery === 'function'
    && typeof value.subscribe === 'function'
}

/** Whether a value is a review snapshot this bridge can forward. */
export function isReviewSnapshot(value) {
  return value !== null
    && typeof value === 'object'
    && value.protocol === 1
    && typeof value.sessionId === 'string'
    && typeof value.callId === 'string'
    && typeof value.toolName === 'string'
    && value.reason !== null
    && typeof value.reason === 'object'
    && value.config !== null
    && typeof value.config === 'object'
    && value.translation !== null
    && typeof value.translation === 'object'
    && value.annotations !== null
    && typeof value.annotations === 'object'
}

/** Stable cache key for one pending approval. */
export function reviewKey(sessionId, callId) {
  return `${sessionId}\u0000${callId}`
}
