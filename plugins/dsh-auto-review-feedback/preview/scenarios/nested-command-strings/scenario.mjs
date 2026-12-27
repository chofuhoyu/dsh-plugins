/**
 * Preview-only Auto review pending approval.
 *
 * The Web UI creates and selects its own blank Session in the runner's
 * disposable workspace. Once that Session's Agent is live, this scenario
 * preloads the tool-call events a real Auto review ask would leave behind and
 * opens the ask on that selected Session so the first visit lands on the
 * pending approval card. Only model requests and tool execution are absent.
 */

import { watchBlankSessionApprovals } from '../../approval-watcher.mjs'

const COMMAND = `ssh -o ConnectTimeout=10 tencent 'echo "== docker"; command -v docker >/dev/null && docker ps --format "{{.Names}}\\t{{.Status}}" 2>&1 | head || echo no-docker; echo "== k3s"; systemctl is-active k3s; echo "== flux"; kubectl -n flux-system get kustomization server 2>&1 | head -3; echo "== apps"; kubectl -n apps get deploy --no-headers 2>&1 | head'`
const REASON = '该命令会 SSH 到生产主机 tencent 做只读检查；用户未明确授权远程执行，需要逐项确认命令范围。'
const CALL_ID = 'preview-review-nested-command'
const PREVIEW_ANNOTATIONS = [
  {
    quote: 'ssh -o ConnectTimeout=10 tencent',
    title: '登录生产主机',
    note: '这是到生产主机 tencent 的 SSH 登录，属于对生产环境的访问。',
  },
  {
    quote: 'systemctl is-active k3s',
    title: '查询 k3s 服务状态',
    note: '该片段在已授权的 SSH 会话中查询主机服务状态。',
  },
  {
    quote: 'kubectl -n flux-system get kustomization server 2>&1 | head -3',
    title: '查询 Flux 调和状态',
    note: '该片段读取 Flux 的 kustomization 状态，并只保留前三行输出。',
  },
]

export default async function apply(preview) {
  const llm = await preview.waitFor('llm', 20_000)
  const defaultModel = await preview.waitFor('agentDefaultModel', 20_000)
  const previewAdapter = {
    providerInfo: provider => ({ id: provider, name: 'Preview' }),
    providerRetryPolicy: () => undefined,
    imageRequestPricing: () => undefined,
    imageRequestTarget: (_provider, _model, image) => ({
      width: image.width,
      height: image.height,
      maxImageBytes: image.bytes,
      imageTargetBytes: image.bytes,
    }),
    listModels: async provider => [{
      provider,
      id: 'preview-model',
      name: 'Preview model',
      description: 'Local preview only; no model request is made.',
    }],
    resolveModel: async (provider, model) => ({ provider, id: model, name: 'Preview model' }),
    prepareCall: async (provider, model) => ({
      model: await previewAdapter.resolveModel(provider, model),
      stream: options => previewAdapter.stream(options),
    }),
    async *stream() {
      const output = JSON.stringify({ annotations: PREVIEW_ANNOTATIONS })
      yield { type: 'block-start', index: 0, blockType: 'text' }
      yield { type: 'text-delta', index: 0, text: output }
      yield { type: 'block-end', index: 0, block: { type: 'text', text: output } }
      yield { type: 'finish', reason: { kind: 'stop' } }
    },
  }
  preview.cleanup(llm.registerAdapter(['preview'], previewAdapter))
  await defaultModel.saveSelection({ provider: 'preview', model: 'preview-model' })

  const agents = await preview.waitFor('agents', 20_000)
  const approval = await preview.waitFor('approval', 20_000)
  const gateway = await preview.waitFor('typertGateway', 20_000)

  // The runner waits for this apply step before it prints the DSH URL, so the
  // browser cannot be open yet. Finish the scenario, then attach the ask to
  // the blank Session the Web UI selects on its first visit.
  void watchBlankSessionApprovals(preview, {
    approval,
    gateway,
    agents,
    command: COMMAND,
    reason: REASON,
    callId: CALL_ID,
  }).catch(error => {
    preview.log(`approval preview failed: ${error instanceof Error ? error.message : String(error)}`)
  })
  preview.log('scenario ready; approvals attach to the blank Sessions the Web UI selects')
}
