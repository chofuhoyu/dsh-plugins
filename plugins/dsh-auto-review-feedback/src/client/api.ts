/** Browser-side calls to the authenticated auto-review-feedback routes. */
import type { AnnotationView, NoteRequest, PublicConfig, ReviewAnnotation, TranslationView } from '../shared/types.js'

const BASE = 'api/auto-review-feedback'

/** Document-relative endpoint URL (the served shell owns the mount base). */
export function endpoint(path: string): string {
  return `${BASE}/${path}`
}

/** Normalize the active UI locale to a translation tag. */
export function uiLocale(active: string | undefined): string {
  if (active === undefined || active === '') return 'zh-CN'
  if (active === 'zh') return 'zh-CN'
  if (active === 'en') return 'en'
  return active
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function isBoolean(value: unknown): value is boolean {
  return typeof value === 'boolean'
}

function isNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function isString(value: unknown): value is string {
  return typeof value === 'string'
}

/** Validate the public config wire shape. */
export function isPublicConfig(value: unknown): value is PublicConfig {
  if (!isRecord(value)) return false
  return value['protocol'] === 1
    && isBoolean(value['enabled'])
    && isBoolean(value['noteEnabled'])
    && isBoolean(value['noteForNonReviewApprovals'])
    && isNumber(value['noteMaxChars'])
    && (value['forwardMode'] === 'ask' || value['forwardMode'] === 'always' || value['forwardMode'] === 'never')
    && isBoolean(value['defaultForward'])
    && isNumber(value['maxForwardChars'])
    && isString(value['targetLanguage'])
    && isString(value['resolvedTargetLanguage'])
    && isBoolean(value['showOriginal'])
    && isBoolean(value['translate'])
    && isBoolean(value['translateForForward'])
    && isBoolean(value['annotate'])
    && isNumber(value['annotationTimeoutMs'])
    && isNumber(value['maxAnnotations'])
    && (value['translationProvider'] === 'llm' || value['translationProvider'] === 'translator' || value['translationProvider'] === 'off')
    && isNumber(value['translationTimeoutMs'])
    && isString(value['reviewerReasonPattern'])
}

/** Validate one translation view. */
export function isTranslationView(value: unknown): value is TranslationView {
  if (!isRecord(value)) return false
  if (!isString(value['targetLanguage'])) return false
  if (value['status'] === 'ok') return isString(value['text'])
  return value['status'] === 'skipped' || value['status'] === 'failed'
}

/** Validate one annotation anchor from the host. */
function isReviewAnnotation(value: unknown): value is ReviewAnnotation {
  if (!isRecord(value)) return false
  return isString(value['quote'])
    && isString(value['title'])
    && isString(value['note'])
    && isNumber(value['start'])
    && isNumber(value['end'])
    && value['start'] >= 0
    && value['end'] > value['start']
}

/** Validate one annotation view. */
export function isAnnotationView(value: unknown): value is AnnotationView {
  if (!isRecord(value)) return false
  if (!isString(value['targetLanguage'])) return false
  if (value['status'] === 'ok') {
    return Array.isArray(value['annotations']) && value['annotations'].every(isReviewAnnotation)
  }
  return value['status'] === 'skipped' || value['status'] === 'failed'
}

/** Delivery state exposed after a rejection. */
export type DeliveryState = 'pending' | 'delivered' | 'failed'

/** Whether a wire value is a delivery state. */
export function isDeliveryState(value: unknown): value is DeliveryState {
  return value === 'pending' || value === 'delivered' || value === 'failed'
}

/** Result of a note submission attempt. */
export type NoteSubmitResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly code: string; readonly message: string }

/**
 * Fetch the client-safe config once.
 * @param locale - current UI locale.
 * @param signal - plugin lifetime cancellation.
 * @returns validated config, or undefined when the route is unavailable.
 */
export async function fetchConfig(locale: string, signal: AbortSignal): Promise<PublicConfig | undefined> {
  try {
    const response = await fetch(`${endpoint('config')}?locale=${encodeURIComponent(locale)}`, {
      method: 'GET',
      headers: { accept: 'application/json' },
      cache: 'no-store',
      signal,
    })
    if (!response.ok) return undefined
    const value: unknown = await response.json()
    return isPublicConfig(value) ? value : undefined
  } catch {
    return undefined
  }
}

