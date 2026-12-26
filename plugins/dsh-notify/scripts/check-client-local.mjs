/**
 * Dependency-free check for the local notification component of the
 * hand-written dsh-notify client bundle:
 *
 * - the bundle registers its settings page and icon;
 * - every literal translation key exists in both dictionaries;
 * - a queued delivery becomes a native Notification, is acknowledged, and its
 *   click opens the target session and focuses the Desktop window;
 * - an unpermitted page acknowledges permission-required without creating a
 *   notification.
 *
 * Run with `node scripts/check-client-local.mjs`.
 */

import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

const CLIENT_PATH = fileURLToPath(new URL('../client.js', import.meta.url))

class FakeNotification {
  static permission = 'granted'
  static instances = []
  static requestPermission = async () => {
    FakeNotification.permission = 'granted'
    return FakeNotification.permission
  }

  constructor(title, options) {
    this.title = title
    this.options = options
    this.onclick = null
    this.onclose = null
    this.onerror = null
    FakeNotification.instances.push(this)
  }

  close() {
    this.onclose?.()
  }

  click() {
    this.onclick?.()
  }
}

const windowListeners = new Map()
const documentListeners = new Map()
let focusCalls = 0

function listen(map, type, listener) {
  if (!map.has(type)) map.set(type, new Set())
  map.get(type).add(listener)
}

function unlisten(map, type, listener) {
  map.get(type)?.delete(listener)
}

globalThis.window = {
  dshDesktop: { protocolVersion: 1 },
  location: { protocol: 'dsh-app:' },
  focus() { focusCalls += 1 },
  addEventListener(type, listener) { listen(windowListeners, type, listener) },
  removeEventListener(type, listener) { unlisten(windowListeners, type, listener) },
  __ModuleLoader__: {
    load(registration) {
      plugin = registration.factory(requested => (requested === 'react' ? reactStub : undefined))
    },
  },
}
globalThis.document = {
  visibilityState: 'visible',
  hasFocus: () => true,
  addEventListener(type, listener) { listen(documentListeners, type, listener) },
  removeEventListener(type, listener) { unlisten(documentListeners, type, listener) },
}
globalThis.Notification = FakeNotification

const reactStub = {
  createElement(type, props, ...children) {
    return { type, props, children }
  },
  useEffect() {},
  useState(value) {
    return [value, () => {}]
  },
}

let plugin
await import(new URL('../client.js', import.meta.url))
if (plugin === undefined) throw new Error('client bundle did not register a factory')
assert.deepEqual([...plugin.inject].sort(), ['locale', 'slots'])

function createFetchHarness(deliveries, options = {}) {
  const queue = [...deliveries]
  const polls = []
  const acks = []
  const states = []
  const focuses = []
  const toasts = []
  const cleanups = []
  let resolveAck
  let resolveFocus
  const firstAck = new Promise(resolve => { resolveAck = resolve })
  const firstFocus = new Promise(resolve => { resolveFocus = resolve })

  function response(status, body) {
    return { status, ok: status >= 200 && status < 300, json: async () => body }
  }

  function record(list, url, init) {
    const entry = {
      url: String(url),
      body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
    }
    list.push(entry)
    return entry
  }

  function pending(signal) {
    return new Promise((_resolve, reject) => {
      if (signal?.aborted) {
        reject(Object.assign(new Error('aborted'), { name: 'AbortError' }))
        return
      }
      signal?.addEventListener?.('abort', () => {
        reject(Object.assign(new Error('aborted'), { name: 'AbortError' }))
      }, { once: true })
    })
  }

  return {
    polls,
    acks,
    states,
    focuses,
    toasts,
    cleanups,
    firstAck,
    firstFocus,
    fetch(url, init = {}) {
      const target = String(url)
      if (target.includes('/notify/status')) {
        const active = options.active !== false
        return Promise.resolve(response(200, {
          ok: true,
          status: { channels: active ? [{ id: 'local', label: 'Local' }] : [] },
        }))
      }
      if (target.includes('/notify-local/poll?')) {
        const request = record(polls, url, init)
        assert.ok(request.url.includes('client='), 'poll carries a page identity')
        const next = queue.shift()
        if (next === undefined) return pending(init.signal)
        if (next.click !== undefined) return Promise.resolve(response(200, { ok: true, click: next.click }))
        return Promise.resolve(response(200, { ok: true, id: next.id, notification: next.notification }))
      }
      if (target.includes('/notify-local/ack')) {
        const request = record(acks, url, init)
        resolveAck(request)
        return Promise.resolve(response(200, { ok: true, settled: true }))
      }
      if (target.includes('/notify-local/state')) {
        record(states, url, init)
        return Promise.resolve(response(200, { ok: true, updated: true }))
      }
      if (target.includes('/notify-local/focus')) {
        const request = record(focuses, url, init)
        resolveFocus(request)
        return Promise.resolve(response(200, { ok: true }))
      }
      if (target.includes('/notify-local/toast')) {
        record(toasts, url, init)
        return Promise.resolve(response(200, { ok: true }))
      }
      if (target.includes('/notify-local/windows-cleanup')) {
        record(cleanups, url, init)
        return Promise.resolve(response(200, { ok: true }))
      }
      return Promise.reject(new Error(`unexpected client request: ${target}`))
    },
  }
}

