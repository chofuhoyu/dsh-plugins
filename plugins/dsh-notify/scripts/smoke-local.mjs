/**
 * Dependency-free smoke test for the local notification component of
 * dsh-notify.
 *
 * Drives the real notification broker, channel, and page routes through the
 * delivery handshake, client selection, timeout paths, focus command, and the
 * Host entry's optional-service boundaries.
 *
 * Run with `node scripts/smoke-local.mjs`.
 */

import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { installLocalNotifications } from '../local.js'
import { focusPrimaryWindow } from '../host/local/focus.js'
import { createLocalRoutes, LOCAL_ROUTE_PREFIX } from '../host/local/http.js'
import { LocalChannel } from '../host/local/local-channel.js'
import { LocalNotifier } from '../host/local/notifier.js'
import { WINDOWS_PROTOCOL, WindowsNativeToasts } from '../host/local/windows.js'

// The broker's timers are unref'd so the Host can shut down freely; keep this
// top-level test process alive while those timers settle.
const keepAlive = setInterval(() => {}, 1000)

const POLL_PATH = `${LOCAL_ROUTE_PREFIX}/poll`
const ACK_PATH = `${LOCAL_ROUTE_PREFIX}/ack`
const STATE_PATH = `${LOCAL_ROUTE_PREFIX}/state`
const FOCUS_PATH = `${LOCAL_ROUTE_PREFIX}/focus`
const TOAST_PATH = `${LOCAL_ROUTE_PREFIX}/toast`

function get(path) {
  return new Request(`http://dsh.test${path}`, { method: 'GET' })
}

