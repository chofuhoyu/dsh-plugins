/** A long session title on mobile must not squeeze the circular top-left buttons. */

export default async function setup({ fakeDsh }) {
  const title = '移动端超长会话标题用于确认菜单与关闭按钮始终保持正圆'
  const view = {
    sessionId: 'session-preview-mobile-topbar',
    title,
    revision: 1,
    running: false,
    streamingText: '',
    streamingReasoningText: '',
    messages: [
      {
        id: 'preview-message-1',
        seq: 1,
        role: 'user',
        blocks: [{ type: 'text', text: '请检查手机上的顶部按钮。' }],
      },
      {
        id: 'preview-message-2',
        seq: 2,
        role: 'assistant',
        blocks: [{ type: 'text', text: '会话标题很长时，左上角按钮也不应被挤压变形。' }],
      },
    ],
    queue: [],
    todos: [],
    stats: {},
    pending: [],
    hasMore: false,
    oldestSeq: 1,
  }
  fakeDsh.setView(view)
  fakeDsh.setCatalog({
    ...fakeDsh.catalog,
    workspaces: [{
      id: 'preview-workspace',
      title: '预览工作区',
      path: '/preview/workspace',
      sessions: [{
        sessionId: view.sessionId,
        title,
        updatedAt: Date.now(),
        running: false,
        blank: false,
        agentAvailable: true,
      }],
    }],
  })
  const link = await fakeDsh.ensureLink(view.sessionId, title)
  return {
    targets: [{ label: '打开超长标题会话', path: `/s/${link.token}` }],
  }
}
