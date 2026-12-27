import assert from 'node:assert/strict'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import { createPortal } from './portal.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const PLUGIN_DIR = join(ROOT, 'plugins', 'dsh-notify')
const SCENARIO_ROOT = join(PLUGIN_DIR, 'preview', 'scenarios')

function makeScenario(id, overrides = {}) {
  return {
    id,
    title: `场景 ${id}`,
    description: `描述 ${id}`,
    expect: `预期 ${id}`,
    steps: [`步骤一 ${id}`, `步骤二 ${id}`],
    patch: [{ id: 'notify', config: { routes: { bark: false, local: false } } }],
    dir: join(SCENARIO_ROOT, id),
    manifest: {},
    ...overrides,
  }
}

function makeController({ scenarios = [makeScenario('first'), makeScenario('second')], activate } = {}) {
  let active
  const calls = []
  const controller = {
    calls,
    meta: () => ({
      pluginName: 'dsh-notify',
      branch: 'test-branch',
      dshVersion: '0.3.0-test',
      pluginVersion: '0.1.2',
      root: ROOT,
      scenarioRoot: SCENARIO_ROOT,
    }),
    scan: () => ({ scenarios, problems: [] }),
    getActive: () => active,
    setActive(value) { active = value },
    async activate(id, options = {}) {
      calls.push({ type: 'activate', id, restart: options.restart === true })
      if (!scenarios.some(scenario => scenario.id === id)) throw new Error(`unknown preview scenario "${id}"`)
      active = { scenarioId: id, starting: true }
      if (activate) {
        await activate(id, options, (value) => { active = value })
        return active
      }
      active = {
        scenarioId: id,
        dshUrl: `http://127.0.0.1:4321/${id}`,
        status: { ok: true, applied: true, at: 1_700_000_000_000, message: 'scenario applied' },
        logFile: join(tmpdir(), 'dsh-preview-test', id, 'dsh.log'),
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

async function startPortal(t, controller) {
  const portal = createPortal({ controller })
  const address = await portal.listen('127.0.0.1', 0)
  t.after(() => portal.close())
  return `http://${address.host}:${address.port}`
}

function postJson(url, body) {
  return fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}

test('control page is single column and labels manifest-provided content', async (t) => {
  const scenario = makeScenario('first', {
    expect: '预期：应该出现 <预览> 结果',
    patch: [{ id: 'notify', config: { routes: { bark: false } } }],
  })
  const controller = makeController({ scenarios: [scenario] })
  const base = await startPortal(t, controller)

  const response = await fetch(`${base}/__preview`)
  assert.equal(response.status, 200)
  const html = await response.text()

  assert.doesNotMatch(html, /class="grid"/)
  assert.match(html, /class="panel current"/)
  assert.match(html, /class="panel library"/)
  assert.match(html, /class="source is-manifest"[^>]*>package\.json</)
  assert.match(html, /class="source is-manifest"[^>]*>scenario\.json</)
  assert.match(html, /manifest · expect/)
  assert.match(html, /manifest · steps/)
  assert.match(html, /manifest · patch/)
  assert.match(html, /plugins[\\/]dsh-notify[\\/]preview[\\/]scenarios[\\/]first[\\/]scenario\.json/)
  assert.match(html, /预期：应该出现 &lt;预览&gt; 结果/)
  assert.match(html, /插件 manifest/)
  assert.match(html, /未激活的场景只被读取，不会执行/)
  assert.equal(controller.calls.length, 0)
})

test('control page lists companion plugins installed into the same preview instance', async (t) => {
  const controller = makeController()
  const meta = controller.meta
  controller.meta = () => ({
    ...meta(),
    companionPlugins: [
      { name: 'dsh-always-auto', version: '0.3.0', directory: 'dsh-always-auto' },
      { name: 'dsh-relay', version: '0.2.0', directory: 'dsh-relay' },
    ],
  })
  const base = await startPortal(t, controller)

  const html = await (await fetch(`${base}/__preview`)).text()
  assert.match(html, /dsh-notify/)
  assert.match(html, /dsh-always-auto/)
  assert.match(html, /0\.3\.0/)
  assert.match(html, /dsh-relay/)
  assert.match(html, /0\.2\.0/)
})

test('scenario manifest text is escaped and patch details stay collapsed', async (t) => {
  const scenario = makeScenario('unsafe', {
    title: '<img src=x onerror=alert(1)>',
    description: '</script><script>alert(1)</script>',
    patch: [{ id: 'notify', config: { text: '</script><b>patched</b>' } }],
  })
  const controller = makeController({ scenarios: [scenario] })
  const base = await startPortal(t, controller)

  const html = await (await fetch(`${base}/__preview`)).text()
  assert.doesNotMatch(html, /<img src=x/)
  assert.doesNotMatch(html, /<script>alert\(1\)<\/script>/)
  assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt;/)
  assert.match(html, /&lt;\/script&gt;&lt;script&gt;alert\(1\)&lt;\/script&gt;/)
  assert.match(html, /<details class="scenario-details" data-details="unsafe">/)
})

test('POST activate updates the page without a redirect or full reload', async (t) => {
  const controller = makeController()
  const base = await startPortal(t, controller)

  const response = await postJson(`${base}/__preview/activate`, { scenario: 'first' })
  assert.equal(response.status, 200)
  assert.equal(response.headers.get('location'), null)
  assert.match(response.headers.get('content-type'), /^application\/json/)
  const data = await response.json()

  assert.equal(data.ok, true)
  assert.equal(data.title, '场景 first')
  assert.deepEqual(data.active, { scenarioId: 'first', status: 'ready' })
  assert.equal(controller.calls.length, 1)
  assert.deepEqual(controller.calls[0], { type: 'activate', id: 'first', restart: false })
  assert.match(data.html, /id="current"/)
  assert.match(data.html, /href="http:\/\/127\.0\.0\.1:4321\/first"/)
  assert.match(data.html, /打开 DSH/)
  assert.match(data.html, /data-action="stop"/)
  assert.match(data.html, /preview kit 已应用/)
  assert.match(data.html, /id="scenarios"/)

  const page = await (await fetch(`${base}/__preview`)).text()
  assert.match(page, /场景 first/)
  assert.match(page, /已就绪/)
})

test('switching scenarios via POST uses a fresh activation and answers with the new state', async (t) => {
  const controller = makeController()
  const base = await startPortal(t, controller)

  const first = await (await postJson(`${base}/__preview/activate`, { scenario: 'first' })).json()
  assert.equal(first.active.scenarioId, 'first')

  const second = await (await postJson(`${base}/__preview/activate`, { scenario: 'second' })).json()
  assert.equal(second.ok, true)
  assert.equal(second.active.scenarioId, 'second')
  assert.match(second.html, /http:\/\/127\.0\.0\.1:4321\/second/)
  assert.deepEqual(controller.calls.map(call => call.id), ['first', 'second'])
})

test('restarting a scenario asks the controller to restart it and stays on the same URL', async (t) => {
  const controller = makeController()
  const base = await startPortal(t, controller)

  await postJson(`${base}/__preview/activate`, { scenario: 'first' })
  const response = await postJson(`${base}/__preview/activate`, { scenario: 'first', restart: true })
  const data = await response.json()

  assert.equal(data.ok, true)
  assert.equal(controller.calls.at(-1).restart, true)
  assert.equal(data.active.scenarioId, 'first')
})

test('closing the preview stops the runtime and returns to the idle page', async (t) => {
  const controller = makeController()
  const base = await startPortal(t, controller)
  await postJson(`${base}/__preview/activate`, { scenario: 'first' })

  const response = await postJson(`${base}/__preview/stop`, {})
  const data = await response.json()

  assert.equal(data.ok, true)
  assert.equal(data.error, null)
  assert.equal(data.active, null)
  assert.equal(controller.calls.at(-1).type, 'stop')
  assert.match(data.html, /选择一个场景开始/)
  assert.match(data.html, /status-chip idle/)
})

test('a failing activation is reported in place and does not lose the error', async (t) => {
  const controller = makeController({
    activate: async (id, _options, setActive) => {
      setActive({ scenarioId: id, error: 'mock DSH exited before becoming ready' })
      throw new Error('mock DSH exited before becoming ready')
    },
  })
  const base = await startPortal(t, controller)

  const response = await postJson(`${base}/__preview/activate`, { scenario: 'first' })
  assert.equal(response.status, 200)
  const data = await response.json()

  assert.equal(data.ok, false)
  assert.equal(data.error, 'mock DSH exited before becoming ready')
  assert.deepEqual(data.active, { scenarioId: 'first', status: 'error' })
  assert.match(data.html, /启动失败/)
  assert.match(data.html, /mock DSH exited before becoming ready/)
  assert.match(data.html, /data-restart="1"/)
})

test('an unknown scenario leaves the current preview alone and reports the error', async (t) => {
  const controller = makeController()
  const base = await startPortal(t, controller)
  await postJson(`${base}/__preview/activate`, { scenario: 'first' })

  const response = await postJson(`${base}/__preview/activate`, { scenario: 'missing' })
  const data = await response.json()

  assert.equal(data.ok, false)
  assert.match(data.error, /unknown preview scenario "missing"/)
  assert.deepEqual(data.active, { scenarioId: 'first', status: 'ready' })
  assert.match(data.html, /http:\/\/127\.0\.0\.1:4321\/first/)
  assert.match(data.html, /id="page-error" class="page-error" role="alert">unknown preview scenario/)
})

test('GET ?scenario=id still activates and redirects, while in-page activation stays a POST', async (t) => {
  const controller = makeController()
  const base = await startPortal(t, controller)

  const response = await fetch(`${base}/__preview?scenario=first`, { redirect: 'manual' })
  assert.equal(response.status, 303)
  assert.equal(response.headers.get('location'), '/__preview?scenario=first')
  assert.deepEqual(controller.calls[0], { type: 'activate', id: 'first', restart: false })

  const again = await fetch(`${base}/__preview?scenario=first`)
  assert.equal(again.status, 200)
  assert.equal(controller.calls.length, 1)

  const restart = await fetch(`${base}/__preview?scenario=first&restart=1`, { redirect: 'manual' })
  assert.equal(restart.status, 303)
  assert.equal(restart.headers.get('location'), '/__preview?scenario=first')
  assert.equal(controller.calls.at(-1).restart, true)

  const page = await (await fetch(`${base}/__preview?scenario=first`)).text()
  assert.match(page, /场景 first/)
  assert.match(page, /已就绪/)
})

test('concurrent activations for the same scenario share one runtime creation', async (t) => {
  let release
  const gate = new Promise(resolveGate => { release = resolveGate })
  let started = 0
  const controller = makeController({
    activate: async (id, _options, setActive) => {
      started += 1
      await gate
      setActive({ scenarioId: id, dshUrl: `http://127.0.0.1:4321/${id}`, status: { ok: true, applied: true, at: Date.now() } })
    },
  })
  const base = await startPortal(t, controller)

  const firstRequest = postJson(`${base}/__preview/activate`, { scenario: 'first' })
  const secondRequest = postJson(`${base}/__preview/activate`, { scenario: 'first' })
  await new Promise(resolveTick => setTimeout(resolveTick, 20))
  release()
  const [first, second] = await Promise.all([firstRequest, secondRequest])
  const [firstData, secondData] = await Promise.all([first.json(), second.json()])

  assert.equal(started, 1)
  assert.equal(firstData.active.scenarioId, 'first')
  assert.equal(secondData.active.scenarioId, 'first')
})

test('action endpoints reject wrong methods, cross-origin calls and non-JSON bodies', async (t) => {
  const controller = makeController()
  const base = await startPortal(t, controller)

  const wrongMethod = await fetch(`${base}/__preview/activate`)
  assert.equal(wrongMethod.status, 405)

  const plain = await fetch(`${base}/__preview/activate`, {
    method: 'POST',
    headers: { 'content-type': 'text/plain' },
    body: JSON.stringify({ scenario: 'first' }),
  })
  assert.equal(plain.status, 415)

  const crossOrigin = await fetch(`${base}/__preview/activate`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: 'http://example.com' },
    body: JSON.stringify({ scenario: 'first' }),
  })
  assert.equal(crossOrigin.status, 403)

  const missingScenario = await postJson(`${base}/__preview/activate`, {})
  assert.equal(missingScenario.status, 400)

  assert.equal(controller.calls.length, 0)
})

test('a starting scenario renders a pending state instead of an error', async (t) => {
  const controller = makeController()
  controller.setActive({ scenarioId: 'first', starting: true })
  const base = await startPortal(t, controller)

  const html = await (await fetch(`${base}/__preview`)).text()
  assert.match(html, /正在启动/)
  assert.doesNotMatch(html, /class="status-chip error"/)
  assert.doesNotMatch(html, /class="badge-current is-error"/)
  assert.match(html, /<span class="status-chip busy">/)
})
