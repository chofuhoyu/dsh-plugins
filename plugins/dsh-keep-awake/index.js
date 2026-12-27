/**
 * DSH Keep Awake: prevent macOS system sleep, including clamshell sleep, while
 * the switch is on. The macOS-only Host half owns the privileged helper; the
 * Client half exposes the same switch in the session header, the new-session
 * row, and the session panel.
 */

import { createKeepAwakeRoutes } from './host/http.js'
import { KeepAwakeController } from './host/power.js'

/** Cordis plugin name used by Loader diagnostics. */
export const name = 'keep-awake'

/**
 * Install the sleep controller and its page routes.
 * @param {import('@deepseek-ai/cordis').Context} ctx - Host plugin context.
 */
export function apply(ctx) {
  const power = new KeepAwakeController({ logger: ctx.logger })
  ctx.effect(() => () => power.dispose(), 'keep-awake: power controller')

  // Routes exist only where a browser carrier does; a headless profile has no
  // switch to press.
  ctx.inject(['connection'], (scope) => {
    scope.effect(() => {
      const connection = scope.get('connection')
      if (connection === undefined) return
      const disposers = []
      for (const route of createKeepAwakeRoutes(ctx, power)) {
        try {
          disposers.push(connection.fetch.register(route))
        } catch (error) {
          ctx.logger.warn(`keep-awake: could not register ${route.path}: ${error instanceof Error ? error.message : String(error)}`)
        }
      }
      return () => {
        for (const dispose of disposers) {
          Promise.resolve(dispose()).catch(() => {})
        }
      }
    }, 'keep-awake: routes')
  })
}
