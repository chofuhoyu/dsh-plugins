import { afterEach, describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import AgentRegistry, { type Agent } from '@deepseek-ai/dsh-agent'
import { MemorySessionDataService, createLiveSession, provideWorkingDirectoryFixture } from '@deepseek-ai/dsh-agent-loop-testkit'
import {
  LlmAdapter,
  ToolCallId,
  createMessage,
  type GenerateOptions,
  type StreamChunk,
  type UserMessage,
} from '@deepseek-ai/dsh-llm'
import { SessionId, type Session } from '@deepseek-ai/dsh-session'
import SessionProjectionRegistry from '@deepseek-ai/dsh-session-projection'
import SessionStore from '@deepseek-ai/dsh-session-store'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import { defineContentToolFixture, executeToolFixture } from '@deepseek-ai/dsh-tool-testkit'
import * as NativeToolRegistry from '@deepseek-ai/dsh-tool-registry-native'
import ToolRuntime from '@deepseek-ai/dsh-tools'
import ApprovalService from '@deepseek-ai/dsh-user-approval'
import PermissionPresetService, { AUTO_PRESET } from '@deepseek-ai/dsh-permission-presets'
import * as AutoReview from '@deepseek-ai/dsh-experimental-auto-review'
import LlmRuntime from '@deepseek-ai/dsh-llm'
import * as AutoReviewFeedback from '../../src/index.js'

const contexts: Context[] = []

afterEach(async () => {
  while (contexts.length > 0) await contexts.pop()!.fiber.dispose()
})

function decisionChunks(text: string): StreamChunk[] {
  return [
    { type: 'block-start', index: 0, blockType: 'text' },
    { type: 'text-delta', index: 0, text },
    { type: 'block-end', index: 0, block: { type: 'text', text } },
    { type: 'finish', reason: { kind: 'stop' } },
  ]
}

class ReviewAdapter extends LlmAdapter {
  override async resolveModel(provider: string, model: string) {
    return { provider, id: model, name: model }
  }
  override async *stream(_options: GenerateOptions): AsyncIterable<StreamChunk> {
    yield* decisionChunks('{"risk":"medium","decision":"deny","reason":"irreversible delete of build/"}')
  }
}

const PRESETS = {
  'read-only': { sandbox: 'read-only', approval: 'ask', name: 'Read only' },
  'workspace-write': { sandbox: 'workspace-write', approval: 'ask', name: 'Workspace write' },
  'danger-full-access': { sandbox: 'danger-full-access', approval: 'never', name: 'Full access' },
} as const

async function reviewHarness(options: { readonly earlyAnswerer?: boolean } = {}) {
  const ctx = new Context()
  await ctx.plugin(LlmRuntime)
  await ctx.plugin(MemorySessionDataService)
  await ctx.plugin(SessionStore)
  await ctx.plugin(SessionProjectionRegistry)
  await ctx.plugin(AgentRegistry)
  await ctx.plugin(SystemPrompt, {})
  await ctx.plugin(ToolRuntime)
  await ctx.plugin(NativeToolRegistry)
  provideWorkingDirectoryFixture(ctx, '/workspace')
  ctx.provide('shell', {
    sandboxMode: 'workspace-write',
    resolve() { throw new Error('not used') },
    run() { throw new Error('not used') },
    start() { throw new Error('not used') },
  })
  await ctx.plugin(ApprovalService, { policy: 'ask' })
  await ctx.plugin(PermissionPresetService, { presets: PRESETS, defaultPreset: 'workspace-write' })
  ctx.llm.registerAdapter(['review'], new ReviewAdapter())
  await ctx.plugin(AutoReview)
  if (options.earlyAnswerer === true) {
    ctx.on('approval/request', () => Promise.resolve('rejected'))
  }
  await ctx.plugin(AutoReviewFeedback, { forwardMode: 'always', translate: false })
  contexts.push(ctx)
  return ctx
}

function stubAgent(session: Session, injected: string[]): Agent {
  return {
    id: session.id,
    session,
    options: { provider: 'review', model: 'same-model' },
    status: 'running',
    inject(message: UserMessage) {
      session.append('user/message', message, { surfaceOp: 'append' })
      for (const block of message.content) if (block.type === 'text') injected.push(block.text)
    },
    followup(message: UserMessage) {
      this.inject(message)
    },
  } as Agent
}

async function prepareReview(ctx: Context) {
  const session = await createLiveSession(ctx, { id: SessionId('auto-review-feedback'), meta: { cwd: '/workspace' } })
  ctx.permissionPresets.set(session, AUTO_PRESET)
  const injected: string[] = []
  const agent = stubAgent(session, injected)

  session.append('request/header', {
    header: {
      config: { provider: 'review', model: 'same-model' },
      tools: [{ name: 'probe', description: 'live probe description', parameters: { path: { type: 'string' } } }],
    },
    reason: 'initial',
  })
  session.append('turn/start', { turn: 1 })
  session.append('step/start', { turn: 1, step: 1 })
  const callId = ToolCallId('auto-review-feedback-call')
  session.append('assistant/message', {
    turn: 1,
    step: 1,
    stream: [],
    message: createMessage({
      role: 'assistant',
      content: [{ type: 'tool-call', id: callId, name: 'probe', arguments: '{}' }],
      source: { kind: 'model', provider: 'review', model: 'same-model' },
    }),
  }, { surfaceOp: 'append' })
  session.append('tool/call', { turn: 1, step: 1, callId, name: 'probe', arguments: '{}' })
  ctx.tools.register(defineContentToolFixture({
    name: 'probe',
    description: 'live probe description',
    parameters: { path: { type: 'string' } },
    async execute() { return [{ type: 'text', text: 'ran' }] },
  }))
  return { session, agent, injected, callId }
}

describe('real auto-review integration', () => {
  it('recognizes the shipped ask and attaches its verbatim reviewer reason', async () => {
    const ctx = await reviewHarness()
    const { session, agent, injected, callId } = await prepareReview(ctx)

    let observedReason: string | undefined
    ctx.on('approval/request', async (request, next) => {
      observedReason = request.reason
      return await next()
    }, { prepend: true })
    ctx.on('approval/request', () => Promise.resolve('rejected'))

    const result = await executeToolFixture(ctx, {
      signal: new AbortController().signal,
      callId,
      name: 'probe',
      arguments: {},
      agent,
    })
    expect(observedReason).toBe('Auto review denied tool "probe": irreversible delete of build/')
    expect(result.isError).toBe(true)
    expect(result.error?.message).toBe('the user rejected tool "probe"')
    expect(result.content).toEqual([
      { type: 'text', text: 'Error: the user rejected tool "probe"' },
      { type: 'text', text: 'Reviewer reason (verbatim):\nirreversible delete of build/' },
    ])
    expect(injected).toEqual([])
    const asked = session.snapshotEvents().filter(event => event.type === 'approval/asked')
    expect(asked).toHaveLength(1)
    expect(asked[0]?.type === 'approval/asked' ? asked[0].data.reason : undefined).toBe(observedReason)
  })

  it('observes the real ask ahead of an answerer registered before the feedback plugin', async () => {
    const ctx = await reviewHarness({ earlyAnswerer: true })
    const { agent, injected, callId } = await prepareReview(ctx)
    const result = await executeToolFixture(ctx, {
      signal: new AbortController().signal,
      callId,
      name: 'probe',
      arguments: {},
      agent,
    })
    expect(result.isError).toBe(true)
    expect(result.error?.message).toBe('the user rejected tool "probe"')
    expect(result.content).toEqual([
      { type: 'text', text: 'Error: the user rejected tool "probe"' },
      { type: 'text', text: 'Reviewer reason (verbatim):\nirreversible delete of build/' },
    ])
    expect(injected).toEqual([])
  })
})
