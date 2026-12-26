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
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { installLocalNotifications } from '../local.js'
import { focusPrimaryWindow } from '../host/local/focus.js'
import { createLocalRoutes, LOCAL_ROUTE_PREFIX } from '../host/local/http.js'
import { LocalChannel } from '../host/local/local-channel.js'
import { LocalNotifier } from '../host/local/notifier.js'
import {
  parseActivation,
  WINDOWS_ACTIVATOR_CLSID,
  WINDOWS_AUMID,
  WINDOWS_PROTOCOL,
  WindowsNativeToasts,
} from '../host/local/windows.js'

// The broker's timers are unref'd so the Host can shut down freely; keep this
// top-level test process alive while those timers settle.
const keepAlive = setInterval(() => {}, 1000)

const POLL_PATH = `${LOCAL_ROUTE_PREFIX}/poll`
const ACK_PATH = `${LOCAL_ROUTE_PREFIX}/ack`
const STATE_PATH = `${LOCAL_ROUTE_PREFIX}/state`
const FOCUS_PATH = `${LOCAL_ROUTE_PREFIX}/focus`
const TOAST_PATH = `${LOCAL_ROUTE_PREFIX}/toast`
const WINDOWS_CLEANUP_PATH = `${LOCAL_ROUTE_PREFIX}/windows-cleanup`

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
  assert.deepEqual([...routes.keys()].sort(), [ACK_PATH, FOCUS_PATH, POLL_PATH, STATE_PATH, TOAST_PATH, WINDOWS_CLEANUP_PATH].sort())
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
  const noWindowsCleanup = routes.get(WINDOWS_CLEANUP_PATH).fetch(post(WINDOWS_CLEANUP_PATH, {}))
  assert.deepEqual(await (await noWindowsCleanup).json(), { ok: false, error: 'not-supported' })

  notifier.dispose()
}