/**
 * Submit the note before answering rejected.
 * @param request - pending session/call identity, note, forward flag, and locale.
 * @param signal - client cancellation.
 * @returns success or a card-displayable error code/message.
 */
export async function submitNote(request: NoteRequest, signal?: AbortSignal): Promise<NoteSubmitResult> {
  try {
    const response = await fetch(endpoint('note'), {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      cache: 'no-store',
      body: JSON.stringify(request),
      ...signal === undefined ? {} : { signal },
    })
    if (response.ok) return { ok: true }
    let code = 'unknown'
    let message = `HTTP ${String(response.status)}`
    try {
      const value: unknown = await response.json()
      if (isRecord(value)) {
        if (isString(value['code'])) code = value['code']
        if (isString(value['message'])) message = value['message']
      }
    } catch {
      // The status is enough for the generic failure line.
    }
    return { ok: false, code, message }
  } catch (error: unknown) {
    return {
      ok: false,
      code: 'network',
      message: error instanceof Error ? error.message : 'network error',
    }
  }
}

/**
 * Read the host-side delivery state for one rejected call.
 * @param sessionId - pending session identity.
 * @param callId - pending tool call identity.
 * @param signal - watcher cancellation.
 * @returns the state, or undefined when the route has no record yet.
 */
export async function fetchDeliveryStatus(
  sessionId: string,
  callId: string,
  signal: AbortSignal,
): Promise<DeliveryState | undefined> {
  try {
    const query = new URLSearchParams({ sessionId, callId })
    const response = await fetch(`${endpoint('delivery')}?${query.toString()}`, {
      method: 'GET',
      headers: { accept: 'application/json' },
      cache: 'no-store',
      signal,
    })
    if (!response.ok) return undefined
    const value: unknown = await response.json()
    if (!isRecord(value)) return undefined
    return isDeliveryState(value['state']) ? value['state'] : undefined
  } catch {
    return undefined
  }
}

/**
 * Read the reviewer-reason translation for a pending approval.
 * @param sessionId - pending session identity.
 * @param callId - pending tool call identity.
 * @param locale - current UI locale.
 * @param timeoutMs - hard client wait; the host owns the provider timeout.
 * @returns a validated view, or undefined on transport/HTTP failure.
 */
export async function fetchTranslation(
  sessionId: string,
  callId: string,
  locale: string,
  timeoutMs: number,
): Promise<TranslationView | undefined> {
  const controller = new AbortController()
  const timer = setTimeout(() => { controller.abort(new Error('translation request timed out')) }, timeoutMs)
  try {
    const query = new URLSearchParams({ sessionId, callId, locale })
    const response = await fetch(`${endpoint('translation')}?${query.toString()}`, {
      method: 'GET',
      headers: { accept: 'application/json' },
      cache: 'no-store',
      signal: controller.signal,
    })
    if (!response.ok) return undefined
    const value: unknown = await response.json()
    return isTranslationView(value) ? value : undefined
  } catch {
    return undefined
  } finally {
    clearTimeout(timer)
  }
}

/**
 * Read reviewer annotations for a pending shell command.
 * @param sessionId - pending session identity.
 * @param callId - pending tool call identity.
 * @param locale - UI locale / annotation target language.
 * @param timeoutMs - hard client wait; the host owns the provider timeout.
 * @returns a validated view, or undefined on transport/HTTP failure.
 */
export async function fetchAnnotations(
  sessionId: string,
  callId: string,
  locale: string,
  timeoutMs: number,
): Promise<AnnotationView | undefined> {
  const controller = new AbortController()
  const timer = setTimeout(() => { controller.abort(new Error('annotation request timed out')) }, timeoutMs)
  try {
    const query = new URLSearchParams({ sessionId, callId, locale })
    const response = await fetch(`${endpoint('annotations')}?${query.toString()}`, {
      method: 'GET',
      headers: { accept: 'application/json' },
      cache: 'no-store',
      signal: controller.signal,
    })
    if (!response.ok) return undefined
    const value: unknown = await response.json()
    return isAnnotationView(value) ? value : undefined
  } catch {
    return undefined
  } finally {
    clearTimeout(timer)
  }
}
