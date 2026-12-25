/**
 * The `local` notification channel. It uses the notification content composed
 * by the hub without rewriting it, and sends the click target with the content
 * so the page that shows the notification can return to that DSH session.
 */

import { copyTarget, truncate } from './util.js'

function render(notification) {
  const value = notification !== null && typeof notification === 'object' ? notification : {}
  return {
    title: truncate(typeof value.title === 'string' && value.title !== '' ? value.title : value.kindLabel, 200) || 'DSH',
    body: truncate(typeof value.body === 'string' ? value.body : value.detail, 1800),
  }
}

/** Local notification channel registered with the `notify` hub service. */
export class LocalChannel {
  /** @param {import('./notifier.js').LocalNotifier} notifier - page delivery broker. */
  constructor(notifier) {
    this.notifier = notifier
    this.id = 'local'
    this.label = 'Local'
  }

  /**
   * Preview the native text without sending anything.
   * @param {object} notification - composed notification from the hub.
   * @returns {{ title: string, body: string }} rendered notification text.
   */
  preview(notification) {
    return render(notification)
  }

  /**
   * Deliver one notification to a connected DSH page. Failures are returned
   * rather than thrown, and the rendered text is reported even on failure so
   * the hub trace shows what the channel would have shown.
   * @param {object} notification - composed notification from the hub.
   * @returns {Promise<{ ok: boolean, error?: string, rendered?: object }>} delivery outcome.
   */
  async deliver(notification) {
    const rendered = render(notification)
    const value = notification !== null && typeof notification === 'object' ? notification : {}
    const payload = {
      id: typeof value.id === 'string' ? value.id : '',
      kind: typeof value.kind === 'string' ? value.kind : '',
      title: rendered.title,
      body: rendered.body,
      target: copyTarget(value.target),
    }
    try {
      const result = await this.notifier.deliver(payload)
      if (result?.ok === true) return { ok: true, rendered }
      return {
        ok: false,
        error: typeof result?.error === 'string' && result.error !== '' ? result.error : 'delivery-failed',
        rendered,
      }
    } catch {
      return { ok: false, error: 'delivery-failed', rendered }
    }
  }
}
