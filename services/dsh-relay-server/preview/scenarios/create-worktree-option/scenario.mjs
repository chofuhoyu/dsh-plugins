/**
 * The creation page when the host DSH instance offers worktrees. The fake DSH
 * advertises the same `createOptions.worktree` shape as the relay plugin, so
 * the page shows the option and forwards it only when checked.
 */

export default async function setup({ fakeDsh, preview }) {
  const base = fakeDsh.catalog
  fakeDsh.setCatalog({
    ...base,
    workspaces: [{
      id: 'preview-workspace',
      title: '预览工作区',
      path: '/preview/workspace',
      sessions: [],
    }],
    createOptions: {
      ...base.createOptions,
      worktree: { available: true },
    },
  })
  fakeDsh.setView({
    sessionId: 'session-preview-created',
    title: '新建预览会话',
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
    permission: {
      current: 'workspace-write',
      defaultPreset: 'workspace-write',
      options: fakeDsh.catalog.createOptions.permission.options,
    },
  })

  const path = `/new?instance=${encodeURIComponent(fakeDsh.instanceId)}&workspace=preview-workspace`
  preview.log(`open ${path}`)
  return {
    targets: [{ label: '打开远程新建会话', path }],
  }
}
