/**
 * Offline verification for the bundled host and client halves.
 *
 * The browser half is evaluated exactly like the DSH module loader does, then
 * `apply` runs against a minimal fake Client context and the rendered controls
 * are exercised through a small React-hook harness. The Host half runs against
 * a fake permission service. Neither check replaces installing the bundle in
 * a live DSH 0.4 profile.
 */
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import vm from 'node:vm'

const flush = () => new Promise((resolve) => setTimeout(resolve, 0))

// ---------------------------------------------------------------- client half

const clientSource = await readFile(new URL('../client.js', import.meta.url), 'utf8')
let row
let documentMutations = 0
const sandbox = {
  window: {
    __ModuleLoader__: {
      load(value) {
        row = value
      },
    },
  },
  console,
  document: {
    querySelector: () => {
      documentMutations += 1
      return null
    },
    createElement: () => {
      documentMutations += 1
      return { dataset: {}, remove() {} }
    },
    head: {
      appendChild() {
        documentMutations += 1
      },
    },
  },
  setTimeout,
  clearTimeout,
}
vm.runInNewContext(clientSource, sandbox, { filename: 'client.js' })

assert.equal(row?.id, 'dsh-always-auto', 'client bundle id')
assert.equal(typeof row.factory, 'function', 'client factory')
assert.equal(typeof row.meta, 'function', 'client bundle carries deferred module metadata')
const stylesheets = row.meta()?.stylesheets
assert.ok(stylesheets !== null && typeof stylesheets === 'object', 'module metadata exposes stylesheets')
assert.deepEqual(Object.keys(stylesheets), ['client.js'], 'stylesheet is owned under the client entry path')
const css = stylesheets['client.js'].text()
assert.ok(css.includes('.dsh-aa-row{'), 'module stylesheet contains the settings row styles')
assert.ok(css.includes('.dsh-aa-trigger{'), 'module stylesheet contains the composer styles')

/** Minimal React hooks harness: synchronous state, effects, and external-store subscriptions. */
function createReact() {
  let active
  let mounted = true

  const depsChanged = (previous, next) => previous === undefined || next === undefined
    || previous.length !== next.length
    || next.some((dependency, index) => !Object.is(dependency, previous[index]))

  function nextSlot(kind) {
    const instance = active
    const index = instance.cursor++
    if (index >= instance.slots.length) instance.slots.push({ kind, initialized: false })
    const slot = instance.slots[index]
    assert.equal(slot.kind, kind, `hook order changed at slot ${index}`)
    return { instance, slot }
  }

  function renderInstance(instance) {
    assert.equal(instance.rendering, false, 'render must not re-enter itself')
    instance.rendering = true
    active = instance
    instance.cursor = 0
    try {
      instance.tree = instance.component(instance.props)
    } finally {
      active = undefined
      instance.rendering = false
    }
    for (const slot of instance.slots) {
      if (slot.kind !== 'effect' || slot.pending === undefined) continue
      const { fn, deps } = slot.pending
      slot.pending = undefined
      if (!depsChanged(slot.deps, deps)) continue
      slot.deps = deps
      if (typeof slot.cleanup === 'function') {
        slot.cleanup()
        slot.cleanup = undefined
      }
      const cleanup = fn()
      slot.cleanup = typeof cleanup === 'function' ? cleanup : undefined
    }
  }

  const React = {
    createElement: (type, props, ...children) => ({ type, props: props ?? {}, children }),
    Fragment: Symbol('Fragment'),
    useState(initial) {
      const { instance, slot } = nextSlot('state')
      if (!slot.initialized) {
        slot.initialized = true
        slot.value = typeof initial === 'function' ? initial() : initial
        slot.set = (next) => {
          const value = typeof next === 'function' ? next(slot.value) : next
          if (Object.is(value, slot.value)) return
          slot.value = value
          if (mounted && instance.rendering === false) renderInstance(instance)
        }
      }
      return [slot.value, slot.set]
    },
    useCallback(fn) {
      nextSlot('callback')
      return fn
    },
    useEffect(fn, deps) {
      const { slot } = nextSlot('effect')
      slot.pending = { fn, deps }
    },
    useRef(initial) {
      const { slot } = nextSlot('ref')
      if (!slot.initialized) {
        slot.initialized = true
        slot.value = { current: initial }
      }
      return slot.value
    },
    useSyncExternalStore(subscribe, getSnapshot) {
      const { instance, slot } = nextSlot('store')
      if (!slot.initialized) {
        slot.initialized = true
        const unsubscribe = subscribe(() => {
          if (mounted && instance.rendering === false) renderInstance(instance)
        })
        slot.unsubscribe = typeof unsubscribe === 'function' ? unsubscribe : undefined
      }
      return getSnapshot()
    },
  }

  return {
    React,
    mount(component, props) {
      const instance = {
        component,
        props,
        slots: [],
        cursor: 0,
        rendering: false,
        tree: undefined,
      }
      renderInstance(instance)
      return instance
    },
    unmount(instance) {
      for (const slot of instance.slots) {
        if (typeof slot.unsubscribe === 'function') slot.unsubscribe()
        if (typeof slot.cleanup === 'function') slot.cleanup()
      }
    },
    dispose() {
      mounted = false
    },
  }
}

