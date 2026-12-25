/**
 * DSH Relay for DeepSeek Harness: pair this profile with a relay server and
 * expose the profile's sessions as a remote workbench. Relay is independent of
 * notification delivery; when `dsh-notify` is present it only lends it a
 * one-click session address through the optional `notify` link-provider API.
 */

import { resolveConfig } from './host/config.js'
import { createRelayRoutes } from './host/http.js'
import { RelayBridge } from './host/relay.js'

/** Cordis plugin name used by Loader diagnostics. */
export const name = 'relay'

/**
 * Install the relay bridge, settings routes and session panel data.
 * @param {import('@deepseek-ai/cordis').Context} ctx - Host plugin context.
 * @param {object} rawConfig - row configuration from the profile patch.
 */
export function apply(ctx, rawConfig = {}) {
  const { config, warnings } = resolveConfig(rawConfig)
  for (const warning of warnings) ctx.logger.warn(`relay: ${warning}`)

  const relay = new RelayBridge(ctx, config)
  void relay.install().catch((error) => {
    ctx.logger.warn(`relay: initialization failed: ${error instanceof Error ? error.message : String(error)}`)
  })
  ctx.effect(() => () => relay.dispose(), 'relay: runtime')

  // Optional link provider: notifications may enrich themselves with a relay
  // session address, but installing relay never requires a notification hub.
  ctx.inject(['notify'], (scope) => {
    const notify = scope.get('notify')
    if (typeof notify?.registerLinkProvider !== 'function') return
    scope.effect(() => notify.registerLinkProvider({
      id: 'relay',
      label: 'DSH Relay',
      linkFor: async (notification) => {
        if (notification?.kind === 'test') {
          const url = relay.testUrl()
          return typeof url === 'string' && url !== '' ? { url } : undefined
        }
        const sessionId = typeof notification?.target?.sessionId === 'string'
          ? notification.target.sessionId
          : typeof notification?.sessionId === 'string' ? notification.sessionId : ''
        if (sessionId === '') return undefined
        const url = await relay.linkForNotification(sessionId)
        return typeof url === 'string' && url !== '' ? { url } : undefined
      },
    }), 'relay: notify link provider')
  })

  // Settings routes exist only where a browser carrier does; a headless profile
  // keeps the relay bridge without them.
  ctx.inject(['connection'], (scope) => {
    scope.effect(() => {
      const connection = scope.get('connection')
      if (connection === undefined) return
      const disposers = []
      for (const route of createRelayRoutes(ctx, relay)) {
        try {
          disposers.push(connection.fetch.register(route))
        } catch (error) {
          ctx.logger.warn(`relay: could not register ${route.path}: ${error instanceof Error ? error.message : String(error)}`)
        }
      }
      return () => {
        for (const dispose of disposers) {
          Promise.resolve(dispose()).catch(() => {})
        }
      }
    }, 'relay: routes')
  })
}
