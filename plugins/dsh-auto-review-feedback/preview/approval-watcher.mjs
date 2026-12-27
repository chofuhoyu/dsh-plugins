/**
 * Preview-only Auto review approval watcher.
 *
 * Multiple browser profiles or tabs can connect to the same preview DSH and
 * each one opens its own blank Session. Watch for those blank Sessions, then
 * append the tool-call events and open the Auto review ask on each Session so
 * every first visit lands on the pending card instead of another new Session.
 */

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

function isBlank(agents, session) {
  if (typeof agents.turnBoundaryOf !== 'function') return true
  try {
    const boundary = agents.turnBoundaryOf(session)
    return boundary.openTurnStartSeq === null && boundary.lastTurn === 0
  } catch {
    return false
  }
}

async function openApproval(preview, agent, approval, gateway, options, controller) {
  // Let the Web UI finish selecting and mounting the blank Session before it
  // stops looking blank; otherwise the client may create another draft.
  await sleep(1200)
  if (controller.signal.aborted) return
  const callId = `${options.callId}-${String(agent.id)}`
  const args = JSON.stringify({ command: options.command })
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
  await sleep(400)
  if (controller.signal.aborted) return

  let settle
  const settled = new Promise(resolve => { settle = resolve })
  void approval.request({
    agent,
    toolName: 'bash',
    callId,
    reason: `Auto review denied tool "bash": ${options.reason}`,
    displayReason: { en: options.reason, zh: options.reason },
    signal: controller.signal,
  }).then(
    outcome => {
      preview.log(`pending approval settled as ${outcome} for ${String(agent.id)}`)
      settle(outcome)
    },
    error => {
      preview.log(`pending approval failed for ${String(agent.id)}: ${error instanceof Error ? error.message : String(error)}`)
      settle('failed')
    },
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
}

/**
 * Wait for the Web UI to create and select blank Sessions, then attach one
 * Auto review ask to each. Earlier clients may already have an ask pending, so
 * every new blank Session is watched as clients come and go.
 * @param {object} preview - Preview kit API.
 * @param {{ approval: object, gateway: object, agents: object, command: string, reason: string, callId: string }} options - Scenario fixtures and DSH services.
 * @returns {Promise<never>} Runs until the preview process stops.
 */
export async function watchBlankSessionApprovals(preview, options) {
  await waitFor(() => options.gateway.hasLiveClient() ? true : undefined,
    'the Web UI owner event stream', 300_000)
  preview.log('Web UI connected; watching for blank Sessions')
  const opened = new Set()
  const controllers = new Set()
  preview.cleanup(() => {
    for (const controller of controllers) controller.abort()
  })
  for (;;) {
    for (const agent of options.agents.list()) {
      const id = String(agent.id)
      if (opened.has(id)) continue
      if (!isBlank(options.agents, agent.session)) continue
      opened.add(id)
      const controller = new AbortController()
      controllers.add(controller)
      void openApproval(preview, agent, options.approval, options.gateway, options, controller)
        .catch(error => {
          preview.log(`approval preview failed for ${id}: ${error instanceof Error ? error.message : String(error)}`)
        })
    }
    await sleep(200)
  }
}
