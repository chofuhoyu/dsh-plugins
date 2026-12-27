/**
 * Preview-only Auto review pending approval.
 *
 * A fresh DSH home opens a draft until a Session exists. This scenario creates
 * one blank Session in the runner's disposable workspace, attaches it, and
 * preloads the tool-call events a real Auto review ask would leave behind. The
 * Web UI reuses that blank Session when it connects. Once the owner event
 * stream is live, the real ApprovalService opens the ask so the real plugin
 * renders its pending card. Only model requests and tool execution are absent.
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

  // Keep the preview Session's files inside the disposable workspace passed in
  // by the shared runner instead of DSH's real Documents default workspace.
  const workspaceRegistry = await preview.waitFor('workspaceRegistry', 20_000)
  const workingDirectory = await preview.waitFor('workingDirectory', 20_000)
  const directoryOf = item => workspaceRegistry.environments.mainDirectory(item.defaultEnvironmentId)
  const workspace = workspaceRegistry.list().find(item => {
    try {
      return directoryOf(item) === workingDirectory.defaultDirectory
    } catch {
      return false
    }
  })
    ?? await workspaceRegistry.create(workingDirectory.defaultDirectory, 'Preview workspace')
  const agents = await preview.waitFor('agents', 20_000)
  const selection = defaultModel.currentSelection()
  const handle = await agents.create({
    sessionId: 'session-preview-review-nested-command',
    meta: { cwd: workingDirectory.defaultDirectory },
    agentOptions: selection,
  })
  preview.cleanup(() => handle.dispose())
  const agent = handle.agent
  await workspace.attachSession(agent.id)
  preview.log(`scenario Session created: ${String(agent.id)}`)
  // Give the workspace/session snapshots a beat to publish the blank member
  // before the runner exposes the URL for the Web UI to reuse it.
  await sleep(500)

  const approval = await preview.waitFor('approval', 20_000)
  const gateway = await preview.waitFor('typertGateway', 20_000)

  // The runner waits for this apply step before it prints the DSH URL, so the
  // browser cannot be open yet. Finish the scenario, then open the ask as soon
  // as the Web UI's owner event stream connects and activates the Session.
  void openApproval(preview, agent, approval, gateway).catch(error => {
    preview.log(`approval preview failed: ${error instanceof Error ? error.message : String(error)}`)
  })
  preview.log('scenario Session ready; the approval opens once the Web UI connects')
}

async function openApproval(preview, agent, approval, gateway) {
  await waitFor(() => gateway.hasLiveClient() ? true : undefined,
    'the Web UI owner event stream', 300_000)
  preview.log('Web UI connected; activating the pending approval')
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
