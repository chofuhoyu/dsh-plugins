/** A populated workspace/session directory for the simplified home layout. */

export default async function setup({ fakeDsh, preview }) {
  const now = Date.now()
  const sessions = [
    { sessionId: 'session-home-layout', title: '整理 Relay 导航与会话布局', updatedAt: now - 2 * 60_000, running: true, blank: false, agentAvailable: true },
    { sessionId: 'session-permission', title: '修复远程会话审查模式切换', updatedAt: now - 18 * 60_000, running: false, blank: false, agentAvailable: true },
    { sessionId: 'session-cache', title: '检查实例离线后的缓存回退', updatedAt: now - 3 * 60 * 60_000, running: false, blank: false, agentAvailable: true },
    { sessionId: 'session-key-expiry', title: '补充连接密钥过期提示', updatedAt: now - 26 * 60 * 60_000, running: false, blank: false, agentAvailable: false },
  ]
  const otherSessions = [
    { sessionId: 'session-loose-1', title: '未归入工作区的排查记录', updatedAt: now - 5 * 60 * 60_000, running: false, blank: false, agentAvailable: true },
    { sessionId: 'session-loose-2', title: '临时试验会话', updatedAt: now - 2 * 24 * 60 * 60_000, running: false, blank: true, agentAvailable: true },
  ]

  fakeDsh.setCatalog({
    ...fakeDsh.catalog,
    workspaces: [
      {
        id: 'workspace-relay',
        title: 'relay-server',
        path: '/work/relay-server',
        sessions,
      },
      {
        id: 'workspace-compare',
        title: 'compare-ds-others',
        path: '/work/compare-ds-others',
        sessions: [
          { sessionId: 'session-compare-1', title: '对比其他会话工具的审批体验', updatedAt: now - 4 * 60 * 60_000, running: false, blank: false, agentAvailable: true },
          { sessionId: 'session-compare-2', title: '整理远程目录交互差异', updatedAt: now - 22 * 60 * 60_000, running: false, blank: false, agentAvailable: true },
        ],
      },
      {
        id: 'workspace-site',
        title: 'site.webly.warmly',
        path: '/work/site.webly.warmly',
        sessions: [
          { sessionId: 'session-site-1', title: '修正首页导航间距', updatedAt: now - 9 * 60 * 60_000, running: false, blank: false, agentAvailable: true },
        ],
      },
    ],
    otherSessions,
  })

  fakeDsh.setView({
    sessionId: sessions[0].sessionId,
    title: sessions[0].title,
    revision: 1,
    running: false,
    streamingText: '',
    streamingReasoningText: '',
    messages: [
      { id: 'home-user-1', seq: 1, time: now - 3 * 60_000, role: 'user', blocks: [{ type: 'text', text: '把首页里重复的标题和省掉，先让我看到会话列表。' }] },
      { id: 'home-assistant-1', seq: 2, time: now - 2 * 60_000, role: 'assistant', blocks: [{ type: 'text', text: '好的，我会把页面标题收敛到顶栏，并把实例切换压缩成一条状态条。' }] },
    ],
    queue: [],
    todos: [],
    stats: {},
    pending: [],
    hasMore: false,
    oldestSeq: 1,
  })

  preview.log('open /')
  return {
    targets: [{ label: '打开会话首页', path: '/' }],
  }
}
