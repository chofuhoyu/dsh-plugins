import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import vm from 'node:vm'

const CLIENT_FILE = fileURLToPath(new URL('../client.js', import.meta.url))
const SLOT = 'sidebar.session.row.trailing'
const NS = 'worktreeRowIcon'
const KEY = 'list.worktree'

function loadClient({ fetch } = {}) {
  let factory
  let moduleId
  const window = {
    __ModuleLoader__: {
      load(entry) {
        moduleId = entry.id
        factory = entry.factory
      },
    },
  }
  const context = {
    window,
    console,
    fetch: fetch ?? (() => Promise.resolve({
      ok: true,
      json: () => Promise.resolve({ sessions: [] }),
    })),
  }
  vm.runInContext(readFileSync(CLIENT_FILE, 'utf8'), vm.createContext(context), {
    filename: CLIENT_FILE,
  })
  assert.equal(moduleId, 'dsh-worktree-row-icon')
  assert.equal(typeof factory, 'function')

  const IconGitBranchOutlineRegular = function IconGitBranchOutlineRegular() { return null }
  const React = {
    createElement(type, props, ...children) {
      return { type, props, children }
    },
    useSyncExternalStore(_subscribe, getSnapshot) {
      return getSnapshot()
    },
  }
  const plugin = factory((specifier) => {
    if (specifier === 'react') return React
    if (specifier === '@deepseek-ai/dsh-client-ui-primitives') return { IconGitBranchOutlineRegular }
    throw new Error(`unexpected require: ${specifier}`)
  })
  return { plugin, IconGitBranchOutlineRegular }
}

function mount(plugin) {
  const dictionaries = new Map()
  const registrations = []
  const ctx = {
    effect(effect) {
      effect()
      return () => {}
    },
    locale: {
      register(namespace, dicts) {
        dictionaries.set(namespace, dicts)
        return () => {}
      },
    },
    slots: {
      inject(name, register) {
        assert.equal(name, SLOT)
        return register()
      },
      register(options, component) {
        registrations.push({ options, component })
        return () => {}
      },
    },
  }
  plugin.apply(ctx)
  assert.equal(registrations.length, 1)
  return { dictionaries, ...registrations[0] }
}

test('registers the trailing icon and all locale dictionaries', () => {
  const { plugin } = loadClient()
  assert.deepEqual([...plugin.inject], ['slots', 'locale'])

  const { options, dictionaries } = mount(plugin)
  assert.deepEqual({
    name: options.name,
    id: options.id,
    order: options.order,
    locale: options.locale,
  }, {
    name: SLOT,
    id: 'worktree-row-icon.row',
    order: 5,
    locale: NS,
  })

  const dicts = dictionaries.get(NS)
  assert.deepEqual(Object.keys(dicts).sort(), ['de', 'en', 'es', 'fr', 'ja', 'pt', 'ru', 'zh'])
  assert.equal(dicts.zh[KEY], '使用过工作树')
  assert.equal(dicts.en[KEY], 'Used a worktree')
})

test('renders whenever the Session summary reports a worktree', () => {
  const { plugin, IconGitBranchOutlineRegular } = loadClient()
  const { component } = mount(plugin)
  const t = key => `translated:${key}`
  const useSessionsFor = inside => selector => selector({
    byId: { 'session-1': { projectionValues: { worktreeRowIcon: inside } } },
  })

  assert.equal(component({ sessionId: 'session-1', useSessions: useSessionsFor(undefined), t }), null)
  assert.equal(component({ sessionId: 'session-1', useSessions: useSessionsFor(false), t }), null)

  const element = component({
    sessionId: 'session-1',
    useSessions: useSessionsFor(true),
    t,
  })
  assert.equal(element.type, 'span')
  assert.equal(element.props.role, 'img')
  assert.equal(element.props['aria-label'], 'translated:list.worktree')
  assert.equal(element.props.tabIndex, undefined)
  assert.equal(element.props.onClick, undefined)
  assert.equal(element.props.style.color, 'var(--dsw-alias-label-tertiary)')
  assert.equal(element.props.style.pointerEvents, 'none')
  assert.equal(element.children.length, 1)
  assert.equal(element.children[0].type, IconGitBranchOutlineRegular)
  assert.deepEqual({ ...element.children[0].props }, { size: 13 })
})

test('falls back to the core worktree summary when the host projection is absent', () => {
  const { plugin } = loadClient()
  const { component } = mount(plugin)
  const t = key => `translated:${key}`
  const useSessionsFor = values => selector => selector({
    byId: { 'session-1': { projectionValues: values } },
  })
  const render = values => component({
    sessionId: 'session-1',
    useSessions: useSessionsFor(values),
    t,
  })

  assert.notEqual(render({
    worktree: [{ worktree: { path: '/repo/.agents/worktrees/task' }, owned: true }],
    workingDirectory: '/repo',
  }), null)
  assert.notEqual(render({
    sessionWorktree: { path: '/repo/.agents/worktrees/task' },
  }), null)
  assert.equal(render({ worktree: [], workingDirectory: '/repo/.agents/worktrees/task' }), null)
  assert.equal(render({}), null)
})

test('keeps the host projection authoritative when it is present', () => {
  const { plugin } = loadClient()
  const { component } = mount(plugin)
  const t = key => `translated:${key}`
  const useSessionsFor = values => selector => selector({
    byId: { 'session-1': { projectionValues: values } },
  })

  assert.equal(component({
    sessionId: 'session-1',
    useSessions: useSessionsFor({
      worktreeRowIcon: false,
      worktree: [{ worktree: { path: '/repo/.agents/worktrees/task' }, owned: true }],
      workingDirectory: '/repo/.agents/worktrees/task',
    }),
    t,
  }), null)
})

test('renders Sessions reported by the host facts route when the summary has no worktree', async () => {
  const { plugin } = loadClient({
    fetch: () => Promise.resolve({
      ok: true,
      json: () => Promise.resolve({ sessions: ['session-1'] }),
    }),
  })
  const { component } = mount(plugin)
  await new Promise(resolve => setTimeout(resolve, 0))
  const t = key => `translated:${key}`
  const useSessionsFor = values => selector => selector({
    byId: { 'session-1': { projectionValues: values } },
  })

  assert.notEqual(component({
    sessionId: 'session-1',
    useSessions: useSessionsFor({}),
    t,
  }), null)
  assert.equal(component({
    sessionId: 'session-1',
    useSessions: useSessionsFor({ worktreeRowIcon: false }),
    t,
  }), null)
})