{
  const notifier = new LocalNotifier({ pollTimeoutMs: 1000 })
  let shown
  let removed = 0
  const routes = routesOf(createLocalRoutes(notifier, {
    windows: {
      async show(payload) {
        shown = payload
        return { ok: true }
      },
      async unregister() {
        removed += 1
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
  const cleanupResponse = await routes.get(WINDOWS_CLEANUP_PATH).fetch(post(WINDOWS_CLEANUP_PATH, {}))
  assert.deepEqual(await cleanupResponse.json(), { ok: true })
  assert.equal(removed, 1)
  const failedCleanup = routesOf(createLocalRoutes(notifier, {
    windows: { show: async () => ({ ok: true }), unregister: async () => ({ ok: false, error: 'cleanup-failed' }) },
  }))
  const failedCleanupResponse = await failedCleanup.get(WINDOWS_CLEANUP_PATH).fetch(post(WINDOWS_CLEANUP_PATH, {}))
  assert.deepEqual(await failedCleanupResponse.json(), { ok: false, error: 'cleanup-failed' })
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
  assert.equal(harness.routes.length, 6)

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
  assert.equal(harness.routes.length, 6)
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

const wait = ms => new Promise(resolve => setTimeout(resolve, ms))

async function until(predicate, message, timeoutMs = 2000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (predicate()) return
    await wait(10)
  }
  assert.ok(predicate(), message)
}

function fakeWindowsRun(options = {}) {
  const calls = []
  const registry = new Set(options.registry ?? [])
  const missing = () => Object.assign(new Error('registry key not found'), {
    stderr: 'ERROR: The system was unable to find the specified registry key or value.',
  })
  const hasKey = key => registry.has(key) || [...registry].some(entry => entry.startsWith(`${key}\\`))
  const deleteKey = (key) => {
    let removed = false
    for (const entry of [...registry]) {
      if (entry === key || entry.startsWith(`${key}\\`)) {
        registry.delete(entry)
        removed = true
      }
    }
    return removed
  }
  const run = async (command, args, execOptions) => {
    const scriptIndex = Array.isArray(args) ? args.indexOf('-File') : -1
    const script = scriptIndex >= 0 ? args[scriptIndex + 1] ?? '' : ''
    calls.push({ command, args, options: execOptions, script })
    if (command === 'reg') {
      if (args[0] === 'add') {
        if (options.failAdd === true) {
          throw Object.assign(new Error('reg failed'), { stderr: 'ERROR: Access is denied.' })
        }
        registry.add(args[1])
      } else if (args[0] === 'delete') {
        if (!deleteKey(args[1])) throw missing()
      } else if (args[0] === 'query') {
        if (!hasKey(args[1])) throw missing()
      }
    }
    if (script.endsWith('windows-toast.ps1')) {
      return { stdout: options.toastOutput ?? 'toast shown\n', stderr: '' }
    }
    return { stdout: '', stderr: '' }
  }
  return { calls, run, registry }
}

function fakeWindowsSpawn() {
  const calls = []
  const spawnProcess = (command, args, options) => {
    const child = new EventEmitter()
    child.pid = 41000 + calls.length
    child.killed = false
    child.kill = () => { child.killed = true }
    child.unref = () => {}
    calls.push({ command, args, options, child })
    return child
  }
  return { calls, spawnProcess }
}

function windowsOptions(dir, relay, spawned, overrides = {}) {
  return {
    platform: 'win32',
    aumid: 'test.aumid',
    clsid: '{11111111-1111-1111-1111-111111111111}',
    displayName: 'Test Notify',
    onClick: () => {},
    focus: () => Promise.resolve({ ok: true }),
    run: relay.run,
    spawnProcess: spawned.spawnProcess,
    powershell: 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe',
    conhostPath: process.execPath,
    stateDir: dir,
    pollMs: 15,
    ...overrides,
  }
}

{
  const dir = await mkdtemp(join(tmpdir(), 'dsh-notify-local-'))
  const icon = join(dir, 'icon.png')
  await writeFile(icon, 'icon')
  const relay = fakeWindowsRun()
  const spawned = fakeWindowsSpawn()
  const clicked = []
  let focused = 0
  const warnings = []
  const windows = new WindowsNativeToasts(windowsOptions(dir, relay, spawned, {
    iconPath: icon,
    onClick: target => { clicked.push(target) },
    focus: () => { focused += 1; return Promise.resolve({ ok: true }) },
    logger: { warn(message) { warnings.push(String(message)) } },
  }))

  assert.equal(WINDOWS_AUMID, 'dsh-notify-local')
  assert.notEqual(WINDOWS_AUMID, 'com.deepseek.dsh')
  assert.ok(/^\{[0-9A-F-]{36}\}$/.test(WINDOWS_ACTIVATOR_CLSID))
  assert.equal(WINDOWS_PROTOCOL, 'dsh-notify-local')
  assert.ok(existsSync(windows.actionsPath()))
  assert.deepEqual(parseActivation('dsh-notify-local://open?session=session-1'), { sessionId: 'session-1' })
  assert.deepEqual(parseActivation('dsh-notify-local://open'), {})
  assert.equal(parseActivation('https://example.test/?session=session-1'), undefined)
  assert.equal(parseActivation('not a url'), undefined)

  assert.deepEqual(await windows.show({
    title: 'Toast title',
    body: 'Toast body',
    target: { sessionId: 'session-1', callId: 'call-1' },
  }), { ok: true })

  const regs = relay.calls.filter(call => call.command === 'reg')
  assert.equal(regs.length, 5)
  assert.deepEqual(regs[0].args, ['delete', 'HKCU\\Software\\Classes\\dsh-notify-local', '/f'])
  assert.ok(regs[1].args.includes('HKCU\\Software\\Classes\\AppUserModelId\\test.aumid'))
  assert.ok(regs[1].args.includes('DisplayName') && regs[1].args.includes('Test Notify'))
  assert.ok(regs[2].args.includes('CustomActivator') && regs[2].args.includes('{11111111-1111-1111-1111-111111111111}'))
  assert.ok(regs[3].args.includes('IconUri') && regs[3].args.includes(icon))
  assert.ok(regs[4].args[1].startsWith('HKCU\\Software\\Classes\\CLSID\\{11111111-1111-1111-1111-111111111111}\\LocalServer32'))
  const serverCommand = regs[4].args[regs[4].args.indexOf('/d') + 1]
  assert.ok(serverCommand.includes('--headless'))
  assert.ok(serverCommand.includes(windows.activatorPath()))
  assert.ok(serverCommand.includes(windows.actionsPath()))
  assert.ok(serverCommand.includes(windows.powershell))
  assert.ok(existsSync(windows.activatorPath()), 'the registry command names a stable activator copy')

  assert.equal(spawned.calls.length, 1)
  assert.equal(spawned.calls[0].command, process.execPath)
  assert.ok(spawned.calls[0].args.includes('--headless'))
  assert.ok(spawned.calls[0].args.includes(windows.activatorPath()))
  assert.ok(spawned.calls[0].args.includes(windows.actionsPath()))
  assert.equal(spawned.calls[0].args[spawned.calls[0].args.indexOf('-WatchPid') + 1], String(process.pid))
  assert.equal(spawned.calls[0].options.windowsHide, true)
  assert.equal(spawned.calls[0].options.stdio, 'ignore')

  const toastCalls = relay.calls.filter(call => call.script.endsWith('windows-toast.ps1'))
  assert.equal(toastCalls.length, 1)
  assert.equal(toastCalls[0].command, windows.powershell)
  const payload = JSON.parse(Buffer.from(
    toastCalls[0].args[toastCalls[0].args.indexOf('-Payload') + 1],
    'base64',
  ).toString('utf8'))
  assert.deepEqual(payload, {
    aumid: 'test.aumid',
    title: 'Toast title',
    body: 'Toast body',
    launch: `${WINDOWS_PROTOCOL}://open?session=session-1`,
  })

  // A COM activation is an activation file; the Host forwards it to the page
  // poll and raises DSH.
  const firstAction = join(windows.actionsPath(), '001-action')
  await writeFile(firstAction, 'dsh-notify-local://open?session=session-1')
  await until(() => clicked.length === 1, 'an activation file delivers its session target')
  assert.deepEqual(clicked, [{ sessionId: 'session-1' }])
  assert.equal(focused, 1)
  assert.equal(existsSync(firstAction), false, 'a consumed activation file is removed')

  const secondAction = join(windows.actionsPath(), '002-action')
  await writeFile(secondAction, 'dsh-notify-local://open')
  await until(() => focused === 2, 'an activation without a session only raises DSH')
  assert.equal(clicked.length, 1)
  assert.equal(existsSync(secondAction), false)

  // Dot-prefixed files are the activator's in-progress writes.
  const temporary = join(windows.actionsPath(), '.003.tmp')
  await writeFile(temporary, 'dsh-notify-local://open?session=partial')
  await wait(80)
  assert.equal(clicked.length, 1)
  assert.equal(focused, 2)
  assert.equal(existsSync(temporary), true)
  await rm(temporary, { force: true })

  const foreignAction = join(windows.actionsPath(), '004-action')
  await writeFile(foreignAction, 'https://example.test/?session=session-2')
  await until(() => !existsSync(foreignAction), 'a foreign URI is discarded')
  const invalidSession = join(windows.actionsPath(), '005-action')
  await writeFile(invalidSession, `dsh-notify-local://open?session=${'x'.repeat(600)}`)
  await until(() => !existsSync(invalidSession), 'an oversized session id is discarded')
  assert.equal(clicked.length, 1)
  assert.equal(focused, 2)

  const callsBeforeSecondShow = relay.calls.length
  assert.deepEqual(await windows.show({ title: 'Test', body: '', target: {} }), { ok: true })
  assert.equal(relay.calls.filter(call => call.command === 'reg').length, 5, 'setup runs once per Host process')
  const testToast = relay.calls.slice(callsBeforeSecondShow).find(call => call.script.endsWith('windows-toast.ps1'))
  const testPayload = JSON.parse(Buffer.from(
    testToast.args[testToast.args.indexOf('-Payload') + 1],
    'base64',
  ).toString('utf8'))
  assert.equal(testPayload.aumid, 'test.aumid')
  assert.equal(testPayload.launch, `${WINDOWS_PROTOCOL}://open`)

  const warm = spawned.calls[0].child
  await windows.dispose()
  assert.equal(warm.killed, true, 'the warm activator is stopped with the Host')
  assert.ok(relay.calls.some(call => call.command === 'taskkill'
    && call.args.includes(String(warm.pid)) && call.args.includes('/T')))
  const afterDispose = join(dir, 'actions', '006-action')
  await writeFile(afterDispose, 'dsh-notify-local://open?session=after-dispose')
  await wait(80)
  assert.equal(clicked.length, 1, 'a disposed bridge stops draining activations')
  assert.equal(focused, 2)
  await windows.dispose()
  assert.equal(warnings.length, 0)
  await rm(dir, { recursive: true, force: true })
}

{
  const dir = await mkdtemp(join(tmpdir(), 'dsh-notify-local-'))
  const stateDir = join(dir, 'state')
  const icon = join(dir, 'icon.png')
  await writeFile(icon, 'icon')
  const relay = fakeWindowsRun()
  const spawned = fakeWindowsSpawn()
  const windows = new WindowsNativeToasts(windowsOptions(dir, relay, spawned, { stateDir, iconPath: icon }))
  assert.deepEqual(await windows.show({ title: 'Cleanup', target: { sessionId: 'session-cleanup' } }), { ok: true })
  const appKey = 'HKCU\\Software\\Classes\\AppUserModelId\\test.aumid'
  const clsidKey = 'HKCU\\Software\\Classes\\CLSID\\{11111111-1111-1111-1111-111111111111}'
  assert.ok(relay.registry.has(appKey))
  assert.ok([...relay.registry].some(entry => entry.startsWith(`${clsidKey}\\LocalServer32`)))
  assert.ok(existsSync(windows.actionsPath()))
  assert.ok(existsSync(windows.activatorPath()))
  const warm = spawned.calls[0].child

  assert.deepEqual(await windows.unregister(), { ok: true })
  assert.equal(warm.killed, true)
  assert.equal(existsSync(stateDir), false, 'cleanup removes the state directory and its files')
  assert.equal([...relay.registry].some(entry => entry === appKey || entry.startsWith(`${appKey}\\`)), false)
  assert.equal([...relay.registry].some(entry => entry === clsidKey || entry.startsWith(`${clsidKey}\\`)), false)
  assert.ok(relay.calls.some(call => call.command === 'reg' && call.args[0] === 'query' && call.args[1] === appKey))

  // The component stays active: the next notification prepares everything again.
  assert.deepEqual(await windows.show({ title: 'Prepared again' }), { ok: true })
  assert.equal(existsSync(windows.actionsPath()), true)
  assert.ok(relay.registry.has(appKey))
  assert.equal(spawned.calls.length, 2)
  await windows.dispose()
  await rm(dir, { recursive: true, force: true })
}

{
  // A click that arrives after the Host restarted, before this process showed
  // any toast, is still delivered. DcomLaunch starts the registered activator.
  const dir = await mkdtemp(join(tmpdir(), 'dsh-notify-local-'))
  await mkdir(join(dir, 'actions'), { recursive: true })
  await writeFile(join(dir, 'actions', '000-early-action'), 'dsh-notify-local://open?session=early')
  const clicked = []
  let focused = 0
  const relay = fakeWindowsRun()
  const spawned = fakeWindowsSpawn()
  const windows = new WindowsNativeToasts(windowsOptions(dir, relay, spawned, {
    onClick: target => { clicked.push(target) },
    focus: () => { focused += 1 },
    conhostPath: join(dir, 'no-conhost.exe'),
  }))
  assert.deepEqual(clicked, [{ sessionId: 'early' }])
  assert.equal(focused, 1)
  await windows.dispose()
  assert.ok(spawned.calls.every(call => call.child.killed === true))
  await rm(dir, { recursive: true, force: true })
}

{
  const dir = await mkdtemp(join(tmpdir(), 'dsh-notify-local-'))
  const relay = fakeWindowsRun()
  const spawned = fakeWindowsSpawn()
  const clicked = []
  const windows = new WindowsNativeToasts(windowsOptions(dir, relay, spawned, {
    onClick: target => { clicked.push(target) },
    conhostPath: join(dir, 'no-conhost.exe'),
  }))
  assert.deepEqual(await windows.show({ title: 'Fallback', body: '', target: { sessionId: 'session-1' } }), { ok: true })
  assert.equal(spawned.calls[0].command, windows.powershell)
  assert.ok(spawned.calls[0].args.includes('-WindowStyle'))
  assert.ok(!spawned.calls[0].args.includes('--headless'))
  const reg = relay.calls.filter(call => call.command === 'reg').find(call => call.args[1].endsWith('LocalServer32'))
  const command = reg.args[reg.args.indexOf('/d') + 1]
  assert.ok(command.includes('-WindowStyle Hidden'))
  assert.ok(!command.includes('--headless'))
  await windows.dispose()
  await rm(dir, { recursive: true, force: true })
}

{
  const dir = await mkdtemp(join(tmpdir(), 'dsh-notify-local-'))
  const relay = fakeWindowsRun({ failAdd: true })
  const spawned = fakeWindowsSpawn()
  const warnings = []
  const windows = new WindowsNativeToasts(windowsOptions(dir, relay, spawned, {
    logger: { warn(message) { warnings.push(String(message)) } },
  }))
  assert.deepEqual(await windows.show({ title: 'Setup fails' }), { ok: false, error: 'toast-setup-failed' })
  assert.equal(spawned.calls.length, 1)
  assert.equal(spawned.calls[0].child.killed, true, 'a failed setup stops its warm activator')
  assert.equal(relay.calls.filter(call => call.command === 'reg' && call.args[0] === 'add').length, 1)
  assert.ok(!relay.calls.some(call => call.script.endsWith('windows-toast.ps1')))
  assert.ok(warnings.some(message => message.includes('setup failed') && message.includes('Access is denied')))

  assert.deepEqual(await windows.show({ title: 'Setup retried' }), { ok: false, error: 'toast-setup-failed' })
  assert.equal(relay.calls.filter(call => call.command === 'reg' && call.args[0] === 'add').length, 2,
    'a failed setup is retried instead of cached for the rest of the Host process')
  await windows.dispose()
  await rm(dir, { recursive: true, force: true })
}

{
  const dir = await mkdtemp(join(tmpdir(), 'dsh-notify-local-'))
  const relay = fakeWindowsRun({ toastOutput: 'toast failed\n' })
  const spawned = fakeWindowsSpawn()
  const windows = new WindowsNativeToasts(windowsOptions(dir, relay, spawned))
  assert.deepEqual(await windows.show({ title: 'Toast fails' }), { ok: false, error: 'toast-failed' })
  await windows.dispose()
  await rm(dir, { recursive: true, force: true })
}

{
  const dir = await mkdtemp(join(tmpdir(), 'dsh-notify-local-'))
  const windows = new WindowsNativeToasts({ platform: 'darwin', stateDir: dir })
  assert.deepEqual(await windows.show({ title: 'Unsupported' }), { ok: false, error: 'not-supported' })
  assert.equal(existsSync(join(dir, 'actions')), false, 'a non-Windows Host starts no activation inbox')
  await windows.dispose()
  await rm(dir, { recursive: true, force: true })
}

// -- Windows helper scripts satisfy their contract -------------------------

{
  const scripts = {}
  for (const name of ['windows-toast.ps1', 'windows-activator.ps1']) {
    const content = await readFile(new URL(`../host/local/${name}`, import.meta.url), 'utf8')
    scripts[name] = content
    assert.ok([...content].every(char => char.codePointAt(0) < 128), `${name} must stay ASCII`)
  }
  assert.ok(scripts['windows-toast.ps1'].includes('ToastNotificationManager'))
  assert.ok(scripts['windows-toast.ps1'].includes('activationType="background"'))
  assert.ok(!scripts['windows-toast.ps1'].includes('activationType="protocol"'))
  assert.ok(scripts['windows-toast.ps1'].includes('toast shown'))

  const activator = scripts['windows-activator.ps1']
  assert.ok(activator.includes('INotificationActivationCallback'))
  assert.ok(activator.includes('53E31837-6600-4A81-9395-75CFFE746F94'), 'the real notification activator IID')
  assert.ok(activator.includes('[MarshalAs(UnmanagedType.LPWStr)] string appUserModelId'))
  assert.ok(activator.includes('[MarshalAs(UnmanagedType.LPWStr)] string invokedArgs'))
  assert.ok(activator.includes('CoRegisterClassObject'))
  assert.ok(activator.includes('PostThreadMessage(MainThreadId, WM_QUIT'))
  assert.ok(activator.includes('PeekMessage(out warmup'))
  assert.ok(activator.indexOf('PeekMessage(out warmup') < activator.indexOf('new Timer('))
  assert.ok(activator.includes('Environment.Exit(0)'))
  assert.ok(activator.includes('dsh-notify-local://'))
  assert.ok(!activator.includes('Start-Process'), 'the activator never launches another program')
  assert.ok(!activator.includes('dsh://open'), 'the activator never opens the DSH protocol')

  for (const name of ['windows-click.ps1', 'windows-click.vbs', 'windows-register.ps1']) {
    await assert.rejects(readFile(new URL(`../host/local/${name}`, import.meta.url)),
      `${name} is no longer part of the bridge`)
  }
}

clearInterval(keepAlive)
console.log('smoke ok: broker, channel, routes, focus, Host entry, and Windows toast bridge')
