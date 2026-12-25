/**
 * Bark channel component of the dsh-notify bundle. It registers through the
 * optional `notify` service and keeps only Bark transport credentials, view
 * templates and push settings; all routing and shaping live in the hub.
 */

import { BarkChannel } from './host/bark-channel.js'
import { createBarkRoutes } from './host/http.js'
import { resolveConfig } from './host/bark-config.js'

/** Cordis plugin name used by Loader diagnostics. */
export const name = 'notify-bark'

/**
 * Install the Bark channel, its registration, and its optional settings routes.
 * @param {import('@deepseek-ai/cordis').Context} ctx - Host plugin context.
 * @param {object} rawConfig - row configuration from the profile patch.
 */
export function apply(ctx, rawConfig = {}) {
  const { config, warnings } = resolveConfig(rawConfig)
  for (const warning of warnings) ctx.logger.warn(`notify-bark: ${warning}`)

  const channel = new BarkChannel(ctx, config)

  // The channel appears when the hub service appears and disappears with it.
  ctx.inject(['notify'], (scope) => {
    const hub = scope.get('notify')
    if (typeof hub?.registerChannel !== 'function') return
    scope.effect(() => {
      const dispose = hub.registerChannel(channel)
      channel.attach(hub)
      return dispose
    }, 'notify-bark: channel registration')
  })

  // Settings routes exist only where a browser carrier does.
  ctx.inject(['connection'], (scope) => {
    scope.effect(() => {
      const connection = scope.get('connection')
      if (connection === undefined) return
      const disposers = []
      for (const route of createBarkRoutes(ctx, channel)) {
        try {
          disposers.push(connection.fetch.register(route))
        } catch (error) {
          ctx.logger.warn(`notify-bark: could not register ${route.path}: ${error instanceof Error ? error.message : String(error)}`)
        }
      }
      return () => {
        for (const dispose of disposers) {
          Promise.resolve(dispose()).catch(() => {})
        }
      }
    }, 'notify-bark: routes')
  })
}
