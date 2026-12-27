import assert from 'node:assert/strict'
import test from 'node:test'
import {
  KEY, SESSION_FACTS_PATH, apply, inject, sessionsWithWorktrees, statesHaveWorktree,
  worktreeFactsRoute, worktreeRowProjection as projection,
} from '../index.js'

const PROJECT = '/repo'
const WORKTREE = '/repo/.agents/worktrees/task'

function event(type, data, ignorable = false) {
  return { type, data, ignorable }
}

function fold(events, header = { cwd: PROJECT }) {
  return events.reduce((state, next) => projection.apply(state, next), projection.init(header))
}

test('registers the row icon projection on the host registry', async () => {
  assert.deepEqual([...inject], ['sessionProjections'])
  let registered
  await apply({
    sessionProjections: {
      register(definition) {
        registered = definition
        return Promise.resolve({ dispose: async () => {} })
      },
    },
    inject() {},
  })
  assert.equal(registered, projection)
})

test('reports a Session that entered a worktree created by the tool', () => {
  assert.equal(KEY, 'worktreeRowIcon')
  const state = fold([
    event('turn/start', { turn: 1 }),
    event('step/start', { turn: 1, step: 1 }),
    event('workspace-root/change', { cwd: WORKTREE }),
    event('plugin:worktree/created', {
      path: WORKTREE,
      branch: 'task',
      baseCommit: '0123456789abcdef0123456789abcdef01234567',
      repositoryRoot: PROJECT,
    }, true),
  ])
  assert.equal(projection.wire.view(state), true)
  assert.equal(projection.stateSchema.parse(state).cwd, WORKTREE)
})

test('reports a Session that entered an existing worktree', () => {
  const state = fold([
    event('workspace-root/change', { cwd: WORKTREE }),
    event('plugin:worktree/entered', { path: WORKTREE, branch: 'task', repositoryRoot: PROJECT }, true),
  ])
  assert.equal(projection.wire.view(state), true)
})

test('keeps the icon after the Session returns to the project directory', () => {
  const state = fold([
    event('workspace-root/change', { cwd: WORKTREE }),
    event('plugin:worktree/created', {
      path: WORKTREE,
      branch: 'task',
      baseCommit: '0123456789abcdef0123456789abcdef01234567',
      repositoryRoot: PROJECT,
    }, true),
    event('workspace-root/change', { cwd: PROJECT }),
  ])
  assert.equal(projection.wire.view(state), true)
  assert.deepEqual(state.worktrees, [WORKTREE])
})

test('ignores the current directory when deciding the icon', () => {
  const nested = fold([
    event('workspace-root/change', { cwd: `${WORKTREE}/src` }),
    event('plugin:worktree/entered', { path: WORKTREE, repositoryRoot: PROJECT }, true),
  ])
  assert.equal(projection.wire.view(nested), true)

  const sibling = fold([
    event('workspace-root/change', { cwd: `${WORKTREE}-other` }),
    event('plugin:worktree/entered', { path: WORKTREE, repositoryRoot: PROJECT }, true),
  ])
  assert.equal(projection.wire.view(sibling), true)
})

test('stays false without a worktree record', () => {
  const state = fold([event('workspace-root/change', { cwd: WORKTREE })])
  assert.equal(projection.wire.view(state), false)
})

test('folds the earlier worktree record written by older releases', () => {
  const state = fold([
    event('workspace-root/change', { cwd: WORKTREE }),
    event('plugin:client-ui-forge/worktree', {
      action: 'created',
      worktree: {
        path: WORKTREE,
        branch: 'task',
        from: null,
        baseCommit: '0123456789abcdef0123456789abcdef01234567',
        repositoryRoot: PROJECT,
      },
    }, true),
  ])
  assert.equal(projection.wire.view(state), true)
})

test('ignores unrelated and malformed events without changing the state', () => {
  const state = fold([event('workspace-root/change', { cwd: WORKTREE })])
  assert.equal(projection.apply(state, event('user/message', { text: 'hello' })), state)
  assert.equal(projection.apply(state, event('plugin:worktree/created', { path: 42 }, true)), state)
  assert.equal(projection.apply(state, event('workspace-root/change', { cwd: WORKTREE })), state)
})

test('validates the persisted state and the wire value', () => {
  assert.deepEqual(projection.stateSchema.parse({ cwd: null, worktrees: [] }), {
    cwd: null,
    worktrees: [],
  })
  assert.throws(() => projection.stateSchema.parse({ cwd: null, worktrees: [42] }))
  assert.throws(() => projection.wire.viewSchema.parse('true'))
})

test('reads recorded worktrees from cached core and plugin states', () => {
  assert.equal(statesHaveWorktree({ worktree: { created: [{ worktree: { path: WORKTREE } }], entered: [] } }), true)
  assert.equal(statesHaveWorktree({ worktree: { created: [], entered: [{ path: WORKTREE }] } }), true)
  assert.equal(statesHaveWorktree({ worktreeRowIcon: { cwd: PROJECT, worktrees: [WORKTREE] } }), true)
  assert.equal(statesHaveWorktree({ worktree: { created: [], entered: [] } }), false)
  assert.equal(statesHaveWorktree({}), false)
  assert.equal(statesHaveWorktree(undefined), false)
})

test('lists Sessions with persisted worktree records without opening logs', async () => {
  const records = [
    { header: { id: 'has-created' } },
    { header: { id: 'has-entered' } },
    { header: { id: 'plain' } },
  ]
  const states = {
    'has-created': { worktree: { created: [{}], entered: [] } },
    'has-entered': { worktreeRowIcon: { cwd: PROJECT, worktrees: [WORKTREE] } },
    plain: { worktree: { created: [], entered: [] } },
  }
  const signal = new AbortController().signal
  let receivedSignal
  const ids = await sessionsWithWorktrees(
    {
      async listSessions($signal) {
        receivedSignal = $signal
        return records
      },
    },
    {
      getStatesFromCache(header, keys) {
        assert.deepEqual(keys, ['worktree', 'worktreeRowIcon'])
        return { asOfSeq: 0, states: states[header.id], meta: {} }
      },
    },
    signal,
  )
  assert.equal(receivedSignal, signal)
  assert.deepEqual(ids, ['has-created', 'has-entered'])
})

test('serves the Session ids on the read-only facts route', async () => {
  const route = worktreeFactsRoute({
    query: { listSessions: async () => [{ header: { id: 'session-1' } }] },
    data: {
      getStatesFromCache: () => ({
        asOfSeq: 0,
        states: { worktree: { created: [{}], entered: [] } },
        meta: {},
      }),
    },
    logger: { warn() {} },
  })
  assert.equal(route.path, SESSION_FACTS_PATH)
  assert.deepEqual(route.methods, ['GET'])
  assert.equal(route.requestBody, 'buffered')
  const response = await route.fetch(new Request(`http://127.0.0.1${SESSION_FACTS_PATH}`))
  assert.equal(response.status, 200)
  assert.equal(response.headers.get('cache-control'), 'no-store')
  assert.deepEqual(await response.json(), { sessions: ['session-1'] })
})
