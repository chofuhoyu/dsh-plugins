import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Readable } from 'node:stream'

import { apply } from '../lib/index.js'
import { matchRuleAt, normalizeSchedule } from '../lib/engine.js'

function makeAgent(id, selection, origin = 'main') {
  const selected = [selection]
  return {
    id,
    selected,
    session: { id, header: { origin } },
    model: {
      current: () => selected[selected.length - 1],
      select(next) { selected.push(next) },
    },
  }
}

function createHarness(options = {}) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-model-shift-host-'))
  const previousHome = process.env.DSH_HOME
  process.env.DSH_HOME = home
  if (options.storedDocument) {
    const directory = path.join(home, 'plugins', 'model-shift')
    fs.mkdirSync(directory, { recursive: true })
    fs.writeFileSync(path.join(directory, 'schedule.json'), `${JSON.stringify(options.storedDocument, null, 2)}\n`, 'utf8')
  }
  const cleanups = []
  const listeners = new Map()
  const routes = []
  const agents = options.agents || []
  const providers = options.providers || [
    { id: 'volcengine', name: 'Volcengine Ark' },
    { id: 'deepseek-official', name: 'DeepSeek' },
    { id: 'backup', name: 'Backup' },
  ]
  const modelCatalog = options.modelCatalog || {
    volcengine: [{ id: 'deepseek-v4.1-flash', name: 'DeepSeek V4.1 Flash' }],
    'deepseek-official': [{ id: 'deepseek-flash', name: 'DeepSeek Flash' }, { id: 'deepseek-pro', name: 'DeepSeek Pro' }],
    'deepseek-account': [{ id: 'deepseek-flash', name: 'DeepSeek Flash' }, { id: 'deepseek-pro', name: 'DeepSeek Pro' }],
    backup: [{ id: 'backup-flash', name: 'Backup Flash' }],
  }
  const calls = { listProviders: 0, listModels: [], resolveModelInfo: [] }
  const llm = {
    listProviders() { calls.listProviders += 1; return providers.slice() },
    async listModels(provider) {
      calls.listModels.push(provider)
      if (options.listModelsErrors?.has(provider)) throw new Error(`provider ${provider} is not configured`)
      return modelCatalog[provider] || []
    },
    async resolveModelInfo(provider, model) {
      calls.resolveModelInfo.push(`${provider}/${model}`)
      if (options.resolveModelInfo) return options.resolveModelInfo(provider, model)
      if (options.unavailable?.has(`${provider}/${model}`)) throw new Error('route unavailable')
      return { id: model, name: model, context: { contextWindow: 10000 } }
    },
  }
  const server = {
    register(route) {
      routes.push(route)
      return () => { routes.splice(routes.indexOf(route), 1) }
    },
  }
  const tokenMeter = options.tokenMeter
  const tools = []
  let toolsAvailable = Boolean(options.tools)
  const toolsService = options.tools || options.lateTools
    ? { register(tool) { tools.push(tool); return () => {} } }
    : undefined
  const pendingInjections = []
  const defaultModel = {
    selection: { ...(options.defaultSelection || { provider: 'deepseek-official', model: 'deepseek-flash' }) },
    saves: [],
    currentSelection() { return { ...this.selection } },
    async saveSelection(next) {
      this.saves.push({ ...next })
      this.selection = { ...next }
    },
  }
  const context = {
    llm,
    agents: {
      list: () => agents,
      get: (id) => agents.find((agent) => agent.id === id),
    },
    get(name) {
      if (name === 'tokenMeter') return tokenMeter
      if (name === 'costMeter') return options.costMeter
      if (name === 'webServer') return server
      if (name === 'tools') return toolsAvailable ? toolsService : undefined
      if (name === 'agentDefaultModel') return defaultModel
      return undefined
    },
    on(event, listener) {
      listeners.set(event, listener)
      return () => { if (listeners.get(event) === listener) listeners.delete(event) }
    },
    inject(names, callback) {
      if (!names.includes('webServer') && !names.includes('tools')) return
      const deliver = () => callback({
        get: (name) => name === 'webServer' ? server : context.get(name),
        webServer: server,
        ...(toolsService ? { tools: toolsService } : {}),
        effect(fn) { const cleanup = fn(); if (typeof cleanup === 'function') cleanups.push(cleanup); return cleanup },
      })
      if (names.includes('webServer')) deliver()
      else if (toolsAvailable && toolsService) deliver()
      else pendingInjections.push({ names, deliver })
    },
    effect(fn) { const cleanup = fn(); if (typeof cleanup === 'function') cleanups.push(cleanup); return cleanup },
  }

  apply(context)
  const route = routes[0]

  async function request(method, url, body) {
    const req = Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body))])
    req.method = method
    req.url = url
    req.socket = { remoteAddress: '127.0.0.1' }
    req.headers = { 'content-type': 'application/json' }
    const response = { status: 0, headers: {}, body: '', headersSent: false }
    const res = {
      writeHead(status, headers) { response.status = status; response.headers = headers; response.headersSent = true },
      end(chunk = '') { response.body += chunk ? chunk.toString() : '' },
      get headersSent() { return response.headersSent },
    }
    await route.handler(req, res)
    return { status: response.status, json: JSON.parse(response.body) }
  }

  return {
    home, context, agents, llm, route, listeners, tools, defaultModel, modelCatalog, calls, providers,
    provideTools() {
      toolsAvailable = true
      for (const pending of pendingInjections.splice(0)) {
        if (pending.names.includes('tools')) pending.deliver()
      }
    },
    status: async () => (await request('GET', '/plugins/dsh-model-shift/__ms/status')).json,
    configure: async (schedule) => (await request('POST', '/plugins/dsh-model-shift/__ms/config', { schedule })).json,
    pause: async (paused) => (await request('POST', '/plugins/dsh-model-shift/__ms/pause', { paused })).json,
    selectFromUI(agent, selection) {
      agent.selected.push({ ...selection })
      listeners.get('session/event')?.(agent.session, {
        type: 'model/selection', seq: agent.selected.length, time: Date.now(), data: { ...selection },
      })
      // DSH's session controller saves the native pick after appending it.
      return defaultModel.saveSelection({ ...selection })
    },
    request,
    async cleanup() {
      for (const cleanup of cleanups.reverse()) {
        try { cleanup() } catch { /* already disposed */ }
      }
      if (previousHome === undefined) delete process.env.DSH_HOME
      else process.env.DSH_HOME = previousHome
      fs.rmSync(home, { recursive: true, force: true })
    },
  }
}

