import assert from 'node:assert/strict'
import test from 'node:test'

import { PREVIEW_SESSIONS, buildPreviewEvents } from './history.js'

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
