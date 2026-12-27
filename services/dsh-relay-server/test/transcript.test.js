import test from 'node:test'
import assert from 'node:assert/strict'
import {
  buildCompactDisplayItems,
  buildLinearDisplayItems,
  isContextLikeMessage,
  legacyContextInfo,
} from '../public/relay/assets/transcript.js'

const at = (seconds) => 1_800_000_000_000 + seconds * 1000

function user(id, text) {
  return { id, role: 'user', blocks: [{ type: 'text', text }] }
}

function context(id, text) {
  return { id, role: 'context', context: { kind: 'runtime-context', label: 'runtime-context' }, blocks: [{ type: 'text', text }] }
}

function assistant(id, blocks) {
  return { id, role: 'assistant', blocks }
}

function tool(id, pending = false) {
  return { id, role: 'tool', name: 'bash', arguments: '{}', result: pending ? null : 'ok', pending }
}

function ids(items) {
  return items.map((item) => item.kind === 'message' ? item.message.id : item.id)
}

test('compact grouping keeps each assistant reply outside the process cards', () => {
  const messages = [
    { ...user('u1', '查一下'), time: at(0) },
    { ...context('c1', '<system-reminder>ctx</system-reminder>'), time: at(1) },
    { ...assistant('a1', [{ type: 'reasoning', text: '先检查上下文' }, { type: 'text', text: '中间回复' }]), time: at(2) },
    { ...tool('t1', true), time: at(3) },
    { ...assistant('a2', [{ type: 'reasoning', text: '收敛结论' }, { type: 'text', text: '最终回复' }]), time: at(4) },
  ]
  const items = buildCompactDisplayItems(messages)
  assert.deepEqual(ids(items), ['u1', 'process:u1', 'a1', 'process:u1:1', 'a2'])

  const replies = items.filter((item) => item.kind === 'message')
  assert.deepEqual(replies.map((item) => item.message.id), ['u1', 'a1', 'a2'])
  assert.deepEqual(replies[1].message.blocks, [{ type: 'text', text: '中间回复' }])
  assert.deepEqual(replies[2].message.blocks, [{ type: 'text', text: '最终回复' }])

  const cards = items.filter((item) => item.kind === 'process')
  assert.equal(cards[0].active, false)
  assert.deepEqual(cards[0].entries.map((entry) => entry.kind), ['message', 'reasoning'])
  assert.equal(cards[0].entries[0].message.id, 'c1')
  assert.equal(cards[0].entries[1].text, '先检查上下文')
  assert.deepEqual(cards[1].entries.map((entry) => entry.kind), ['message', 'reasoning'])
  assert.equal(cards[1].entries[0].message.id, 't1')
  assert.equal(cards[1].entries[1].text, '收敛结论')

  for (const card of cards) {
    for (const entry of card.entries) {
      if (entry.kind === 'message') assert.notEqual(entry.message.role, 'assistant')
    }
  }
})

test('later steps never fold earlier replies back into a process card', () => {
  const prompt = { ...user('u1', '开始'), time: at(0) }
  const first = assistant('a1', [{ type: 'reasoning', text: '第一步思考' }, { type: 'text', text: '第一步回复' }])
  const initial = buildCompactDisplayItems([
    prompt,
    { ...first, time: at(1) },
    { ...tool('t1', true), time: at(2) },
  ], { running: true })
  assert.deepEqual(ids(initial), ['u1', 'process:u1', 'a1', 'process:u1:1'])
  assert.equal(initial[3].active, true)

  const next = buildCompactDisplayItems([
    prompt,
    { ...first, time: at(1) },
    { ...tool('t1', false), time: at(2) },
    { ...assistant('a2', [{ type: 'text', text: '第二步回复' }]), time: at(3) },
    { ...tool('t2', true), time: at(4) },
  ], { running: true })
  assert.deepEqual(ids(next), ['u1', 'process:u1', 'a1', 'process:u1:1', 'a2', 'process:u1:2'])
  assert.equal(next[2].message.id, 'a1')
  assert.equal(next[4].message.id, 'a2')
  assert.equal(next[5].active, true)
})

test('each human prompt starts a separate compact turn', () => {
  const items = buildCompactDisplayItems([
    { ...user('u1', '第一轮'), time: at(0) },
    { ...tool('t1'), time: at(1) },
    { ...assistant('a1', [{ type: 'text', text: '第一轮回复' }]), time: at(2) },
    { ...user('u2', '第二轮'), time: at(3) },
    { ...tool('t2'), time: at(4) },
    { ...assistant('a2', [{ type: 'text', text: '第二轮回复' }]), time: at(5) },
  ], { running: true })
  assert.deepEqual(ids(items), ['u1', 'process:u1', 'a1', 'u2', 'process:u2', 'a2', 'process:u2:1'])
  assert.equal(items.at(-1).active, true)
})

test('linear mode keeps message order and groups adjacent context injections', () => {
  const items = buildLinearDisplayItems([
    { ...user('u1', '开始'), time: at(0) },
    { ...context('c1', 'one'), time: at(1) },
    { ...context('c2', 'two'), time: at(2) },
    { ...assistant('a1', [{ type: 'text', text: '应答' }]), time: at(3) },
  ])
  assert.deepEqual(ids(items), ['u1', 'context-group:c1:c2', 'a1'])
  assert.deepEqual(items[1].messages.map((message) => message.id), ['c1', 'c2'])
})

test('legacy system reminders are recognized as context', () => {
  const legacy = {
    id: 'legacy',
    role: 'user',
    blocks: [{ type: 'text', text: '<system-reminder>\nThe following workspace instructions may be relevant.\n</system-reminder>' }],
  }
  assert.equal(legacyContextInfo(legacy).kind, 'agent-instructions')
  assert.equal(isContextLikeMessage(legacy), true)
})