function officialSchedule(overrides = {}) {
  return {
    enabled: true,
    paused: false,
    timeZone: 'UTC',
    tickSeconds: 3600,
    probeOnSwitch: true,
    guardContextWindow: true,
    chainWindows: true,
    rules: [
      {
        id: 'peak', label: 'Peak', enabled: true, timeMode: 'deepseek-peak',
        provider: 'volcengine', model: 'deepseek-v4.1-flash', fallbacks: [],
      },
      {
        id: 'offpeak', label: 'Off-peak', enabled: true, timeMode: 'deepseek-offpeak',
        provider: 'deepseek-official', model: 'deepseek-flash', fallbacks: [],
      },
    ],
    ...overrides,
  }
}

test('host loads with safe opt-in defaults and registers an authenticated route', async () => {
  const harness = createHarness()
  try {
    assert.equal(harness.route.kind, 'prefix')
    assert.equal(harness.route.path, '/plugins/dsh-model-shift/__ms')
    assert.equal(harness.route.auth, 'required')
    const status = await harness.status()
    assert.equal(status.ok, true)
    assert.equal(status.enabled, false)
    assert.equal(status.schedule.version, 2)
    assert.equal(status.schedule.rules[0].timeMode, 'deepseek-peak')
    assert.equal(status.schedule.rules[0].provider, 'volcengine')
    assert.equal(status.schedule.rules[0].model, 'deepseek-v4.1-flash')
    assert.equal(status.schedule.rules[1].timeMode, 'deepseek-offpeak')
    assert.equal(status.schedule.rules[1].provider, 'deepseek-official')
    assert.equal(status.schedule.rules[1].model, 'deepseek-flash')
    assert.equal(status.deepseek.timeZone, 'Asia/Shanghai')
    assert.deepEqual(status.catalog.map((entry) => entry.provider), ['volcengine', 'deepseek-official', 'backup'])
    assert.equal(status.catalog[0].models[0].id, 'deepseek-v4.1-flash')
  } finally {
    await harness.cleanup()
  }
})

test('catalog omits empty/unconfigured providers and models that fail the shared probe', async () => {
  const harness = createHarness({
    providers: [
      { id: 'volcengine', name: 'Volcengine Ark' },
      { id: 'volcengine-live', name: 'Volcengine Ark' },
      { id: 'deepseek-account', name: 'DeepSeek Account' },
      { id: 'deepseek-official', name: 'DeepSeek API' },
      { id: 'broken', name: 'Broken' },
      { id: 'backup', name: 'Backup' },
    ],
    modelCatalog: {
      volcengine: [
        { id: 'deepseek-v4.1-flash', name: 'DeepSeek V4.1 Flash' },
        { id: 'retired', name: 'Retired' },
      ],
      'volcengine-live': [],
      'deepseek-account': [{ id: 'deepseek-flash', name: 'DeepSeek Flash' }],
      'deepseek-official': [],
      broken: [{ id: 'broken-model', name: 'Broken Model' }],
      backup: [{ id: 'backup-flash', name: 'Backup Flash' }],
    },
    listModelsErrors: new Set(['broken']),
    unavailable: new Set(['volcengine/retired']),
  })
  try {
    const status = await harness.status()
    assert.deepEqual(status.catalog.map((entry) => entry.provider), ['volcengine', 'deepseek-account', 'backup'])
    assert.deepEqual(status.catalog[0].models.map((model) => model.id), ['deepseek-v4.1-flash'])
    assert.deepEqual(status.catalog[1].models.map((model) => model.id), ['deepseek-flash'])
    assert.deepEqual(status.catalog[2].models.map((model) => model.id), ['backup-flash'])
    assert.ok(harness.calls.resolveModelInfo.includes('volcengine/retired'), 'listed models must be probed')
    assert.ok(!harness.calls.resolveModelInfo.some((key) => key.startsWith('volcengine-live/')),
      'an empty legacy provider must not be probed or exposed')
    assert.equal(status.health.at, 0, 'catalog probing must not overwrite scheduler probe health')
  } finally {
    await harness.cleanup()
  }
})

test('an empty catalog stays cached and Reload requests a fresh probe', async () => {
  let available = false
  const harness = createHarness({
    providers: [{ id: 'volcengine', name: 'Volcengine Ark' }],
    modelCatalog: { volcengine: [{ id: 'deepseek-v4.1-flash', name: 'DeepSeek V4.1 Flash' }] },
    resolveModelInfo: async (provider, model) => {
      if (!available) throw new Error('temporary failure')
      return { provider, id: model, name: model, context: { contextWindow: 10000 } }
    },
  })
  try {
    let status = await harness.status()
    assert.deepEqual(status.catalog, [])
    assert.equal(harness.calls.listProviders, 2, 'one startup default lookup plus one catalog read')
    assert.equal(harness.calls.resolveModelInfo.length, 1)
    assert.equal(status.health.at, 0)

    status = await harness.status()
    assert.deepEqual(status.catalog, [])
    assert.equal(harness.calls.listProviders, 2, 'an empty result must still be cached')
    assert.equal(harness.calls.resolveModelInfo.length, 1, 'probe results stay cached within the TTL')

    available = true
    status = (await harness.request('GET', '/plugins/dsh-model-shift/__ms/status?refreshCatalog=1')).json
    assert.deepEqual(status.catalog.map((entry) => entry.provider), ['volcengine'])
    assert.equal(status.catalog[0].models[0].id, 'deepseek-v4.1-flash')
    assert.equal(harness.calls.listProviders, 3)
    assert.ok(harness.calls.resolveModelInfo.length > 1, 'manual reload must bypass a cached probe failure')
    assert.equal(status.health.at, 0)
  } finally {
    await harness.cleanup()
  }
})