function post(path, body) {
  return new Request(`http://dsh.test${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}

function routesOf(routes) {
  return new Map(routes.map(route => [route.path, route]))
}

function pageState(overrides = {}) {
  return {
    visible: true,
    focused: true,
    permission: 'granted',
    desktop: false,
    ...overrides,
  }
}

function pollQuery(client, state = pageState()) {
  return `?client=${encodeURIComponent(client)}&visible=${state.visible ? 1 : 0}&focused=${state.focused ? 1 : 0}` +
    `&permission=${encodeURIComponent(state.permission)}&desktop=${state.desktop ? 1 : 0}`
}

function createPluginHarness(options = {}) {
  const effects = []
  const channels = []
  const routes = []
  const warnings = []
  const notify = {
    registerChannel(channel) {
      channels.push(channel)
      return () => {
        const index = channels.indexOf(channel)
        if (index >= 0) channels.splice(index, 1)
      }
    },
  }
  const connection = {
    fetch: {
      register(route) {
        routes.push(route)
        return () => {
          const index = routes.indexOf(route)
          if (index >= 0) routes.splice(index, 1)
        }
      },
    },
  }
  const ctx = {
    logger: { info() {}, warn(message) { warnings.push(String(message)) } },
    effect(callback) {
      const dispose = callback()
      if (typeof dispose === 'function') effects.push(dispose)
      return dispose
    },
    inject(names, callback) {
      const services = {}
      if (options.notify !== false && names.includes('notify')) services.notify = notify
      if (options.connection !== false && names.includes('connection')) services.connection = connection
      if (Object.keys(services).length !== names.length) return
      const scope = {
        get(name) { return services[name] },
        effect(effectCallback) {
          const dispose = effectCallback()
          if (typeof dispose === 'function') effects.push(dispose)
          return dispose
        },
      }
      callback(scope)
    },
  }
  return {
    ctx,
    channels,
    routes,
    warnings,
    dispose() {
      for (const effect of effects.splice(0).reverse()) effect()
    },
  }
}

// -- broker handshake ------------------------------------------------------

{
  const notifier = new LocalNotifier({ waitForClientMs: 20, ackTimeoutMs: 1000, pollTimeoutMs: 1000 })
  const poll = notifier.poll('page-a', pageState())
  const deliveryPromise = notifier.deliver({ title: 'Alpha', body: 'Body' })
  const delivery = await poll
  assert.ok(delivery, 'a waiting page receives the notification')
  assert.equal(delivery.notification.title, 'Alpha')
  assert.equal(notifier.ack('page-a', delivery.id, true).settled, true)
  assert.deepEqual(await deliveryPromise, { ok: true })
  notifier.dispose()
}

{
  const notifier = new LocalNotifier({ waitForClientMs: 5, ackTimeoutMs: 1000, pollTimeoutMs: 1000 })
  assert.deepEqual(await notifier.deliver({ title: 'Nobody' }), { ok: false, error: 'no-local-client' })
  notifier.dispose()
}

{
  const notifier = new LocalNotifier({ waitForClientMs: 20, ackTimeoutMs: 5, pollTimeoutMs: 1000 })
  const poll = notifier.poll('page-a', pageState())
  const deliveryPromise = notifier.deliver({ title: 'Timeout' })
  const delivery = await poll
  assert.ok(delivery)
  assert.deepEqual(await deliveryPromise, { ok: false, error: 'not-acknowledged' })
  notifier.dispose()
}

{
  const notifier = new LocalNotifier({ waitForClientMs: 20, ackTimeoutMs: 1000, pollTimeoutMs: 1000 })
  const poll = notifier.poll('page-a', pageState())
  const deliveryPromise = notifier.deliver({ title: 'Denied' })
  const delivery = await poll
  assert.ok(delivery)
  assert.equal(notifier.ack('page-b', delivery.id, true).ok, false, 'another page cannot acknowledge')
  assert.equal(notifier.ack('page-a', delivery.id, false, 'permission-denied').settled, true)
  assert.deepEqual(await deliveryPromise, { ok: false, error: 'permission-denied' })
  notifier.dispose()
}

// -- page selection and state refresh -------------------------------------

{
  const notifier = new LocalNotifier({ waitForClientMs: 20, ackTimeoutMs: 1000, pollTimeoutMs: 1000 })
  const granted = notifier.poll('granted-background', pageState({ visible: false, focused: false }))
  const focused = notifier.poll('focused-unpermitted', pageState({ permission: 'default' }))
  const firstPromise = notifier.deliver({ title: 'First' })
  const first = await granted
  assert.ok(first, 'a granted background page is preferred over an unpermitted focused page')
  assert.equal(notifier.ack('granted-background', first.id, true).settled, true)
  assert.deepEqual(await firstPromise, { ok: true })

  const secondPromise = notifier.deliver({ title: 'Second' })
  const second = await focused
  assert.ok(second)
  assert.equal(second.notification.title, 'Second')
  assert.equal(notifier.ack('focused-unpermitted', second.id, true).settled, true)
  assert.deepEqual(await secondPromise, { ok: true })
  notifier.dispose()
}

{
  const notifier = new LocalNotifier({ waitForClientMs: 20, ackTimeoutMs: 1000, pollTimeoutMs: 1000 })
  const poll = notifier.poll('page-a', pageState({ permission: 'default', focused: false, visible: false }))
  assert.equal(notifier.updateState('page-a', pageState()), true)
  assert.equal(notifier.updateState('page-missing', pageState()), false)
  const deliveryPromise = notifier.deliver({ title: 'Refreshed' })
  const delivery = await poll
  assert.ok(delivery)
  assert.equal(notifier.ack('page-a', delivery.id, true).settled, true)
  assert.deepEqual(await deliveryPromise, { ok: true })
  notifier.dispose()
}

{
  const notifier = new LocalNotifier({ waitForClientMs: 10, ackTimeoutMs: 1000, pollTimeoutMs: 1000 })
  const controller = new AbortController()
  const poll = notifier.poll('page-a', pageState(), controller.signal)
  controller.abort()
  assert.equal(await poll, null)
  assert.deepEqual(await notifier.deliver({ title: 'Aborted' }), { ok: false, error: 'no-local-client' })
  notifier.dispose()
}

{
  const notifier = new LocalNotifier({ waitForClientMs: 20, ackTimeoutMs: 1000, pollTimeoutMs: 1000 })
  const firstPoll = notifier.poll('page-a', pageState())
  const firstPromise = notifier.deliver({ title: 'First' })
  const firstDelivery = await firstPoll
  const secondPromise = notifier.deliver({ title: 'Second' })
  let secondSettled = false
  void secondPromise.then(() => { secondSettled = true })
  await new Promise(resolve => setTimeout(resolve, 40))
  assert.equal(secondSettled, false, 'a queued notification waits while a page is displaying another one')
  assert.equal(notifier.ack('page-a', firstDelivery.id, true).settled, true)
  assert.deepEqual(await firstPromise, { ok: true })
  const secondPoll = notifier.poll('page-a', pageState())
  const secondDelivery = await secondPoll
  assert.ok(secondDelivery)
  assert.equal(secondDelivery.notification.title, 'Second')
  assert.equal(notifier.ack('page-a', secondDelivery.id, true).settled, true)
  assert.deepEqual(await secondPromise, { ok: true })
  notifier.dispose()
}

{
  const notifier = new LocalNotifier({ waitForClientMs: 1000, ackTimeoutMs: 1000, pollTimeoutMs: 1000 })
  const poll = notifier.poll('page-a', pageState())
  notifier.dispose()
  assert.equal(await poll, null)
}

{
  const notifier = new LocalNotifier({ waitForClientMs: 1000, ackTimeoutMs: 1000, pollTimeoutMs: 1000 })
  const deliveryPromise = notifier.deliver({ title: 'Unloading' })
  notifier.dispose()
  assert.deepEqual(await deliveryPromise, { ok: false, error: 'disposed' })
}

{
  const notifier = new LocalNotifier({ pollTimeoutMs: 1000, clickWaitMs: 1000 })
  const poll = notifier.poll('page-a', pageState())
  assert.equal(notifier.click({ sessionId: 'session-1' }), true)
  assert.deepEqual(await poll, { click: { sessionId: 'session-1' } })

  assert.equal(notifier.click({ sessionId: 'session-2' }), true)
  const deliveryPromise = notifier.deliver({ title: 'After click' })
  const clicked = await notifier.poll('page-a', pageState())
  assert.deepEqual(clicked, { click: { sessionId: 'session-2' } })
  const next = await notifier.poll('page-a', pageState())
  assert.equal(next.notification.title, 'After click')
  assert.equal(notifier.ack('page-a', next.id, true).settled, true)
  assert.deepEqual(await deliveryPromise, { ok: true })
  notifier.dispose()
}

{
  const notifier = new LocalNotifier({ pollTimeoutMs: 10, clickWaitMs: 5 })
  assert.equal(notifier.click({ sessionId: 'expired' }), true)
  await new Promise(resolve => setTimeout(resolve, 20))
  assert.equal(await notifier.poll('page-a', pageState()), null)
  notifier.dispose()
}

// -- channel contract ------------------------------------------------------

{
  const notifier = new LocalNotifier({ waitForClientMs: 20, ackTimeoutMs: 1000, pollTimeoutMs: 1000 })
  const channel = new LocalChannel(notifier)
  assert.equal(channel.id, 'local')
  assert.equal(channel.label, 'Local')
  assert.deepEqual(channel.preview({ title: '[DSH] Session', body: 'Turn finished' }), {
    title: '[DSH] Session',
    body: 'Turn finished',
  })

  const poll = notifier.poll('page-a', pageState())
  const deliveryPromise = channel.deliver({
    id: 'notification-1',
    kind: 'approval',
    title: '[DSH] Session',
    body: 'Approval needed',
    target: { sessionId: 'session-1', callId: 'call-1', turn: 2, extra: 'drop' },
  })
  const delivery = await poll
  assert.ok(delivery)
  assert.equal(delivery.notification.id, 'notification-1')
  assert.equal(delivery.notification.kind, 'approval')
  assert.deepEqual(delivery.notification.target, { sessionId: 'session-1', callId: 'call-1', turn: 2 })
  assert.equal(notifier.ack('page-a', delivery.id, true).settled, true)
  assert.deepEqual(await deliveryPromise, {
    ok: true,
    rendered: { title: '[DSH] Session', body: 'Approval needed' },
  })

  const noClientPromise = channel.deliver({ title: 'No page' })
  const noClient = await noClientPromise
  assert.equal(noClient.ok, false)
  assert.equal(noClient.error, 'no-local-client')
  assert.deepEqual(noClient.rendered, { title: 'No page', body: '' })
  notifier.dispose()
}

// -- page routes -----------------------------------------------------------

{
  const notifier = new LocalNotifier({ waitForClientMs: 50, ackTimeoutMs: 1000, pollTimeoutMs: 1000 })
  const routes = routesOf(createLocalRoutes(notifier, { focus: async () => ({ ok: true }) }))
  assert.deepEqual([...routes.keys()].sort(), [ACK_PATH, FOCUS_PATH, POLL_PATH, STATE_PATH, TOAST_PATH].sort())
  assert.deepEqual(routes.get(POLL_PATH).methods, ['GET'])
  assert.deepEqual(routes.get(ACK_PATH).methods, ['POST'])

  const pollPromise = routes.get(POLL_PATH).fetch(get(`${POLL_PATH}${pollQuery('page-a')}`))
  const deliverPromise = notifier.deliver({ title: 'Route', body: 'Body' })
  const pollResponse = await pollPromise
  assert.equal(pollResponse.status, 200)
  const payload = await pollResponse.json()
  assert.equal(payload.notification.title, 'Route')
  assert.equal(typeof payload.id, 'string')

  const invalidPoll = await routes.get(POLL_PATH).fetch(get(`${POLL_PATH}?client=has%20space`))
  assert.equal(invalidPoll.status, 400)

  const stateResponse = await routes.get(STATE_PATH).fetch(post(STATE_PATH, {
    client: 'page-a', visible: true, focused: true, permission: 'granted', desktop: true,
  }))
  assert.deepEqual(await stateResponse.json(), { ok: true, updated: false })

  const ackResponse = await routes.get(ACK_PATH).fetch(post(ACK_PATH, {
    client: 'page-a', id: payload.id, ok: true,
  }))
  assert.equal(ackResponse.status, 200)
  assert.deepEqual(await ackResponse.json(), { ok: true, settled: true })
  assert.deepEqual(await deliverPromise, { ok: true })

  const staleAck = await routes.get(ACK_PATH).fetch(post(ACK_PATH, {
    client: 'page-a', id: payload.id, ok: true,
  }))
  assert.deepEqual(await staleAck.json(), { ok: true, settled: false })

  const badAck = await routes.get(ACK_PATH).fetch(post(ACK_PATH, { client: 'page-a', id: 'x', ok: 'yes' }))
  assert.equal(badAck.status, 400)

  const deniedFocus = await routes.get(FOCUS_PATH).fetch(post(FOCUS_PATH, { desktop: false }))
  assert.equal(deniedFocus.status, 400)
  const focusResponse = await routes.get(FOCUS_PATH).fetch(post(FOCUS_PATH, { desktop: true }))
  assert.deepEqual(await focusResponse.json(), { ok: true })

  const clickPoll = routes.get(POLL_PATH).fetch(get(`${POLL_PATH}${pollQuery('page-a')}`))
  notifier.click({ sessionId: 'route-click' })
  assert.deepEqual(await (await clickPoll).json(), { ok: true, click: { sessionId: 'route-click' } })

  const noWindowsToast = routes.get(TOAST_PATH).fetch(post(TOAST_PATH, { title: 'Toast' }))
  assert.deepEqual(await (await noWindowsToast).json(), { ok: false, error: 'not-supported' })

  notifier.dispose()
}

{
  const notifier = new LocalNotifier({ pollTimeoutMs: 1000 })
  let shown
  const routes = routesOf(createLocalRoutes(notifier, {
    windows: {
      async show(payload) {
        shown = payload
        return { ok: true }
      },
    },
  }))
  const response = await routes.get(TOAST_PATH).fetch(post(TOAST_PATH, {
    title: 'Toast title',
    body: 'Toast body',
    target: { sessionId: 'session-toast', callId: 'call-toast', extra: 'drop' },
  }))
  assert.deepEqual(await response.json(), { ok: true })
  assert.deepEqual(shown, {
    title: 'Toast title',
    body: 'Toast body',
    target: { sessionId: 'session-toast', callId: 'call-toast' },
  })

  const failed = routesOf(createLocalRoutes(notifier, { windows: { show: async () => ({ ok: false, error: 'toast-failed' }) } }))
  const failedResponse = await failed.get(TOAST_PATH).fetch(post(TOAST_PATH, { title: 'Toast' }))
  assert.deepEqual(await failedResponse.json(), { ok: false, error: 'toast-failed' })
  const emptyTitle = await routes.get(TOAST_PATH).fetch(post(TOAST_PATH, { title: '', body: 'Body' }))
  assert.deepEqual(await emptyTitle.json(), { ok: false, error: 'toast-failed' })
  notifier.dispose()
}

{
  const notifier = new LocalNotifier({ pollTimeoutMs: 5 })
  const routes = routesOf(createLocalRoutes(notifier))
  const response = await routes.get(POLL_PATH).fetch(get(`${POLL_PATH}${pollQuery('idle-page')}`))
  assert.equal(response.status, 204)
  notifier.dispose()
}

// -- Desktop focus command -------------------------------------------------

{
  const makeSpawn = (mode) => {
    const calls = []
    const spawnProcess = (command, args) => {
      calls.push({ command, args })
      const child = new EventEmitter()
      child.unref = () => {}
      queueMicrotask(() => {
        if (mode === 'error') child.emit('error', new Error('missing command'))
        else child.emit('spawn')
      })
      return child
    }
    return { calls, spawnProcess }
  }

  const mac = makeSpawn('spawn')
  assert.deepEqual(await focusPrimaryWindow({ platform: 'darwin', spawnProcess: mac.spawnProcess }), { ok: true })
  assert.equal(mac.calls[0].command, 'open')
  assert.deepEqual(mac.calls[0].args, ['dsh://open'])

  const windows = makeSpawn('spawn')
  assert.deepEqual(await focusPrimaryWindow({ platform: 'win32', spawnProcess: windows.spawnProcess }), { ok: true })
  assert.equal(windows.calls[0].command, process.env.ComSpec ?? 'cmd.exe')
  assert.deepEqual(windows.calls[0].args, ['/d', '/c', 'start', '', 'dsh://open'])

  const missing = makeSpawn('error')
  assert.deepEqual(await focusPrimaryWindow({ platform: 'darwin', spawnProcess: missing.spawnProcess }), {
    ok: false,
    error: 'focus-failed',
  })

  const unsupported = makeSpawn('spawn')
  assert.deepEqual(await focusPrimaryWindow({ platform: 'linux', spawnProcess: unsupported.spawnProcess }), {
    ok: false,
    error: 'unsupported-platform',
  })
  assert.equal(unsupported.calls.length, 0)
}

// -- Host entry boundaries -------------------------------------------------

{
  const harness = createPluginHarness()
  installLocalNotifications(harness.ctx, { windows: null })
  assert.equal(harness.channels.length, 1)
  assert.equal(harness.channels[0].id, 'local')
  assert.equal(harness.routes.length, 5)

  const routes = routesOf(harness.routes)
  const pollPromise = routes.get(POLL_PATH).fetch(get(`${POLL_PATH}${pollQuery('plugin-page')}`))
  const deliverPromise = harness.channels[0].deliver({
    id: 'plugin-notification',
    kind: 'idle',
    title: '[DSH] Plugin',
    body: 'Plugin body',
    target: { sessionId: 'session-plugin', callId: 'call-plugin' },
  })
  const pollResponse = await pollPromise
  assert.equal(pollResponse.status, 200)
  const payload = await pollResponse.json()
  assert.equal(payload.notification.title, '[DSH] Plugin')
  assert.deepEqual(payload.notification.target, { sessionId: 'session-plugin', callId: 'call-plugin' })
  const ackResponse = await routes.get(ACK_PATH).fetch(post(ACK_PATH, {
    client: 'plugin-page', id: payload.id, ok: true,
  }))
  assert.equal(ackResponse.status, 200)
  assert.deepEqual(await deliverPromise, {
    ok: true,
    rendered: { title: '[DSH] Plugin', body: 'Plugin body' },
  })
  const unsupportedToast = await routes.get(TOAST_PATH).fetch(post(TOAST_PATH, {
    title: 'Plugin toast', body: 'Body', target: { sessionId: 'session-plugin' },
  }))
  assert.deepEqual(await unsupportedToast.json(), { ok: false, error: 'not-supported' })
  harness.dispose()
  assert.equal(harness.channels.length, 0)
  assert.equal(harness.routes.length, 0)
}

{
  const harness = createPluginHarness({ notify: false })
  installLocalNotifications(harness.ctx, { windows: null })
  assert.equal(harness.channels.length, 0)
  assert.equal(harness.routes.length, 5)
  harness.dispose()
}

{
  const harness = createPluginHarness({ connection: false })
  installLocalNotifications(harness.ctx, { windows: null })
  assert.equal(harness.channels.length, 1)
  assert.equal(harness.routes.length, 0)
  harness.dispose()
}

// -- Windows native toast bridge -------------------------------------------

{
  const dir = await mkdtemp(join(tmpdir(), 'dsh-notify-local-'))
  const calls = []
  const clicked = []
  let focused = 0
  const run = async (command, args, options) => {
    const script = args[args.indexOf('-File') + 1] ?? ''
    calls.push({ command, args, options, script })
    if (script.endsWith('windows-register.ps1')) return { stdout: 'protocol registered\n', stderr: '' }
    if (script.endsWith('windows-toast.ps1')) return { stdout: 'toast shown\n', stderr: '' }
    throw new Error(`unexpected helper: ${script}`)
  }
  const windows = new WindowsNativeToasts({
    platform: 'win32',
    aumid: 'test.aumid',
    onClick: target => { clicked.push(target) },
    focus: () => { focused += 1; return Promise.resolve({ ok: true }) },
    run,
    stateDir: dir,
  })

  assert.deepEqual(await windows.show({
    title: 'Toast title',
    body: 'Toast body',
    target: { sessionId: 'session-1', callId: 'call-1' },
  }), { ok: true })
  assert.equal(calls.length, 2)
  assert.equal(calls[0].script, windows.scripts.register)
  assert.ok(calls[0].args.includes(WINDOWS_PROTOCOL))
  assert.equal(calls[1].script, windows.scripts.toast)
  const payload = JSON.parse(Buffer.from(calls[1].args[calls[1].args.indexOf('-Payload') + 1], 'base64').toString('utf8'))
  assert.deepEqual(payload, {
    aumid: 'test.aumid',
    title: 'Toast title',
    body: 'Toast body',
    launch: `${WINDOWS_PROTOCOL}://open?session=session-1`,
  })

  const state = JSON.parse(await readFile(join(dir, 'state.json'), 'utf8'))
  assert.equal(state.port, windows.port)
  assert.ok(typeof state.token === 'string' && state.token.length >= 32)
  const invalidToken = await fetch(`http://127.0.0.1:${state.port}/click?token=wrong`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ sessionId: 'session-1' }),
  })
  assert.equal(invalidToken.status, 403)
  const invalidSession = await fetch(`http://127.0.0.1:${state.port}/click?token=${state.token}`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ sessionId: '' }),
  })
  assert.equal(invalidSession.status, 400)
  const clickedResponse = await fetch(`http://127.0.0.1:${state.port}/click?token=${state.token}`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ sessionId: 'session-1' }),
  })
  assert.equal(clickedResponse.status, 202)
  assert.deepEqual(clicked, [{ sessionId: 'session-1' }])
  assert.equal(focused, 1)

  const beforeTest = calls.length
  assert.deepEqual(await windows.show({ title: 'Test', body: '', target: {} }), { ok: true })
  const testPayload = JSON.parse(Buffer.from(
    calls[beforeTest].args[calls[beforeTest].args.indexOf('-Payload') + 1],
    'base64',
  ).toString('utf8'))
  assert.equal(testPayload.launch, 'dsh://open')

  await windows.dispose()
  await assert.rejects(readFile(join(dir, 'state.json')))
  await rm(dir, { recursive: true, force: true })
}

