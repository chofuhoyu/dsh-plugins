/**
 * A looping reply stream with an intermediate reply and a tool call between
 * two replies. The real relay server and session page do the grouping; only
 * the DSH side is faked.
 */

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

export default async function setup({ fakeDsh, preview, app }) {
  const sessionId = 'session-compact-intermediate-preview'
  const title = '中间回复与过程卡片预览'
  let revision = 0
  let seq = 0
  let cycle = 0
  let history = []

  const message = (role, blocks, extra = {}) => ({
    id: `preview-${role}-${++seq}`,
    seq,
    time: Date.now(),
    role,
    blocks,
    ...extra,
  })

  const promptMessage = (text) => message('user', [{ type: 'text', text }])
  const makeView = (messages, running) => ({
    sessionId,
    title,
    revision: ++revision,
    running,
    streamingText: '',
    streamingReasoningText: '',
    messages,
    queue: [],
    todos: [],
    stats: {},
    pending: [],
    hasMore: false,
    oldestSeq: 1,
  })

  const sendStreaming = (attemptId, text) => {
    if (fakeDsh.view) {
      fakeDsh.view.streamingText = text
      fakeDsh.view.streamingReasoningText = ''
    }
    fakeDsh.notify('session.streaming', {
      sessionId,
      streaming: text ? { attemptId, text, reasoning: '' } : null,
    })
  }

  const waitForPage = async () => {
    while (app.server.listening) {
      if ((app.hub.rooms.get(link.token)?.size ?? 0) > 0) return true
      await sleep(250)
    }
    return false
  }

  let prompt = promptMessage('演示一下：中间回复出现后继续调用工具，最后再给出最终回复。')
  fakeDsh.setView(makeView([prompt], true))
  const link = await fakeDsh.ensureLink(sessionId, title)
  preview.log(`open /s/${link.token}`)

  // The cycle starts only after the page attaches, so the first view already
  // shows the live turn instead of replaying history.
  void (async () => {
    while (await waitForPage()) {
      cycle += 1
      await sleep(1200)
      sendStreaming(`preview-${cycle}-stream-1`, '我先读一下相关代码，再把结论写出来。')
      await sleep(1700)

      const intermediate = message('assistant', [
        { type: 'reasoning', text: '先确认中间回复和后续工具调用各自应该出现在哪里。' },
        { type: 'text', text: '中间回复：我先核对相关文件，再执行一次检查。' },
      ])
      const tool = message('tool', [], {
        name: 'bash',
        callId: `preview-call-${cycle}`,
        arguments: '{"command":"node --check session.js"}',
        result: null,
        pending: true,
      })
      fakeDsh.setView(makeView([...history, prompt, intermediate, tool], true))
      fakeDsh.pushView()
      sendStreaming(null, '')
      await sleep(1600)

      const finishedTool = { ...tool, result: 'ok', pending: false }
      fakeDsh.setView(makeView([...history, prompt, intermediate, finishedTool], true))
      fakeDsh.pushView()
      await sleep(300)
      sendStreaming(`preview-${cycle}-stream-2`, '最终回复：中间回复始终保留在外面，工具调用收在两张回复之间的卡片里。')
      await sleep(1700)

      const finalReply = message('assistant', [
        { type: 'text', text: '最终回复：中间回复始终保留在外面，工具调用收在两张回复之间的卡片里。' },
      ])
      fakeDsh.setView(makeView([...history, prompt, intermediate, finishedTool, finalReply], false))
      fakeDsh.pushView()
      sendStreaming(null, '')
      await sleep(2600)

      history = [...history, prompt, intermediate, finishedTool, finalReply].slice(-12)
      prompt = promptMessage(`继续第 ${cycle + 1} 轮：再演示一次中间回复和工具卡片。`)
      fakeDsh.setView(makeView([...history, prompt], true))
      fakeDsh.pushView()
    }
  })()

  return {
    targets: [{ label: '打开中间回复会话', path: `/s/${link.token}` }],
  }
}