test('quick-panel selection refuses a target that fails the availability probe', async () => {
  const agent = makeAgent('main', { provider: 'deepseek-official', model: 'deepseek-flash' })
  const harness = createHarness({ agents: [agent], unavailable: new Set(['backup/backup-flash']) })
  try {
    const denied = await harness.request('POST', '/plugins/dsh-model-shift/__ms/select', {
      sessionId: 'main', provider: 'backup', model: 'backup-flash',
    })
    assert.equal(denied.status, 409)
    assert.match(denied.json.error, /不可用/)
    assert.equal(agent.selected.length, 1, 'an unavailable target must not be written to the session')
    assert.equal(harness.defaultModel.saves.length, 0)
  } finally {
    await harness.cleanup()
  }
})

test('config applies the current DeepSeek period to open top-level sessions and new sessions', async () => {
  const first = makeAgent('main-1', { provider: 'deepseek-official', model: 'deepseek-flash' })
  const second = makeAgent('main-2', { provider: 'backup', model: 'backup-flash' })
  const child = makeAgent('child', { provider: 'backup', model: 'backup-flash' }, 'subagent')
  const harness = createHarness({ agents: [first, second, child] })
  try {
    const schedule = officialSchedule()
    const expected = matchRuleAt(normalizeSchedule(schedule).schedule.rules, Date.now(), 'UTC')
    const applied = await harness.configure(schedule)
    assert.equal(applied.ok, true)
    assert.equal(applied.applied.ruleId, expected.id)
    assert.equal(first.selected.at(-1).provider, expected.provider)
    assert.equal(second.selected.at(-1).model, expected.model)
    assert.equal(child.selected.length, 1, 'subagent must stay on its original route')
    assert.equal(applied.lastApply.sessions.filter((row) => row.ok).length, 2)

    const fresh = makeAgent('fresh', { provider: 'backup', model: 'backup-flash' })
    harness.agents.push(fresh)
    harness.listeners.get('agent/created')({ agent: fresh })
    assert.equal(fresh.selected.at(-1).provider, expected.provider)
    assert.equal(fresh.selected.at(-1).model, expected.model)

    const paused = await harness.pause(true)
    assert.equal(paused.paused, true)
    const freshWhilePaused = makeAgent('fresh-2', { provider: 'backup', model: 'backup-flash' })
    harness.listeners.get('agent/created')({ agent: freshWhilePaused })
    assert.equal(freshWhilePaused.selected.length, 1)
  } finally {
    await harness.cleanup()
  }
})

test('DeepSeek rules always follow Beijing time even when the custom-rule time zone is UTC', async () => {
  const agent = makeAgent('main', { provider: 'backup', model: 'backup-flash' })
  const harness = createHarness({ agents: [agent] })
  try {
    const schedule = officialSchedule()
    const now = Date.now()
    const enabled = normalizeSchedule(schedule).schedule.rules
    assert.equal(matchRuleAt(enabled, now, 'UTC').id, matchRuleAt(enabled, now, 'America/New_York').id)
    await harness.configure(schedule)
    const status = await harness.status()
    assert.equal(status.deepseek.timeZone, 'Asia/Shanghai')
    assert.equal(status.current.timeMode, status.deepseek.period === 'peak' ? 'deepseek-peak' : 'deepseek-offpeak')
  } finally {
    await harness.cleanup()
  }
})

test('probe fallback is used when the primary target is unavailable', async () => {
  const agent = makeAgent('main', { provider: 'backup', model: 'backup-flash' })
  const schedule = officialSchedule()
  schedule.rules[0].fallbacks = [{ provider: 'backup', model: 'backup-flash' }]
  const harness = createHarness({ agents: [agent], unavailable: new Set(['volcengine/deepseek-v4.1-flash']) })
  try {
    await harness.configure(schedule)
    const forced = await harness.request('POST', '/plugins/dsh-model-shift/__ms/apply', { ruleId: 'peak' })
    assert.equal(forced.status, 200)
    assert.equal(forced.json.applied.key, 'backup/backup-flash')
    assert.deepEqual(forced.json.lastApply.target, { provider: 'backup', model: 'backup-flash' })
    assert.equal(agent.selected.at(-1).provider, 'backup')
    assert.match(forced.json.lastError, /备用/)
  } finally {
    await harness.cleanup()
  }
})

test('context-window guard skips a session whose payload exceeds the target window', async () => {
  const agent = makeAgent('main', { provider: 'backup', model: 'backup-flash' })
  const harness = createHarness({
    agents: [agent],
    tokenMeter: { contextPressure: () => ({ pressureTokens: 9500, contextWindow: 100000 }) },
  })
  try {
    const schedule = officialSchedule()
    const result = await harness.configure(schedule)
    assert.equal(result.lastApply.sessions[0].ok, false)
    assert.match(result.lastApply.sessions[0].reason, /90%/)
    assert.equal(agent.selected.length, 1)
  } finally {
    await harness.cleanup()
  }
})

