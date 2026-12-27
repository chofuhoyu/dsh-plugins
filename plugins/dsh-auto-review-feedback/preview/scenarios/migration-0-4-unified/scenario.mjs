/**
 * Preview-only unified DSH 0.4 migration acceptance.
 *
 * A fresh DSH home opens a draft until a Session exists. This scenario creates
 * one blank Session in the runner's disposable workspace, attaches it, and
 * preloads the tool-call events a real Auto review ask would leave behind. The
 * Web UI reuses that blank Session when it connects. Once the owner event
 * stream is live, the real ApprovalService opens the ask so the real plugin
 * renders its pending card. Only model requests and tool execution are absent.
 */

const COMMAND = "$d = '.preview/outside-documents'; if (Test-Path $d) { Get-ChildItem $d -Recurse | Select-Object -First 8 }"
const REASON = '该命令会读取项目外的真实用户文档目录，且未获得明确授权。'
const CALL_ID = 'preview-migration-0-4'
const PREVIEW_ANNOTATIONS = [
  {
    quote: '.preview/outside-documents',
    title: '固定指向预览目录',
    note: '该路径来自 $d；如果它被指向用户文档目录，后续读取就会落在项目之外。',
  },
  {
    quote: 'Get-ChildItem $d -Recurse',
    title: '递归枚举整个目录',
    note: '-Recurse 会遍历 $d 下的全部子目录和文件，可能读取到项目外的真实用户文档。',
  },
  {
    quote: 'Select-Object -First 8',
    title: '只限制返回条数',
    note: '这里只截取前 8 条输出，并不会缩小上面的递归读取范围。',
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
  await preview.waitFor('notify', 20_000)
  await preview.waitFor('autoReviewFeedback', 20_000)
  await preview.waitFor('permissionPresets', 20_000)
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
    sessionId: 'session-preview-migration-0-4',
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
