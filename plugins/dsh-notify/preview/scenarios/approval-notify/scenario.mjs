/**
 * Preview-only notification scenario for dsh-notify.
 *
 * The preview channel is a local in-memory sink: no Bark request, no browser
 * notification and no DSH session are created. The approval and error events
 * still travel through the real dsh-notify hub and populate its recent trace.
 */

const wait = ms => new Promise(resolve => setTimeout(resolve, ms))

export default async function apply(preview) {
  const notify = await preview.waitFor('notify', 20_000)
  const dispose = notify.registerChannel({
    id: 'preview',
    label: 'Preview',
    deliver: async (notification) => ({
      ok: true,
      rendered: {
        title: typeof notification.title === 'string' ? notification.title : '',
        body: typeof notification.body === 'string' ? notification.body : '',
      },
    }),
  })
  preview.cleanup(dispose)

  const agent = {
    id: 'preview-agent',
    status: 'running',
    session: {
      id: 'preview-session',
      header: {
        cwd: '/preview/workspace',
        origin: 'root',
        delegationDepth: 0,
      },
    },
  }

  await preview.waterfall('approval/request', {
    agent,
    toolName: 'bash',
    callId: 'preview-approval-1',
    reason: '预览审批：需要确认是否删除旧的构建目录',
    displayReason: {
      en: 'Preview approval: confirm removing the old build directory',
      zh: '预览审批：确认是否删除旧的构建目录',
    },
  }, async () => 'allowed-once')

  preview.emit('agent/error', {
    agent,
    turn: 3,
    step: 2,
    error: new Error('预览错误：模型请求在重试后仍然失败'),
  })

  // The hub dispatches notifications without returning their promises. Give
  // the in-memory Preview channel time to receive both traces before the
  // control page reports this scenario as ready.
  await wait(400)
}