test('HTTP route rejects unknown paths; access control is delegated to host auth', async () => {
  const harness = createHarness()
  try {
    const unknown = await harness.request('GET', '/plugins/dsh-model-shift/__ms/nope')
    assert.equal(unknown.status, 404)
    assert.equal(harness.route.auth, 'required')
    const fromRemoteAddress = await harness.request('GET', '/plugins/dsh-model-shift/__ms/status')
    // webServer enforces auth:'required' before the handler is entered; the
    // handler intentionally has no extra loopback-only restriction.
    assert.equal(fromRemoteAddress.status, 200)
  } finally {
    await harness.cleanup()
  }
})

function alwaysSchedule(provider, model, fallbacks = []) {
  return {
    enabled: true,
    timeZone: 'Asia/Shanghai',
    tickSeconds: 3600,
    probeOnSwitch: true,
    guardContextWindow: true,
    rules: [{
      id: 'always', label: 'Always', enabled: true, timeMode: 'custom',
      days: [0, 1, 2, 3, 4, 5, 6], windows: [{ start: '00:00', end: '23:59' }],
      provider, model, fallbacks,
    }],
  }
}

function costMeterWithPlan(planId, plan = {}) {
  return {
    async getLocalState() {
      return {
        config: {
          planBilling: {
            modelPlans: { 'volcengine:deepseek-v4.1-flash': planId },
            providers: {},
          },
        },
        codingPlans: {
          [planId]: {
            enabled: true,
            status: 'off',
            fetchedAt: Date.now(),
            message: 'subscription unavailable',
            windows: {},
            ...plan,
          },
        },
      }
    },
  }
}

test('new sessions use official DeepSeek when cost-meter reports the plan account unavailable', async () => {
  const existing = makeAgent('existing', { provider: 'backup', model: 'backup-flash' })
  const harness = createHarness({
    agents: [existing],
    costMeter: costMeterWithPlan('volcengine-agent'),
  })
  try {
    const schedule = alwaysSchedule('volcengine', 'deepseek-v4.1-flash')
    schedule.officialFallback = true
    const selected = await harness.configure(schedule)
    assert.equal(existing.selected.at(-1).provider, 'volcengine', 'open sessions keep the scheduled target')
    assert.equal(selected.planFallback.available, true)
    assert.equal(selected.planFallback.enabled, true)
    assert.equal(selected.planFallback.unavailable, true)
    assert.equal(selected.planFallback.planId, 'volcengine-agent')
    assert.equal(selected.planFallback.active, true)
    assert.deepEqual(selected.planFallback.fallbackTarget, {
      provider: 'deepseek-official', model: 'deepseek-flash',
    })

    const fresh = makeAgent('fresh', { provider: 'backup', model: 'backup-flash' })
    harness.agents.push(fresh)
    await harness.listeners.get('agent/created')({ agent: fresh })
    assert.deepEqual(fresh.selected.at(-1), { provider: 'deepseek-official', model: 'deepseek-flash' })

    const existingStatus = (await harness.request(
      'GET', '/plugins/dsh-model-shift/__ms/status?sessionId=existing',
    )).json
    assert.equal(existingStatus.session.target.provider, 'deepseek-official')
    assert.equal(existingStatus.session.mode, null, 'staying on the plan target is not a manual override')
  } finally {
    await harness.cleanup()
  }
})

test('the plan fallback switch is opt-in and follows the official off-peak target', async () => {
  const existing = makeAgent('existing', { provider: 'backup', model: 'backup-flash' })
  const harness = createHarness({
    agents: [existing],
    providers: [
      { id: 'volcengine', name: 'Volcengine Ark' },
      { id: 'deepseek-account', name: 'DeepSeek Account' },
    ],
    costMeter: costMeterWithPlan('volcengine-agent'),
  })
  try {
    const schedule = alwaysSchedule('volcengine', 'deepseek-v4.1-flash')
    schedule.rules.push({
      id: 'offpeak', label: 'Off-peak', enabled: true, timeMode: 'deepseek-offpeak',
      provider: 'deepseek-official', model: 'deepseek-pro', fallbacks: [],
    })
    const off = await harness.configure(schedule)
    assert.equal(off.planFallback.enabled, false)
    const withoutSwitch = makeAgent('without-switch', { provider: 'backup', model: 'backup-flash' })
    harness.agents.push(withoutSwitch)
    await harness.listeners.get('agent/created')({ agent: withoutSwitch })
    assert.deepEqual(withoutSwitch.selected.at(-1), {
      provider: 'volcengine', model: 'deepseek-v4.1-flash',
    })

    const beforeToggle = existing.selected.length
    schedule.officialFallback = true
    const on = await harness.configure(schedule)
    assert.equal(existing.selected.length, beforeToggle, 'toggling the fallback must not reapply to open sessions')
    assert.deepEqual(on.planFallback.fallbackTarget, {
      provider: 'deepseek-account', model: 'deepseek-pro',
    })
    const withSwitch = makeAgent('with-switch', { provider: 'backup', model: 'backup-flash' })
    harness.agents.push(withSwitch)
    await harness.listeners.get('agent/created')({ agent: withSwitch })
    assert.deepEqual(withSwitch.selected.at(-1), {
      provider: 'deepseek-account', model: 'deepseek-pro',
    })
  } finally {
    await harness.cleanup()
  }
})

