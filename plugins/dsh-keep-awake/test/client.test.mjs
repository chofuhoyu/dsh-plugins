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
    'conversation.session.panel.section',
    'shell.overlay',
  ])
  assert.deepEqual(client.registrations.map(entry => entry.options.id), [
    'keep-awake',
    'keep-awake',
    'keep-awake',
    'keep-awake-announcer',
  ])
  assert.deepEqual(client.registrations.map(entry => entry.options.order), [-20, 10, 20, 1000])
  assert.equal(typeof client.registrations[0].options.label, 'function')
  assert.equal(client.registrations[0].options.label(), 'keep-awake.label')
  assert.equal(client.registrations[0].options.locale, 'keep-awake')
  assert.equal(client.registrations.every(entry => typeof entry.component === 'function'), true)
  assert.doesNotMatch(clientSource, /@deepseek-ai\/dsh-client-ui-primitives/)
  assert.doesNotMatch(clientSource, /document\.(body|head|querySelector)/)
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
  const header = renderNode(client.registrations[0].component({ t: client.t }))
  const hero = renderNode(client.registrations[1].component({ t: client.t }))
  assert.equal(header, null, 'loading renders no unsupported-looking switch')
  assert.equal(hero, null)
  client.runTimer()
  await client.flush()
  const loaded = renderNode(client.registrations[0].component({ t: client.t }))
  const switchNode = findSwitch(loaded)
  assert.ok(switchNode, 'header renders a switch')
  assert.equal(switchNode.props['aria-checked'], false)
  assert.equal(switchNode.props['data-keep-awake'], 'header')
  assert.equal(switchNode.props['aria-label'], undefined)
  assert.equal(findIcon(loaded).props['data-icon'], 'moon')
  assert.match(textOf(loaded), /keep-awake\.label/)
  const description = flatten(loaded).find(node => node.props?.id === switchNode.props['aria-describedby'])
  assert.ok(description, 'the compact switch points at its purpose description')
  assert.match(textOf(description), /keep-awake\.switchDescription/)
  const announcer = renderNode(client.registrations[3].component({ t: client.t }))
  assert.equal(textOf(findStatus(announcer)), '', 'the live region starts empty')
  await switchNode.props.onClick()
  await client.flush()
  assert.deepEqual(client.calls.filter(call => call.method === 'POST').map(call => call.url), ['api/keep-awake/enable'])
  const pending = findSwitch(renderNode(client.registrations[0].component({ t: client.t })))
  assert.equal(pending.props['aria-busy'], 'true')
  assert.equal(pending.props['aria-checked'], false)
  assert.match(textOf(renderNode(client.registrations[3].component({ t: client.t }))), /keep-awake\.announceEnabling/)
  client.cleanup()
})

test('the session panel renders the active state and its lid-close warning', async () => {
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
  renderNode(client.registrations[2].component({ t: client.t }))
  client.runTimer()
  await client.flush()
  const tree = renderNode(client.registrations[2].component({ t: client.t }))
  const switchNode = findSwitch(tree)
  assert.ok(switchNode)
  assert.equal(switchNode.props['aria-checked'], true)
  assert.equal(switchNode.props.className, 'kaw-switch')
  assert.match(textOf(tree), /keep-awake\.primaryOn/)
  assert.match(textOf(tree), /keep-awake\.warning/)
  assert.match(textOf(tree), /keep-awake\.detailOn/)
  assert.match(textOf(tree), /keep-awake\.helperNote/)
  const describedBy = switchNode.props['aria-describedby'].split(' ')
  const byId = new Map(flatten(tree).filter(node => node.props?.id).map(node => [node.props.id, node]))
  assert.equal(describedBy.every(id => byId.has(id)), true, 'panel switch descriptions resolve')
  assert.match(textOf(byId.get(describedBy[0])), /keep-awake\.primaryOn/)
  assert.match(textOf(byId.get(describedBy[1])), /keep-awake\.detailOn/)
  const header = renderNode(client.registrations[0].component({ t: client.t }))
  assert.match(textOf(header), /keep-awake\.on/)
  assert.equal(findIcon(header).props['data-icon'], 'sun')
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
  renderNode(client.registrations[0].component({ t: client.t }))
  client.runTimer()
  await client.flush()
  const loaded = renderNode(client.registrations[0].component({ t: client.t }))
  await findSwitch(loaded).props.onClick()
  await client.flush()
  const pending = findSwitch(renderNode(client.registrations[0].component({ t: client.t })))
  assert.equal(pending.props['aria-busy'], 'true')
  client.runTimer()
  await client.flush()
  const failed = renderNode(client.registrations[0].component({ t: client.t }))
  const failedSwitch = findSwitch(failed)
  assert.match(textOf(failed), /keep-awake\.short\.network/)
  assert.equal(failedSwitch.props['aria-busy'], undefined)
  assert.equal(failedSwitch.props['aria-disabled'], undefined)
  assert.match(textOf(renderNode(client.registrations[3].component({ t: client.t }))), /keep-awake\.error\.network/)
  const postsBefore = client.calls.filter(call => call.method === 'POST').length
  await failedSwitch.props.onClick()
  await client.flush()
  assert.equal(client.calls.filter(call => call.method === 'POST').length, postsBefore + 1, 'the failed switch can be retried')
  assert.match(textOf(renderNode(client.registrations[3].component({ t: client.t }))), /keep-awake\.announceEnabling/)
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
  renderNode(client.registrations[0].component({ t: client.t }))
  client.runTimer()
  await client.flush()
  const tree = renderNode(client.registrations[0].component({ t: client.t }))
  const switchNode = findSwitch(tree)
  assert.equal(switchNode.props['aria-checked'], false)
  assert.equal(switchNode.props['aria-disabled'], 'true')
  assert.equal(switchNode.props['data-unknown'], 'true')
  await switchNode.props.onClick()
  await client.flush()
  assert.equal(client.calls.filter(call => call.method === 'POST').length, 0)
  const panelTree = renderNode(client.registrations[2].component({ t: client.t }))
  assert.equal(findSwitch(panelTree).props['aria-disabled'], 'true')
  client.cleanup()
})

test('a visible authorization failure reaches the compact switch and panel', async () => {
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
  renderNode(client.registrations[0].component({ t: client.t }))
  client.runTimer()
  await client.flush()
  const header = renderNode(client.registrations[0].component({ t: client.t }))
  const panel = renderNode(client.registrations[2].component({ t: client.t }))
  assert.match(textOf(header), /keep-awake\.short\.denied/)
  assert.match(textOf(panel), /keep-awake\.error\.denied/)
  assert.equal(findSwitch(header).props['data-tone'], 'error')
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
  renderNode(client.registrations[0].component({ t: client.t }))
  client.runTimer()
  await client.flush()
  assert.equal(renderNode(client.registrations[0].component({ t: client.t })), null)
  assert.equal(renderNode(client.registrations[1].component({ t: client.t })), null)
  assert.equal(renderNode(client.registrations[2].component({ t: client.t })), null)
  client.cleanup()
})
