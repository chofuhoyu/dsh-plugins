/** Workspace registration order differs from each workspace's latest session activity. */

export default async function setup({ fakeDsh, preview }) {
  const now = Date.now()
  const sessions = (prefix, latestAgo, count = 1) => Array.from({ length: count }, (_, index) => ({
    sessionId: `${prefix}-${index + 1}`,
    title: `${prefix} 会话 ${index + 1}`,
    updatedAt: now - latestAgo - index * 60_000,
    running: index === 0 && prefix === 'dsh-plugins',
    blank: false,
    agentAvailable: true,
  }))

  fakeDsh.setCatalog({
    ...fakeDsh.catalog,
    homeDirectory: '/Users/preview',
    workspaces: [
      { id: 'workspace-compare', title: 'compare-ds-others', path: '/Users/preview/Code/compare-ds-others', sessions: sessions('compare', 2 * 24 * 60 * 60_000, 6) },
      { id: 'workspace-site', title: 'site.webly.warmly', path: '/Users/preview/Code/site.webly.warmly', sessions: sessions('site', 5 * 60 * 60_000) },
      { id: 'workspace-phi', title: 'phi', path: '/Users/preview/phi', sessions: sessions('phi', 3 * 24 * 60 * 60_000, 14) },
      { id: 'workspace-moonlight', title: 'moonlight-qt', path: '/Users/preview/Code/moonlight-qt', sessions: sessions('moonlight', 8 * 60 * 60_000) },
      { id: 'workspace-dsh-plugins', title: 'dsh-plugins', path: '/Users/preview/Code/dsh-plugins', sessions: sessions('dsh-plugins', 2 * 60_000, 3) },
      { id: 'workspace-empty', title: '空工作区', path: '/Users/preview/Code/empty', sessions: [] },
    ],
    otherSessions: [],
  })

  const path = `/new?instance=${encodeURIComponent(fakeDsh.instanceId)}`
  preview.log(`open ${path}`)
  return {
    targets: [{ label: '打开远程新建会话', path }],
  }
}
