/**
 * Preview-only Auto review pending approval.
 *
 * The Web UI creates and selects its own blank Session in the runner's
 * disposable workspace. Once that Session's Agent is live, this scenario
 * preloads the tool-call events a real Auto review ask would leave behind and
 * opens the ask on that selected Session so the first visit lands on the
 * pending approval card. Only model requests and tool execution are absent.
 */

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

const sleep = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds))

async function waitFor(read, label, timeoutMs = 20_000) {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    const value = read()
    if (value !== undefined) return value
    if (Date.now() >= deadline) throw new Error(`timed out waiting for ${label}`)
    await sleep(100)
  }
}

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
  void openApproval(preview, approval, gateway, agents).catch(error => {
    preview.log(`approval preview failed: ${error instanceof Error ? error.message : String(error)}`)
  })
  preview.log('scenario ready; the approval opens once the Web UI selects its Session')
}

async function openApproval(preview, approval, gateway, agents) {
  await waitFor(() => gateway.hasLiveClient() ? true : undefined,
    'the Web UI owner event stream', 300_000)
  preview.log('Web UI connected; activating the pending approval')
  const agent = await waitFor(() => {
    const live = agents.list()
    return live.length > 0 ? live[live.length - 1] : undefined
  }, 'the Web UI session agent', 60_000)
  preview.log(`Web UI session selected: ${String(agent.id)}`)
  // Let the client apply session/follow and mount the Session's composer before
  // the scoped approval waterfall asks it to publish the pending interaction.
  await sleep(1000)

  const callId = CALL_ID
  const args = JSON.stringify({ command: COMMAND })
  const message = {
    id: `preview-message-${callId}`,
    role: 'assistant',
    content: [{ type: 'tool-call', id: callId, name: 'bash', arguments: args }],
    source: { kind: 'model', provider: 'preview', model: 'preview' },
  }
  agent.session.append('turn/start', { turn: 1 })
  agent.session.append('step/start', { turn: 1, step: 1 })
  agent.session.append('assistant/message', { turn: 1, step: 1, stream: [], message }, { surfaceOp: 'append' })
  agent.session.append('tool/call', { turn: 1, step: 1, callId, name: 'bash', arguments: args })
  await sleep(500)

  let settle
  const settled = new Promise(resolve => { settle = resolve })
  const controller = new AbortController()
  preview.cleanup(() => { controller.abort() })
  void approval.request({
    agent,
    toolName: 'bash',
    callId,
    reason: `Auto review denied tool "bash": ${REASON}`,
    displayReason: { en: REASON, zh: REASON },
    signal: controller.signal,
  }).then(
    outcome => { preview.log(`pending approval settled as ${outcome}`); settle(outcome) },
    error => { preview.log(`pending approval failed: ${error instanceof Error ? error.message : String(error)}`); settle('failed') },
  )

  const pending = await waitFor(() => {
    const listed = gateway.getPendingRemoteEvents().some(event =>
      event.event === 'approval/request' && String(event.agentId) === String(agent.id))
    return listed ? 'pending' : undefined
  }, 'the approval waterfall to reach the Web UI', 5_000).catch(() => undefined)
  if (pending === undefined) {
    const outcome = await Promise.race([settled, sleep(200).then(() => 'unresolved')])
    throw new Error(`approval request did not stay pending for the Web UI (${outcome})`)
  }
  preview.log('approval card is pending in the browser')
}
