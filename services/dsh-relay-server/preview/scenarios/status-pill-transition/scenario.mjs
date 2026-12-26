/**
 * The fake DSH drops and reconnects on a short cycle so the real session page
 * exercises the live, offline, and resync status pill transitions.
 */

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

export default async function setup({ fakeDsh, preview, app }) {
  const view = {
    sessionId: 'session-status-pill-preview',
    title: '实时状态切换预览',
    revision: 1,
    running: false,
    streamingText: '',
    streamingReasoningText: '',
    messages: [
      { id: 'preview-user-1', seq: 1, time: Date.now() - 90_000, role: 'user', blocks: [{ type: 'text', text: '帮我确认一下顶部状态胶囊的动画。' }] },
      { id: 'preview-assistant-1', seq: 2, time: Date.now() - 60_000, role: 'assistant', blocks: [{ type: 'text', text: '可以，我会让圆环保持在胶囊内，并在状态切换时做平滑过渡。' }] },
    ],
    queue: [],
    todos: [],
    stats: {},
    pending: [],
    hasMore: false,
    oldestSeq: 1,
  }
  fakeDsh.setView(view)
  const link = await fakeDsh.ensureLink(view.sessionId, view.title)
  preview.log(`open /s/${link.token}`)

  const waitForPage = async () => {
    while (app.server.listening) {
      if ((app.hub.rooms.get(link.token)?.size ?? 0) > 0) return true
      await sleep(250)
    }
    return false
  }

  // The cycle starts only after the page attaches, so opening the link always
  // shows the live state first. It ends when the preview closes this scenario.
  void (async () => {
    while (await waitForPage()) {
      await sleep(3200)
      if (!app.server.listening) return
      await fakeDsh.close()
      await sleep(2000)
      if (!app.server.listening) return
      try { await fakeDsh.connect() } catch { return }
    }
  })()

  return {
    targets: [{ label: '打开会话观察状态切换', path: `/s/${link.token}` }],
  }
}