function createContext(options = {}) {
  const dictionaries = {}
  const slots = []
  const effects = []
  const opened = []
  const services = {
    uiWorkspace: {
      openSession(target) {
        opened.push(target)
        options.onOpen?.(target)
      },
    },
    sessions: {
      subagentAddress: () => undefined,
    },
  }
  const ctx = {
    locale: {
      bind: () => key => key,
      register(namespace, dicts) {
        dictionaries[namespace] = dicts
        return () => {}
      },
    },
    slots: {
      inject(_name, callback) {
        const dispose = callback()
        return typeof dispose === 'function' ? dispose : () => {}
      },
      register(options, component) {
        slots.push({ options, component })
        return () => {}
      },
    },
    effect(callback) {
      const dispose = callback()
      if (typeof dispose === 'function') effects.push(dispose)
      return dispose
    },
    get(name) {
      return services[name]
    },
  }
  return {
    ctx,
    dictionaries,
    slots,
    opened,
    dispose() {
      for (const effect of effects.splice(0).reverse()) effect()
    },
  }
}

// -- granted delivery and click routing ------------------------------------

const firstFetch = createFetchHarness([{
  id: 'delivery-1',
  notification: {
    id: 'n1',
    kind: 'idle',
    title: '[DSH] Session',
    body: 'Turn finished',
    target: { sessionId: 'session-1', turn: 2 },
  },
}])
globalThis.fetch = firstFetch.fetch

const first = createContext()
plugin.apply(first.ctx)
const namespace = 'notifyLocal'
assert.ok(first.dictionaries[namespace] !== undefined)
assert.deepEqual(Object.keys(first.dictionaries[namespace]).sort(), ['en', 'zh'])
const dictionaries = first.dictionaries[namespace]
assert.deepEqual(Object.keys(dictionaries.en).sort(), Object.keys(dictionaries.zh).sort())
assert.equal(first.slots.length, 2, 'the bundle exposes one settings page and one icon')
assert.equal(first.slots.some(entry => entry.options.id === 'notify-local'), false,
  'local notifications are a tab inside the notify page, not a separate settings section')
const page = first.slots.find(entry => entry.options.name === 'settings.section' && entry.options.id === 'notify')
assert.ok(page !== undefined, 'the notification settings page is registered')
assert.equal(typeof page.component, 'function', 'the notification settings page is a component')

const firstAck = await firstFetch.firstAck
assert.equal(firstAck.body.id, 'delivery-1')
assert.equal(firstAck.body.ok, true)
assert.equal(FakeNotification.instances.length, 1)
const instance = FakeNotification.instances[0]
assert.equal(instance.title, '[DSH] Session')
assert.deepEqual(instance.options, { body: 'Turn finished', tag: 'n1' })

const beforeFocus = focusCalls
instance.click()
assert.deepEqual(first.opened, ['session-1'])
assert.equal(focusCalls, beforeFocus + 1)
const focusRequest = await firstFetch.firstFocus
assert.deepEqual(focusRequest.body, { desktop: true })

first.dispose()
await new Promise(resolve => setTimeout(resolve, 0))

// -- unpermitted page ------------------------------------------------------

FakeNotification.permission = 'default'
FakeNotification.instances = []
const secondFetch = createFetchHarness([{
  id: 'delivery-2',
  notification: {
    id: 'n2',
    kind: 'approval',
    title: '[DSH] Approval',
    body: 'Approval needed',
    target: { sessionId: 'session-2' },
  },
}])
globalThis.fetch = secondFetch.fetch
const second = createContext()
plugin.apply(second.ctx)
const secondAck = await secondFetch.firstAck
assert.equal(secondAck.body.id, 'delivery-2')
assert.equal(secondAck.body.ok, false)
assert.equal(secondAck.body.error, 'permission-required')
assert.equal(FakeNotification.instances.length, 0)
second.dispose()
await new Promise(resolve => setTimeout(resolve, 0))

// -- Windows Desktop native toast and click ---------------------------------

