import assert from 'node:assert/strict'
import test from 'node:test'
import { seedPreviewHistory } from './seed.js'

test('preview history uses the workspace main directory from the current DSH API', async () => {
  const created = []
  const attached = []
  const services = {
    sessions: {
      prepare: () => ({ id: 'preview' }),
    },
    sessionData: {
      create: async (header, options) => {
        created.push({ header, options })
        return {
          flush: async () => {},
          close: async () => {},
        }
      },
    },
    workspaceRegistry: {
      environments: {
        mainDirectory(environmentId) {
          assert.equal(environmentId, 'environment-1')
          return '/preview/main-directory'
        },
      },
      get(id) {
        assert.equal(id, 'workspace-1')
        return {
          id,
          defaultEnvironmentId: 'environment-1',
          attachSession: async (sessionId) => { attached.push(sessionId) },
        }
      },
    },
    workspaceController: {
      initializeDefault: async () => ({ workspace: { workspaceId: 'workspace-1' } }),
    },
    sessionProjectionCache: {
      write: async () => {},
    },
  }
  const logs = []
  const seeded = await seedPreviewHistory(null, {
    waitFor: async name => services[name],
    log: message => logs.push(message),
  })
  assert.equal(seeded, 3)
  assert.equal(created.length, 3)
  assert.equal(created.every(item => item.header.cwd === '/preview/main-directory'), true)
  assert.equal(attached.length, 3)
  assert.match(logs.at(-1), /3 sample session\(s\) in \/preview\/main-directory/)
})
