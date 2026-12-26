/** A short session list leaves blank room in the sidebar card. */

export default async function setup({ fakeDsh }) {
  const now = Date.now()
  const titles = new Map([
    ['sidebar-card-alpha', '卡片空白区域返回会话首页'],
    ['sidebar-card-beta', '侧栏会话行直接进入会话'],
  ])
  const sessions = [
    { sessionId: 'sidebar-card-alpha', title: titles.get('sidebar-card-alpha'), updatedAt: now - 3 * 60_000, running: true, blank: false, agentAvailable: true },
    { sessionId: 'sidebar-card-beta', title: titles.get('sidebar-card-beta'), updatedAt: now - 30 * 60_000, running: false, blank: false, agentAvailable: true },
  ]
  fakeDsh.setCatalog({
    ...fakeDsh.catalog,
    workspaces: [
      {
        id: 'sidebar-card-workspace',
        title: 'sidebar-card',
        path: '/work/sidebar-card',
        sessions,
      },
    ],
    otherSessions: [],
  })
  const view = {
    sessionId: 'sidebar-card-alpha',
    title: titles.get('sidebar-card-alpha'),
    revision: 1,
    running: false,
    streamingText: '',
    streamingReasoningText: '',
    messages: [],
    queue: [],
    todos: [],
    stats: {},
    pending: [],
    hasMore: false,
    oldestSeq: null,
  }
  fakeDsh.setView(view)
  fakeDsh.on('session.attach', async (params) => {
    const sessionId = String(params.sessionId || 'sidebar-card-alpha')
    return {
      view: {
        ...view,
        sessionId,
        title: titles.get(sessionId) || '预览会话',
      },
    }
  })
  return {
    targets: [{ label: '打开会话首页', path: '/' }],
  }
}