test('a healthy or still-loading plan state never triggers the official fallback', async () => {
  const healthyHarness = createHarness({
    costMeter: costMeterWithPlan('volcengine-agent', {
      status: 'ok', message: '', windows: { fiveHour: { percent: 10 } },
    }),
  })
  try {
    const schedule = alwaysSchedule('volcengine', 'deepseek-v4.1-flash')
    schedule.officialFallback = true
    const healthy = await healthyHarness.configure(schedule)
    assert.equal(healthy.planFallback.unavailable, false)
    assert.equal(healthy.planFallback.active, false)
    const fresh = makeAgent('fresh', { provider: 'backup', model: 'backup-flash' })
    healthyHarness.agents.push(fresh)
    await healthyHarness.listeners.get('agent/created')({ agent: fresh })
    assert.deepEqual(fresh.selected.at(-1), { provider: 'volcengine', model: 'deepseek-v4.1-flash' })
  } finally {
    await healthyHarness.cleanup()
  }

  const loadingHarness = createHarness({
    costMeter: costMeterWithPlan('volcengine-agent', {
      status: 'loading', message: '', fetchedAt: 0, windows: {},
    }),
  })
  try {
    const schedule = alwaysSchedule('volcengine', 'deepseek-v4.1-flash')
    schedule.officialFallback = true
    const loading = await loadingHarness.configure(schedule)
    assert.equal(loading.planFallback.unavailable, false)
    assert.equal(loading.planFallback.active, false)
    const fresh = makeAgent('fresh', { provider: 'backup', model: 'backup-flash' })
    loadingHarness.agents.push(fresh)
    await loadingHarness.listeners.get('agent/created')({ agent: fresh })
    assert.deepEqual(fresh.selected.at(-1), { provider: 'volcengine', model: 'deepseek-v4.1-flash' })
  } finally {
    await loadingHarness.cleanup()
  }

  const errorHarness = createHarness({
    costMeter: costMeterWithPlan('volcengine-agent', {
      status: 'error', message: 'temporary network failure', windows: {},
    }),
  })
  try {
    const schedule = alwaysSchedule('volcengine', 'deepseek-v4.1-flash')
    schedule.officialFallback = true
    const failed = await errorHarness.configure(schedule)
    assert.equal(failed.planFallback.unavailable, false)
    const fresh = makeAgent('fresh', { provider: 'backup', model: 'backup-flash' })
    errorHarness.agents.push(fresh)
    await errorHarness.listeners.get('agent/created')({ agent: fresh })
    assert.deepEqual(fresh.selected.at(-1), { provider: 'volcengine', model: 'deepseek-v4.1-flash' })
  } finally {
    await errorHarness.cleanup()
  }
})

test('new sessions keep using a healthy fallback after the primary failed', async () => {
  const existing = makeAgent('existing', { provider: 'backup', model: 'backup-flash' })
  const harness = createHarness({ agents: [existing], unavailable: new Set(['volcengine/deepseek-v4.1-flash']) })
  try {
    const schedule = alwaysSchedule('volcengine', 'deepseek-v4.1-flash', [{ provider: 'backup', model: 'backup-flash' }])
    const result = await harness.configure(schedule)
    assert.equal(result.applied.key, 'backup/backup-flash')
    assert.equal(existing.selected.at(-1).provider, 'backup')

    const fresh = makeAgent('fresh', { provider: 'deepseek-official', model: 'deepseek-flash' })
    harness.agents.push(fresh)
    harness.listeners.get('agent/created')({ agent: fresh })
    assert.deepEqual(fresh.selected.at(-1), { provider: 'backup', model: 'backup-flash' })
  } finally {
    await harness.cleanup()
  }
})

test('new sessions are not moved to a primary known to be unavailable when every fallback failed', async () => {
  const existing = makeAgent('existing', { provider: 'backup', model: 'backup-flash' })
  const unavailable = new Set(['volcengine/deepseek-v4.1-flash', 'backup/backup-flash'])
  const harness = createHarness({ agents: [existing], unavailable })
  try {
    const schedule = alwaysSchedule('volcengine', 'deepseek-v4.1-flash', [{ provider: 'backup', model: 'backup-flash' }])
    const result = await harness.configure(schedule)
    assert.equal(result.applied, null)
    assert.equal(result.lastError.includes('不可用'), true)
    assert.equal(existing.selected.length, 1)

    const fresh = makeAgent('fresh', { provider: 'deepseek-official', model: 'deepseek-flash' })
    harness.agents.push(fresh)
    harness.listeners.get('agent/created')({ agent: fresh })
    assert.equal(fresh.selected.length, 1)
  } finally {
    await harness.cleanup()
  }
})

test('a slow in-flight apply cannot switch sessions after the schedule was paused', async () => {
  const agent = makeAgent('main', { provider: 'deepseek-official', model: 'deepseek-flash' })
  let releaseProbe
  let signalStarted
  const probeStarted = new Promise((resolve) => { signalStarted = resolve })
  const gate = new Promise((resolve) => { releaseProbe = resolve })
  let blocked = true
  const harness = createHarness({
    agents: [agent],
    resolveModelInfo: async (provider, model) => {
      if (blocked) {
        blocked = false
        signalStarted()
        await gate
      }
      return { id: model, name: model, context: { contextWindow: 10000 } }
    },
  })
  try {
    const schedule = alwaysSchedule('volcengine', 'deepseek-v4.1-flash')
    const pendingConfig = harness.request('POST', '/plugins/dsh-model-shift/__ms/config', { schedule })
    await probeStarted
    const paused = await harness.pause(true)
    assert.equal(paused.paused, true)
    releaseProbe()
    const configResult = await pendingConfig
    assert.equal(configResult.status, 200)
    assert.equal(configResult.json.paused, true)
    assert.equal(agent.selected.length, 1, 'the stale probe result must not mutate the session after pause')
    assert.equal(configResult.json.lastApply, null)
  } finally {
    releaseProbe()
    await harness.cleanup()
  }
})

