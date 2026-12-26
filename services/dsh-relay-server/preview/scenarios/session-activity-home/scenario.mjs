/**
 * The fake DSH publishes sessions across two workspaces plus one unassigned
 * session with distinct activity times. The real home page must flatten and
 * sort them newest first, and open a session directly from the list.
 */

export default async function setup({ fakeDsh }) {
  const now = Date.now()
  const titles = new Map([
    ['preview-alpha-new', '最近活跃的会话'],
    ['preview-beta', '第二工作区的会话'],
    ['preview-loose', '未归入工作区的会话'],
    ['preview-alpha-old', '较早的工作区会话'],
  ])
  const view = {
    sessionId: 'preview-alpha-new',
    title: titles.get('preview-alpha-new'),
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
    const sessionId = String(params.sessionId || 'preview-alpha-new')
    return {
      view: {
        ...view,
        sessionId,
        title: titles.get(sessionId) || '预览会话',
      },
    }
  })
  fakeDsh.setCatalog({
    ...fakeDsh.catalog,
    workspaces: [
      {
        id: 'preview-alpha',
        title: '预览工作区',
        path: '/preview/workspace',
        sessions: [
          { sessionId: 'preview-alpha-old', title: '较早的工作区会话', updatedAt: now - 4 * 60 * 60 * 1000, running: false, blank: false, agentAvailable: true },
          { sessionId: 'preview-alpha-new', title: '最近活跃的会话', updatedAt: now - 5 * 60 * 1000, running: true, blank: false, agentAvailable: true },
        ],
      },
      {
        id: 'preview-beta',
        title: '第二个工作区',
        path: '/preview/second',
        sessions: [
          { sessionId: 'preview-beta', title: '第二工作区的会话', updatedAt: now - 25 * 60 * 1000, running: false, blank: true, agentAvailable: true },
        ],
      },
    ],
    otherSessions: [
      { sessionId: 'preview-loose', title: '未归入工作区的会话', updatedAt: now - 60 * 60 * 1000, running: false, blank: false, agentAvailable: true },
    ],
  })
  return {
    targets: [{ label: '打开会话首页', path: '/' }],
  }
}
