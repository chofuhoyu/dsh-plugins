import assert from 'node:assert/strict'
import test from 'node:test'
import * as host from '../index.js'

test('exports the host entry that enables the Client module', () => {
  assert.equal(host.name, 'dsh-worktree-row-icon')
  assert.equal(typeof host.apply, 'function')
  assert.doesNotThrow(() => host.apply())
})
