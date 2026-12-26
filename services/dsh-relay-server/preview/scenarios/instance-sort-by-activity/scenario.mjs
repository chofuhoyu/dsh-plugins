/** Two online instances whose latest-session recency differs from enrollment order. */

import { FakeDsh } from '../../fake-dsh.js'

export default async function setup({ fakeDsh, store, preview }) {
  const now = Date.now()

  // The first instance to enroll owns the newest session.
  store.renameInstance(fakeDsh.instanceId, 'MacBook Air M4')
  fakeDsh.setCatalog({
    ...fakeDsh.catalog,
    workspaces: [
      {
        id: 'workspace-air',
        title: 'relay-server',
        path: '/work/relay-server',
        sessions: [
          { sessionId: 'air-latest', title: '按最新会话排序实例选择器', updatedAt: now - 30_000, running: true, blank: false, agentAvailable: true },
          { sessionId: 'air-older', title: '整理实例选择器布局', updatedAt: now - 3 * 60 * 60_000, running: false, blank: false, agentAvailable: true },
        ],
      },
    ],
    otherSessions: [],
  })

  // The second instance enrolls later but its newest session is older.
  const enrollment = store.createEnrollmentKey({ label: 'Lab Windows 11', ttlMs: 60 * 60 * 1000 })
  const second = new FakeDsh({
    origin: preview.upstreamOrigin,
    enrollmentCode: enrollment.secret,
    label: 'Lab Windows 11',
    pluginVersion: '0.8.0',
    dshVersion: 'preview',
  })
  await second.enroll()
  await second.connect()
  second.setCatalog({
    ...second.catalog,
    workspaces: [
      {
        id: 'workspace-lab',
        title: 'compare-ds-others',
        path: '/work/compare-ds-others',
        sessions: [
          { sessionId: 'lab-latest', title: '检查 Windows 实例状态', updatedAt: now - 2 * 60 * 60_000, running: false, blank: false, agentAvailable: true },
        ],
      },
    ],
    otherSessions: [],
  })

  preview.log('open /')
  return {
    targets: [{ label: '打开会话首页', path: '/' }],
  }
}
