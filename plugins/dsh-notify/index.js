/**
 * DSH Notify: the notification hub for DeepSeek Harness. It observes events
 * that need the user, composes one semantic notification, routes it per
 * event family and channel, and records how each delivery was assembled.
 *
 * This bundle's `bark` component is a notification channel. Other channels
 * (including a future client-side local notification channel) can register
 * through the `notify` service without changing the hub.
 */

import { NotificationHub } from './host/hub.js'
import { createNotifyRoutes } from './host/http.js'
import { resolveConfig } from './host/notify-config.js'

/** Cordis plugin name used by Loader diagnostics. */
export const name = 'notify'

/**
 * Install the hub, its optional settings routes.
 * @param {import('@deepseek-ai/cordis').Context} ctx - Host plugin context.
 * @param {object} rawConfig - row configuration from the profile patch.
 */
export function apply(ctx, rawConfig = {}) {
  const { config, warnings } = resolveConfig(rawConfig)
  for (const warning of warnings) ctx.logger.warn(`notify: ${warning}`)

  const hub = new NotificationHub(ctx, config)
  hub.install()
  ctx.effect(() => () => hub.dispose(), 'notify: hub')

  // Settings routes exist only where a browser carrier does; a headless
  // profile keeps the hub and its channel service.
  ctx.inject(['connection'], (scope) => {
    scope.effect(() => {
      const connection = scope.get('connection')
      if (connection === undefined) return
      const disposers = []
      for (const route of createNotifyRoutes(ctx, hub)) {
        try {
          disposers.push(connection.fetch.register(route))
        } catch (error) {
          ctx.logger.warn(`notify: could not register ${route.path}: ${error instanceof Error ? error.message : String(error)}`)
        }
      }
      return () => {
        for (const dispose of disposers) {
          Promise.resolve(dispose()).catch(() => {})
        }
      }
    }, 'notify: routes')
  })
}
