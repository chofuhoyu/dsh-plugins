import { afterEach, describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import type { Agent } from '@deepseek-ai/dsh-agent'
import {
  MemorySessionDataService,
  createUnpublishedSession,
  provideWorkingDirectoryFixture,
  replaySessionFixture,
} from '@deepseek-ai/dsh-agent-loop-testkit'
import {
  LlmAdapter,
  ToolCallId,
  createUserMessage,
  type ContentBlock,
  type GenerateOptions,
  type StreamChunk,
} from '@deepseek-ai/dsh-llm'
import LlmRuntime from '@deepseek-ai/dsh-llm'
import { KNOWN_SESSION_EVENT_TYPES, SessionId, SessionLogOffset, type SessionEvent } from '@deepseek-ai/dsh-session'
import SessionProjectionRegistry from '@deepseek-ai/dsh-session-projection'
import SessionStore from '@deepseek-ai/dsh-session-store'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import { defineContentToolFixture } from '@deepseek-ai/dsh-tool-testkit'
import * as NativeToolRegistry from '@deepseek-ai/dsh-tool-registry-native'
import ToolRuntime from '@deepseek-ai/dsh-tools'
import AgentRegistry from '@deepseek-ai/dsh-agent'
import AgentLoop from '@deepseek-ai/dsh-agent-loop'
import ApprovalService, { type ApprovalOutcome } from '@deepseek-ai/dsh-user-approval'
import * as AutoReviewFeedback from '../../src/index.js'
import type { AutoReviewFeedbackService, ReviewServiceEvent } from '../../src/index.js'
import { TRANSLATION_SYSTEM_PROMPT } from '../../src/host/translate.js'
import { ANNOTATION_SYSTEM_PROMPT } from '../../src/host/annotate.js'

type Route = { fetch(request: Request): Promise<Response> }
type ToolResultEvent = Extract<SessionEvent, { type: 'tool/result' }>

interface HarnessOptions {
  readonly config?: Record<string, unknown>
  readonly askReason?: string
  readonly translation?: 'ok' | 'fail'
  readonly annotation?: 'ok' | 'fail'
  readonly command?: string
  readonly adapterMode?: 'single' | 'repeat'
  readonly directDeny?: string
  readonly earlyAnswerer?: boolean
  readonly onApproval?: (request: { sessionId: string; callId: string }) => Promise<ApprovalOutcome>
}

const contexts: Context[] = []
const handles: Array<{ dispose(): Promise<void> }> = []

afterEach(async () => {
  while (handles.length > 0) await handles.pop()!.dispose()
  while (contexts.length > 0) await contexts.pop()!.fiber.dispose()
})

function textResponse(text: string): StreamChunk[] {
  return [
    { type: 'block-start', index: 0, blockType: 'text' },
    { type: 'text-delta', index: 0, text },
    { type: 'block-end', index: 0, block: { type: 'text', text } },
    { type: 'finish', reason: { kind: 'stop' } },
  ]
}

function toolCallResponse(id: string, name: string, args: object): StreamChunk[] {
  const callId = ToolCallId(id)
  const json = JSON.stringify(args)
  return [
    { type: 'block-start', index: 0, blockType: 'tool-call' },
    { type: 'tool-call-delta', index: 0, id: callId, name, argumentsDelta: json },
    { type: 'block-end', index: 0, block: { type: 'tool-call', id: callId, name, arguments: json } },
    { type: 'finish', reason: { kind: 'tool-calls' } },
  ]
}

class ScriptedAdapter extends LlmAdapter {
  main = 0
  translationCalls = 0
  annotationCalls = 0
  constructor(
    private readonly translation: 'ok' | 'fail',
    private readonly mode: 'single' | 'repeat',
    private readonly annotation: 'ok' | 'fail' = 'ok',
    private readonly command: string | undefined = undefined,
  ) { super() }
  override async resolveModel(provider: string, model: string) {
    return { provider, id: model, name: model }
  }
  override async *stream(options: GenerateOptions): AsyncIterable<StreamChunk> {
    if (options.system === TRANSLATION_SYSTEM_PROMPT) {
      this.translationCalls += 1
      if (this.translation === 'fail') throw new Error('translation provider down')
      yield* textResponse('删除构建目录')
      return
    }
    if (options.system === ANNOTATION_SYSTEM_PROMPT.replace('MAX_ANNOTATIONS', '8')) {
      this.annotationCalls += 1
      if (this.annotation === 'fail') throw new Error('annotation provider down')
      yield* textResponse(JSON.stringify({
        annotations: [{
          quote: 'rm -rf build/',
          title: '删除目录',
          note: '这会删除已有的构建目录，需要有明确授权。',
        }],
      }))
      return
    }
    this.main += 1
    const toolCall = this.mode === 'repeat' ? this.main % 2 === 1 : this.main === 1
    if (toolCall) {
      yield* toolCallResponse('call-1', 'probe', this.command === undefined ? {} : { command: this.command })
      return
    }
    yield* textResponse('done')
  }
}

async function harness(options: HarnessOptions = {}) {
  const routes = new Map<string, Route>()
  const ctx = new Context()
  await ctx.plugin(LlmRuntime)
  await ctx.plugin(MemorySessionDataService)
  await ctx.plugin(SessionStore)
  await ctx.plugin(SessionProjectionRegistry)
  await ctx.plugin(SystemPrompt, {})
  await ctx.plugin(ToolRuntime)
  await ctx.plugin(NativeToolRegistry)
  await ctx.plugin(AgentRegistry)
  await ctx.plugin(ApprovalService, { policy: 'ask' })
  await ctx.plugin(AgentLoop, {})
  provideWorkingDirectoryFixture(ctx, '/workspace')
  ctx.provide('connection', {
    fetch: {
      register(route: { path: string; fetch(request: Request): Promise<Response> }) {
        routes.set(route.path, route)
        return Promise.resolve(async () => { routes.delete(route.path) })
      },
    },
  })
  const adapter = new ScriptedAdapter(
    options.translation ?? 'ok',
    options.adapterMode ?? 'single',
    options.annotation ?? 'ok',
    options.command,
  )
  ctx.llm.registerAdapter(['mock'], adapter)
  if (options.earlyAnswerer === true) {
    ctx.on('approval/request', () => Promise.resolve('rejected'))
  }
  await ctx.plugin(AutoReviewFeedback, options.config ?? {})
  await new Promise<void>((resolve) => setTimeout(resolve, 0))
  contexts.push(ctx)

  const askReason = options.askReason ?? 'Auto review denied tool "probe": irreversible delete of build/'
  let runs = 0
  ctx.tools.register(defineContentToolFixture({
    name: 'probe',
    description: 'probe tool',
    parameters: { command: { type: 'string' } },
    async execute() {
      runs += 1
      return [{ type: 'text', text: 'body ran' }]
    },
  }))
  ctx.on('tools/pre-execute', (exec, next) => {
    if (exec.name !== 'probe') return next()
    if (options.directDeny !== undefined) {
      return Promise.resolve({
        kind: 'deny',
        reason: 'Auto review rejected tool "probe"; its body was not executed',
        info: { name: 'AutoReviewDeniedError', code: 'AUTO_REVIEW_DENIED', reason: options.directDeny },
      })
    }
    return Promise.resolve({ kind: 'ask', reason: askReason })
  })
  ctx.on('approval/request', async (request) => {
    if (options.onApproval !== undefined) {
      return await options.onApproval({
        sessionId: String(request.agent.session.id),
        callId: String(request.callId),
      })
    }
    return 'rejected'
  })

  const handle = await ctx.agents.create({
    sessionId: SessionId('integration'),
    meta: { cwd: '/workspace' },
    agentOptions: { provider: 'mock', model: 'mock' },
  })
  handles.push(handle)
  const agent = handle.agent
  return { ctx, agent, routes, adapter, runs: () => runs }
}

async function until(predicate: () => boolean, timeoutMs = 1000): Promise<void> {
  const deadline = Date.now() + timeoutMs
  while (!predicate()) {
    if (Date.now() >= deadline) throw new Error('timed out waiting for condition')
    await new Promise<void>((resolve) => setTimeout(resolve, 5))
  }
}

function send(agent: Agent): void {
  agent.followup(createUserMessage({ content: [{ type: 'text', text: 'go' }], source: { kind: 'user' } }))
}

function waitForIdle(ctx: Context, agent: Agent): Promise<void> {
  return new Promise((resolve) => {
    const dispose = ctx.on('agent/status', ({ agent: subject, status }) => {
      if (subject === agent && status === 'idle') {
        dispose()
        resolve()
      }
    })
  })
}

function userTexts(agent: Agent): string[] {
  return agent.session.snapshotEvents()
    .filter((event): event is Extract<SessionEvent, { type: 'user/message' }> => event.type === 'user/message')
    .filter(event => event.data.source.kind === 'user')
    .flatMap(event => event.data.content)
    .flatMap(block => block.type === 'text' ? [block.text] : [])
}

function toolResults(agent: Agent): ToolResultEvent[] {
  return agent.session.snapshotEvents()
    .filter((event): event is ToolResultEvent => event.type === 'tool/result')
}

function toolResultContent(agent: Agent, callId = 'call-1'): readonly ContentBlock[] {
  const event = toolResults(agent).find(candidate => String(candidate.data.message.toolCallId) === callId)
  return event?.data.message.content ?? []
}

/** Text blocks this plugin appended to tool results, in log order. */
function feedbackTexts(agent: Agent): string[] {
  return toolResults(agent)
    .flatMap(event => event.data.message.content)
    .flatMap(block => block.type === 'text' ? [block.text] : [])
    .filter(text => text.startsWith('User note:') || text.startsWith('Reviewer reason'))
}

async function configOf(routes: Map<string, Route>, locale = 'zh-CN') {
  const route = routes.get('/api/auto-review-feedback/config')
  if (route === undefined) throw new Error('config route missing')
  const response = await route.fetch(new Request(`http://localhost/api/auto-review-feedback/config?locale=${locale}`))
  expect(response.status).toBe(200)
  return await response.json() as Record<string, unknown>
}

async function postNote(
  routes: Map<string, Route>,
  body: Record<string, unknown>,
  contentType = 'application/json',
): Promise<Response> {
  const route = routes.get('/api/auto-review-feedback/note')
  if (route === undefined) throw new Error('note route missing')
  return await route.fetch(new Request('http://localhost/api/auto-review-feedback/note', {
    method: 'POST',
    headers: { 'content-type': contentType },
    body: JSON.stringify(body),
  }))
}

async function deliveryOf(routes: Map<string, Route>, sessionId: string, callId: string): Promise<Response> {
  const route = routes.get('/api/auto-review-feedback/delivery')
  if (route === undefined) throw new Error('delivery route missing')
  return await route.fetch(new Request(
    `http://localhost/api/auto-review-feedback/delivery?sessionId=${encodeURIComponent(sessionId)}&callId=${encodeURIComponent(callId)}`,
  ))
}

async function annotationsOf(routes: Map<string, Route>, sessionId: string, callId: string, locale = 'zh-CN'): Promise<Response> {
  const route = routes.get('/api/auto-review-feedback/annotations')
  if (route === undefined) throw new Error('annotations route missing')
  return await route.fetch(new Request(
    `http://localhost/api/auto-review-feedback/annotations?sessionId=${encodeURIComponent(sessionId)}&callId=${encodeURIComponent(callId)}&locale=${locale}`,
  ))
}

describe('host feedback integration', () => {
  it('exposes a structured review snapshot and the client bundle through the host service', async () => {
    const seen: ReviewServiceEvent[] = []
    let release: () => void = () => {}
    const ready = new Promise<void>((resolve) => { release = resolve })
    let off: (() => void) | undefined
    const h = await harness({
      command: 'rm -rf build/',
      onApproval: async ({ sessionId, callId }) => {
        const service = h.ctx.get('autoReviewFeedback') as AutoReviewFeedbackService | undefined
        expect(service?.protocol).toBe(1)
        const check = (): void => {
          const snapshot = service?.describe(sessionId, callId)
          if (snapshot === undefined) return
          if (snapshot.translation.status !== 'loading') release()
        }
        off = service!.subscribe((event) => {
          seen.push(event)
          check()
        })
        const initial = service!.describe(sessionId, callId)
        expect(initial).toMatchObject({
          protocol: 1,
          kind: 'review',
          sessionId,
          callId,
          toolName: 'probe',
          reason: {
            raw: 'Auto review denied tool "probe": irreversible delete of build/',
            reviewer: 'irreversible delete of build/',
          },
          command: 'rm -rf build/',
        })
        expect(['loading', 'ok']).toContain(initial!.translation.status)
        expect(initial!.annotations.status).toBe('skipped')
        check()
        await ready
        const annotations = await service!.annotations(sessionId, callId, 'zh-CN')
        expect(annotations?.status).toBe('ok')
        if (annotations?.status === 'ok') {
          expect(annotations.annotations[0]).toMatchObject({
            start: 0,
            end: 13,
            quote: 'rm -rf build/',
            title: '删除目录',
          })
        }
        const settled = service!.describe(sessionId, callId)
        expect(settled?.translation).toMatchObject({ status: 'ok', text: '删除构建目录', targetLanguage: 'zh-CN' })
        expect(await service!.translation(sessionId, callId, 'zh-CN')).toMatchObject({
          status: 'ok',
          text: '删除构建目录',
          targetLanguage: 'zh-CN',
        })
        expect(settled?.annotations.status).toBe('ok')
        if (settled?.annotations.status === 'ok') {
          expect(settled.annotations.annotations[0]).toMatchObject({
            start: 0,
            end: 13,
            quote: 'rm -rf build/',
            title: '删除目录',
          })
        }
        const submitted = await service!.submit({
          sessionId,
          callId,
          note: '不要删 build/，改用 pnpm clean。',
          forward: true,
          locale: 'zh-CN',
        })
        expect(submitted).toEqual({ ok: true })
        const asset = await service!.cardAsset()
        expect(asset?.source).toContain('window.__ModuleLoader__.load')
        expect(asset?.hash).toMatch(/^[0-9a-f]{64}$/)
        return 'rejected'
      },
    })
    await configOf(h.routes)
    send(h.agent)
    await waitForIdle(h.ctx, h.agent)

    expect(feedbackTexts(h.agent)[0]).toContain('User note:\n不要删 build/，改用 pnpm clean。')
    expect(feedbackTexts(h.agent)[0]).toContain('Review annotations (structured JSON):')
    expect(seen.some(event => event.type === 'removed')).toBe(true)
    off?.()
    const service = h.ctx.get('autoReviewFeedback') as AutoReviewFeedbackService | undefined
    expect(service?.delivery('integration', 'call-1')).toBe('delivered')
  })

  it('attaches note + verbatim reason + translation to the rejected tool result exactly once', async () => {
    const h = await harness({
      onApproval: async ({ sessionId, callId }) => {
        const response = await postNote(h.routes, {
          sessionId,
          callId,
          note: '不要删 build/，改用 pnpm clean。',
          forward: true,
          locale: 'zh-CN',
        })
        expect(response.status).toBe(200)
        const translationRoute = h.routes.get('/api/auto-review-feedback/translation')
        expect(translationRoute).toBeDefined()
        const translation = await translationRoute!.fetch(new Request(
          `http://localhost/api/auto-review-feedback/translation?sessionId=${encodeURIComponent(sessionId)}&callId=${encodeURIComponent(callId)}&locale=zh-CN`,
        ))
        expect(translation.status).toBe(200)
        expect(await translation.json()).toMatchObject({
          status: 'ok',
          text: '删除构建目录',
          targetLanguage: 'zh-CN',
        })
        return 'rejected'
      },
    })
    await configOf(h.routes)
    send(h.agent)
    await waitForIdle(h.ctx, h.agent)

    expect(feedbackTexts(h.agent)).toEqual([
      [
        'User note:\n不要删 build/，改用 pnpm clean。',
        'Reviewer reason (verbatim):\nirreversible delete of build/',
        'Reviewer reason (translated to zh-CN):\n删除构建目录',
      ].join('\n\n'),
    ])
    expect(userTexts(h.agent)).toEqual(['go'])
    expect(toolResultContent(h.agent)[0]).toEqual({ type: 'text', text: 'Error: the user rejected tool "probe"' })
    expect(h.runs()).toBe(0)
    expect(h.adapter.translationCalls).toBe(1)

    const delivery = await deliveryOf(h.routes, 'integration', 'call-1')
    expect(delivery.status).toBe(200)
    expect(await delivery.json()).toEqual({ state: 'delivered' })

    // Cold load: the note is part of the tool result, not a synthetic message.
    const events = h.agent.session.snapshotEvents()
    for (const event of events) expect(KNOWN_SESSION_EVENT_TYPES.has(event.type)).toBe(true)
    const decoded = JSON.parse(JSON.stringify(events)) as SessionEvent[]
    const header = JSON.parse(JSON.stringify(h.agent.session.header)) as typeof h.agent.session.header
    const restored = replaySessionFixture(h.ctx, {
      id: h.agent.session.id,
      header,
      events: decoded,
      inheritedEventCount: SessionLogOffset(0),
      eventState: 'detached',
    })
    expect(restored.snapshotEvents().some(event => event.type === 'tool/result'
      && event.data.message.content.some(block => block.type === 'text' && block.text.includes('不要删 build/')))).toBe(true)
    expect(restored.snapshotEvents().some(event => event.type === 'user/message'
      && event.data.content.some(block => block.type === 'text' && block.text.includes('不要删 build/')))).toBe(false)
  })

  it('does not attach anything when the approval is cancelled', async () => {
    const h = await harness({ onApproval: async () => 'cancelled' })
    send(h.agent)
    await waitForIdle(h.ctx, h.agent)
    expect(feedbackTexts(h.agent)).toEqual([])
    expect(userTexts(h.agent)).toEqual(['go'])
    expect(h.runs()).toBe(0)
  })

  it('does not attach anything when the user allows the call', async () => {
    const h = await harness({ onApproval: async () => 'allowed-once' })
    send(h.agent)
    await waitForIdle(h.ctx, h.agent)
    expect(feedbackTexts(h.agent)).toEqual([])
    expect(userTexts(h.agent)).toEqual(['go'])
    expect(h.runs()).toBe(1)
  })

  it('attaches a direct final denial reason when forwardOnDirectDeny is enabled', async () => {
    const h = await harness({
      config: { forwardOnDirectDeny: true, translate: false },
      directDeny: 'sensitive exfiltration is never allowed',
    })
    send(h.agent)
    await waitForIdle(h.ctx, h.agent)
    expect(feedbackTexts(h.agent)).toEqual([
      'Reviewer reason (verbatim):\nsensitive exfiltration is never allowed',
    ])
    expect(userTexts(h.agent)).toEqual(['go'])
    expect(h.runs()).toBe(0)
  })

  it('does not attach a direct final denial by default', async () => {
    const h = await harness({
      config: { translate: false },
      directDeny: 'sensitive exfiltration is never allowed',
    })
    send(h.agent)
    await waitForIdle(h.ctx, h.agent)
    expect(feedbackTexts(h.agent)).toEqual([])
    expect(userTexts(h.agent)).toEqual(['go'])
  })

  it('attaches only the reviewer reason under forwardMode always (M1 host-only path)', async () => {
    const h = await harness({ config: { forwardMode: 'always', translate: false } })
    send(h.agent)
    await waitForIdle(h.ctx, h.agent)
    expect(feedbackTexts(h.agent)).toEqual([
      'Reviewer reason (verbatim):\nirreversible delete of build/',
    ])
    expect(userTexts(h.agent)).toEqual(['go'])
    expect(h.adapter.translationCalls).toBe(0)
  })

  it('does not attach under forwardMode ask when the official card supplied no note', async () => {
    const h = await harness({ config: { forwardMode: 'ask', translate: false } })
    send(h.agent)
    await waitForIdle(h.ctx, h.agent)
    expect(feedbackTexts(h.agent)).toEqual([])
    expect(userTexts(h.agent)).toEqual(['go'])
  })

  it('falls back to the verbatim reason when translation fails', async () => {
    const h = await harness({
      translation: 'fail',
      onApproval: async ({ sessionId, callId }) => {
        const response = await postNote(h.routes, {
          sessionId,
          callId,
          note: '',
          forward: true,
        })
        expect(response.status).toBe(200)
        const translationRoute = h.routes.get('/api/auto-review-feedback/translation')
        expect(translationRoute).toBeDefined()
        const translation = await translationRoute!.fetch(new Request(
          `http://localhost/api/auto-review-feedback/translation?sessionId=${encodeURIComponent(sessionId)}&callId=${encodeURIComponent(callId)}&locale=zh-CN`,
        ))
        expect(translation.status).toBe(200)
        expect(await translation.json()).toMatchObject({ status: 'failed', targetLanguage: 'zh-CN' })
        return 'rejected'
      },
    })
    send(h.agent)
    await waitForIdle(h.ctx, h.agent)
    expect(feedbackTexts(h.agent)).toHaveLength(1)
    expect(feedbackTexts(h.agent)[0]).toContain('Reviewer reason (verbatim):\nirreversible delete of build/')
    expect(feedbackTexts(h.agent)[0]).not.toContain('Reviewer reason (translated')
  })

  it('skips translation for an already-Chinese reviewer reason', async () => {
    const h = await harness({
      askReason: 'Auto review denied tool "probe": 该命令会删除 build/ 下的产物。',
      onApproval: async ({ sessionId, callId }) => {
        const response = await postNote(h.routes, {
          sessionId,
          callId,
          note: '',
          forward: true,
        })
        expect(response.status).toBe(200)
        const translationRoute = h.routes.get('/api/auto-review-feedback/translation')
        expect(translationRoute).toBeDefined()
        const translation = await translationRoute!.fetch(new Request(
          `http://localhost/api/auto-review-feedback/translation?sessionId=${encodeURIComponent(sessionId)}&callId=${encodeURIComponent(callId)}&locale=zh-CN`,
        ))
        expect(translation.status).toBe(200)
        expect(await translation.json()).toMatchObject({ status: 'skipped', targetLanguage: 'zh-CN' })
        return 'rejected'
      },
    })
    await configOf(h.routes)
    send(h.agent)
    await waitForIdle(h.ctx, h.agent)
    expect(h.adapter.translationCalls).toBe(0)
    expect(feedbackTexts(h.agent)[0]).toContain('该命令会删除 build/ 下的产物。')
    expect(feedbackTexts(h.agent)[0]).not.toContain('Reviewer reason (translated')
  })

  it('attaches at most once when the same call id is replayed', async () => {
    const h = await harness({
      config: { forwardMode: 'always', translate: false },
      adapterMode: 'repeat',
    })
    send(h.agent)
    await waitForIdle(h.ctx, h.agent)
    send(h.agent)
    await waitForIdle(h.ctx, h.agent)
    expect(feedbackTexts(h.agent)).toHaveLength(1)
    expect(h.adapter.main).toBe(4)
  })

  it('attaches the note alone when forwardMode is never', async () => {
    const h = await harness({
      config: { forwardMode: 'never' },
      onApproval: async ({ sessionId, callId }) => {
        const response = await postNote(h.routes, {
          sessionId,
          callId,
          note: 'use pnpm clean',
          forward: true,
        })
        expect(response.status).toBe(200)
        return 'rejected'
      },
    })
    send(h.agent)
    await waitForIdle(h.ctx, h.agent)
    expect(feedbackTexts(h.agent)).toEqual(['User note:\nuse pnpm clean'])
  })

  it('supports notes on ordinary approvals when opted in', async () => {
    const h = await harness({
      askReason: 'ordinary approval: please confirm',
      config: { noteForNonReviewApprovals: true, forwardMode: 'never' },
      onApproval: async ({ sessionId, callId }) => {
        const response = await postNote(h.routes, {
          sessionId,
          callId,
          note: 'go ahead, but only once',
          forward: false,
        })
        expect(response.status).toBe(200)
        return 'rejected'
      },
    })
    send(h.agent)
    await waitForIdle(h.ctx, h.agent)
    expect(feedbackTexts(h.agent)).toEqual(['User note:\ngo ahead, but only once'])
  })

  it('keeps the legacy synthetic user message behind delivery: inject', async () => {
    const h = await harness({
      config: { delivery: 'inject', forwardMode: 'always', translate: false },
    })
    send(h.agent)
    await waitForIdle(h.ctx, h.agent)
    expect(feedbackTexts(h.agent)).toEqual([])
    expect(userTexts(h.agent)).toEqual([
      'go',
      'User rejected tool "probe".\n\nReviewer reason (verbatim):\nirreversible delete of build/',
    ])
  })

  it('validates the note endpoint', async () => {
    const h = await harness({ config: { noteMaxChars: 10 } })
    const config = await configOf(h.routes)
    expect(config).toMatchObject({ protocol: 1, noteMaxChars: 10, resolvedTargetLanguage: 'zh-CN' })

    const wrongType = await postNote(h.routes, { sessionId: 's', callId: 'c', note: '', forward: true }, 'text/plain')
    expect(wrongType.status).toBe(415)

    const unknown = await postNote(h.routes, { sessionId: 's', callId: 'c', note: '', forward: true })
    expect(unknown.status).toBe(404)

    const tooLong = await postNote(h.routes, { sessionId: 's', callId: 'c', note: '01234567890', forward: true })
    expect([400, 404]).toContain(tooLong.status)
  })

  it('annotates a denied shell command and forwards the validated annotations as JSON', async () => {
    const command = 'rm -rf build/ && git push --force origin main'
    const h = await harness({
      command,
      config: { translate: false },
      onApproval: async ({ sessionId, callId }) => {
        const response = await annotationsOf(h.routes, sessionId, callId)
        expect(response.status).toBe(200)
        const view = await response.json() as {
          status: string
          annotations: Array<{ quote: string; title: string; note: string; start: number; end: number }>
        }
        expect(view.status).toBe('ok')
        expect(view.annotations).toEqual([{
          quote: 'rm -rf build/',
          title: '删除目录',
          note: '这会删除已有的构建目录，需要有明确授权。',
          start: 0,
          end: 13,
        }])
        const note = await postNote(h.routes, { sessionId, callId, note: '', forward: true, locale: 'zh-CN' })
        expect(note.status).toBe(200)
        return 'rejected'
      },
    })
    await configOf(h.routes)
    send(h.agent)
    await waitForIdle(h.ctx, h.agent)

    expect(h.adapter.annotationCalls).toBe(1)
    const forwarded = feedbackTexts(h.agent).find(text => text.includes('Review annotations (structured JSON):'))
    expect(forwarded).toBeDefined()
    const json = forwarded!.split('Review annotations (structured JSON):\n')[1]!
    expect(JSON.parse(json)).toEqual({
      version: 1,
      annotations: [{
        start: 0,
        end: 13,
        quote: 'rm -rf build/',
        title: '删除目录',
        note: '这会删除已有的构建目录，需要有明确授权。',
      }],
    })
    expect(feedbackTexts(h.agent)[0]).toContain('Reviewer reason (verbatim):\nirreversible delete of build/')
  })

  it('observes the approval ahead of an answerer registered before the plugin (real waterfall order)', async () => {
    const h = await harness({
      config: { forwardMode: 'always', translate: false },
      earlyAnswerer: true,
    })
    const service = h.ctx.get('autoReviewFeedback') as AutoReviewFeedbackService
    const events: ReviewServiceEvent[] = []
    const off = service.subscribe(event => events.push(event))
    try {
      send(h.agent)
      await waitForIdle(h.ctx, h.agent)
    } finally {
      off()
    }
    expect(events.some(event => event.type === 'updated'
      && event.snapshot.reason.reviewer === 'irreversible delete of build/')).toBe(true)
    expect(events.some(event => event.type === 'removed')).toBe(true)
    expect(feedbackTexts(h.agent)).toEqual(['Reviewer reason (verbatim):\nirreversible delete of build/'])
    expect(userTexts(h.agent)).toEqual(['go'])
    expect(h.runs()).toBe(0)
  })

  it('degrades cleanly when a later prepended listener consumes the waterfall first', async () => {
    const h = await harness({ config: { forwardMode: 'always', translate: false } })
    const service = h.ctx.get('autoReviewFeedback') as AutoReviewFeedbackService
    const events: ReviewServiceEvent[] = []
    const off = service.subscribe(event => events.push(event))
    let consumed = 0
    const dispose = h.ctx.on('approval/request', () => {
      consumed += 1
      return Promise.resolve('allowed-once')
    }, { prepend: true })
    try {
      send(h.agent)
      await waitForIdle(h.ctx, h.agent)
    } finally {
      dispose()
      off()
    }
    expect(consumed).toBe(1)
    expect(events).toEqual([])
    expect(feedbackTexts(h.agent)).toEqual([])
    expect(userTexts(h.agent)).toEqual(['go'])
    expect(h.runs()).toBe(1)
  })

  it('leaves ordinary approvals on the official path without a snapshot or note', async () => {
    let answerCalls = 0
    const h = await harness({
      askReason: 'ordinary approval: please confirm',
      onApproval: async () => {
        answerCalls += 1
        return 'allowed-once'
      },
    })
    const service = h.ctx.get('autoReviewFeedback') as AutoReviewFeedbackService
    const events: ReviewServiceEvent[] = []
    const off = service.subscribe(event => events.push(event))
    try {
      send(h.agent)
      await waitForIdle(h.ctx, h.agent)
    } finally {
      off()
    }
    expect(answerCalls).toBe(1)
    expect(events).toEqual([])
    expect(feedbackTexts(h.agent)).toEqual([])
    expect(userTexts(h.agent)).toEqual(['go'])
    expect(h.runs()).toBe(1)
  })

  it('drops the pending snapshot without forwarding when a pending approval is aborted', async () => {
    const ctx = new Context()
    await ctx.plugin(MemorySessionDataService)
    await ctx.plugin(SessionProjectionRegistry)
    await ctx.plugin(ApprovalService, { policy: 'ask' })
    await ctx.plugin(AutoReviewFeedback, { forwardMode: 'always', translate: false })
    contexts.push(ctx)
    const session = await createUnpublishedSession(ctx, {
      id: SessionId('approval-abort'),
      meta: { cwd: '/workspace' },
    })
    session.append('turn/start', { turn: 1 })
    const agent = { id: session.id, session, options: { provider: 'review', model: 'same-model' } } as unknown as Agent
    const service = ctx.get('autoReviewFeedback') as AutoReviewFeedbackService
    ctx.on('approval/request', request => new Promise<ApprovalOutcome>((resolve) => {
      request.signal?.addEventListener('abort', () => { resolve('cancelled') }, { once: true })
    }))
    const controller = new AbortController()
    const pending = ctx.approval.request({
      agent,
      toolName: 'probe',
      callId: ToolCallId('call-abort'),
      reason: 'Auto review denied tool "probe": irreversible delete of build/',
      signal: controller.signal,
    })
    await until(() => service.describe('approval-abort', 'call-abort') !== undefined)
    expect(service.describe('approval-abort', 'call-abort')).toMatchObject({
      protocol: 1,
      kind: 'review',
      sessionId: 'approval-abort',
      callId: 'call-abort',
      reason: { reviewer: 'irreversible delete of build/' },
    })
    controller.abort(new Error('approval timed out'))
    expect(await pending).toBe('cancelled')
    await until(() => service.describe('approval-abort', 'call-abort') === undefined)
    expect(service.delivery('approval-abort', 'call-abort')).toBeUndefined()
  })

  it('uses the mounted translator service for display translation', async () => {
    const translatorCalls: Array<{ text: string; targetLanguage: string; sessionId?: string }> = []
    const h = await harness({
      config: { translationProvider: 'translator', forwardMode: 'never' },
      onApproval: async ({ sessionId, callId }) => {
        const translationRoute = h.routes.get('/api/auto-review-feedback/translation')
        expect(translationRoute).toBeDefined()
        const translation = await translationRoute!.fetch(new Request(
          `http://localhost/api/auto-review-feedback/translation?sessionId=${encodeURIComponent(sessionId)}&callId=${encodeURIComponent(callId)}&locale=zh-CN`,
        ))
        expect(translation.status).toBe(200)
        expect(await translation.json()).toMatchObject({
          status: 'ok',
          text: '译:irreversible delete of build/',
          targetLanguage: 'zh-CN',
        })
        const service = h.ctx.get('autoReviewFeedback') as AutoReviewFeedbackService
        expect(await service.translation(sessionId, callId, 'zh-CN')).toMatchObject({
          status: 'ok',
          text: '译:irreversible delete of build/',
          targetLanguage: 'zh-CN',
        })
        return 'rejected'
      },
    })
    h.ctx.provide('translator', {
      maxTextChars: 4000,
      resolve(request: { text: string; targetLanguage: string; sessionId?: string }) {
        translatorCalls.push(request)
        return request
      },
      async translate(spec: { text: string }) {
        return `译:${spec.text}`
      },
    })
    await configOf(h.routes)
    send(h.agent)
    await waitForIdle(h.ctx, h.agent)
    expect(h.adapter.translationCalls).toBe(0)
    expect(translatorCalls[0]).toEqual({
      text: 'irreversible delete of build/',
      targetLanguage: 'zh-CN',
      sessionId: 'integration',
    })
  })

  it('falls back to LLM translation when translator is requested but unavailable', async () => {
    const h = await harness({
      config: { translationProvider: 'translator', forwardMode: 'never' },
      onApproval: async ({ sessionId, callId }) => {
        const translationRoute = h.routes.get('/api/auto-review-feedback/translation')
        expect(translationRoute).toBeDefined()
        const translation = await translationRoute!.fetch(new Request(
          `http://localhost/api/auto-review-feedback/translation?sessionId=${encodeURIComponent(sessionId)}&callId=${encodeURIComponent(callId)}&locale=zh-CN`,
        ))
        expect(translation.status).toBe(200)
        expect(await translation.json()).toMatchObject({
          status: 'ok',
          text: '删除构建目录',
          targetLanguage: 'zh-CN',
        })
        return 'rejected'
      },
    })
    await configOf(h.routes)
    send(h.agent)
    await waitForIdle(h.ctx, h.agent)
    expect(h.adapter.translationCalls).toBe(1)
  })

  it('keeps rejecting and forwarding when command annotation fails', async () => {
    const h = await harness({
      command: 'rm -rf build/',
      annotation: 'fail',
      config: { translate: false, forwardMode: 'always' },
      onApproval: async ({ sessionId, callId }) => {
        const response = await annotationsOf(h.routes, sessionId, callId)
        expect(response.status).toBe(200)
        expect(await response.json()).toMatchObject({ status: 'failed', targetLanguage: 'zh-CN' })
        const note = await postNote(h.routes, { sessionId, callId, note: '', forward: true })
        expect(note.status).toBe(200)
        return 'rejected'
      },
    })
    send(h.agent)
    await waitForIdle(h.ctx, h.agent)
    expect(h.adapter.annotationCalls).toBe(1)
    expect(feedbackTexts(h.agent)).toEqual(['Reviewer reason (verbatim):\nirreversible delete of build/'])
    expect(feedbackTexts(h.agent)[0]).not.toContain('Review annotations')
  })

  it('keeps the legacy synthetic user message behind delivery: followup', async () => {
    const h = await harness({ config: { delivery: 'followup', forwardMode: 'always', translate: false } })
    send(h.agent)
    await until(() => userTexts(h.agent).some(text => text.includes('Reviewer reason (verbatim):')))
    expect(feedbackTexts(h.agent)).toEqual([])
    expect(userTexts(h.agent)).toContain(
      'User rejected tool "probe".\n\nReviewer reason (verbatim):\nirreversible delete of build/',
    )
  })

  it('publishes loading -> failed translation snapshots so notify can fall back to the verbatim reason', async () => {
    let sawLoading = false
    let sawFailure = false
    const h = await harness({
      translation: 'fail',
      config: { forwardMode: 'never' },
      onApproval: async ({ sessionId, callId }) => {
        const service = h.ctx.get('autoReviewFeedback') as AutoReviewFeedbackService
        const events: ReviewServiceEvent[] = []
        const off = service.subscribe(event => {
          events.push(event)
          if (event.type === 'updated' && event.snapshot.translation.status === 'loading') sawLoading = true
          if (event.type === 'updated' && event.snapshot.translation.status === 'failed') sawFailure = true
        })
        const initial = service.describe(sessionId, callId)
        expect(['loading', 'failed']).toContain(initial?.translation.status)
        if (initial?.translation.status === 'loading') sawLoading = true
        const result = await service.translation(sessionId, callId, 'zh-CN')
        expect(result).toMatchObject({ status: 'failed', targetLanguage: 'zh-CN' })
        expect(service.describe(sessionId, callId)?.reason.reviewer).toBe('irreversible delete of build/')
        expect(events.some(event => event.type === 'updated'
          && event.snapshot.translation.status === 'failed')).toBe(true)
        off()
        return 'rejected'
      },
    })
    await configOf(h.routes)
    send(h.agent)
    await waitForIdle(h.ctx, h.agent)
    expect(sawLoading).toBe(true)
    expect(sawFailure).toBe(true)
  })

  it('exposes ordinary approval snapshots for relay when non-review notes are enabled', async () => {
    const h = await harness({
      askReason: 'ordinary approval: please confirm',
      config: { noteForNonReviewApprovals: true, forwardMode: 'never' },
      onApproval: async ({ sessionId, callId }) => {
        const service = h.ctx.get('autoReviewFeedback') as AutoReviewFeedbackService
        const snapshot = service.describe(sessionId, callId)
        expect(snapshot).toMatchObject({
          protocol: 1,
          kind: 'approval',
          sessionId,
          callId,
          toolName: 'probe',
          reason: { raw: 'ordinary approval: please confirm' },
          translation: { status: 'skipped' },
          annotations: { status: 'skipped' },
        })
        expect(snapshot?.reason.reviewer).toBeUndefined()
        expect(await service.annotations(sessionId, callId, 'zh-CN')).toMatchObject({ status: 'skipped' })
        expect(await service.translation(sessionId, callId, 'zh-CN')).toMatchObject({ status: 'skipped' })
        expect(await service.submit({ sessionId, callId, note: 'ordinary note', forward: false }))
          .toEqual({ ok: true })
        return 'rejected'
      },
    })
    send(h.agent)
    await waitForIdle(h.ctx, h.agent)
    expect(feedbackTexts(h.agent)).toEqual(['User note:\nordinary note'])
  })
})
