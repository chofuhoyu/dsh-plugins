/** A short session list leaves blank room in the sidebar card. */

export default async function setup({ fakeDsh }) {
  const now = Date.now()
  const titles = new Map([
    ['sidebar-links-alpha', '标题行入口返回会话首页'],
    ['sidebar-links-beta', '全部会话入口返回会话首页'],
  ])
  const sessions = [
    { sessionId: 'sidebar-links-alpha', title: titles.get('sidebar-links-alpha'), updatedAt: now - 3 * 60_000, running: true, blank: false, agentAvailable: true },
    { sessionId: 'sidebar-links-beta', title: titles.get('sidebar-links-beta'), updatedAt: now - 30 * 60_000, running: false, blank: false, agentAvailable: true },
  ]
  fakeDsh.setCatalog({
    ...fakeDsh.catalog,
    workspaces: [
      {
        id: 'sidebar-links-workspace',
        title: 'sidebar-links',
        path: '/work/sidebar-links',
        sessions,
      },
    ],
    otherSessions: [],
  })
  const view = {
    sessionId: 'sidebar-links-alpha',
    title: titles.get('sidebar-links-alpha'),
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
    const sessionId = String(params.sessionId || 'sidebar-links-alpha')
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
