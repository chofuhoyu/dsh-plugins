/** The real session-link registry with links that exercise the row layout. */

export default async function setup({ fakeDsh, store }) {
  const entries = [
    {
      sessionId: 'session-f557c2a1-8b4e-4c79-9d2e-3b5f6a7c8d9e',
      title: '修复布局错位与发送测试闪烁',
      rotations: 2,
    },
    {
      sessionId: 'session-2da9e4b6-7f1c-4a8d-b3e5-9c6d8e0f1a2b',
      title: '通知设置选项卡重构与长路径问题',
      rotations: 0,
    },
    {
      sessionId: 'session-8aa8c0d2-3e4f-4b6c-9a7d-1e2f3a4b5c6d',
      title: '优化 preview 页面布局与场景库来源并检查更长的会话标题在窄列中如何显示',
      rotations: 1,
    },
    {
      sessionId: 'session-d121924a-a9e8-4f6c-9d2b-3e8a9f1b7c55',
      title: '优化新建会话页面布局与交互',
      rotations: 0,
    },
    {
      sessionId: 'session-0b1c2d3e-4f5a-4b6c-8d7e-9f0a1b2c3d4e',
      title: '已停用的旧会话',
      rotations: 0,
      disabled: true,
    },
  ]

  for (const entry of entries) {
    await fakeDsh.ensureLink(entry.sessionId, entry.title)
    for (let index = 0; index < entry.rotations; index += 1) {
      await fakeDsh.request('link.rotate', { sessionId: entry.sessionId, title: entry.title })
    }
    if (entry.disabled) store.disableLinkByPair(fakeDsh.instanceId, entry.sessionId, 'admin')
  }

  return {
    targets: [{ label: '打开会话链接管理页', path: '/links' }],
  }
}
