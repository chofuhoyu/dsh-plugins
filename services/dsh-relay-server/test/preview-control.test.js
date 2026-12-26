import assert from 'node:assert/strict'
import { dirname, join, resolve } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import { createPreviewGateway } from '../preview/gateway.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const SCENARIO_ROOT = join(ROOT, 'preview', 'scenarios')

function makeScenario(id, overrides = {}) {
  return {
    id,
    title: `场景 ${id}`,
    description: `描述 ${id}`,
    expect: `预期 ${id}`,
    steps: [`步骤一 ${id}`, `步骤二 ${id}`],
    dir: join(SCENARIO_ROOT, id),
    manifest: {},
    ...overrides,
  }
}

function makeController({ scenarios = [makeScenario('first'), makeScenario('second')] } = {}) {
  let active
  const calls = []
  const controller = {
    calls,
    meta: () => ({
      branch: 'test-branch',
      version: '0.5.1-test',
      root: ROOT,
      scenarioRoot: SCENARIO_ROOT,
    }),
    scan: () => ({ scenarios, problems: [] }),
    getActive: () => active,
    getUpstream: () => active?.upstreamOrigin
      ? { origin: active.upstreamOrigin, sessionToken: 'preview-session' }
      : undefined,
    async activate(id, { restart = false } = {}) {
      calls.push({ type: 'activate', id, restart })
      active = { scenarioId: id, starting: true }
      active = {
        scenarioId: id,
        upstreamOrigin: 'http://127.0.0.1:4321',
        sessionToken: 'preview-session',
        targets: [{ label: '打开会话', path: `/s/${id}` }],
        runtimeDir: `/tmp/dsh-relay-preview/${id}`,
        warning: '仅用于测试的提示',
      }
      return active
    },
    async stop() {
      calls.push({ type: 'stop' })
      active = undefined
    },
  }
  return controller
}

async function startGateway(t, controller) {
  const gateway = createPreviewGateway({ controller })
  const address = await gateway.listen('127.0.0.1', 0)
  t.after(() => gateway.close())
  return `http://${address.host}:${address.port}`
}

function postJson(url, body) {
  return fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}

test('relay preview renders the shared single-column control page', async (t) => {
  const controller = makeController()
  const base = await startGateway(t, controller)

  const response = await fetch(`${base}/__preview`)
  assert.equal(response.status, 200)
  const html = await response.text()

  assert.match(html, /<title>dsh-relay-server · DSH Preview<\/title>/)
  assert.doesNotMatch(html, /class="grid"/)
  assert.match(html, /class="panel current"/)
  assert.match(html, /class="panel library"/)
  assert.match(html, /class="source is-manifest"[^>]*>package\.json</)
  assert.match(html, /class="source is-manifest"[^>]*>scenario\.json</)
  assert.match(html, /manifest · expect/)
  assert.match(html, /manifest · steps/)
  assert.doesNotMatch(html, /manifest · patch/)
  assert.match(html, /尚未选择场景。真实 relay server 尚未启动/)
  assert.equal(controller.calls.length, 0)
})

test('relay activation returns targets and the stop action without reloading the page', async (t) => {
  const controller = makeController()
  const base = await startGateway(t, controller)

  const response = await postJson(`${base}/__preview/activate`, { scenario: 'first' })
  assert.equal(response.status, 200)
  assert.equal(response.headers.get('location'), null)
  assert.match(response.headers.get('content-type'), /^application\/json/)
  const data = await response.json()

  assert.equal(data.ok, true)
  assert.equal(data.title, '场景 first')
  assert.deepEqual(data.active, { scenarioId: 'first', status: 'ready' })
  assert.deepEqual(controller.calls, [{ type: 'activate', id: 'first', restart: false }])
  assert.match(data.html, /href="\/s\/first"/)
  assert.doesNotMatch(data.html, /target="_blank"/)
  assert.match(data.html, /打开会话/)
  assert.match(data.html, /data-action="stop"/)
  assert.match(data.html, /data-restart="1"/)
  assert.match(data.html, /已就绪/)
  assert.match(data.html, /隔离的 relay server 正在运行/)
  assert.match(data.html, /仅用于测试的提示/)
})

test('relay scenario links activate via redirect once and then render in place', async (t) => {
  const controller = makeController()
  const base = await startGateway(t, controller)

  const first = await fetch(`${base}/__preview?scenario=first`, { redirect: 'manual' })
  assert.equal(first.status, 303)
  assert.equal(first.headers.get('location'), '/__preview?scenario=first')
  assert.deepEqual(controller.calls[0], { type: 'activate', id: 'first', restart: false })

  const again = await fetch(`${base}/__preview?scenario=first`)
  assert.equal(again.status, 200)
  assert.equal(controller.calls.length, 1)

  const restart = await fetch(`${base}/__preview?scenario=first&restart=1`, { redirect: 'manual' })
  assert.equal(restart.status, 303)
  assert.equal(controller.calls.at(-1).restart, true)
})

test('closing the relay preview keeps the gateway and returns to the idle control page', async (t) => {
  const controller = makeController()
  const base = await startGateway(t, controller)
  await postJson(`${base}/__preview/activate`, { scenario: 'first' })

  const response = await postJson(`${base}/__preview/stop`, {})
  const data = await response.json()

  assert.equal(data.ok, true)
  assert.equal(data.active, null)
  assert.deepEqual(controller.calls.at(-1), { type: 'stop' })
  assert.match(data.html, /选择一个场景开始/)
  assert.match(data.html, /status-chip idle/)
  assert.doesNotMatch(data.html, /href="\/s\/first"/)

  const root = await fetch(`${base}/`, { redirect: 'manual' })
  assert.equal(root.status, 302)
  assert.equal(root.headers.get('location'), '/__preview')
})