test('a fresh successful probe marks health as verified; manual apply clears cached failures', async () => {
  const agent = makeAgent('main', { provider: 'backup', model: 'backup-flash' })
  let fail = true
  const harness = createHarness({
    agents: [agent],
    resolveModelInfo: async (provider, model) => {
      if (fail) throw new Error('temporary failure')
      return { id: model, name: model, context: { contextWindow: 10000 } }
    },
  })
  try {
    const before = await harness.status()
    assert.equal(before.health.at, 0)
    assert.equal(before.health.ok, false)
    const schedule = alwaysSchedule('volcengine', 'deepseek-v4.1-flash')
    const failed = await harness.configure(schedule)
    assert.equal(failed.applied, null)
    assert.equal(failed.health.ok, false)
    assert.equal(failed.health.verified, true)
    fail = false
    const applied = await harness.request('POST', '/plugins/dsh-model-shift/__ms/apply', {})
    assert.equal(applied.status, 200)
    assert.equal(applied.json.applied.key, 'volcengine/deepseek-v4.1-flash')
    assert.equal(applied.json.health.ok, true)
    assert.equal(applied.json.health.verified, true)
    assert.equal(agent.selected.at(-1).model, 'deepseek-v4.1-flash')
  } finally {
    await harness.cleanup()
  }
})

function assertLossless(value, at = 'root') {
  assert.notEqual(value, undefined, `${at} must not be undefined`)
  if (value === null || typeof value !== 'object') return
  for (const [key, child] of Object.entries(value)) assertLossless(child, `${at}.${key}`)
}

test('model shift tools return lossless JSON without undefined fields', async () => {
  const agent = makeAgent('main', { provider: 'backup', model: 'backup-flash' })
  const harness = createHarness({ agents: [agent], tools: true })
  try {
    const statusTool = harness.tools.find((tool) => tool.name === 'model_shift_status')
    const applyTool = harness.tools.find((tool) => tool.name === 'model_shift_apply')
    assert.ok(statusTool && applyTool)
    const status = await statusTool.execute({})
    assertLossless(status)
    const applied = await applyTool.execute({ ruleId: 'deepseek-offpeak' })
    assertLossless(applied)
    assert.equal(applied.ok, true)
  } finally {
    await harness.cleanup()
  }
})

test('model shift tools register when the tools service arrives after plugin activation', async () => {
  const harness = createHarness({ lateTools: true })
  try {
    assert.equal(harness.tools.length, 0, 'tools cannot be registered before the host provides the service')
    harness.provideTools()
    assert.deepEqual(harness.tools.map((tool) => tool.name), ['model_shift_status', 'model_shift_apply'])
    const status = await harness.tools[0].execute({})
    assert.equal(status.ok, true)
  } finally {
    await harness.cleanup()
  }
})

const providersWithAccount = [
  { id: 'volcengine', name: 'Volcengine Ark' },
  { id: 'deepseek-account', name: 'DeepSeek Account' },
  { id: 'deepseek-official', name: 'DeepSeek API' },
  { id: 'backup', name: 'Backup' },
]

test('fresh defaults prefer the registered DeepSeek account provider', async () => {
  const withAccount = createHarness({ providers: providersWithAccount })
  const apiKeyOnly = createHarness()
  try {
    const accountStatus = await withAccount.status()
    assert.equal(accountStatus.schedule.rules[1].provider, 'deepseek-account')
    assert.equal(accountStatus.schedule.rules[1].model, 'deepseek-flash')
    const apiStatus = await apiKeyOnly.status()
    assert.equal(apiStatus.schedule.rules[1].provider, 'deepseek-official')
  } finally {
    await withAccount.cleanup()
    await apiKeyOnly.cleanup()
  }
})

test('a saved schedule document survives a plugin reload instead of falling back to defaults', async () => {
  const stored = alwaysSchedule('custom-provider', 'stored-model', [{ provider: 'backup', model: 'backup-flash' }])
  stored.tickSeconds = 45
  stored.paused = false
  const harness = createHarness({
    providers: providersWithAccount,
    storedDocument: { schedule: stored, issues: [] },
  })
  try {
    const status = await harness.status()
    assert.equal(status.enabled, true)
    assert.equal(status.schedule.tickSeconds, 45)
    assert.equal(status.schedule.rules[0].provider, 'custom-provider')
    assert.equal(status.schedule.rules[0].model, 'stored-model')
    assert.deepEqual(status.schedule.rules[0].fallbacks, [{ provider: 'backup', model: 'backup-flash' }])
    assert.equal(status.schedule.rules[1], undefined, 'saved rules must not be replaced by default sample rules')
  } finally {
    await harness.cleanup()
  }
})

test('a native manual override is temporary, visible per session, and does not pollute the default', async () => {
  const agent = makeAgent('main', { provider: 'deepseek-account', model: 'deepseek-flash' })
  const harness = createHarness({
    agents: [agent],
    providers: providersWithAccount,
    defaultSelection: { provider: 'deepseek-account', model: 'deepseek-flash' },
  })
  try {
    const schedule = alwaysSchedule('deepseek-account', 'deepseek-flash')
    await harness.configure(schedule)
    await harness.selectFromUI(agent, { provider: 'deepseek-account', model: 'deepseek-pro' })
    await Promise.resolve()
    await Promise.resolve()

    let status = (await harness.request('GET', '/plugins/dsh-model-shift/__ms/status?sessionId=main')).json
    assert.equal(status.session.mode, 'manual')
    assert.deepEqual(status.session.current, { provider: 'deepseek-account', model: 'deepseek-pro' })
    assert.equal(status.session.target.key, 'deepseek-account/deepseek-flash')
    assert.equal(harness.defaultModel.selection.provider, 'deepseek-account')
    assert.equal(harness.defaultModel.selection.model, 'deepseek-flash')
    assert.ok(harness.defaultModel.saves.some((row) => row.model === 'deepseek-pro'))
    assert.equal(harness.defaultModel.saves.at(-1).model, 'deepseek-flash')

    // Choosing the scheduled model again clears the override immediately.
    await harness.selectFromUI(agent, { provider: 'deepseek-account', model: 'deepseek-flash' })
    await Promise.resolve()
    await Promise.resolve()
    status = (await harness.request('GET', '/plugins/dsh-model-shift/__ms/status?sessionId=main')).json
    assert.equal(status.session.mode, null)

    // Even if an older DSH default was already polluted, a new session still
    // receives the scheduled route and does not fall back to a missing route.
    harness.defaultModel.selection = { provider: 'deepseek-official', model: 'deepseek-flash' }
    const fresh = makeAgent('fresh', { provider: 'deepseek-official', model: 'deepseek-flash' })
    harness.agents.push(fresh)
    await harness.listeners.get('agent/created')({ agent: fresh })
    assert.deepEqual(fresh.selected.at(-1), { provider: 'deepseek-account', model: 'deepseek-flash' })
    status = (await harness.request('GET', '/plugins/dsh-model-shift/__ms/status?sessionId=fresh')).json
    assert.equal(status.session.mode, null)
    assert.deepEqual(status.session.current, { provider: 'deepseek-account', model: 'deepseek-flash' })
  } finally {
    await harness.cleanup()
  }
})

