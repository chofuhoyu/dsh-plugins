import { describe, expect, it } from 'vitest'
import type { GenerateOptions, StreamChunk } from '@deepseek-ai/dsh-llm'
import { resolveConfig } from '../../src/host/config.js'
import {
  AnnotationService,
  parseAnnotationOutput,
  type AnnotationRuntime,
} from '../../src/host/annotate.js'

function textChunks(text: string): StreamChunk[] {
  return [
    { type: 'block-start', index: 0, blockType: 'text' },
    { type: 'text-delta', index: 0, text },
    { type: 'block-end', index: 0, block: { type: 'text', text } },
    { type: 'finish', reason: { kind: 'stop' } },
  ]
}

function runtime(
  stream: (options: GenerateOptions) => AsyncIterable<StreamChunk>,
): AnnotationRuntime & { calls: number; warnings: string[] } {
  const state = {
    calls: 0,
    warnings: [] as string[],
    llm: {
      stream: (options: GenerateOptions) => {
        state.calls += 1
        return stream(options)
      },
    },
    logger: { warn: (message: string) => { state.warnings.push(message) } },
  }
  return state
}

const command = 'git rm -rf build/ && echo -n keep'
const route = { provider: 'mock', model: 'mock' }

describe('annotation output validation', () => {
  it('anchors unique quotes by source offset and orders them by position', () => {
    const annotations = parseAnnotationOutput(JSON.stringify({
      annotations: [
        { quote: 'echo -n keep', title: '后续命令', note: '这条命令也会继续运行。' },
        { quote: 'build/', title: '删除目录', note: '会删除已有的构建目录。' },
      ],
    }), command, 8)
    expect(annotations).toEqual([
      { start: 11, end: 17, quote: 'build/', title: '删除目录', note: '会删除已有的构建目录。' },
      { start: 21, end: 33, quote: 'echo -n keep', title: '后续命令', note: '这条命令也会继续运行。' },
    ])
  })

  it('drops missing, ambiguous, overlapping, and malformed anchors', () => {
    const repeated = 'echo x && echo x'
    const annotations = parseAnnotationOutput(JSON.stringify({
      annotations: [
        { quote: 'echo x', title: '重复片段', note: '出现两次，不能唯一锚定。' },
        { quote: 'missing', title: '不存在', note: '不是命令的一部分。' },
        { quote: '&&', title: '第一处', note: '会继续执行。' },
        { quote: '&& echo x', title: '重叠', note: '与上一条重叠。' },
        { quote: '&&', title: '   ', note: '' },
        null,
      ],
    }), repeated, 8)
    expect(annotations).toEqual([
      { start: 7, end: 9, quote: '&&', title: '第一处', note: '会继续执行。' },
    ])
  })

  it('accepts a fenced JSON object but rejects a non-annotation shape', () => {
    const fenced = '```json\n{"annotations":[{"quote":"build/","title":"删除目录","note":"会删除构建目录。"}]}\n```'
    expect(parseAnnotationOutput(fenced, command, 8)).toHaveLength(1)
    expect(parseAnnotationOutput('{"annotations":"nope"}', command, 8)).toBeUndefined()
    expect(parseAnnotationOutput('not json', command, 8)).toBeUndefined()
  })
})

describe('annotation service', () => {
  it('returns validated annotations and gives the model the original command and reason', async () => {
    let seen: GenerateOptions | undefined
    const rt = runtime(async function* (options) {
      seen = options
      yield* textChunks(`{"annotations":[{"quote":"build/","title":"删除目录","note":"会删除已有的构建目录。"}]}`)
    })
    const service = new AnnotationService(rt, resolveConfig({ translate: false }))
    const result = await service.annotate({
      command,
      reason: 'deletes an existing build directory without authorization',
      targetLanguage: 'zh-CN',
      route,
      sessionId: 'session-1',
    })
    expect(result).toEqual({
      status: 'ok',
      annotations: [{ start: 11, end: 17, quote: 'build/', title: '删除目录', note: '会删除已有的构建目录。' }],
    })
    expect(seen?.provider).toBe('mock')
    expect(seen?.model).toBe('mock')
    expect(seen?.system).toContain('Return exactly one JSON object')
    expect(seen?.system).toContain('"annotations"')
    expect(JSON.stringify(seen?.messages)).toContain(command)
    expect(JSON.stringify(seen?.messages)).toContain('deletes an existing build directory without authorization')
    expect(seen?.temperature).toBe(0)
  })

  it('reports invalid output and provider failure without throwing', async () => {
    const invalid = new AnnotationService(runtime(async function* () {
      yield* textChunks('{"notAnnotations":true}')
    }), resolveConfig({ translate: false }))
    await expect(invalid.annotate({ command, reason: 'problem', targetLanguage: 'en', route, sessionId: undefined }))
      .resolves.toEqual({ status: 'failed', reason: 'invalid-output' })

    const rt = runtime(async function* () { throw new Error('provider down') })
    const failing = new AnnotationService(rt, resolveConfig({ translate: false }))
    const result = await failing.annotate({ command, reason: 'problem', targetLanguage: 'en', route, sessionId: undefined })
    expect(result).toEqual({ status: 'failed', reason: 'provider' })
    expect(rt.warnings.some(message => message.includes('annotation failed'))).toBe(true)
  })

  it('honours the disabled switch and a missing route', async () => {
    const disabled = new AnnotationService(runtime(async function* () {
      yield* textChunks('{"annotations":[]}')
    }), resolveConfig({ annotate: false }))
    await expect(disabled.annotate({ command, reason: 'problem', targetLanguage: 'en', route, sessionId: undefined }))
      .resolves.toEqual({ status: 'skipped', reason: 'disabled' })

    const rt = runtime(async function* () {})
    const service = new AnnotationService(rt, resolveConfig({ translate: false }))
    await expect(service.annotate({ command, reason: 'problem', targetLanguage: 'en', route: undefined, sessionId: undefined }))
      .resolves.toEqual({ status: 'failed', reason: 'no-route' })
    expect(rt.calls).toBe(0)
  })

  it('times out without blocking and aborts active requests on clear()', async () => {
    const hanging = runtime(async function* (options) {
      await new Promise<void>((_resolve, reject) => {
        options.signal?.addEventListener('abort', () => { reject(new Error('aborted')) }, { once: true })
      })
    })
    const timed = new AnnotationService(hanging, resolveConfig({ translate: false, annotationTimeoutMs: 100 }))
    await expect(timed.annotate({ command, reason: 'problem', targetLanguage: 'en', route, sessionId: 'session-1' }))
      .resolves.toEqual({ status: 'failed', reason: 'timeout' })

    const active = new AnnotationService(hanging, resolveConfig({ translate: false, annotationTimeoutMs: 5000 }))
    const pending = active.annotate({ command, reason: 'problem', targetLanguage: 'en', route, sessionId: 'session-1' })
    active.clear()
    await expect(pending).resolves.toEqual({ status: 'failed', reason: 'aborted' })
  })
})
