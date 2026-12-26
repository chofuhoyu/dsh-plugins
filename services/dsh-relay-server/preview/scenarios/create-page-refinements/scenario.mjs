/**
 * The creation page with several workspaces and model descriptions. The fake
 * DSH advertises the catalog shape used by the real plugin so the page can
 * show the full-width bottom bar, equal-height columns, and hover-only model
 * descriptions.
 */

export default async function setup({ fakeDsh, preview }) {
  const base = fakeDsh.catalog
  const sessions = (count, prefix) => Array.from({ length: count }, (_, index) => ({
    sessionId: `${prefix}-${index + 1}`,
    title: `${prefix} 会话 ${index + 1}`,
    updatedAt: Date.now() - index * 60_000,
    running: false,
    blank: false,
    agentAvailable: true,
  }))
  fakeDsh.setCatalog({
    ...base,
    workspaces: [
      { id: 'preview-dsh-plugins', title: 'dsh-plugins', path: 'D:\\code\\dsh-plugins', sessions: sessions(37, 'dsh-plugins') },
      { id: 'preview-server', title: 'server', path: 'D:\\code\\server', sessions: sessions(6, 'server') },
      { id: 'preview-dsh-wsl', title: 'dsh-wsl', path: 'D:\\code\\dsh-wsl', sessions: sessions(12, 'dsh-wsl') },
      { id: 'preview-sai2', title: 'SAI2', path: 'D:\\code\\SAI2', sessions: sessions(1, 'sai2') },
    ],
    createOptions: {
      ...base.createOptions,
      permission: {
        options: [
          { value: 'read-only', name: '仅只读', description: '只能读取文件与分析内容，不能修改工作区，也不能执行写入操作。' },
          { value: 'workspace-write', name: '工作区可写', description: '可以在当前工作区内修改文件；越界操作和更高权限申请仍需要审批。' },
          { value: 'danger-full-access', name: '完全访问', description: '拥有完整的文件与命令权限，不再逐次询问。请仅在信任任务时选择。' },
          { value: 'auto', name: '自动审查', description: '每次工具调用前由模型逐项审查；仍可能误放行、误拒绝，并会额外消耗 Token。' },
        ],
        defaultPreset: 'workspace-write',
      },
      models: {
        default: {
          provider: 'deepseek-account',
          model: 'deepseek-v4.1-flash',
          reasoningEffort: 'high',
        },
        groups: [
          {
            id: 'deepseek-account',
            name: 'DeepSeek Account',
            models: [
              {
                id: 'deepseek-v4.1-flash',
                name: 'DeepSeek-V4.1-Flash',
                badge: { text: '1214', tone: 'info' },
                reasoning: {
                  efforts: [{ id: 'low', name: 'Low' }, { id: 'high', name: 'High' }],
                  defaultEffort: 'high',
                },
              },
              {
                id: 'deepseek-v4-pro',
                name: 'DeepSeek-V4-Pro',
                description: '更强的代理编码、知识与困难推理能力，适合复杂或对质量敏感的任务，成本更高。',
                reasoning: {
                  efforts: [{ id: 'low', name: 'Low' }, { id: 'high', name: 'High' }],
                  defaultEffort: 'high',
                },
              },
            ],
          },
          {
            id: 'volcengine',
            name: '火山方舟',
            models: [
              {
                id: 'deepseek-v4.1-flash',
                name: 'deepseek-v4.1-flash',
                description: '火山方舟提供的 DeepSeek V4.1 Flash，适合日常编码与快速迭代。',
                reasoning: {
                  efforts: [{ id: 'low', name: 'Low' }, { id: 'high', name: 'High' }],
                  defaultEffort: 'high',
                },
              },
            ],
          },
        ],
        failures: [],
      },
    },
  })

  const path = `/new?instance=${encodeURIComponent(fakeDsh.instanceId)}&workspace=preview-dsh-plugins`
  preview.log(`open ${path}`)
  return {
    targets: [{ label: '打开远程新建会话', path }],
  }
}
