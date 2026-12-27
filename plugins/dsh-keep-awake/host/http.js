/**
 * Authenticated page routes for the Keep Awake switch. The switch is a
 * user-only action: there is deliberately no model tool that can change the
 * Mac's sleep setting.
 */

/** Shared route prefix; the Client resolves the same relative path. */
export const ROUTE_PREFIX = '/api/keep-awake'

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  })
}

/**
 * Build the route table for one controller.
 * @param {import('@deepseek-ai/cordis').Context} ctx - Host plugin context.
 * @param {import('./power.js').KeepAwakeController} power - sleep controller.
 * @returns {Array<object>} Connection fetch routes.
 */
export function createKeepAwakeRoutes(ctx, power) {
  const status = async () => {
    try {
      return json({ ok: true, status: await power.status() })
    } catch (error) {
      ctx.logger.warn(`keep-awake: status failed: ${error instanceof Error ? error.message : String(error)}`)
      return json({ code: 'status-failed', message: error instanceof Error ? error.message : String(error) }, 500)
    }
  }

  const change = (action) => async () => {
    try {
      const operation = action === 'enable' ? power.enable() : power.disable()
      void Promise.resolve(operation).catch((error) => {
        ctx.logger.warn(`keep-awake: ${action} operation failed: ${error instanceof Error ? error.message : String(error)}`)
      })
      return json({ ok: true, status: await power.status() })
    } catch (error) {
      ctx.logger.warn(`keep-awake: ${action} failed: ${error instanceof Error ? error.message : String(error)}`)
      return json({ code: `${action}-failed`, message: error instanceof Error ? error.message : String(error) }, 500)
    }
  }

  return [
    {
      path: `${ROUTE_PREFIX}/status`,
      methods: ['GET'],
      requestBody: 'buffered',
      fetch: () => status(),
    },
    {
      path: `${ROUTE_PREFIX}/enable`,
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: change('enable'),
    },
    {
      path: `${ROUTE_PREFIX}/disable`,
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: change('disable'),
    },
  ]
}
