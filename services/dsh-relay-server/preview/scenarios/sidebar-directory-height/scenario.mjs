/**
 * The side directory card keeps one fixed size. The primary instance answers
 * immediately; a second online instance delays its catalog so the loading
 * state between instance switches stays observable.
 */

import { FakeDsh } from '../../fake-dsh.js'

export default async function setup({ fakeDsh, store, preview }) {
  const now = Date.now()
  fakeDsh.setCatalog({
    ...fakeDsh.catalog,
    workspaces: [
      {
        id: 'preview-primary',
        title: '主工作区',
        path: '/preview/primary',
        sessions: [
          { sessionId: 'preview-primary-new', title: '主工作区的最近会话', updatedAt: now - 2 * 60 * 1000, running: true, blank: false, agentAvailable: true },
          { sessionId: 'preview-primary-old', title: '主工作区的较早会话', updatedAt: now - 40 * 60 * 1000, running: false, blank: false, agentAvailable: true },
        ],
      },
    ],
  })

  const slowEnrollment = store.createEnrollmentKey({ label: '第二台实例', ttlMs: 60 * 60 * 1000 })
  const slow = new FakeDsh({
    origin: preview.upstreamOrigin,
    enrollmentCode: slowEnrollment.secret,
    label: '第二台实例',
    pluginVersion: '0.8.0',
    dshVersion: 'preview-sidebar-directory-height',
  })
  slow.setCatalog({
    ...slow.catalog,
    workspaces: [
      {
        id: 'preview-secondary',
        title: '第二工作区',
        path: '/preview/secondary',
        sessions: [
          { sessionId: 'preview-secondary-new', title: '迟到的第二台会话', updatedAt: now - 5 * 60 * 1000, running: false, blank: false, agentAvailable: true },
        ],
      },
    ],
  })
  slow.on('catalog.list', async () => {
    await new Promise((resolveDelay) => setTimeout(resolveDelay, 1600))
    return slow.catalog
  })
  await slow.enroll()
  await slow.connect()

  return {
    targets: [{ label: '打开会话首页', path: `/?instance=${encodeURIComponent(fakeDsh.instanceId)}` }],
  }
}
