import assert from 'node:assert/strict'
import test from 'node:test'
import { ROUTE_PREFIX, createKeepAwakeRoutes } from '../host/http.js'

function fakeContext() {
  return {
    logger: {
      warnings: [],
      warn(message) { this.warnings.push(message) },
    },
  }
}

test('the page routes expose status and both switch actions', async () => {
  const calls = []
  const status = { supported: true, enabled: false, pending: null }
  const power = {
    async status() { return status },
    enable() {
      calls.push('enable')
      return Promise.resolve()
    },
    disable() {
      calls.push('disable')
      return Promise.resolve()
    },
  }
  const routes = createKeepAwakeRoutes(fakeContext(), power)
  assert.deepEqual(routes.map(route => route.path), [
    `${ROUTE_PREFIX}/status`,
    `${ROUTE_PREFIX}/enable`,
    `${ROUTE_PREFIX}/disable`,
  ])
  const byPath = new Map(routes.map(route => [route.path, route]))
  const statusResponse = await byPath.get(`${ROUTE_PREFIX}/status`).fetch()
  assert.equal(statusResponse.status, 200)
  assert.deepEqual((await statusResponse.json()).status, status)
  assert.equal(byPath.get(`${ROUTE_PREFIX}/enable`).methods[0], 'POST')
  await byPath.get(`${ROUTE_PREFIX}/enable`).fetch()
  await byPath.get(`${ROUTE_PREFIX}/disable`).fetch()
  assert.deepEqual(calls, ['enable', 'disable'])
})

test('route failures become JSON errors instead of rejected responses', async () => {
  const ctx = fakeContext()
  const routes = createKeepAwakeRoutes(ctx, {
    async status() { throw new Error('pmset unavailable') },
    enable() { return Promise.resolve() },
    disable() { return Promise.resolve() },
  })
  const statusRoute = routes.find(route => route.path.endsWith('/status'))
  const response = await statusRoute.fetch()
  assert.equal(response.status, 500)
  assert.equal((await response.json()).code, 'status-failed')
  assert.equal(ctx.logger.warnings.length, 1)
})
