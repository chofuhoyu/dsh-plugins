/**
 * model-shift — schedule-driven default model switching for DeepSeek Harness.
 *
 * Host half: owns the schedule document, the tick loop, the switch itself, and
 * a small loopback JSON API the Client half reads and writes.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import {
  DEFAULT_TIME_ZONE, normalizeSchedule, matchRuleAt, nextSwitchAt, localParts, ruleKey, describeRule, decideSessionAction,
  preferredDeepSeekProvider, DEEPSEEK_ACCOUNT_PROVIDER, DEEPSEEK_API_PROVIDER,
} from './engine.js'
import { DEEPSEEK_CALENDAR_YEARS, deepseekCalendarStatus } from './deepseek-calendar.js'

export const name = 'model-shift'
export const inject = ['agents', 'llm']

const LOG = '[model-shift]'
const ROUTE_PREFIX = '/plugins/dsh-model-shift/__ms'
const HEALTH_TTL = 60_000
const CATALOG_TTL = HEALTH_TTL
const CATALOG_PROBE_CONCURRENCY = 8
const PLAN_FALLBACK_TTL = 10_000
const PLAN_FALLBACK_TIMEOUT = 2_000

function dataDir() {
  const home = process.env.DSH_HOME || path.join(os.homedir(), '.dsh')
  return path.join(home, 'plugins', 'model-shift')
}

function loadDocument(file, options) {
  try {
    const text = fs.readFileSync(file, 'utf8')
    const parsed = JSON.parse(text)
    // saveDocument stores the full document ({ schedule, issues }). Older
    // files may still contain the raw schedule, so accept both shapes.
    const source = parsed && typeof parsed === 'object' && parsed.schedule && typeof parsed.schedule === 'object'
      ? parsed.schedule
      : parsed
    return normalizeSchedule(source, options)
  } catch (error) {
    if (error?.code !== 'ENOENT') console.warn(`${LOG} 读取 ${file} 失败，使用默认排班：${message(error)}`)
    return normalizeSchedule(undefined, options)
  }
}

function saveDocument(file, document) {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, `${JSON.stringify(document, null, 2)}\n`, 'utf8')
  } catch (error) {
    console.warn(`${LOG} 写入 ${file} 失败：${message(error)}`)
  }
}

function message(error) {
  if (error instanceof Error) return error.message
  return String(error)
}

/** Tool outputs must be plain JSON: JSON.stringify removes undefined fields. */
function plain(value) {
  return JSON.parse(JSON.stringify(value))
}

function withTimeout(promise, ms) {
  let timer
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`超时 ${ms}ms`)), ms)
  })
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer))
}

async function mapWithConcurrency(items, limit, mapper) {
  const results = new Array(items.length)
  let next = 0
  async function worker() {
    while (next < items.length) {
      const index = next
      next += 1
      results[index] = await mapper(items[index], index)
    }
  }
  const workers = Array.from({ length: Math.min(limit, items.length) }, () => worker())
  await Promise.all(workers)
  return results
}

function json(value, status = 200) {
  return new Response(JSON.stringify(value), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  })
}

function stamp(ms, timeZone) {
  try {
    return new Intl.DateTimeFormat('sv-SE', {
      timeZone, hour12: false, year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit',
    }).format(new Date(ms))
  } catch {
    return new Intl.DateTimeFormat('sv-SE', {
      timeZone: DEFAULT_TIME_ZONE, hour12: false, year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit',
    }).format(new Date(ms))
  }
}