FakeNotification.instances = []
globalThis.window.navigator = {
  userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
  platform: 'Win32',
}
const thirdFetch = createFetchHarness([
  {
    id: 'delivery-native',
    notification: {
      id: 'n-native',
      kind: 'idle',
      title: '[DSH] Native',
      body: 'Native body',
      target: { sessionId: 'session-native', turn: 3 },
    },
  },
  { click: { sessionId: 'session-native' } },
])
globalThis.fetch = thirdFetch.fetch
let resolveOpen
const thirdOpened = new Promise(resolve => { resolveOpen = resolve })
const third = createContext({ onOpen: target => { resolveOpen(target) } })
plugin.apply(third.ctx)
const thirdAck = await thirdFetch.firstAck
assert.equal(thirdAck.body.id, 'delivery-native')
assert.equal(thirdAck.body.ok, true)
assert.equal(FakeNotification.instances.length, 0)
assert.equal(thirdFetch.toasts.length, 1)
assert.deepEqual(thirdFetch.toasts[0].body, {
  id: 'n-native',
  title: '[DSH] Native',
  body: 'Native body',
  target: { sessionId: 'session-native', turn: 3 },
})
assert.equal(await thirdOpened, 'session-native')
const thirdFocus = await thirdFetch.firstFocus
assert.deepEqual(thirdFocus.body, { desktop: true })
assert.deepEqual(third.opened, ['session-native'])

function findNodes(node, out = []) {
  if (Array.isArray(node)) {
    for (const child of node) findNodes(child, out)
  } else if (node !== null && typeof node === 'object') {
    out.push(node)
    if (node.children !== undefined) findNodes(node.children, out)
  }
  return out
}

const thirdPage = third.slots.find(entry => entry.options.name === 'settings.section' && entry.options.id === 'notify-local')
const thirdTree = thirdPage.component({ t: key => key })
const removeWindows = findNodes(thirdTree).find(node => node.type === 'button'
  && Array.isArray(node.children) && node.children.includes('windows.remove'))
assert.ok(removeWindows !== undefined, 'Windows Desktop settings expose the integration cleanup button')
assert.ok(findNodes(thirdTree).some(node => node.props?.description === 'windows.desc'),
'Windows Desktop settings disclose the per-user registration and local state directory')
removeWindows.props.onClick()
for (let attempt = 0; attempt < 50 && thirdFetch.cleanups.length === 0; attempt += 1) {
  await new Promise(resolve => setTimeout(resolve, 10))
}
assert.equal(thirdFetch.cleanups.length, 1, 'the cleanup button posts to the Host cleanup route')
assert.ok(thirdFetch.cleanups[0].url.includes('/notify-local/windows-cleanup'))
third.dispose()
await new Promise(resolve => setTimeout(resolve, 0))

// -- disabled component ----------------------------------------------------

FakeNotification.instances = []
const inactiveFetch = createFetchHarness([], { active: false })
globalThis.fetch = inactiveFetch.fetch
const inactive = createContext()
plugin.apply(inactive.ctx)
await new Promise(resolve => setTimeout(resolve, 20))
assert.equal(inactiveFetch.polls.length, 0, 'a disabled local component does not poll')
inactive.dispose()
await new Promise(resolve => setTimeout(resolve, 0))

// -- translation coverage --------------------------------------------------

// Treat source text the same on Windows even if the checkout still uses CRLF.
const fullSource = (await readFile(CLIENT_PATH, 'utf8')).replace(/\r\n/g, '\n')
const localStart = fullSource.indexOf('    // Local notification channel component.')
if (localStart < 0) throw new Error('client does not contain the local notification component')
const localEnd = fullSource.indexOf('    /**\n     * Mount the single notification settings page', localStart)
if (localEnd < 0) throw new Error('client does not end the local notification component')
const source = fullSource.slice(localStart, localEnd)
const literalKeys = new Set([...source.matchAll(/\bt\('([^']+)'\)/g)].map(match => match[1]))
for (const code of [
  'no-channel', 'no-local-client', 'not-acknowledged', 'permission-required',
  'permission-denied', 'not-supported', 'display-failed', 'delivery-failed', 'disposed',
  'toast-failed', 'toast-setup-failed',
]) literalKeys.add(`test.error.${code}`)

const problems = []
for (const key of literalKeys) {
  for (const language of ['en', 'zh']) {
    if (!(key in dictionaries[language])) problems.push(`${language}:${key} is missing`)
  }
}
if (problems.length > 0) {
  console.error(`client check failed:\n${problems.join('\n')}`)
  process.exitCode = 1
} else {
  console.log(`client ok: ${literalKeys.size} keys, browser and Windows native delivery, click routing`)
}