{
  const dir = await mkdtemp(join(tmpdir(), 'dsh-notify-local-'))
  const windows = new WindowsNativeToasts({
    platform: 'win32',
    aumid: 'test.aumid',
    stateDir: dir,
    run: async (_command, args) => {
      const script = args[args.indexOf('-File') + 1] ?? ''
      if (script.endsWith('windows-register.ps1')) return { stdout: '', stderr: 'denied' }
      return { stdout: '', stderr: '' }
    },
  })
  assert.deepEqual(await windows.show({ title: 'Setup fails' }), { ok: false, error: 'toast-setup-failed' })
  await assert.rejects(readFile(join(dir, 'state.json')))
  await windows.dispose()
  await rm(dir, { recursive: true, force: true })
}

{
  const dir = await mkdtemp(join(tmpdir(), 'dsh-notify-local-'))
  const windows = new WindowsNativeToasts({
    platform: 'win32',
    aumid: 'test.aumid',
    stateDir: dir,
    run: async (_command, args) => {
      const script = args[args.indexOf('-File') + 1] ?? ''
      if (script.endsWith('windows-register.ps1')) return { stdout: 'protocol registered\n', stderr: '' }
      return { stdout: '', stderr: 'toast failed' }
    },
  })
  assert.deepEqual(await windows.show({ title: 'Toast fails' }), { ok: false, error: 'toast-failed' })
  await windows.dispose()
  await rm(dir, { recursive: true, force: true })
}

