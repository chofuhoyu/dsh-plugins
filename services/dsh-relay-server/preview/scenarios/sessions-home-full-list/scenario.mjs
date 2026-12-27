/** A long multi-workspace directory for the full-page session list layout. */

export default async function setup({ fakeDsh }) {
  const now = Date.now()
  const entries = Array.from({ length: 28 }, (_, index) => ({
    sessionId: `preview-full-${String(index + 1).padStart(2, '0')}`,
    title: `列表中的第 ${index + 1} 条会话`,
    updatedAt: now - (index + 1) * 5 * 60_000,
    running: index === 0,
    blank: index === 1,
    agentAvailable: true,
  }))
  const workspaces = Array.from({ length: 4 }, (_, workspaceIndex) => ({
    id: `preview-full-workspace-${workspaceIndex + 1}`,
    title: `完整列表工作区 ${workspaceIndex + 1}`,
    path: `/work/full-list-${workspaceIndex + 1}`,
    sessions: entries.filter((_, index) => index < 24 && index % 4 === workspaceIndex),
  }))

  fakeDsh.setCatalog({
    ...fakeDsh.catalog,
    workspaces,
    otherSessions: entries.slice(24),
  })

  const titles = new Map(entries.map((entry) => [entry.sessionId, entry.title]))
  const baseView = {
    sessionId: entries[0].sessionId,
    title: entries[0].title,
    revision: 1,
    running: false,
    streamingText: '',
    streamingReasoningText: '',
    messages: [
      { id: 'full-list-user', seq: 1, time: now - 6 * 60_000, role: 'user', blocks: [{ type: 'text', text: '把首页的全部会话直接展开在页面里，不要只显示卡片里的几行。' }] },
      { id: 'full-list-assistant', seq: 2, time: now - 5 * 60_000, role: 'assistant', blocks: [{ type: 'text', text: '已经改为整页滚动，所有会话都会随页面内容依次列出。' }] },
    ],
    queue: [],
    todos: [],
    stats: {},
    pending: [],
    hasMore: false,
    oldestSeq: 1,
  }
  fakeDsh.setView(baseView)
  fakeDsh.on('session.attach', async (params) => {
    const sessionId = String(params.sessionId || baseView.sessionId)
    return {
      view: {
        ...baseView,
        sessionId,
        title: titles.get(sessionId) || '预览会话',
      },
    }
  })

  return {
    targets: [{ label: '打开会话首页', path: '/' }],
  }
}
