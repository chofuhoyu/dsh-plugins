import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import vm from 'node:vm'

const clientSource = await readFile(new URL('../client.js', import.meta.url), 'utf8')

function response(payload, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    async json() { return payload },
  }
}

async function loadClient({ initialStatus, fetchImpl }) {
  let row
  const calls = []
  const timers = new Map()
  let nextTimer = 1
  let nextId = 1
  const React = {
    createElement(type, props, ...children) {
      return { type, props: props ?? {}, children }
    },
    Fragment: Symbol('Fragment'),
    useSyncExternalStore(subscribe, getSnapshot) {
      subscribe(() => {})
      return getSnapshot()
    },
    useId() {
      return `kaw-test-${nextId++}`
    },
  }
  const sandbox = {
    window: {
      __ModuleLoader__: {
        load(value) { row = value },
      },
    },
    console,
    React,
    fetch: async (url, init = {}) => {
      calls.push({ url, method: init.method ?? 'GET' })
      if (fetchImpl !== undefined) return fetchImpl(url, init)
      return response({ ok: true, status: initialStatus })
    },
    AbortSignal,
    setTimeout(callback) {
      const id = nextTimer++
      timers.set(id, callback)
      return id
    },
    clearTimeout(id) {
      timers.delete(id)
    },
  }
  vm.runInNewContext(clientSource, sandbox, { filename: 'client.js' })
  assert.equal(row.id, 'dsh-keep-awake')
  assert.equal(typeof row.factory, 'function')
  const required = []
  const plugin = row.factory((id) => {
    required.push(id)
    if (id === 'react') return React
    throw new Error(`unexpected client require: ${id}`)
  })
  const disposers = []
  const registrations = []
  const t = key => `keep-awake.${key}`
  const ctx = {
    effect(callback) {
      const dispose = callback()
      disposers.push(dispose)
      return dispose
    },
    locale: {
      register() { return () => {} },
      bind: () => t,
    },
    slots: {
      inject(_slot, callback) { return callback() },
      register(options, component) {
        registrations.push({ options, component })
        return () => {}
      },
    },
  }
  plugin.apply(ctx)

  return {
    calls,
    registrations,
    t,
    required,
    React,
    timers,
    async flush() {
      await Promise.resolve()
      await Promise.resolve()
      await new Promise(resolve => setImmediate(resolve))
    },
    runTimer() {
      const entries = [...timers.entries()]
      timers.clear()
      for (const [, callback] of entries) callback()
    },
    cleanup() {
      for (const dispose of disposers) {
        if (typeof dispose === 'function') dispose()
      }
    },
  }
}

function flatten(node, out = []) {
  if (Array.isArray(node)) {
    for (const child of node) flatten(child, out)
    return out
  }
  if (node === null || typeof node !== 'object') return out
  if ('type' in node) out.push(node)
  for (const value of Object.values(node.props ?? {})) flatten(value, out)
  flatten(node.children, out)
  return out
}

function textOf(node) {
  if (Array.isArray(node)) return node.map(textOf).join('')
  if (node === null || typeof node !== 'object') return node === null || node === undefined ? '' : String(node)
  return textOf(node.children)
}

function renderNode(node) {
  if (Array.isArray(node)) return node.map(renderNode)
  if (node === null || typeof node !== 'object') return node
  if (typeof node.type === 'function') {
    return renderNode(node.type({ ...node.props, children: node.children }))
  }
  return { ...node, children: renderNode(node.children) }
}

function findSwitch(tree) {
  return flatten(tree).find(node => node.props?.role === 'switch')
}

function findIcon(tree) {
  return flatten(tree).find(node => node.props?.['data-icon'] !== undefined)
}

function findStatus(tree) {
  return flatten(tree).find(node => node.props?.role === 'status')
}

function findTooltip(tree) {
  return flatten(tree).find(node => node.props?.role === 'tooltip')
}

function findLabel(tree) {
  return flatten(tree).find(node => node.props?.className === 'kaw-label')
}

function findHint(tree) {
  return flatten(tree).find(node => node.props?.className === 'kaw-hint')
}

function findCard(tree) {
  return flatten(tree).find(node => node.props?.className === 'kaw-card')
}