{
  const windows = new WindowsNativeToasts({ platform: 'darwin' })
  assert.deepEqual(await windows.show({ title: 'Unsupported' }), { ok: false, error: 'not-supported' })
  await windows.dispose()
}

// -- Windows helper scripts satisfy their contract -------------------------

{
  const scripts = {}
  for (const name of ['windows-toast.ps1', 'windows-register.ps1', 'windows-click.ps1', 'windows-click.vbs']) {
    const content = await readFile(new URL(`../host/local/${name}`, import.meta.url), 'utf8')
    scripts[name] = content
    assert.ok([...content].every(char => char.codePointAt(0) < 128), `${name} must stay ASCII`)
  }
  assert.ok(scripts['windows-toast.ps1'].includes('ToastNotificationManager'))
  assert.ok(scripts['windows-toast.ps1'].includes('activationType="protocol"'))
  assert.ok(scripts['windows-toast.ps1'].includes('toast shown'))
  assert.ok(scripts['windows-register.ps1'].includes('URL Protocol'))
  assert.ok(scripts['windows-register.ps1'].includes('protocol registered'))
  assert.ok(scripts['windows-click.ps1'].includes('dsh-notify-local'))
  assert.ok(scripts['windows-click.ps1'].includes('state.json'))
  assert.ok(scripts['windows-click.vbs'].includes('windows-click.ps1'))
}

clearInterval(keepAlive)
console.log('smoke ok: broker, channel, routes, focus, Host entry, and Windows toast bridge')