test('plugin panel pins are explicit, session-only, and do not rewrite the default', async () => {
  const agent = makeAgent('main', { provider: 'deepseek-account', model: 'deepseek-flash' })
  const harness = createHarness({
    agents: [agent],
    providers: providersWithAccount,
    defaultSelection: { provider: 'deepseek-account', model: 'deepseek-flash' },
  })
  try {
    await harness.configure(alwaysSchedule('deepseek-account', 'deepseek-flash'))
    const pinned = await harness.request('POST', '/plugins/dsh-model-shift/__ms/select', {
      sessionId: 'main', provider: 'deepseek-account', model: 'deepseek-pro',
    })
    assert.equal(pinned.status, 200)
    assert.equal(pinned.json.session.mode, 'pinned')
    assert.equal(agent.selected.at(-1).model, 'deepseek-pro')
    assert.deepEqual(harness.defaultModel.saves, [])

    const restored = await harness.request('POST', '/plugins/dsh-model-shift/__ms/select', {
      sessionId: 'main', provider: 'deepseek-account', model: 'deepseek-flash',
    })
    assert.equal(restored.json.session.mode, null)
    assert.equal(agent.selected.at(-1).model, 'deepseek-flash')
  } finally {
    await harness.cleanup()
  }
})

function twoRuleSchedule(first, second) {
  const schedule = alwaysSchedule(first.provider, first.model)
  schedule.rules.push({
    id: 'second', label: 'Second', enabled: true, timeMode: 'custom',
    days: [0, 1, 2, 3, 4, 5, 6], windows: [{ start: '00:00', end: '23:59' }],
    provider: second.provider, model: second.model, fallbacks: [],
  })
  return schedule
}

test('a quick-panel pin captures the model actually in use and follows later changes in that session', async () => {
  const agent = makeAgent('main', { provider: 'deepseek-account', model: 'deepseek-pro' })
  const harness = createHarness({
    agents: [agent],
    providers: providersWithAccount,
    defaultSelection: { provider: 'deepseek-account', model: 'deepseek-flash' },
  })
  const sessionStatus = async () => (await harness.request('GET', '/plugins/dsh-model-shift/__ms/status?sessionId=main')).json.session
  try {
    const schedule = twoRuleSchedule(
      { provider: 'deepseek-account', model: 'deepseek-flash' },
      { provider: 'deepseek-official', model: 'deepseek-flash' },
    )
    await harness.configure(schedule)
    assert.deepEqual(agent.selected.at(-1), { provider: 'deepseek-account', model: 'deepseek-flash' })

    // The user picks another model in DSH's native selector, then pins the
    // session from the plugin panel. The pin is that model, not the slot target.
    await harness.selectFromUI(agent, { provider: 'deepseek-account', model: 'deepseek-pro' })
    assert.equal((await sessionStatus()).mode, 'manual')
    const selections = agent.selected.length
    const saves = harness.defaultModel.saves.length
    const probes = harness.calls.resolveModelInfo.length
    const pinned = await harness.request('POST', '/plugins/dsh-model-shift/__ms/pin', { sessionId: 'main' })
    assert.equal(pinned.status, 200)
    assert.equal(pinned.json.session.mode, 'pinned')
    assert.deepEqual(pinned.json.session.current, { provider: 'deepseek-account', model: 'deepseek-pro' })
    assert.equal(agent.selected.length, selections, 'pinning records the current model instead of selecting another')
    assert.equal(harness.defaultModel.saves.length, saves, 'pinning never rewrites the profile default')
    assert.equal(harness.calls.resolveModelInfo.length, probes, 'pinning the current route needs no probe')

    // Crossing a slot boundary keeps the session on the model the user was using.
    let applied = await harness.request('POST', '/plugins/dsh-model-shift/__ms/apply', { ruleId: 'second', sessionId: 'main' })
    assert.deepEqual(agent.selected.at(-1), { provider: 'deepseek-account', model: 'deepseek-pro' })
    assert.equal(applied.json.session.mode, 'pinned')

    // Switching models inside the pinned session moves the pin to the new model.
    await harness.selectFromUI(agent, { provider: 'deepseek-official', model: 'deepseek-pro' })
    let status = await sessionStatus()
    assert.equal(status.mode, 'pinned')
    assert.deepEqual(status.current, { provider: 'deepseek-official', model: 'deepseek-pro' })
    applied = await harness.request('POST', '/plugins/dsh-model-shift/__ms/apply', { ruleId: 'always' })
    assert.deepEqual(agent.selected.at(-1), { provider: 'deepseek-official', model: 'deepseek-pro' })
    status = await sessionStatus()
    assert.equal(status.mode, 'pinned')

    // Pause keeps the pin visible; the session stays where it is.
    await harness.pause(true)
    assert.equal((await sessionStatus()).mode, 'pinned')
    await harness.pause(false)
    assert.equal((await sessionStatus()).mode, 'pinned')
    assert.deepEqual(agent.selected.at(-1), { provider: 'deepseek-official', model: 'deepseek-pro' })

    // Choosing the scheduled target again returns to normal scheduling.
    await harness.selectFromUI(agent, { provider: 'deepseek-account', model: 'deepseek-flash' })
    status = await sessionStatus()
    assert.equal(status.mode, null)
    applied = await harness.request('POST', '/plugins/dsh-model-shift/__ms/apply', { ruleId: 'second' })
    assert.deepEqual(agent.selected.at(-1), { provider: 'deepseek-official', model: 'deepseek-flash' })
  } finally {
    await harness.cleanup()
  }
})

