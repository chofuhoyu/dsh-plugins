import assert from 'node:assert/strict'
import test from 'node:test'
import { KEY, apply, inject, worktreeRowProjection as projection } from '../index.js'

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

test('hides the icon after the Session returns to the project directory', () => {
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
  assert.equal(projection.wire.view(state), false)
  assert.deepEqual(state.worktrees, [WORKTREE])
})

test('counts a directory below the worktree but not a sibling with the same prefix', () => {
  const nested = fold([
    event('workspace-root/change', { cwd: `${WORKTREE}/src` }),
    event('plugin:worktree/entered', { path: WORKTREE, repositoryRoot: PROJECT }, true),
  ])
  assert.equal(projection.wire.view(nested), true)

  const sibling = fold([
    event('workspace-root/change', { cwd: `${WORKTREE}-other` }),
    event('plugin:worktree/entered', { path: WORKTREE, repositoryRoot: PROJECT }, true),
  ])
  assert.equal(projection.wire.view(sibling), false)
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