const primitives = {
  IconChevronDownOutlineRegular: Symbol('IconChevronDownOutlineRegular'),
  Menu: Symbol('Menu'),
  PermissionIconAutoReviewRegular: Symbol('PermissionIconAutoReviewRegular'),
  PermissionIconFullAccessRegular: Symbol('PermissionIconFullAccessRegular'),
  PermissionIconReadOnlyRegular: Symbol('PermissionIconReadOnlyRegular'),
  PermissionIconWorkspaceWriteRegular: Symbol('PermissionIconWorkspaceWriteRegular'),
  RiskConfirmation: Symbol('RiskConfirmation'),
}
const react = createReact()
const required = new Set()
const requireStub = (id) => {
  required.add(id)
  if (id === 'react') return react.React
  if (id === '@deepseek-ai/dsh-client-ui-primitives') return primitives
  if (id === 'react-dom') return { createPortal: () => null }
  throw new Error(`unexpected client require: ${id}`)
}
const plugin = row.factory(requireStub)
assert.equal(typeof plugin.apply, 'function', 'client apply')
assert.deepEqual(Array.from(plugin.inject), [
  'commandUi',
  'connection',
  'sessions',
  'slots',
  'locale',
  'remote',
  'remote:permissionPresets',
  'configForms',
])
assert.ok(!Array.from(plugin.inject).includes('remote.permissionPresets'), 'no legacy dotted service key')
assert.ok(!Array.from(plugin.inject).includes('remote:settings'), 'settings writes stay behind configForms, not a new direct dependency')

