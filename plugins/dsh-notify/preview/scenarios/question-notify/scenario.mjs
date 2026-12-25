/**
 * Preview-only structured question for dsh-notify. The real hub classifies the
 * event and delivers it to a local in-memory Preview channel.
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

  await preview.waterfall('user-questions/request', {
    agent,
    questions: [
      {
        id: 'preview-question-1',
        question: '预览问题：这次要先验证哪条通知？',
        options: [
          { label: '审批通知' },
          { label: '运行错误通知' },
        ],
      },
    ],
    wait: { callId: 'preview-question-1' },
  }, async () => ({ answers: { 'preview-question-1': '审批通知' } }))

  await wait(400)
}
