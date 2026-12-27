/**
 * Test-only Host plugin mounted through a `--patch` overlay of a real DSH
 * profile. It never calls a model; it observes the loaded plugin's tool, the
 * real LLM registry, and real Agent create/resume lifecycles, then exits.
 */
import fs from 'node:fs'
import path from 'node:path'

export const name = 'model-shift-integration-probe'
export const inject = ['agents', 'agentLoop', 'llm', 'tools']

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

function summarizeError(error) {
  return {
    message: error && typeof error.message === 'string' ? error.message : String(error),
    ...(error && typeof error.code === 'string' ? { code: error.code } : {}),
  }
}

async function waitFor(check, timeoutMs, label) {
  const deadline = Date.now() + timeoutMs
  let lastError
  while (Date.now() < deadline) {
    try {
      const value = await check()
      if (value !== undefined && value !== false) return value
    } catch (error) {
      lastError = error
    }
    await sleep(50)
  }
  throw new Error(`timed out waiting for ${label}${lastError ? `: ${summarizeError(lastError).message}` : ''}`)
}

function selectionEvents(agent) {
  return agent.session.snapshotEvents()
    .filter(event => event.type === 'model/selection')
    .map(event => event.data)
}

export function apply(ctx) {
  const file = process.env.DSH_MODEL_SHIFT_PROBE_FILE
  const phase = process.env.DSH_MODEL_SHIFT_PROBE_PHASE || 'verify'
  if (!file) throw new Error('DSH_MODEL_SHIFT_PROBE_FILE is required')
  const result = {
    ok: false,
    phase,
    startedAt: new Date().toISOString(),
    versions: {
      cli: process.env.DSH_MODEL_SHIFT_CLI_VERSION || null,
      node: process.version,
    },
  }
  const createdSources = []
  ctx.effect(() => ctx.on('agent/created', ({ agent, source }) => {
    createdSources.push({ id: String(agent.id), source })
  }))

  const finish = ok => {
    result.ok = ok
    result.finishedAt = new Date().toISOString()
    try {
      const temporary = `${file}.tmp`
      fs.writeFileSync(temporary, `${JSON.stringify(result, null, 2)}\n`, 'utf8')
      fs.renameSync(temporary, file)
    } catch {
      /* the parent reports a missing result with the captured output */
    }
    setTimeout(() => process.exit(ok ? 0 : 1), 25)
  }

  void (async () => {
    if (phase === 'seed-resume') {
      const handle = await ctx.agents.create({
        sessionId: 'model-shift-integration-resume',
        agentOptions: { provider: 'deepseek-official', model: 'deepseek-flash' },
      })
      const initial = handle.agent.model.current()
      handle.agent.model.select({ provider: 'deepseek-official', model: 'deepseek-flash' })
      result.seed = {
        initial,
        recorded: handle.agent.model.current(),
        selections: selectionEvents(handle.agent),
      }
      await handle.dispose()
      result.agentCreatedSources = createdSources
      finish(true)
      return
    }

    const statusTool = await waitFor(
      () => ctx.tools.get('model_shift_status'),
      20_000,
      'the model_shift_status tool registration',
    )
    const applyTool = ctx.tools.get('model_shift_apply')
    result.tools = {
      status: Boolean(statusTool),
      apply: Boolean(applyTool),
    }

    const providers = ctx.llm.listProviders().map(provider => provider.id)
    const listModels = {}
    for (const provider of ['deepseek-account', 'deepseek-official', 'volcengine']) {
      try {
        listModels[provider] = {
          ok: true,
          models: (await ctx.llm.listModels(provider)).map(model => model.id),
        }
      } catch (error) {
        listModels[provider] = { ok: false, ...summarizeError(error) }
      }
    }
    const resolve = {}
    for (const [provider, model] of [
      ['deepseek-official', 'deepseek-flash'],
      ['deepseek-account', 'deepseek-flash'],
      ['volcengine', 'deepseek-v4.1-flash'],
    ]) {
      try {
        const info = await ctx.llm.resolveModelInfo(provider, model)
        resolve[`${provider}/${model}`] = {
          ok: true,
          name: info.name,
          contextWindow: info.context?.contextWindow,
        }
      } catch (error) {
        resolve[`${provider}/${model}`] = { ok: false, ...summarizeError(error) }
      }
    }
    result.llm = { providers, listModels, resolve }
    result.resolvedAtStartup = await waitFor(async () => {
      const info = resolve['volcengine/deepseek-v4.1-flash']
      return info?.ok === true ? info : undefined
    }, 10_000, 'volcengine/deepseek-v4.1-flash to resolve')

    const callStatus = async () => {
      const batch = await ctx.tools.execute({
        calls: [{ type: 'tool-call', id: 'model-shift-status-probe', name: 'model_shift_status', arguments: '{}' }],
        signal: new AbortController().signal,
      })
      const outcome = batch.results[0]
      if (!outcome) throw new Error('model_shift_status returned no tool result')
      return {
        isError: outcome.result.isError,
        ...(outcome.result.isError
          ? { error: summarizeError(outcome.result.error), content: outcome.result.content }
          : { value: outcome.result.value, content: outcome.result.content }),
      }
    }
    const initialStatus = await waitFor(async () => {
      const status = await callStatus()
      if (status.isError) throw new Error(`model_shift_status failed: ${summarizeError(status.error).message}`)
      return status.value?.applied?.key === 'volcengine/deepseek-v4.1-flash' ? status : undefined
    }, 20_000, 'the startup schedule apply to complete')
    result.statusTool = initialStatus

    const resumeHandle = await ctx.agents.resume({
      resumeSessionId: 'model-shift-integration-resume',
      agentOptions: { provider: 'deepseek-official', model: 'deepseek-flash' },
    })
    result.resume = {
      current: resumeHandle.agent.model.current(),
      selections: selectionEvents(resumeHandle.agent),
    }
    await resumeHandle.dispose()

    const createHandle = await ctx.agents.create({
      sessionId: 'model-shift-integration-fresh',
      agentOptions: { provider: 'deepseek-official', model: 'deepseek-flash' },
    })
    result.create = {
      current: createHandle.agent.model.current(),
      selections: selectionEvents(createHandle.agent),
    }
    await createHandle.dispose()
    result.agentCreatedSources = createdSources

    const after = await callStatus()
    result.statusAfterAgents = after.isError
      ? after
      : {
          isError: false,
          value: {
            ok: after.value.ok,
            applied: after.value.applied,
            lastApply: after.value.lastApply,
            health: after.value.health,
          },
        }
    finish(true)
  })().catch((error) => {
    result.error = summarizeError(error)
    result.stack = typeof error?.stack === 'string' ? error.stack.split('\n').slice(0, 12).join('\n') : undefined
    result.agentCreatedSources = createdSources
    finish(false)
  })
}