const registrations = []
const slotInjectKeys = []
const disposers = []
let decoration
let catalogReads = 0
const changes = []
const commands = []
const catalog = {
  options: [
    { value: 'read-only', name: 'read-only' },
    { value: 'workspace-write', name: 'workspace-write' },
    { value: 'danger-full-access', name: 'danger-full-access' },
    { value: 'auto', name: 'auto' },
  ],
  defaultOptions: [
    { value: 'read-only', name: 'read-only' },
    { value: 'workspace-write', name: 'workspace-write' },
    { value: 'danger-full-access', name: 'danger-full-access' },
  ],
  defaultPreset: 'workspace-write',
}
function makeForm(id, initial) {
  let snapshot = {
    status: 'ready',
    value: { ...initial },
    base: undefined,
    user: undefined,
    revision: 1,
    writable: true,
  }
  const listeners = new Set()
  return {
    getSnapshot: () => snapshot,
    subscribe: (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    set: async (field, next) => {
      changes.push([id, field, next])
      snapshot = { ...snapshot, revision: snapshot.revision + 1, value: { ...snapshot.value, [field]: next } }
      for (const listener of [...listeners]) listener()
      return true
    },
  }
}
const forms = new Map([
  ['permission', makeForm('permission', { defaultPreset: 'workspace-write' })],
  ['always-auto', makeForm('always-auto', { defaultPreset: '' })],
])
const session = { sessionId: 's1' }
const liveSession = {
  projections: {
    faceOf: () => ({ getSnapshot: () => ({ currentValue: 'workspace-write' }) }),
  },
  command: async (line) => {
    commands.push(line)
    return { ok: true, value: { matched: true } }
  },
}
const ctx = {
  effect(callback, label) {
    const dispose = callback()
    disposers.push({ label, dispose })
    return () => {}
  },
  locale: {
    register() {
      return () => {}
    },
    bind: () => (key, params) => (params?.name !== undefined ? `${key}:${params.name}` : key),
  },
  remote: {
    permissionPresets: {
      async catalog() {
        catalogReads += 1
        return { ok: true, value: catalog }
      },
    },
    $on: () => () => {},
  },
  sessions: {
    binding: () => ({ session: liveSession }),
  },
  configForms: {
    get: (id) => forms.get(id),
  },
  slots: {
    inject(key, callback) {
      slotInjectKeys.push(key)
      callback()
    },
    register(options, component) {
      registrations.push({ options, component })
      return () => {}
    },
  },
  connection: { generation: { subscribe: () => () => {} } },
  commandUi: {
    decorate(value) {
      decoration = value
      return () => {}
    },
  },
}
plugin.apply(ctx)
await flush()

assert.equal(documentMutations, 0, 'client apply does not inject legacy DOM style tags')
assert.ok(catalogReads >= 1, 'client reads the permission catalog')
assert.deepEqual(slotInjectKeys, [
  'settings.general.group.display.item',
  'conversation.input.permission',
], 'registers only the Display-group row and the composer control')
assert.equal(registrations.length, 2, 'registers exactly two slot occupants')

const settings = registrations.find((entry) => entry.options.name === 'settings.general.group.display.item')
assert.ok(settings, 'settings row registered in the Display group item slot')
assert.ok(!registrations.some((entry) => entry.options.name === 'settings.general.item'), 'settings row left the old Preferences slot')
assert.equal(settings.options.id, 'permission')
assert.equal(settings.options.priority, -1, 'settings row shadows the shipped permission cell')
assert.equal(settings.options.order, -20)
assert.equal(settings.options.locale, 'always-auto')
assert.equal(typeof settings.component, 'function')
const picker = registrations.find((entry) => entry.options.name === 'conversation.input.permission')
assert.ok(picker, 'composer control registered')
assert.equal(picker.options.priority, -1, 'composer control shadows the shipped single slot')
assert.equal(typeof picker.component, 'function')

assert.ok(decoration, '/permission decoration registered')
assert.equal(decoration.name, 'permission')
const options = await decoration.ui.options(session, new AbortController().signal)
assert.ok(decoration.available(session), '/permission popup is available while the projection exists')
const autoOption = options.find((option) => option.id === 'auto')
const fullAccess = options.find((option) => option.id === 'danger-full-access')
const readOnly = options.find((option) => option.id === 'read-only')
assert.ok(autoOption, 'Auto is offered by the popup')
assert.equal(autoOption.confirmation, undefined, 'Auto has no confirmation gate')
assert.equal(autoOption.badge, 'autoBadge')
assert.equal(autoOption.detail, 'autoDescription')
assert.ok(fullAccess.confirmation, 'Full access keeps its confirmation gate')
assert.equal(typeof fullAccess.confirmation.title, 'string')
assert.equal(typeof fullAccess.confirmation.description, 'string')
assert.equal(typeof fullAccess.confirmation.acknowledgeLabel, 'string')
assert.equal(typeof fullAccess.confirmation.cancelLabel, 'string')
assert.equal(typeof fullAccess.confirmation.confirmLabel, 'string')
assert.equal(readOnly.confirmation, undefined, 'Read Only never asks for confirmation')
assert.equal(readOnly.detail, undefined)
assert.equal(options.find((option) => option.id === 'workspace-write').active, true)

commands.length = 0
await decoration.ui.onSelect({ id: 'auto' }, session)
assert.deepEqual(commands, ['/permission auto'], '/permission popup submits Auto through the host command')

const t = (key, params) => (params?.name !== undefined ? `${key}:${params.name}` : key)

/** Flatten an element tree produced by the fake createElement. */
function elementsOf(node, out = []) {
  if (Array.isArray(node)) {
    for (const child of node) elementsOf(child, out)
    return out
  }
  if (node === null || typeof node !== 'object') return out
  if ('type' in node) out.push(node)
  for (const value of Object.values(node.props ?? {})) elementsOf(value, out)
  elementsOf(node.children, out)
  return out
}
function findElement(node, type) {
  return elementsOf(node).find((element) => element.type === type)
}

assert.ok(required.has('@deepseek-ai/dsh-client-ui-primitives'), 'client uses the shipped UI primitives')

const settingsInject = settings.options.inject()
assert.ok(settingsInject.catalogStore.get().value !== null, 'settings row receives the loaded catalog')
const settingsView = react.mount(settings.component, { t, ...settingsInject })
let settingsMenu = findElement(settingsView.tree, primitives.Menu)
assert.ok(settingsMenu, 'settings row uses the shipped Menu')
assert.equal(settingsMenu.props.align, 'end', 'settings menu aligns to the selector end')
assert.equal(settingsMenu.props.portal, true, 'settings menu portals like the shipped row')
assert.equal(settingsMenu.props.selectedId, 'workspace-write')
assert.deepEqual(settingsMenu.props.items.map((item) => item.id), catalog.options.map((option) => option.value))
const settingsTrigger = findElement(settingsMenu.props.anchor, 'button')
assert.ok(settingsTrigger, 'settings register a selector button')
assert.equal(settingsTrigger.props.className, 'dsh-aa-selector')
assert.ok(findElement(settingsTrigger, primitives.IconChevronDownOutlineRegular), 'settings selector carries the shipped chevron')
let settingsRisk = findElement(settingsView.tree, primitives.RiskConfirmation)
assert.ok(settingsRisk, 'settings row uses the shipped risk confirmation')
assert.equal(settingsRisk.props.open, false)
assert.equal(settingsRisk.props.description, 'settingsConfirmDescription')

changes.length = 0
settingsMenu.props.onSelect('auto')
await flush()
assert.deepEqual(changes, [['always-auto', 'defaultPreset', 'auto']], 'selecting Auto writes the plugin default')
settingsMenu = findElement(settingsView.tree, primitives.Menu)
assert.equal(settingsMenu.props.selectedId, 'auto')
assert.equal(findElement(settingsView.tree, primitives.RiskConfirmation).props.open, false, 'Auto default needs no confirmation')

changes.length = 0
settingsMenu.props.onSelect('read-only')
await flush()
assert.deepEqual(changes, [
  ['always-auto', 'defaultPreset', ''],
  ['permission', 'defaultPreset', 'read-only'],
], 'selecting a normal preset clears the Auto default and writes the permission default')
settingsMenu = findElement(settingsView.tree, primitives.Menu)
assert.equal(settingsMenu.props.selectedId, 'read-only')

changes.length = 0
settingsMenu.props.onSelect('danger-full-access')
settingsRisk = findElement(settingsView.tree, primitives.RiskConfirmation)
assert.equal(settingsRisk.props.open, true, 'Full access default opens the risk confirmation')
assert.equal(settingsRisk.props.acknowledged, false)
assert.deepEqual(changes, [], 'Full access default is not written before acknowledgement')
settingsRisk.props.onAcknowledgedChange(true)
settingsRisk = findElement(settingsView.tree, primitives.RiskConfirmation)
assert.equal(settingsRisk.props.acknowledged, true)
assert.deepEqual(changes, [], 'acknowledging alone does not write the default')
settingsRisk.props.onConfirm()
await flush()
assert.deepEqual(changes, [
  ['always-auto', 'defaultPreset', ''],
  ['permission', 'defaultPreset', 'danger-full-access'],
], 'confirming Full access writes the normal permission default')
settingsRisk = findElement(settingsView.tree, primitives.RiskConfirmation)
assert.equal(settingsRisk.props.open, false)
assert.equal(settingsRisk.props.acknowledged, false)
react.unmount(settingsView)

const pickerInject = picker.options.inject('s1')
const pickerView = react.mount(picker.component, {
  t,
  locked: false,
  ...pickerInject,
  useProjection: () => ({ currentValue: 'workspace-write' }),
})
let pickerMenu = findElement(pickerView.tree, primitives.Menu)
assert.ok(pickerMenu, 'composer control uses the shipped Menu')
assert.equal(pickerMenu.props.side, 'top', 'composer menu opens above the trigger')
assert.equal(pickerMenu.props.portal, true, 'composer menu portals')
assert.equal(pickerMenu.props.selectedId, 'workspace-write')
const pickerTrigger = findElement(pickerMenu.props.anchor, 'button')
assert.ok(pickerTrigger, 'composer registers a trigger button')
assert.equal(pickerTrigger.props.className, 'dsh-aa-trigger')
assert.ok(findElement(pickerTrigger, primitives.PermissionIconWorkspaceWriteRegular), 'composer trigger shows the current preset glyph')
assert.ok(findElement(pickerTrigger, primitives.IconChevronDownOutlineRegular), 'composer trigger shows the shipped chevron')
const autoItem = pickerMenu.props.items.find((item) => item.id === 'auto')
assert.ok(autoItem, 'composer menu offers Auto')
assert.equal(autoItem.icon.type, primitives.PermissionIconAutoReviewRegular, 'Auto row uses the shipped Auto glyph')
assert.ok(elementsOf(autoItem.label).some((element) => element.props?.className === 'dsh-aa-badge'), 'Auto row carries the EXP badge')
let pickerRisk = findElement(pickerView.tree, primitives.RiskConfirmation)
assert.ok(pickerRisk, 'composer uses the shipped risk confirmation')
assert.equal(pickerRisk.props.open, false)

commands.length = 0
pickerMenu.props.onSelect('auto')
await flush()
assert.deepEqual(commands, ['/permission auto'], 'composer switches to Auto without a confirmation gate')
assert.equal(findElement(pickerView.tree, primitives.RiskConfirmation).props.open, false)

commands.length = 0
pickerMenu = findElement(pickerView.tree, primitives.Menu)
pickerMenu.props.onSelect('danger-full-access')
pickerRisk = findElement(pickerView.tree, primitives.RiskConfirmation)
assert.equal(pickerRisk.props.open, true, 'Full access in the composer opens the risk confirmation')
assert.equal(pickerRisk.props.acknowledged, false)
assert.deepEqual(commands, [], 'Full access is not submitted before acknowledgement')
pickerRisk.props.onAcknowledgedChange(true)
pickerRisk = findElement(pickerView.tree, primitives.RiskConfirmation)
assert.equal(pickerRisk.props.acknowledged, true)
assert.deepEqual(commands, [], 'acknowledging alone does not switch the session')
pickerRisk.props.onConfirm()
await flush()
assert.deepEqual(commands, ['/permission danger-full-access'], 'confirming Full access submits the switch')
pickerRisk = findElement(pickerView.tree, primitives.RiskConfirmation)
assert.equal(pickerRisk.props.open, false)
assert.equal(pickerRisk.props.acknowledged, false)

commands.length = 0
pickerMenu = findElement(pickerView.tree, primitives.Menu)
pickerMenu.props.onSelect('read-only')
await flush()
assert.deepEqual(commands, ['/permission read-only'], 'normal presets switch immediately')
assert.equal(findElement(pickerView.tree, primitives.RiskConfirmation).props.open, false)
react.unmount(pickerView)
react.dispose()

for (const entry of disposers) {
  if (typeof entry.dispose === 'function') entry.dispose()
}
console.log('client half: ok')

// ------------------------------------------------------------------ host half

const host = await import('../index.js')
assert.equal(host.name, 'dsh-always-auto')
assert.deepEqual(host.inject, ['permissionPresets'])
assert.equal(host.Config({}).defaultPreset.get(), '', 'the plugin config defaults to deferring to the permission default')

function hostFixture({
  config = { defaultPreset: { get: () => 'auto' } },
  autoAvailable = true,
  state = () => ({ preset: null, sandbox: null, approval: null, seeded: false }),
  pin,
  set,
} = {}) {
  const pinned = []
  const warnings = []
  const debug = []
  const configureCalls = []
  const effects = []
  const fakeProto = {
    pinInitialPermission(session) {
      pinned.push(`original:${session.id}`)
      if (pin) pin(session)
    },
  }
  const fakeService = Object.create(fakeProto)
  if (autoAvailable) fakeService.autoAdmit = () => {}
  fakeService.permissionState = state
  fakeService.set = (session, name) => {
    pinned.push(`${session.id}:${name}`)
    if (set) set(session, name)
  }
  const fakeCtx = {
    logger: {
      warn: (...args) => warnings.push(args.join(' ')),
      debug: (...args) => debug.push(args.join(' ')),
      info() {},
    },
    fiber: {},
    get: (name) => (name === 'permissionPresets' ? fakeService : undefined),
    inject: (names, callback) => {
      if (names.includes('settings')) {
        callback({
          effect: (fn) => fn(),
          settings: {
            configure: (...args) => {
              configureCalls.push(args)
              return () => {}
            },
          },
        })
      }
    },
    effect: (callback, label) => {
      const dispose = callback()
      effects.push({ label, dispose })
      return () => {}
    },
  }
  host.apply(fakeCtx, config)
  return { fakeCtx, fakeProto, fakeService, pinned, warnings, debug, configureCalls, effects }
}

const fresh = hostFixture()
assert.equal(fresh.configureCalls.length, 1, 'host hides its raw config from the generic page')
assert.deepEqual(fresh.configureCalls[0][0], { auto: false })
assert.equal(typeof fresh.fakeProto.pinInitialPermission, 'function')
fresh.fakeProto.pinInitialPermission.call(fresh.fakeService, { id: 'fresh' })
assert.deepEqual(fresh.pinned, ['fresh:auto'], 'fresh session pins Auto')

const plain = hostFixture({ config: { defaultPreset: 'workspace-write' } })
plain.fakeProto.pinInitialPermission.call(plain.fakeService, { id: 'fresh' })
assert.deepEqual(plain.pinned, ['original:fresh'], 'non-Auto config defers to the permission default')

const restored = hostFixture({
  state: () => ({ preset: 'workspace-write', sandbox: 'workspace-write', approval: 'ask', seeded: true }),
})
restored.fakeProto.pinInitialPermission.call(restored.fakeService, { id: 'restored' })
assert.deepEqual(restored.pinned, ['original:restored'], 'restored session keeps its own permission')

const seededEmpty = hostFixture({
  state: () => ({ preset: null, sandbox: null, approval: null, seeded: true }),
})
seededEmpty.fakeProto.pinInitialPermission.call(seededEmpty.fakeService, { id: 'seeded-empty' })
assert.deepEqual(seededEmpty.pinned, ['original:seeded-empty'], 'restored empty log is not treated as a fresh session')

const existingPreset = hostFixture({
  state: () => ({ preset: 'workspace-write', sandbox: null, approval: null, seeded: false }),
})
existingPreset.fakeProto.pinInitialPermission.call(existingPreset.fakeService, { id: 'existing' })
assert.deepEqual(existingPreset.pinned, ['original:existing'], 'existing permission event is never overwritten')

const existingAuto = hostFixture({
  state: () => ({ preset: 'auto', sandbox: 'danger-full-access', approval: 'never', seeded: true }),
})
existingAuto.fakeProto.pinInitialPermission.call(existingAuto.fakeService, { id: 'existing-auto' })
assert.deepEqual(existingAuto.pinned, ['original:existing-auto'], 'an already persisted Auto selection is delegated to the original pin')

const partial = hostFixture({
  state: () => ({ preset: null, sandbox: 'read-only', approval: null, seeded: false }),
})
partial.fakeProto.pinInitialPermission.call(partial.fakeService, { id: 'partial' })
assert.deepEqual(partial.pinned, ['original:partial'], 'partially initialized session is not overwritten')

const noAuto = hostFixture({ autoAvailable: false })
noAuto.fakeProto.pinInitialPermission.call(noAuto.fakeService, { id: 'no-auto' })
assert.deepEqual(noAuto.pinned, ['original:no-auto'], 'missing Auto review integration falls back to the configured default')

const inspectError = hostFixture({
  state: () => {
    throw new Error('projection unavailable')
  },
})
inspectError.fakeProto.pinInitialPermission.call(inspectError.fakeService, { id: 'inspect-error' })
assert.deepEqual(inspectError.pinned, ['original:inspect-error'], 'state read failure falls back to the original pin')
assert.ok(inspectError.debug.some((line) => line.includes('projection unavailable')), 'state read failure is logged at debug level')

const setError = hostFixture({
  set: () => {
    throw new Error('auto review is closing')
  },
})
setError.fakeProto.pinInitialPermission.call(setError.fakeService, { id: 'set-error' })
assert.deepEqual(setError.pinned, ['set-error:auto', 'original:set-error'], 'Auto pin failure falls back to the original pin')
assert.ok(setError.warnings.some((line) => line.includes('auto review is closing')), 'Auto pin failure is logged as a warning')

const wrappedPin = fresh.fakeProto.pinInitialPermission
for (const entry of fresh.effects) {
  if (typeof entry.dispose === 'function') entry.dispose()
}
assert.notEqual(fresh.fakeProto.pinInitialPermission, wrappedPin, 'disposing the plugin restores the original pin')
fresh.pinned.length = 0
fresh.fakeProto.pinInitialPermission.call(fresh.fakeService, { id: 'after-dispose' })
assert.deepEqual(fresh.pinned, ['original:after-dispose'], 'restored pin delegates normally')

{
  const fixture = hostFixture()
  const wrapped = fixture.fakeProto.pinInitialPermission
  fixture.fakeProto.pinInitialPermission = function laterWrapper() {}
  const later = fixture.fakeProto.pinInitialPermission
  for (const entry of fixture.effects) {
    if (typeof entry.dispose === 'function') entry.dispose()
  }
  assert.equal(fixture.fakeProto.pinInitialPermission, later, 'restore leaves a later wrapper installed')
  assert.notEqual(fixture.fakeProto.pinInitialPermission, wrapped)
}

{
  const pinned = []
  const warnings = []
  const effects = []
  const proto = {
    pinInitialPermission() {
      pinned.push('original')
    },
  }
  const service = Object.create(proto)
  const ctx = {
    logger: {
      warn: (...args) => warnings.push(args.join(' ')),
      debug() {},
      info() {},
    },
    fiber: {},
    get: (name) => (name === 'permissionPresets' ? service : undefined),
    inject: () => {},
    effect: (callback) => {
      effects.push(callback())
      return () => {}
    },
  }
  delete proto.pinInitialPermission
  host.apply(ctx, { defaultPreset: { get: () => 'auto' } })
  assert.equal(proto.pinInitialPermission, undefined, 'missing private pin point is not patched')
  assert.ok(warnings.some((line) => line.includes('pinInitialPermission')), 'missing private pin point warns explicitly')
  assert.equal(effects.length, 0, 'no pin restore effect is installed when the private pin point is absent')
}

console.log('host half: ok')
