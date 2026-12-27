import assert from 'node:assert/strict'
import test from 'node:test'

import { PREVIEW_SESSIONS, buildPreviewEvents } from './history.js'
import { seedPreviewHistory } from './seed.js'

test('basic preview history contains distinct, non-empty sample conversations', () => {
  assert.ok(PREVIEW_SESSIONS.length >= 3)
  assert.equal(new Set(PREVIEW_SESSIONS.map(sample => sample.id)).size, PREVIEW_SESSIONS.length)
  assert.equal(new Set(PREVIEW_SESSIONS.map(sample => sample.title)).size, PREVIEW_SESSIONS.length)

  for (const sample of PREVIEW_SESSIONS) {
    assert.ok(sample.id.length > 0)
    assert.ok(sample.title.length > 0)
    assert.ok(Number.isSafeInteger(sample.createdAgoMs) && sample.createdAgoMs > 0)
    assert.ok(sample.turns.length > 0)
    for (const turn of sample.turns) {
      assert.ok(turn.user.trim().length > 0)
      assert.ok(turn.assistant.trim().length > 0)
    }
  }
})

test('sample events form contiguous, completed turns with rendered messages and titles', () => {
  const createdAt = 1_700_000_000_000

  for (const sample of PREVIEW_SESSIONS) {
    const first = buildPreviewEvents(sample, createdAt)
    const second = buildPreviewEvents(sample, createdAt)
    assert.deepEqual(second, first, `${sample.id} must build deterministically`)

    assert.equal(first[0]?.type, 'turn/start')
    assert.equal(first.at(-1)?.type, 'turn/end')
    assert.deepEqual(first.at(-1)?.data, { turn: sample.turns.length, reason: { kind: 'completed' } })

    first.forEach((event, index) => {
      assert.equal(event.seq, index, `${sample.id} seq must be contiguous`)
      assert.ok(Number.isSafeInteger(event.time), `${sample.id} time must be an integer`)
      if (index > 0) assert.ok(event.time >= first[index - 1].time, `${sample.id} time must not go backwards`)
      if (event.type === 'user/message' || event.type === 'assistant/message') {
        assert.equal(event.surfaceOp, 'append', `${sample.id} messages must be visible on the surface`)
      }
    })

    const titles = first.filter(event => event.type === 'session/title')
    assert.equal(titles.length, 1)
    assert.equal(titles[0].data.title, sample.title)

    const users = first.filter(event => event.type === 'user/message')
    const assistants = first.filter(event => event.type === 'assistant/message')
    assert.equal(users.length, sample.turns.length)
    assert.equal(assistants.length, sample.turns.length)
    assert.deepEqual(users.map(event => event.data.content[0].text), sample.turns.map(turn => turn.user))
    assert.deepEqual(
      assistants.map(event => event.data.message.content[0].text),
      sample.turns.map(turn => turn.assistant),
    )
    assert.equal(first.filter(event => event.type === 'turn/end').length, sample.turns.length)
  }
})

test('preview history resolves the workspace directory through its default environment', async () => {
  const createdCwd = []
  const attached = []
  const logs = []
  const workspace = {
    defaultEnvironmentId: 'environment-main',
    async attachSession(id) { attached.push(id) },
  }
  const services = {
    sessions: {
      prepare(data, options) {
        assert.equal(options.mode, 'create')
        return { id: data.id }
      },
    },
    sessionData: {
      async create(header) {
        createdCwd.push(header.cwd)
        return {
          id: header.id,
          async flush() {},
          async close() {},
        }
      },
    },
    workspaceRegistry: {
      get(id) { return id === 'workspace-main' ? workspace : undefined },
      environments: {
        mainDirectory(id) {
          assert.equal(id, 'environment-main')
          return 'D:\\preview-runtime\\default-workspace'
        },
      },
    },
    workspaceController: {
      async initializeDefault() { return { workspace: { workspaceId: 'workspace-main' } } },
    },
    sessionProjectionCache: { async write() {} },
  }
  const api = {
    async waitFor(name) { return services[name] },
    log(message) { logs.push(message) },
  }

  const count = await seedPreviewHistory({}, api)

  assert.equal(workspace.path, undefined)
  assert.equal(count, PREVIEW_SESSIONS.length)
  assert.equal(createdCwd.length, PREVIEW_SESSIONS.length)
  assert.ok(createdCwd.every(cwd => cwd === 'D:\\preview-runtime\\default-workspace'))
  assert.deepEqual(new Set(attached), new Set(PREVIEW_SESSIONS.map(sample => sample.id)))
  assert.match(logs.at(-1), /D:\\preview-runtime\\default-workspace/)
})