function findReset(tree) {
  return flatten(tree).find(node => node.props?.className === 'kaw-reset')
}

function registrationFor(client, slot) {
  return client.registrations.find(entry => entry.options.name === slot)
}

test('the client registers the switches and one root-owned live region', async () => {
  const client = await loadClient({
    initialStatus: {
      supported: true,
      enabled: false,
      managed: false,
      pending: null,
      simulated: false,
      errorCode: null,
    },
  })
  assert.deepEqual(client.required, ['react'])
  assert.deepEqual(client.registrations.map(entry => entry.options.name), [
    'conversation.session.header.utilities',
    'conversation.hero.options',
    'shell.overlay',
  ])
  assert.deepEqual(client.registrations.map(entry => entry.options.id), [
    'keep-awake',
    'keep-awake',
    'keep-awake-announcer',
  ])
  assert.deepEqual(client.registrations.map(entry => entry.options.order), [-20, 10, 1000])
  assert.equal(typeof client.registrations[0].options.label, 'function')
  assert.equal(client.registrations[0].options.label(), 'keep-awake.label')
  assert.equal(client.registrations[0].options.locale, 'keep-awake')
  assert.equal(client.registrations.every(entry => typeof entry.component === 'function'), true)
  assert.doesNotMatch(clientSource, /@deepseek-ai\/dsh-client-ui-primitives/)
  assert.doesNotMatch(clientSource, /document\.(body|head|querySelector)/)
  assert.doesNotMatch(clientSource, /conversation\.session\.panel\.section/)
  assert.doesNotMatch(clientSource, /kaw-tooltip/)
  assert.match(clientSource, /\.kaw-chip\[data-expanded='true'\] \.kaw-hint/)
  assert.match(clientSource, /\.kaw-hint \{[^}]*color:var\(--dsw-alias-label-tertiary\)/)
  assert.match(clientSource, /\.kaw-chip\[data-leftover='true'\] \.kaw-hint/)
  assert.match(clientSource, /\.kaw-chip \{[^}]*user-select:none/, 'dragging the switch does not select its label')
  assert.match(clientSource, /\.kaw-card \{[^}]*background:color-mix\(in srgb, var\(--dsw-alias-state-error-primary\)/)
  assert.match(clientSource, /\.kaw-reset \{[^}]*width:100%/)
  assert.match(clientSource, /\.kaw-reset \{[^}]*user-select:none/, 'dragging the reset button does not select its label')
  assert.doesNotMatch(clientSource, /data-tone/)
  assert.doesNotMatch(clientSource, /…/, 'pending hints do not use an ellipsis')
  assert.match(clientSource, /const NOTICE_MS = 2_000/)
  client.cleanup()
})

test('a compact switch loads the off state, renders in both compact slots, and toggles', async () => {
  let status = {
    supported: true,
    enabled: false,
    managed: false,
    pending: null,
    simulated: false,
    errorCode: null,
  }
  const client = await loadClient({
    initialStatus: status,
    fetchImpl: async (url, init) => {
      if (url.endsWith('/enable')) {
        status = { ...status, pending: 'enabling' }
        return response({ ok: true, status })
      }
      if (url.endsWith('/disable')) {
        status = { ...status, pending: 'disabling' }
        return response({ ok: true, status })
      }
      return response({ ok: true, status })
    },
  })
  const headerSlot = registrationFor(client, 'conversation.session.header.utilities')
  const heroSlot = registrationFor(client, 'conversation.hero.options')
  const announcerSlot = registrationFor(client, 'shell.overlay')
  const header = renderNode(headerSlot.component({ t: client.t }))
  const hero = renderNode(heroSlot.component({ t: client.t }))
  assert.equal(header, null, 'loading renders no unsupported-looking switch')
  assert.equal(hero, null)
  client.runTimer()
  await client.flush()
  const loaded = renderNode(headerSlot.component({ t: client.t }))
  const loadedHero = renderNode(heroSlot.component({ t: client.t }))
  const switchNode = findSwitch(loaded)
  assert.ok(switchNode, 'header renders a switch')
  assert.ok(loadedHero, 'hero renders a switch')
  assert.equal(findSwitch(loadedHero).props['data-keep-awake'], 'hero')
  assert.equal(switchNode.props['aria-checked'], false)
  assert.equal(switchNode.props['data-keep-awake'], 'header')
  assert.equal(switchNode.props['aria-label'], 'keep-awake.label')
  assert.equal(switchNode.props['aria-describedby'], undefined)
  assert.equal(switchNode.props.title, undefined)
  assert.equal(findIcon(loaded).props['data-icon'], 'moon')
  assert.equal(switchNode.props['data-expanded'], undefined)
  assert.equal(textOf(findLabel(loaded)), 'keep-awake.label', 'the idle switch keeps its name')
  assert.equal(textOf(findHint(loaded)), '', 'the idle switch shows no status text')
  assert.equal(findTooltip(loaded), undefined)
  const announcer = renderNode(announcerSlot.component({ t: client.t }))
  assert.equal(textOf(findStatus(announcer)), '', 'the live region starts empty')
  await switchNode.props.onClick()
  await client.flush()
  assert.deepEqual(client.calls.filter(call => call.method === 'POST').map(call => call.url), ['api/keep-awake/enable'])
  const pending = findSwitch(renderNode(headerSlot.component({ t: client.t })))
  assert.equal(pending.props['aria-busy'], 'true')
  assert.equal(pending.props['aria-checked'], false)
  assert.equal(pending.props['data-expanded'], 'true')
  assert.match(textOf(findHint(renderNode(headerSlot.component({ t: client.t })))), /keep-awake\.pendingEnabling/)
  assert.equal(textOf(findLabel(renderNode(headerSlot.component({ t: client.t })))), 'keep-awake.label')
  assert.match(textOf(renderNode(announcerSlot.component({ t: client.t }))), /keep-awake\.announceEnabling/)
  client.cleanup()
})

test('the active switch renders the sun without a persistent on label', async () => {
  const client = await loadClient({
    initialStatus: {
      supported: true,
      enabled: true,
      managed: true,
      pending: null,
      simulated: false,
      errorCode: null,
    },
  })
  const headerSlot = registrationFor(client, 'conversation.session.header.utilities')
  const heroSlot = registrationFor(client, 'conversation.hero.options')
  renderNode(headerSlot.component({ t: client.t }))
  client.runTimer()
  await client.flush()
  const header = renderNode(headerSlot.component({ t: client.t }))
  const hero = renderNode(heroSlot.component({ t: client.t }))
  for (const tree of [header, hero]) {
    const switchNode = findSwitch(tree)
    assert.equal(switchNode.props['aria-checked'], true)
    assert.equal(switchNode.props['data-on'], 'true')
    assert.equal(switchNode.props['data-expanded'], undefined)
    assert.doesNotMatch(textOf(tree), /keep-awake\.on/)
    assert.equal(textOf(findLabel(tree)), 'keep-awake.label')
    assert.equal(textOf(findHint(tree)), '')
    assert.equal(findIcon(tree).props['data-icon'], 'sun')
  }
  client.cleanup()
})

test('a leftover switch is gray, disabled, and exposes a reset card', async () => {
  let status = {
    supported: true,
    enabled: true,
    managed: false,
    pending: null,
    simulated: false,
    errorCode: null,
  }
  const client = await loadClient({
    initialStatus: status,
    fetchImpl: async (url) => {
      if (url.endsWith('/disable')) {
        status = { ...status, pending: 'disabling' }
        return response({ ok: true, status })
      }
      if (url.endsWith('/status')) {
        if (status.pending === 'disabling') status = { ...status, pending: null, enabled: false }
        return response({ ok: true, status })
      }
      throw new Error(`unexpected request: ${url}`)
    },
  })
  const headerSlot = registrationFor(client, 'conversation.session.header.utilities')
  renderNode(headerSlot.component({ t: client.t }))
  client.runTimer()
  await client.flush()
  const tree = renderNode(headerSlot.component({ t: client.t }))
  const control = flatten(tree).find(node => node.props?.className === 'kaw-control')
  const switchNode = findSwitch(tree)
  const card = findCard(tree)
  assert.ok(card, 'the leftover state keeps its explanation card')
  assert.equal(control.props['data-leftover'], 'true')
  assert.equal(switchNode.props['data-on'], 'true')
  assert.equal(switchNode.props['data-leftover'], 'true')
  assert.equal(switchNode.props['aria-disabled'], 'true')
  assert.equal(switchNode.props['aria-checked'], true)
  assert.equal(switchNode.props['aria-busy'], undefined)
  assert.equal(switchNode.props['data-expanded'], 'true')
  assert.equal(switchNode.props['aria-label'], 'keep-awake.leftoverAria')
  assert.match(textOf(findHint(tree)), /keep-awake\.leftoverStatus/)
  assert.ok(switchNode.props['aria-describedby'], 'the switch references the explanation')
  const body = flatten(tree).find(node => node.props?.id === switchNode.props['aria-describedby'])
  assert.ok(body, 'the described card body exists')
  assert.match(textOf(body), /keep-awake\.leftoverBody/)
  assert.match(textOf(card), /keep-awake\.leftoverTitle/)
  assert.match(textOf(card), /keep-awake\.leftoverCauses/)
  assert.match(textOf(card), /keep-awake\.leftoverExit/)
  assert.match(textOf(card), /keep-awake\.leftoverInterference/)
  assert.match(textOf(card), /keep-awake\.leftoverReset/)
  assert.match(textOf(card), /keep-awake\.leftoverResetHint/)
  assert.equal(textOf(findLabel(tree)), 'keep-awake.label')
  assert.equal(findIcon(tree).props['data-icon'], 'sun')

  const postsBefore = client.calls.filter(call => call.method === 'POST').length
  await switchNode.props.onClick()
  await client.flush()
  assert.equal(client.calls.filter(call => call.method === 'POST').length, postsBefore, 'the leftover switch does not toggle')

  const reset = findReset(tree)
  assert.ok(reset)
  assert.equal(reset.props.disabled, false)
  await reset.props.onClick()
  await client.flush()
  assert.deepEqual(client.calls.filter(call => call.method === 'POST').map(call => call.url), ['api/keep-awake/disable'])
  const pendingTree = renderNode(headerSlot.component({ t: client.t }))
  assert.equal(findSwitch(pendingTree).props['aria-busy'], 'true')
  assert.equal(findReset(pendingTree).props.disabled, true)
  assert.match(textOf(findHint(pendingTree)), /keep-awake\.leftoverStatus/, 'the permanent label stays while restoring')
  assert.match(textOf(findReset(pendingTree)), /keep-awake\.pendingDisabling/)
  client.runTimer()
  await client.flush()
  const restored = renderNode(headerSlot.component({ t: client.t }))
  assert.equal(findCard(restored), undefined)
  const restoredSwitch = findSwitch(restored)
  assert.equal(restoredSwitch.props['aria-checked'], false)
  assert.equal(restoredSwitch.props['aria-disabled'], undefined)
  assert.equal(restoredSwitch.props['data-leftover'], undefined)
  client.cleanup()
})

test('a canceled leftover reset keeps the card and explains the failure', async () => {
  let status = {
    supported: true,
    enabled: true,
    managed: false,
    pending: null,
    simulated: false,
    errorCode: null,
  }
  const client = await loadClient({
    initialStatus: status,
    fetchImpl: async (url) => {
      if (url.endsWith('/disable')) {
        status = { ...status, pending: 'disabling' }
        return response({ ok: true, status })
      }
      if (url.endsWith('/status')) {
        if (status.pending === 'disabling') {
          status = { ...status, pending: null, errorCode: 'authorization-cancelled' }
        }
        return response({ ok: true, status })
      }
      throw new Error(`unexpected request: ${url}`)
    },
  })
  const headerSlot = registrationFor(client, 'conversation.session.header.utilities')
  renderNode(headerSlot.component({ t: client.t }))
  client.runTimer()
  await client.flush()
  await findReset(renderNode(headerSlot.component({ t: client.t }))).props.onClick()
  await client.flush()
  client.runTimer()
  await client.flush()
  const tree = renderNode(headerSlot.component({ t: client.t }))
  const card = findCard(tree)
  const switchNode = findSwitch(tree)
  assert.ok(card, 'the card stays while the leftover setting remains')
  assert.equal(switchNode.props['data-leftover'], 'true')
  assert.equal(switchNode.props['aria-disabled'], 'true')
  assert.equal(switchNode.props['aria-busy'], undefined)
  assert.match(textOf(findHint(tree)), /keep-awake\.leftoverStatus/)
  const alert = flatten(card).find(node => node.props?.role === 'alert')
  assert.ok(alert, 'the card shows the reset failure')
  assert.match(textOf(alert), /keep-awake\.error\.denied/)
  const reset = findReset(tree)
  assert.ok(reset)
  assert.equal(reset.props.disabled, false)
  client.cleanup()
})

test('a completed enable expands the button with a notice, then collapses it', async () => {
  let status = {
    supported: true,
    enabled: false,
    managed: false,
    pending: null,
    simulated: false,
    errorCode: null,
  }
  const client = await loadClient({
    initialStatus: status,
    fetchImpl: async (url) => {
      if (url.endsWith('/enable')) {
        status = { ...status, pending: 'enabling' }
        return response({ ok: true, status })
      }
      if (url.endsWith('/status')) {
        if (status.pending === 'enabling') {
          status = { ...status, pending: null, enabled: true, managed: true }
        }
        return response({ ok: true, status })
      }
      throw new Error(`unexpected request: ${url}`)
    },
  })
  const headerSlot = registrationFor(client, 'conversation.session.header.utilities')
  renderNode(headerSlot.component({ t: client.t }))
  client.runTimer()
  await client.flush()
  const loaded = renderNode(headerSlot.component({ t: client.t }))
  assert.equal(textOf(findLabel(loaded)), 'keep-awake.label')
  assert.equal(textOf(findHint(loaded)), '')
  await findSwitch(loaded).props.onClick()
  await client.flush()
  client.runTimer()
  await client.flush()
  const completed = renderNode(headerSlot.component({ t: client.t }))
  const completedSwitch = findSwitch(completed)
  assert.equal(completedSwitch.props['data-on'], 'true')
  assert.equal(completedSwitch.props['data-expanded'], 'true')
  assert.match(textOf(findHint(completed)), /keep-awake\.on/)
  assert.equal(textOf(findLabel(completed)), 'keep-awake.label')
  assert.equal(findIcon(completed).props['data-icon'], 'sun')
  client.runTimer()
  await client.flush()
  const collapsed = renderNode(headerSlot.component({ t: client.t }))
  assert.equal(findSwitch(collapsed).props['data-expanded'], undefined)
  assert.equal(textOf(findLabel(collapsed)), 'keep-awake.label')
  assert.equal(findHint(collapsed).props['aria-hidden'], 'true')
  assert.match(textOf(findHint(collapsed)), /keep-awake\.on/, 'the hint stays in the DOM while it collapses')
  assert.equal(findSwitch(collapsed).props['data-on'], 'true')
  client.cleanup()
})

test('a network failure during an operation clears pending and leaves the switch retryable', async () => {
  const status = {
    supported: true,
    enabled: false,
    managed: false,
    pending: null,
    simulated: false,
    errorCode: null,
  }
  let statusReads = 0
  const client = await loadClient({
    initialStatus: status,
    fetchImpl: async (url) => {
      if (url.endsWith('/status')) {
        statusReads += 1
        if (statusReads > 1) throw new TypeError('fetch failed')
        return response({ ok: true, status })
      }
      if (url.endsWith('/enable')) {
        return response({ ok: true, status: { ...status, pending: 'enabling' } })
      }
      throw new Error(`unexpected request: ${url}`)
    },
  })
  const headerSlot = registrationFor(client, 'conversation.session.header.utilities')
  const announcerSlot = registrationFor(client, 'shell.overlay')
  renderNode(headerSlot.component({ t: client.t }))
  client.runTimer()
  await client.flush()
  const loaded = renderNode(headerSlot.component({ t: client.t }))
  await findSwitch(loaded).props.onClick()
  await client.flush()
  const pending = findSwitch(renderNode(headerSlot.component({ t: client.t })))
  assert.equal(pending.props['aria-busy'], 'true')
  client.runTimer()
  await client.flush()
  const failed = renderNode(headerSlot.component({ t: client.t }))
  const failedSwitch = findSwitch(failed)
  assert.match(textOf(findHint(failed)), /keep-awake\.short\.network/)
  assert.equal(failedSwitch.props['aria-busy'], undefined)
  assert.equal(failedSwitch.props['aria-disabled'], undefined)
  assert.equal(failedSwitch.props['data-expanded'], 'true')
  assert.match(textOf(renderNode(announcerSlot.component({ t: client.t }))), /keep-awake\.error\.network/)
  const postsBefore = client.calls.filter(call => call.method === 'POST').length
  await failedSwitch.props.onClick()
  await client.flush()
  assert.equal(client.calls.filter(call => call.method === 'POST').length, postsBefore + 1, 'the failed switch can be retried')
  assert.match(textOf(renderNode(announcerSlot.component({ t: client.t }))), /keep-awake\.announceEnabling/)
  client.cleanup()
})

test('an unknown sleep state is disabled instead of being treated as off', async () => {
  const client = await loadClient({
    initialStatus: {
      supported: true,
      enabled: null,
      managed: false,
      pending: null,
      simulated: false,
      errorCode: 'state-read-failed',
    },
  })
  const headerSlot = registrationFor(client, 'conversation.session.header.utilities')
  renderNode(headerSlot.component({ t: client.t }))
  client.runTimer()
  await client.flush()
  const tree = renderNode(headerSlot.component({ t: client.t }))
  const switchNode = findSwitch(tree)
  assert.equal(switchNode.props['aria-checked'], false)
  assert.equal(switchNode.props['aria-disabled'], 'true')
  assert.equal(switchNode.props['data-unknown'], 'true')
  assert.match(textOf(findHint(tree)), /keep-awake\.short\.read/)
  await switchNode.props.onClick()
  await client.flush()
  assert.equal(client.calls.filter(call => call.method === 'POST').length, 0)
  client.runTimer()
  await client.flush()
  const faded = renderNode(headerSlot.component({ t: client.t }))
  assert.equal(findSwitch(faded).props['data-expanded'], undefined)
  assert.equal(findSwitch(faded).props['data-unknown'], 'true')
  assert.equal(textOf(findLabel(faded)), 'keep-awake.label')
  assert.equal(findHint(faded).props['aria-hidden'], 'true')
  client.cleanup()
})

test('an authorization failure shows briefly, then disappears and leaves the switch retryable', async () => {
  const client = await loadClient({
    initialStatus: {
      supported: true,
      enabled: false,
      managed: false,
      pending: null,
      simulated: false,
      errorCode: 'authorization-cancelled',
    },
  })
  const headerSlot = registrationFor(client, 'conversation.session.header.utilities')
  renderNode(headerSlot.component({ t: client.t }))
  client.runTimer()
  await client.flush()
  const header = renderNode(headerSlot.component({ t: client.t }))
  const switchNode = findSwitch(header)
  assert.match(textOf(findHint(header)), /keep-awake\.short\.denied/)
  assert.equal(switchNode.props['data-expanded'], 'true')
  client.runTimer()
  await client.flush()
  const faded = renderNode(headerSlot.component({ t: client.t }))
  assert.equal(textOf(findLabel(faded)), 'keep-awake.label')
  assert.equal(findHint(faded).props['aria-hidden'], 'true')
  assert.equal(findSwitch(faded).props['data-expanded'], undefined)
  assert.equal(findSwitch(faded).props['aria-disabled'], undefined)
  assert.equal(client.calls.filter(call => call.method === 'POST').length, 0)
  client.cleanup()
})

test('unsupported hosts render nothing after a successful status read', async () => {
  const client = await loadClient({
    initialStatus: {
      supported: false,
      enabled: false,
      managed: false,
      pending: null,
      simulated: false,
      errorCode: null,
    },
  })
  const headerSlot = registrationFor(client, 'conversation.session.header.utilities')
  const heroSlot = registrationFor(client, 'conversation.hero.options')
  const announcerSlot = registrationFor(client, 'shell.overlay')
  renderNode(headerSlot.component({ t: client.t }))
  client.runTimer()
  await client.flush()
  assert.equal(renderNode(headerSlot.component({ t: client.t })), null)
  assert.equal(renderNode(heroSlot.component({ t: client.t })), null)
  assert.equal(textOf(findStatus(renderNode(announcerSlot.component({ t: client.t })))), '')
  client.cleanup()
})