test('pinning a session that already uses the scheduled model still protects it at the next boundary', async () => {
  const agent = makeAgent('main', { provider: 'deepseek-account', model: 'deepseek-flash' })
  const harness = createHarness({
    agents: [agent],
    providers: providersWithAccount,
    defaultSelection: { provider: 'deepseek-account', model: 'deepseek-flash' },
  })
  try {
    await harness.configure(twoRuleSchedule(
      { provider: 'deepseek-account', model: 'deepseek-flash' },
      { provider: 'backup', model: 'backup-flash' },
    ))
    assert.deepEqual(agent.selected.at(-1), { provider: 'deepseek-account', model: 'deepseek-flash' })

    // This pin equals the current target, yet it must be recorded and shown.
    const pinned = await harness.request('POST', '/plugins/dsh-model-shift/__ms/pin', { sessionId: 'main' })
    assert.equal(pinned.status, 200)
    assert.equal(pinned.json.session.mode, 'pinned')
    assert.deepEqual(pinned.json.session.current, { provider: 'deepseek-account', model: 'deepseek-flash' })

    // At the next slot the schedule would move to backup; the pin wins.
    const applied = await harness.request('POST', '/plugins/dsh-model-shift/__ms/apply', { ruleId: 'second', sessionId: 'main' })
    assert.deepEqual(agent.selected.at(-1), { provider: 'deepseek-account', model: 'deepseek-flash' })
    assert.equal(applied.json.session.mode, 'pinned')
    const skipped = applied.json.lastApply.sessions.find((row) => row.id === 'main')
    assert.equal(skipped.ok, false)
    assert.match(skipped.reason, /钉住/)
  } finally {
    await harness.cleanup()
  }
})

test('quick-panel pin validates the session before recording it', async () => {
  const harness = createHarness({ providers: providersWithAccount })
  try {
    const missing = await harness.request('POST', '/plugins/dsh-model-shift/__ms/pin', {})
    assert.equal(missing.status, 400)
    const unknown = await harness.request('POST', '/plugins/dsh-model-shift/__ms/pin', { sessionId: 'nope' })
    assert.equal(unknown.status, 404)
  } finally {
    await harness.cleanup()
  }
})

test('unpinning while paused clears the session pin without switching models', async () => {
  const agent = makeAgent('main', { provider: 'deepseek-account', model: 'deepseek-flash' })
  const harness = createHarness({
    agents: [agent],
    providers: providersWithAccount,
    defaultSelection: { provider: 'deepseek-account', model: 'deepseek-flash' },
  })
  const sessionStatus = async () => (await harness.request('GET', '/plugins/dsh-model-shift/__ms/status?sessionId=main')).json.session
  try {
    await harness.configure(alwaysSchedule('deepseek-account', 'deepseek-flash'))
    const pinned = await harness.request('POST', '/plugins/dsh-model-shift/__ms/pin', { sessionId: 'main' })
    assert.equal(pinned.status, 200)
    assert.equal(pinned.json.session.mode, 'pinned')
    await harness.pause(true)
    assert.equal((await sessionStatus()).mode, 'pinned')
    const selections = agent.selected.length
    const unpinned = await harness.request('POST', '/plugins/dsh-model-shift/__ms/unpin', { sessionId: 'main' })
    assert.equal(unpinned.status, 200)
    assert.equal(unpinned.json.paused, true)
    assert.equal(unpinned.json.session.mode, null)
    assert.deepEqual(unpinned.json.session.current, { provider: 'deepseek-account', model: 'deepseek-flash' })
    assert.equal(agent.selected.length, selections, 'unpinning while paused must not select a model')
    const missing = await harness.request('POST', '/plugins/dsh-model-shift/__ms/unpin', {})
    assert.equal(missing.status, 400)
  } finally {
    await harness.cleanup()
  }
})

test('startup repairs an active schedule whose stored default still uses the API-key route', async () => {
  const harness = createHarness({
    providers: providersWithAccount,
    defaultSelection: { provider: 'deepseek-official', model: 'deepseek-flash' },
  })
  try {
    await harness.configure(alwaysSchedule('deepseek-account', 'deepseek-flash'))
    await new Promise((resolve) => setTimeout(resolve, 950))
    assert.equal(harness.defaultModel.selection.provider, 'deepseek-account')
    assert.equal(harness.defaultModel.selection.model, 'deepseek-flash')
  } finally {
    await harness.cleanup()
  }
})

test('enabling an account-aware schedule also repairs the stale API-key default immediately', async () => {
  const harness = createHarness({
    providers: providersWithAccount,
    defaultSelection: { provider: 'deepseek-official', model: 'deepseek-flash' },
  })
  try {
    await harness.configure(alwaysSchedule('deepseek-account', 'deepseek-flash'))
    await Promise.resolve()
    await Promise.resolve()
    assert.equal(harness.defaultModel.selection.provider, 'deepseek-account')
    assert.equal(harness.defaultModel.selection.model, 'deepseek-flash')
  } finally {
    await harness.cleanup()
  }
})