export function apply(ctx) {
  const registeredProviders = () => {
    try {
      const providers = ctx.llm?.listProviders?.()
      return Array.isArray(providers) ? providers : []
    } catch {
      return []
    }
  }
  const preferredDeepSeek = () => preferredDeepSeekProvider(registeredProviders())
  const file = path.join(dataDir(), 'schedule.json')
  let document = loadDocument(file, { deepSeekProvider: preferredDeepSeek() })

  let lastApplied = null
  const appliedTo = new Map()
  const explicitPins = new Map()
  const manualSelections = new Map()
  const expectedSelections = new Map()
  const routeHealth = new Map()
  let health = { key: '', ok: false, verified: true, detail: '尚未检查', at: 0, contextWindow: undefined }
  let catalog = { at: 0, entries: [] }
  let catalogRefresh = null
  let planFallbackCache = null
  let lastApply = null
  let lastError = null
  let timer = null
  let timerSeconds = 0
  let disposed = false
  let generation = 0
  let applyQueue = Promise.resolve()
  let tickPending = false
  let pendingDefaultRestore = null
  let defaultRestoreScheduled = false

  const schedule = () => document.schedule

  function defaultModelService() {
    const service = ctx.get('agentDefaultModel')
    return service && typeof service.saveSelection === 'function' && typeof service.currentSelection === 'function'
      ? service
      : null
  }

  function preferredDefault(selection) {
    if (!selection || typeof selection.provider !== 'string' || typeof selection.model !== 'string') return null
    const copy = { provider: selection.provider, model: selection.model }
    if (typeof selection.reasoningEffort === 'string' && selection.reasoningEffort) {
      copy.reasoningEffort = selection.reasoningEffort
    }
    // DSH's native selector saves the chosen model as the profile default in
    // the background. Keep that baseline usable, preferring account auth.
    if (copy.provider === DEEPSEEK_API_PROVIDER && preferredDeepSeek() === DEEPSEEK_ACCOUNT_PROVIDER) {
      copy.provider = DEEPSEEK_ACCOUNT_PROVIDER
    }
    return copy
  }

  /**
   * Restore the pre-selection profile default after DSH's native selector
   * queued its own save. Both calls share agentDefaultModel.saveSelection's
   * FIFO queue, so the second write runs after the native one.
   */
  function queueDefaultRestore(requested) {
    const service = defaultModelService()
    if (!service) return
    if (defaultRestoreScheduled) return
    let target = requested || pendingDefaultRestore
    if (!target) {
      try { target = preferredDefault(service.currentSelection()) } catch { target = null }
    }
    if (!target) return
    pendingDefaultRestore = target
    defaultRestoreScheduled = true
    const queued = target
    Promise.resolve().then(async () => {
      try {
        const current = defaultModelService()
        if (current) await current.saveSelection({ ...queued })
      } catch (error) {
        console.warn(`${LOG} 恢复默认模型失败：${message(error)}`)
      } finally {
        defaultRestoreScheduled = false
        if (pendingDefaultRestore === queued) pendingDefaultRestore = null
      }
    })
  }

  function repairActiveDefault() {
    if (!schedule().enabled || schedule().paused) return
    try {
      const service = defaultModelService()
      const current = service?.currentSelection()
      const preferred = preferredDefault(current)
      if (current && preferred && preferred.provider !== current.provider) queueDefaultRestore(preferred)
    } catch (error) {
      console.warn(`${LOG} 检查默认模型失败：${message(error)}`)
    }
  }

  function selectAsPlugin(agent, id, selection) {
    expectedSelections.set(id, ruleKey(selection))
    try {
      agent.model.select(selection)
    } finally {
      expectedSelections.delete(id)
    }
  }

  function sessionOf(agent) {
    try { return agent.session } catch { return undefined }
  }

  function selectionOf(agent) {
    try { return agent.model?.current() } catch { return undefined }
  }

  function currentRule(nowMs = Date.now()) {
    return matchRuleAt(schedule().rules, nowMs, schedule().timeZone)
  }

  function scheduleIssues(nowMs) {
    const issues = [...document.issues]
    const usesDeepSeek = schedule().rules.some((rule) => rule.timeMode === 'deepseek-peak' || rule.timeMode === 'deepseek-offpeak')
    const calendar = deepseekCalendarStatus(nowMs)
    if (usesDeepSeek && !calendar.covered) {
      issues.push(`DeepSeek 官方时段的内置节假日表覆盖 ${DEEPSEEK_CALENDAR_YEARS[0]}–${DEEPSEEK_CALENDAR_YEARS[DEEPSEEK_CALENDAR_YEARS.length - 1]} 年；${calendar.year} 年只按周末和固定忙时判断，未识别法定节假日。`)
    }
    return issues
  }

  async function probe(selection, { recordHealth = true, fresh = false } = {}) {
    const key = ruleKey(selection)
    const cached = routeHealth.get(key)
    if (!fresh && cached && Date.now() - cached.at < HEALTH_TTL) {
      if (recordHealth) health = cached
      return cached
    }
    const llm = ctx.llm
    let result
    if (!llm?.resolveModelInfo) {
      result = { key, ok: true, verified: false, detail: '宿主无 llm 服务，跳过探活', at: Date.now(), contextWindow: undefined }
    } else {
      try {
        const info = await withTimeout(llm.resolveModelInfo(selection.provider, selection.model), 8000)
        result = {
          key,
          ok: true,
          verified: true,
          detail: info?.name || '可用',
          at: Date.now(),
          contextWindow: info?.context?.contextWindow,
        }
      } catch (error) {
        const detail = message(error)
        const timedOut = /超时/.test(detail)
        result = {
          key,
          ok: false,
          verified: !timedOut,
          detail: timedOut ? '探活超时' : detail,
          at: Date.now(),
          contextWindow: undefined,
        }
      }
    }
    routeHealth.set(key, result)
    if (recordHealth) health = result
    return result
  }

  function resetHealth() {
    routeHealth.clear()
    catalog.at = 0
    health = { key: '', ok: false, verified: true, detail: '尚未检查', at: 0, contextWindow: undefined }
  }

  function recordDiagnostics(extra) {
    const payload = {
      at: new Date().toISOString(),
      build: '0.2.5',
      reason: extra.reason,
      skipped: extra.skipped || null,
      ruleId: extra.ruleId || null,
      target: extra.target || null,
      detail: extra.detail || lastError || null,
      sessions: extra.sessions || [],
      scheduleFile: file,
      enabled: schedule().enabled,
      paused: schedule().paused,
      tickSeconds: schedule().tickSeconds,
      deepseek: deepseekCalendarStatus(),
    }
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true })
      fs.writeFileSync(path.join(path.dirname(file), 'status.json'), `${JSON.stringify(payload, null, 2)}\n`, 'utf8')
    } catch {
      /* diagnostics are best effort */
    }
  }

  function resolveTarget(rule) {
    return {
      provider: rule.provider,
      model: rule.model,
      ...(rule.reasoningEffort ? { reasoningEffort: rule.reasoningEffort } : {}),
    }
  }

  const costMeterService = () => {
    try {
      return ctx.get('costMeter') || null
    } catch {
      return null
    }
  }

  function officialFallbackTarget() {
    const providers = registeredProviders()
    const registered = (id) => providers.some((provider) => {
      if (typeof provider === 'string') return provider === id
      return Boolean(provider && (provider.id === id || provider.provider === id))
    })
    if (!registered(DEEPSEEK_ACCOUNT_PROVIDER) && !registered(DEEPSEEK_API_PROVIDER)) return null
    const deepSeekRules = schedule().rules.filter((rule) =>
      rule.provider === DEEPSEEK_ACCOUNT_PROVIDER || rule.provider === DEEPSEEK_API_PROVIDER)
    const rule = deepSeekRules.find((candidate) => candidate.timeMode === 'deepseek-offpeak' && candidate.enabled)
      || deepSeekRules.find((candidate) => candidate.timeMode === 'deepseek-offpeak')
      || deepSeekRules.find((candidate) => candidate.enabled)
      || deepSeekRules[0]
    return {
      provider: preferredDeepSeek(),
      model: rule?.model || 'deepseek-flash',
      ...(rule?.reasoningEffort ? { reasoningEffort: rule.reasoningEffort } : {}),
    }
  }

  /**
   * Map a schedule target to the cost-meter plan card that pays for it.
   * Explicit model assignments win over provider-wide classification because
   * Volcano Ark exposes Coding Plan and Agent Plan as separate cards.
   */
  function planIdForTarget(state, target) {
    const plans = state?.codingPlans
    const billing = state?.config?.planBilling
    if (!plans || typeof plans !== 'object' || !billing || typeof billing !== 'object') return null
    const providers = [...new Set([target.provider, String(target.provider).replace(/^llm-/, '')])].filter(Boolean)
    for (const provider of providers) {
      const assigned = billing.modelPlans?.[`${provider}:${target.model}`]
      if (typeof assigned === 'string' && assigned && plans[assigned]) return assigned
    }
    // The shared volcengine route can pay from two independent cards. Without
    // an explicit model assignment, only an unambiguous enabled card is safe.
    if (providers.includes('volcengine')) {
      const coding = plans.volcengine
      const agent = plans['volcengine-agent']
      if (agent?.enabled === true && coding?.enabled !== true) return 'volcengine-agent'
      if (coding?.enabled === true && agent?.enabled !== true) return 'volcengine'
    }
    for (const provider of providers) {
      if (provider === 'volcengine') continue
      if (billing.providers?.[provider] === 'plan' && plans[provider]) return provider
    }
    for (const provider of providers) {
      if (provider === 'volcengine') continue
      if (Array.isArray(billing.autoProviders) && billing.autoProviders.includes(provider) && plans[provider]) return provider
    }
    return null
  }

  /**
   * Cost-meter reports a missing credential, unauthorized account, expired or
   * missing subscription, and an inactive subscription as a soft "off" state
   * with a message. Loading, disabled cards, not-yet-queried cards and
   * transient query failures must not move sessions to another provider.
   */
  function planAccountUnavailable(plan) {
    if (!plan || plan.enabled !== true) return false
    if (!(Number(plan.fetchedAt) > 0)) return false
    const status = typeof plan.status === 'string' ? plan.status : ''
    const detail = typeof plan.message === 'string' ? plan.message.trim() : ''
    return status === 'off' && detail.length > 0
  }

  async function costMeterState() {
    const service = costMeterService()
    if (!service) return null
    const read = typeof service.getLocalState === 'function' ? service.getLocalState : service.getState
    if (typeof read !== 'function') return null
    try {
      return await withTimeout(Promise.resolve().then(() => read.call(service)), PLAN_FALLBACK_TIMEOUT)
    } catch {
      return null
    }
  }

  async function resolvePlanFallback({ force = false } = {}) {
    const settings = schedule()
    const rule = currentRule()
    const fallback = settings.officialFallback === true && rule ? officialFallbackTarget() : null
    const base = {
      enabled: settings.officialFallback === true,
      available: Boolean(costMeterService()),
      active: false,
      ruleId: rule ? rule.id : null,
      targetKey: rule ? ruleKey(rule) : null,
      planId: null,
      planStatus: null,
      unavailable: false,
      detail: '',
      fallbackTarget: fallback,
    }
    const key = `${base.enabled}|${settings.enabled}|${settings.paused}|${base.ruleId}|${base.targetKey}|${fallback ? ruleKey(fallback) : ''}`
    if (!force && planFallbackCache && planFallbackCache.key === key
      && Date.now() - planFallbackCache.at < PLAN_FALLBACK_TTL) {
      return planFallbackCache.value
    }
    let value = base
    if (base.enabled && rule && settings.enabled && !settings.paused) {
      const state = await costMeterState()
      if (state) {
        const planId = planIdForTarget(state, rule)
        const plan = planId ? state.codingPlans?.[planId] : null
        const unavailable = planAccountUnavailable(plan)
        value = {
          ...base,
          available: true,
          planId,
          planStatus: typeof plan?.status === 'string' ? plan.status : null,
          unavailable,
          detail: unavailable && typeof plan.message === 'string' ? plan.message : '',
          active: unavailable && Boolean(fallback),
        }
      }
    }
    planFallbackCache = { key, at: Date.now(), value }
    return value
  }

  /** The route the schedule currently expects this rule to use. */
  function effectiveTargetFor(rule) {
    if (!rule) return null
    let target
    if (lastApply && lastApply.ruleId === rule.id && lastApply.target) {
      target = { ...lastApply.target }
    } else {
      target = resolveTarget(rule)
      const cached = routeHealth.get(ruleKey(target))
      if (cached && !cached.ok) {
        const usable = (rule.fallbacks || []).find((candidate) => routeHealth.get(ruleKey(candidate))?.ok)
        if (usable) target = { provider: usable.provider, model: usable.model }
      }
    }
    const planFallback = planFallbackCache && planFallbackCache.value
    if (planFallback && planFallback.enabled && planFallback.unavailable && planFallback.fallbackTarget
      && planFallback.ruleId === rule.id && planFallback.targetKey === ruleKey(target)) {
      target = { ...planFallback.fallbackTarget }
    }
    return target
  }

  /** Live model-selection state for the session-scoped composer badge. */
  function sessionStatus(sessionId) {
    if (!sessionId) return null
    let agent
    try {
      agent = ctx.agents.get(sessionId)
        || ctx.agents.list().find((candidate) => String(candidate.id) === sessionId)
    } catch {
      agent = undefined
    }
    if (!agent) return { id: sessionId, present: false, mode: null, current: null, target: null, ruleId: null, manualAt: null }
    const settings = schedule()
    const active = settings.enabled && !settings.paused
    const rule = active ? currentRule() : null
    const target = rule ? effectiveTargetFor(rule) : null
    const current = selectionOf(agent)
    const currentKey = current && current.provider && current.model ? ruleKey(current) : null
    const targetKey = target ? ruleKey(target) : null
    const primaryKey = rule ? ruleKey(resolveTarget(rule)) : null
    const planFallback = planFallbackCache && planFallbackCache.value
    const keepingPlanTarget = Boolean(planFallback && planFallback.enabled && planFallback.unavailable
      && rule && planFallback.ruleId === rule.id && planFallback.targetKey === primaryKey
      && currentKey === primaryKey && targetKey !== primaryKey)
    let mode = null
    if (currentKey) {
      const pinned = explicitPins.get(sessionId)
      if (pinned === currentKey) mode = 'pinned'
      else if (active && targetKey && currentKey !== targetKey && !keepingPlanTarget) mode = 'manual'
    }
    const manual = manualSelections.get(sessionId)
    return {
      id: sessionId,
      present: true,
      mode,
      current: current && current.provider && current.model
        ? { provider: current.provider, model: current.model, ...(current.reasoningEffort ? { reasoningEffort: current.reasoningEffort } : {}) }
        : null,
      target: target
        ? { provider: target.provider, model: target.model, key: targetKey }
        : null,
      ruleId: rule ? rule.id : null,
      manualAt: mode === 'manual' && manual && manual.key === currentKey ? manual.at : null,
    }
  }

  function guardContext(targetWindow, session) {
    if (!schedule().guardContextWindow || !targetWindow || !session) return { ok: true }
    const tokenMeter = ctx.get('tokenMeter')
    if (!tokenMeter?.contextPressure) return { ok: true }
    try {
      const pressure = tokenMeter.contextPressure(session)
      if (pressure && Number.isFinite(pressure.pressureTokens)) {
        if (pressure.pressureTokens > targetWindow * 0.9) {
          return {
            ok: false,
            reason: `上下文约 ${pressure.pressureTokens} tokens，超过目标窗口 ${targetWindow} 的 90%`,
          }
        }
      }
    } catch (error) {
      console.warn(`${LOG} 读取会话上下文失败：${message(error)}`)
    }
    return { ok: true }
  }

  async function applyCurrentNow(options, runGeneration) {
    const { force = false, reason = 'tick', ruleId } = options
    if (disposed) return { skipped: 'disposed' }
    if (runGeneration !== generation) return { skipped: 'superseded' }
    const settings = schedule()
    if (!settings.enabled) {
      recordDiagnostics({ reason, skipped: 'disabled' })
      return { skipped: 'disabled' }
    }
    if (settings.paused) {
      recordDiagnostics({ reason, skipped: 'paused' })
      return { skipped: 'paused' }
    }

    const now = Date.now()
    const rule = ruleId
      ? settings.rules.find((candidate) => candidate.id === ruleId) || currentRule(now)
      : currentRule(now)
    if (!rule) {
      lastError = '没有任何可用规则'
      recordDiagnostics({ reason, skipped: 'no-rule' })
      return { skipped: 'no-rule' }
    }

    const slotChanged = !lastApplied || lastApplied.ruleId !== rule.id
    if (!force && !slotChanged) return { skipped: 'same-slot' }
    // A native-selector override lasts only for the slot in which it was made.
    if (slotChanged) manualSelections.clear()

    let target = resolveTarget(rule)
    let targetWindow
    let usedFallback = false
    if (settings.probeOnSwitch) {
      const primary = await probe(target)
      if (disposed || runGeneration !== generation) return { skipped: disposed ? 'disposed' : 'superseded' }
      if (primary.ok) {
        targetWindow = primary.contextWindow
      } else {
        let fallback = null
        for (const candidate of rule.fallbacks) {
          const result = await probe(candidate)
          if (disposed || runGeneration !== generation) return { skipped: disposed ? 'disposed' : 'superseded' }
          if (result.ok) { fallback = { candidate, result }; break }
        }
        if (!fallback) {
          lastError = `「${rule.label}」目标 ${ruleKey(target)} 不可用：${primary.detail}`
          lastApply = {
            ruleId: rule.id,
            at: now,
            reason,
            skipped: 'unavailable',
            detail: lastError,
            sessions: [],
          }
          recordDiagnostics({ reason, skipped: 'unavailable', ruleId: rule.id, target: ruleKey(target), detail: lastError })
          console.warn(`${LOG} ${lastError}`)
          return { skipped: 'unavailable', detail: lastError }
        }
        target = { provider: fallback.candidate.provider, model: fallback.candidate.model }
        targetWindow = fallback.result.contextWindow
        usedFallback = true
      }
    }

    if (disposed) return { skipped: 'disposed' }
    if (runGeneration !== generation) return { skipped: 'superseded' }
    if (!schedule().enabled) return { skipped: 'disabled' }
    if (schedule().paused) return { skipped: 'paused' }

    // The plugin never writes the profile's agent-default-model row: a config
    // write from inside a plugin activation would nest an HMR transaction, and
    // it would leave the profile changed after uninstall. New sessions are
    // covered by the `agent/created` listener instead.

    const sessions = []
    let agents = []
    try { agents = ctx.agents.list() } catch (error) { console.warn(`${LOG} 枚举会话失败：${message(error)}`) }

    for (const agent of agents) {
      const id = String(agent.id)
      try {
        const session = sessionOf(agent)
        if (session?.header?.origin === 'subagent') {
          sessions.push({ id, ok: false, reason: '子代理跟随父会话，不单独切换' })
          continue
        }
        const current = selectionOf(agent)
        const decision = decideSessionAction({
          slotChanged,
          current,
          previous: appliedTo.get(id),
          explicitKey: explicitPins.get(id),
          manualKey: manualSelections.get(id)?.key || null,
          manualKnown: true,
          target,
        })
        if (decision.dropExplicit) explicitPins.delete(id)
        if (decision.action === 'keep') {
          sessions.push({ id, ok: false, reason: decision.reason })
          continue
        }
        const guard = guardContext(targetWindow, session)
        if (!guard.ok) {
          sessions.push({ id, ok: false, reason: guard.reason })
          continue
        }
        if (!agent.model?.select) {
          sessions.push({ id, ok: false, reason: '会话不支持模型切换' })
          continue
        }
        selectAsPlugin(agent, id, target)
        appliedTo.set(id, ruleKey(target))
        manualSelections.delete(id)
        sessions.push({ id, ok: true, reason: '已切换' })
      } catch (error) {
        sessions.push({ id, ok: false, reason: message(error) })
      }
    }

    lastApplied = { ruleId: rule.id, key: ruleKey(target), at: now }
    lastError = usedFallback ? `「${rule.label}」主目标不可用，已切到备用 ${ruleKey(target)}` : null
    lastApply = {
      ruleId: rule.id,
      label: rule.label,
      at: now,
      reason,
      target,
      usedFallback,
      sessions,
    }
    console.log(`${LOG} ${reason}: ${describeRule(rule)} -> ${ruleKey(target)}，已处理 ${sessions.length} 个顶层会话，切换 ${sessions.filter((row) => row.ok).length} 个`)
    recordDiagnostics({
      reason,
      ruleId: rule.id,
      target: ruleKey(target),
      sessions,
    })
    return { applied: true, rule: rule.id, target: ruleKey(target), sessions }
  }

  /**
   * Serialize every apply and tie it to the configuration generation observed
   * when it was requested. A slow probe can then never overwrite a newer
   * config, a pause, or an unload when it finally settles.
   */
  function applyCurrent(options = {}) {
    const runGeneration = generation
    const run = applyQueue.then(() => {
      if (runGeneration !== generation) return { skipped: 'superseded' }
      return applyCurrentNow(options, runGeneration)
    })
    applyQueue = run.catch(() => {})
    return run
  }

  async function refreshCatalog(freshProbes) {
    const llm = ctx.llm
    let entries = []
    try {
      const providers = await withTimeout(Promise.resolve().then(() => llm.listProviders()), 3000)
      const candidates = []
      for (const provider of providers || []) {
        if (!provider || typeof provider.id !== 'string' || !provider.id) continue
        let models = []
        try {
          const list = await withTimeout(llm.listModels(provider.id), 3000)
          models = (list || []).map((model) => ({ id: model.id, name: model.name || model.id }))
        } catch (error) {
          console.warn(`${LOG} 读取 Provider ${provider.id} 的模型目录失败：${message(error)}`)
          models = []
        }
        for (const model of models) {
          candidates.push({ provider: provider.id, name: provider.name || provider.id, model })
        }
      }
      const checked = await mapWithConcurrency(candidates, CATALOG_PROBE_CONCURRENCY, async (candidate) => {
        const result = await probe(
          { provider: candidate.provider, model: candidate.model.id },
          { recordHealth: false, fresh: freshProbes },
        )
        return { ...candidate, available: result.ok }
      })
      const byProvider = new Map()
      for (const candidate of checked) {
        if (!candidate.available) continue
        let entry = byProvider.get(candidate.provider)
        if (!entry) {
          entry = { provider: candidate.provider, name: candidate.name, models: [] }
          byProvider.set(candidate.provider, entry)
        }
        entry.models.push(candidate.model)
      }
      entries = [...byProvider.values()]
    } catch (error) {
      console.warn(`${LOG} 读取模型目录失败：${message(error)}`)
    }
    catalog = { at: Date.now(), entries }
    return entries
  }

  /**
   * Build the selector catalog from providers that actually advertise models,
   * then keep only routes the same probe used before switching can resolve.
   * Empty and unconfigured providers (including the legacy volcengine-live
   * alias) never reach either model selector.
   */
  async function catalogEntries({ refresh = false } = {}) {
    if (!refresh && catalog.at > 0 && Date.now() - catalog.at < CATALOG_TTL) return catalog.entries
    if (catalogRefresh) {
      if (!refresh) return catalogRefresh
      try { await catalogRefresh } catch { /* the new refresh below is authoritative */ }
    }
    const task = refreshCatalog(refresh)
    catalogRefresh = task
    try {
      return await task
    } finally {
      if (catalogRefresh === task) catalogRefresh = null
    }
  }

  async function snapshot(sessionId, refreshCatalogModels = false) {
    const settings = schedule()
    const now = Date.now()
    const rule = currentRule(now)
    const local = localParts(now, settings.timeZone)
    const planFallback = await resolvePlanFallback()
    return {
      ok: true,
      now,
      localNow: stamp(now, settings.timeZone),
      weekday: local.weekday,
      minutes: local.minutes,
      enabled: settings.enabled,
      paused: settings.paused,
      timeZone: settings.timeZone,
      current: rule
        ? {
            id: rule.id,
            label: rule.label,
            provider: rule.provider,
            model: rule.model,
            timeMode: rule.timeMode,
            key: ruleKey(rule),
          }
        : null,
      nextSwitchAt: settings.enabled && !settings.paused
        ? nextSwitchAt(settings.rules, now, settings.timeZone)
        : null,
      applied: lastApplied,
      lastApply,
      lastError,
      health,
      issues: scheduleIssues(now),
      deepseek: deepseekCalendarStatus(now),
      planFallback,
      session: sessionStatus(typeof sessionId === 'string' && sessionId ? sessionId : null),
      schedule: settings,
      catalog: await catalogEntries({ refresh: refreshCatalogModels }),
    }
  }

  function sendJson(res, status, value) {
    const body = JSON.stringify(value)
    res.writeHead(status, {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'content-length': Buffer.byteLength(body),
    })
    res.end(body)
  }

  function readJsonBody(req) {
    return new Promise((resolve, reject) => {
      let size = 0
      const chunks = []
      req.on('data', (chunk) => {
        size += chunk.length
        if (size > 512 * 1024) {
          reject(new Error('请求体过大'))
          req.destroy()
          return
        }
        chunks.push(chunk)
      })
      req.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8')
        if (!text) return resolve({})
        try { resolve(JSON.parse(text)) } catch { reject(new Error('请求体不是 JSON')) }
      })
      req.on('error', reject)
    })
  }

  async function handleHttp(req, res) {
    try {
      const url = new URL(req.url || '/', 'http://local')
      const route = url.pathname.startsWith(ROUTE_PREFIX)
        ? url.pathname.slice(ROUTE_PREFIX.length).replace(/^\/+/, '')
        : ''
      const method = (req.method || 'GET').toUpperCase()

      if (method === 'GET' && (route === 'status' || route === '')) {
        sendJson(res, 200, await snapshot(
          url.searchParams.get('sessionId'),
          url.searchParams.get('refreshCatalog') === '1',
        ))
        return
      }
      const body = method === 'POST' ? await readJsonBody(req) : {}
      if (method === 'POST' && route === 'config') {
        const previous = schedule()
        const next = normalizeSchedule(body?.schedule ?? body)
        const onlyOfficialFallback = previous.officialFallback !== next.schedule.officialFallback
          && JSON.stringify({ ...previous, officialFallback: next.schedule.officialFallback })
            === JSON.stringify(next.schedule)
        document = { schedule: next.schedule, issues: next.issues }
        saveDocument(file, document)
        planFallbackCache = null
        generation += 1
        if (onlyOfficialFallback) {
          sendJson(res, 200, await snapshot(body?.sessionId))
          return
        }
        lastApplied = null
        resetHealth()
        restartTimer()
        repairActiveDefault()
        await applyCurrent({ force: true, reason: 'config' })
        sendJson(res, 200, await snapshot(body?.sessionId))
        return
      }
      if (method === 'POST' && route === 'apply') {
        resetHealth()
        await applyCurrent({ force: true, reason: 'manual', ruleId: body?.ruleId })
        sendJson(res, 200, await snapshot(body?.sessionId))
        return
      }
      if (method === 'POST' && route === 'pause') {
        document = {
          schedule: { ...schedule(), paused: body?.paused !== false },
          issues: document.issues,
        }
        saveDocument(file, document)
        planFallbackCache = null
        generation += 1
        if (!schedule().paused) repairActiveDefault()
        if (!schedule().paused) await applyCurrent({ force: true, reason: 'resume' })
        sendJson(res, 200, await snapshot(body?.sessionId))
        return
      }
      if (method === 'POST' && route === 'select') {
        const sessionId = typeof body?.sessionId === 'string' ? body.sessionId : ''
        const provider = typeof body?.provider === 'string' ? body.provider.trim() : ''
        const modelId = typeof body?.model === 'string' ? body.model.trim() : ''
        if (!sessionId || !provider || !modelId) {
          sendJson(res, 400, { ok: false, error: '缺少 sessionId / provider / model' })
          return
        }
        const agent = ctx.agents.get(sessionId)
          || ctx.agents.list().find((candidate) => String(candidate.id) === sessionId)
        if (!agent) {
          sendJson(res, 404, { ok: false, error: '该会话当前不在运行中' })
          return
        }
        if (!agent.model?.select) {
          sendJson(res, 400, { ok: false, error: '该会话不支持切换模型' })
          return
        }
        const selection = { provider, model: modelId }
        const available = await probe(selection, { recordHealth: false })
        if (!available.ok) {
          sendJson(res, 409, { ok: false, error: `目标模型不可用：${available.detail}` })
          return
        }
        generation += 1
        selectAsPlugin(agent, sessionId, selection)
        appliedTo.set(sessionId, ruleKey(selection))
        const rule = currentRule(Date.now())
        // Pinning is only meaningful when the choice differs from the slot's
        // target; picking the target again releases any earlier pin.
        manualSelections.delete(sessionId)
        if (rule && ruleKey(effectiveTargetFor(rule)) === ruleKey(selection)) explicitPins.delete(sessionId)
        else explicitPins.set(sessionId, ruleKey(selection))
        lastError = null
        recordDiagnostics({
          reason: 'manual-session',
          ruleId: rule ? rule.id : null,
          target: ruleKey(selection),
        })
        console.log(`${LOG} 手动切换会话 ${sessionId.slice(-8)} -> ${ruleKey(selection)}`)
        sendJson(res, 200, await snapshot(sessionId))
        return
      }
      if (method === 'POST' && route === 'pin') {
        const sessionId = typeof body?.sessionId === 'string' ? body.sessionId : ''
        if (!sessionId) {
          sendJson(res, 400, { ok: false, error: '缺少 sessionId' })
          return
        }
        const agent = ctx.agents.get(sessionId)
          || ctx.agents.list().find((candidate) => String(candidate.id) === sessionId)
        if (!agent) {
          sendJson(res, 404, { ok: false, error: '该会话当前不在运行中' })
          return
        }
        const current = selectionOf(agent)
        const provider = typeof current?.provider === 'string' ? current.provider.trim() : ''
        const model = typeof current?.model === 'string' ? current.model.trim() : ''
        if (!provider || !model) {
          sendJson(res, 400, { ok: false, error: '当前会话没有正在使用的模型' })
          return
        }
        const selection = { provider, model }
        generation += 1
        explicitPins.set(sessionId, ruleKey(selection))
        manualSelections.delete(sessionId)
        appliedTo.set(sessionId, ruleKey(selection))
        lastError = null
        const rule = currentRule(Date.now())
        recordDiagnostics({
          reason: 'manual-session-pin',
          ruleId: rule ? rule.id : null,
          target: ruleKey(selection),
        })
        console.log(`${LOG} 固定当前会话 ${sessionId.slice(-8)} -> ${ruleKey(selection)}`)
        sendJson(res, 200, await snapshot(sessionId))
        return
      }
      if (method === 'POST' && route === 'unpin') {
        const sessionId = typeof body?.sessionId === 'string' ? body.sessionId : ''
        if (!sessionId) {
          sendJson(res, 400, { ok: false, error: '缺少 sessionId' })
          return
        }
        explicitPins.delete(sessionId)
        manualSelections.delete(sessionId)
        // Leaving a pin never selects a model by itself. With automation
        // paused or off this leaves the session where it is; the next resume
        // or boundary applies the schedule again.
        sendJson(res, 200, await snapshot(sessionId))
        return
      }
      sendJson(res, 404, { ok: false, error: `未知路由 ${method} ${url.pathname}` })
    } catch (error) {
      console.warn(`${LOG} 请求处理失败：${message(error)}`)
      if (!res.headersSent) sendJson(res, 500, { ok: false, error: message(error) })
      else res.end()
    }
  }

  function tick() {
    if (tickPending) return
    tickPending = true
    applyCurrent({ reason: 'tick' }).catch((error) => {
      lastError = message(error)
      console.warn(`${LOG} tick 失败：${message(error)}`)
    }).finally(() => { tickPending = false })
  }

  function restartTimer() {
    const seconds = schedule().tickSeconds
    if (timer && timerSeconds === seconds) return
    if (timer) clearInterval(timer)
    timerSeconds = seconds
    timer = setInterval(tick, seconds * 1000)
    if (typeof timer.unref === 'function') timer.unref()
  }

  // The Loader may activate this plugin before the tools service is mounted.
  // Register through injection so model_shift_status appears once it is ready.
  ctx.inject(['tools'], (toolCtx) => {
    const tools = toolCtx.get('tools') || toolCtx.tools
    if (!tools?.register) return
    const textOutput = {
      schema: { type: 'object', additionalProperties: true },
      render: (_args, value) => [{ type: 'text', text: JSON.stringify(value, null, 2) }],
    }
    toolCtx.effect(() => tools.register({
      name: 'model_shift_status',
      description: '查看模型排班状态：此刻规则、最近切换目标、下次切换时间、探活结果、上次执行中被跳过会话及原因。',
      parameters: { type: 'object', properties: {}, additionalProperties: false },
      output: textOutput,
      async execute() {
        const snap = await snapshot()
        return plain({
          ok: true,
          localNow: snap.localNow,
          timeZone: snap.timeZone,
          enabled: snap.enabled,
          paused: snap.paused,
          current: snap.current,
          applied: snap.applied,
          nextSwitchAt: snap.nextSwitchAt,
          nextSwitchLocal: snap.nextSwitchAt ? stamp(snap.nextSwitchAt, snap.timeZone) : null,
          health: snap.health,
          lastError: snap.lastError,
          lastApply: snap.lastApply,
          planFallback: snap.planFallback,
          issues: snap.issues,
        })
      },
    }))

    toolCtx.effect(() => tools.register({
      name: 'model_shift_apply',
      description: '立即把模型排班当前档位应用到全部会话。可传 ruleId 强制切到指定规则；不传则按当前时刻匹配。',
      parameters: {
        type: 'object',
        properties: {
          ruleId: { type: 'string', description: '要强制切换到的规则 id，例如 deepseek-peak 或 deepseek-offpeak；留空则按当前时刻匹配。' },
        },
        additionalProperties: false,
      },
      output: textOutput,
      async execute(args) {
        const input = args && typeof args === 'object' ? args : {}
        const ruleId = typeof input.ruleId === 'string' && input.ruleId.trim() ? input.ruleId.trim() : undefined
        const result = await applyCurrent({ force: true, reason: 'tool', ruleId })
        return plain({ ok: true, result, applied: lastApplied, lastError })
      },
    }))
  })

  function currentTarget() {
    const settings = schedule()
    if (!settings.enabled || settings.paused) return null
    const rule = currentRule()
    if (!rule) return null
    return { rule, target: resolveTarget(rule) }
  }

  // Native model selectors append `model/selection` to the session log and
  // then persist that choice as DSH's default model. Observe the log to show a
  // temporary per-session override and restore the former default right after
  // DSH's queued write. The plugin's own selections are marked as expected.
  ctx.effect(() => ctx.on('session/event', (session, event) => {
    if (event?.type !== 'model/selection') return
    if (session?.header?.origin === 'subagent') return
    const id = String(session?.id || session?.header?.id || '')
    const next = event.data
    if (!id || !next || typeof next.provider !== 'string' || typeof next.model !== 'string') return
    const key = ruleKey(next)
    if (expectedSelections.get(id) === key) return
    const settings = schedule()
    const wasPinned = explicitPins.has(id)
    if (wasPinned) manualSelections.delete(id)
    if (!settings.enabled || settings.paused) {
      // A pinned session follows the model the user switches to, even while
      // automation is paused.
      if (wasPinned) explicitPins.set(id, key)
      return
    }
    const rule = currentRule(event.time || Date.now())
    if (!rule) {
      if (wasPinned) explicitPins.set(id, key)
      return
    }
    const targetKey = ruleKey(effectiveTargetFor(rule))
    if (wasPinned) {
      // The pinned session stays on whatever model the user is using. Choosing
      // the scheduled target again returns it to the schedule; any other model
      // becomes the new pinned model instead of a one-off override.
      if (key === targetKey) explicitPins.delete(id)
      else explicitPins.set(id, key)
      queueDefaultRestore()
      return
    }
    if (key === targetKey) manualSelections.delete(id)
    else {
      manualSelections.set(id, {
        key,
        selection: { provider: next.provider, model: next.model, ...(next.reasoningEffort ? { reasoningEffort: next.reasoningEffort } : {}) },
        at: Date.now(),
        ruleId: rule.id,
      })
    }
    queueDefaultRestore()
  }))

  /**
   * New and resumed sessions pick the current slot here. `agent/created` is
   * serial and awaited before creation resolves, so the first step already
   * uses the scheduled model without touching the profile default.
   */
  ctx.effect(() => ctx.on('agent/created', async (payload) => {
    const agent = payload && payload.agent
    if (!agent) return
    const picked = currentTarget()
    if (!picked) return
    try {
      const session = sessionOf(agent)
      if (session?.header?.origin === 'subagent') return
      const id = String(agent.id)
      if (explicitPins.has(id)) return
      let target = picked.target
      let usedRuleFallback = false
      const cached = routeHealth.get(ruleKey(target))
      if (cached && !cached.ok) {
        const usable = picked.rule.fallbacks.find((candidate) => routeHealth.get(ruleKey(candidate))?.ok)
        if (usable) {
          target = { provider: usable.provider, model: usable.model }
          usedRuleFallback = true
        }
      }
      let usedOfficialFallback = false
      let planFallbackInfo = null
      if (!usedRuleFallback && schedule().officialFallback === true) {
        planFallbackInfo = await resolvePlanFallback()
        if (disposed) return
        const official = planFallbackInfo.enabled && planFallbackInfo.active ? planFallbackInfo.fallbackTarget : null
        if (official && ruleKey(official) !== ruleKey(picked.target)
          && routeHealth.get(ruleKey(official))?.ok !== false) {
          target = { ...official }
          usedOfficialFallback = true
        }
      }
      if (!usedRuleFallback && !usedOfficialFallback && cached && !cached.ok) return
      if (!schedule().enabled || schedule().paused) return
      if (!agent.model?.select) return
      selectAsPlugin(agent, id, target)
      appliedTo.set(id, ruleKey(target))
      manualSelections.delete(id)
      if (usedOfficialFallback) {
        console.log(`${LOG} 新会话 ${id.slice(-8)}：「${picked.rule.label}」套餐账号不可用（${planFallbackInfo?.planId || '未知套餐'}），改用官方 DeepSeek ${ruleKey(target)}`)
      }
    } catch (error) {
      console.warn(`${LOG} 新会话应用排班失败：${message(error)}`)
    }
  }))

  // Desktop mounts the web server after some plugins activate, so wait for the
// service instead of sampling it during apply().
  ctx.inject(['webServer'], (webCtx) => {
    const server = webCtx.get('webServer') || webCtx.webServer
    if (!server?.register) {
      console.warn(`${LOG} 未找到 webServer，Web 面板不可用（Host 逻辑仍运行）`)
      return
    }
    webCtx.effect(() => server.register({
      kind: 'prefix',
      path: ROUTE_PREFIX,
      handler: handleHttp,
      auth: 'required',
    }))
    console.log(`${LOG} 已挂载 ${ROUTE_PREFIX}`)
  })

  ctx.effect(() => () => {
    disposed = true
    generation += 1
    if (timer) clearInterval(timer)
  })

  restartTimer()
  const startup = setTimeout(() => {
    repairActiveDefault()
    applyCurrent({ force: true, reason: 'startup' }).catch((error) => {
      lastError = message(error)
      console.warn(`${LOG} 启动对齐失败：${message(error)}`)
    })
  }, 800)
  if (typeof startup.unref === 'function') startup.unref()
  ctx.effect(() => () => clearTimeout(startup))
}
