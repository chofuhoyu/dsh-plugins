/**
 * Local notification component of the dsh-notify bundle. It registers the
 * `local` channel with the notification hub and serves the page long-poll that
 * shows each notification through the operating system. Content and timing
 * stay in the hub; the page adds native presentation and click-through to the
 * session.
 */

import { createLocalRoutes } from './host/local/http.js'
import { LocalChannel } from './host/local/local-channel.js'
import { LocalNotifier } from './host/local/notifier.js'
import { WindowsNativeToasts } from './host/local/windows.js'

/** Cordis plugin name used by Loader diagnostics. */
export const name = 'notify-local'

/**
 * Install the local channel and its page routes.
 * @param {import('@deepseek-ai/cordis').Context} ctx - Host plugin context.
 * @param {{ windows?: { show: (payload: object) => Promise<object>, dispose: () => Promise<void> | void, unregister?: () => Promise<object> } | null }} [options]
 *   Optional native toast backend override; `null` disables it for isolated Host tests.
 */
export function installLocalNotifications(ctx, options = {}) {
  const notifier = new LocalNotifier()
  const channel = new LocalChannel(notifier)
  const windows = options.windows === null
    ? undefined
    : options.windows ?? (process.platform === 'win32'
      ? new WindowsNativeToasts({
        onClick: target => notifier.click(target),
        logger: ctx.logger,
      })
      : undefined)
  ctx.effect(() => () => notifier.dispose(), 'notify-local: notifier')
  if (windows !== undefined) ctx.effect(() => () => windows.dispose(), 'notify-local: windows')

  // The channel appears when the hub service appears and disappears with it.
  ctx.inject(['notify'], (scope) => {
    const notify = scope.get('notify')
    if (typeof notify?.registerChannel !== 'function') return
    scope.effect(() => notify.registerChannel(channel), 'notify-local: channel registration')
  })

  // Delivery routes exist only where a browser carrier does.
  ctx.inject(['connection'], (scope) => {
    scope.effect(() => {
      const connection = scope.get('connection')
      if (connection === undefined) return
      const disposers = []
      for (const route of createLocalRoutes(notifier, { windows })) {
        try {
          disposers.push(connection.fetch.register(route))
        } catch (error) {
          ctx.logger.warn(`notify-local: could not register ${route.path}: ${error instanceof Error ? error.message : String(error)}`)
        }
      }
      return () => {
        for (const dispose of disposers) {
          Promise.resolve(dispose()).catch(() => {})
        }
      }
    }, 'notify-local: routes')
  })
}

/**
 * Install the local channel and its page routes.
 * @param {import('@deepseek-ai/cordis').Context} ctx - Host plugin context.
 */
export function apply(ctx) {
  installLocalNotifications(ctx)
}
