/**
 * Pure scheduling engine for model-shift.
 * No Cordis, no Node APIs: usable from the Host plugin and from node --test.
 */

import { deepseekOfficialPeriod } from './deepseek-calendar.js'
import { DEFAULT_TIME_ZONE, localParts } from './time.js'

export { DEFAULT_TIME_ZONE, localParts }

export const DEEPSEEK_TIME_MODES = Object.freeze(['deepseek-peak', 'deepseek-offpeak'])
export const DEEPSEEK_ACCOUNT_PROVIDER = 'deepseek-account'
export const DEEPSEEK_API_PROVIDER = 'deepseek-official'

/**
 * Prefer DeepSeek's account-authenticated route whenever it is registered.
 * Otherwise use the API-key route. Providers may be ids or catalog entries.
 */
export function preferredDeepSeekProvider(providers) {
  const ids = new Set()
  for (const provider of providers || []) {
    if (typeof provider === 'string') ids.add(provider)
    else if (provider && typeof provider.provider === 'string') ids.add(provider.provider)
    else if (provider && typeof provider.id === 'string') ids.add(provider.id)
  }
  return ids.has(DEEPSEEK_ACCOUNT_PROVIDER) ? DEEPSEEK_ACCOUNT_PROVIDER : DEEPSEEK_API_PROVIDER
}

export function parseHHMM(text) {
  if (typeof text !== 'string') return null
  const match = /^(\d{1,2}):(\d{2})$/.exec(text.trim())
  if (!match) return null
  const hour = Number(match[1])
  const minute = Number(match[2])
  if (hour > 23 || minute > 59) return null
  return hour * 60 + minute
}

export function formatHHMM(minutes) {
  const total = ((minutes % 1440) + 1440) % 1440
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`
}

/** Inclusive start, exclusive end; start > end crosses midnight. */
export function inWindow(minutes, start, end) {
  if (start === end) return false
  if (start < end) return minutes >= start && minutes < end
  return minutes >= start || minutes < end
}

function isDeepSeekTimeMode(mode) {
  return mode === 'deepseek-peak' || mode === 'deepseek-offpeak'
}

function selectEnabledRule(enabled, nowMs, timeZone) {
  let local
  let period
  for (const rule of enabled) {
    if (isDeepSeekTimeMode(rule.timeMode)) {
      if (period === undefined) period = deepseekOfficialPeriod(nowMs)
      if (rule.timeMode === `deepseek-${period}`) return rule
    } else {
      if (local === undefined) local = localParts(nowMs, timeZone)
      if (rule.days.includes(local.weekday)
        && rule.windows.some((window) => inWindow(local.minutes, window.startMin, window.endMin))) return rule
    }
  }
  return enabled[0] || null
}

/**
 * First enabled rule matching one instant; otherwise the first enabled rule.
 * Custom rules use `timeZone`; DeepSeek official modes always use Beijing time.
 */
export function matchRuleAt(rules, nowMs, timeZone = DEFAULT_TIME_ZONE) {
  const enabled = normalizeRules(rules).filter((rule) => rule.enabled)
  return selectEnabledRule(enabled, nowMs, timeZone)
}

/**
 * Compatibility helper for evaluating custom rules at an already split local
 * weekday/minute. Official modes need a date and therefore require matchRuleAt.
 */
export function matchRule(rules, weekday, minutes) {
  const enabled = normalizeRules(rules).filter((rule) => rule.enabled)
  for (const rule of enabled) {
    if (isDeepSeekTimeMode(rule.timeMode)) continue
    if (!rule.days.includes(weekday)) continue
    if (rule.windows.some((window) => inWindow(minutes, window.startMin, window.endMin))) return rule
  }
  return enabled[0] || null
}

/**
 * ms timestamp of the next minute whose rule differs from the current one, or null.
 * Minute-precise scan over 16 days. Weekly custom rules and the bundled
 * official-holiday bridges always produce a change inside that horizon when
 * one exists; minute steps also catch windows shorter than 15 minutes.
 */
export function nextSwitchAt(rules, nowMs, timeZone = DEFAULT_TIME_ZONE) {
  const enabled = normalizeRules(rules).filter((rule) => rule.enabled)
  if (!enabled.length) return null
  const currentId = selectEnabledRule(enabled, nowMs, timeZone)?.id ?? null
  const minute = 60_000
  const end = nowMs + 16 * 24 * 60 * minute
  for (let probe = Math.floor(nowMs / minute) * minute + minute; probe <= end; probe += minute) {
    const nextId = selectEnabledRule(enabled, probe, timeZone)?.id ?? null
    if (nextId !== currentId) return probe
  }
  return null
}

export function ruleKey(rule) {
  return rule ? `${rule.provider}/${rule.model}` : ''
}

/** Normalize one rule; returns null when it cannot be used at all. */
export function normalizeRule(input, index) {
  if (!input || typeof input !== 'object') return null
  const provider = typeof input.provider === 'string' ? input.provider.trim() : ''
  const model = typeof input.model === 'string' ? input.model.trim() : ''
  if (!provider || !model) return null
  const timeMode = isDeepSeekTimeMode(input.timeMode) ? input.timeMode : 'custom'
  const days = timeMode === 'custom' && Array.isArray(input.days)
    ? [...new Set(input.days.map(Number).filter((day) => Number.isInteger(day) && day >= 0 && day <= 6))].sort()
    : []
  if (timeMode === 'custom' && !days.length) return null
  const windows = []
  if (timeMode === 'custom') {
    for (const window of Array.isArray(input.windows) ? input.windows : []) {
      const startMin = parseHHMM(window?.start)
      const endMin = parseHHMM(window?.end)
      if (startMin === null || endMin === null) continue
      if (startMin === endMin) continue
      windows.push({ start: formatHHMM(startMin), end: formatHHMM(endMin), startMin, endMin })
    }
    if (!windows.length) return null
  }
  const fallbacks = []
  for (const fallback of Array.isArray(input.fallbacks) ? input.fallbacks : []) {
    const fp = typeof fallback?.provider === 'string' ? fallback.provider.trim() : ''
    const fm = typeof fallback?.model === 'string' ? fallback.model.trim() : ''
    if (fp && fm) fallbacks.push({ provider: fp, model: fm })
  }
  return {
    id: typeof input.id === 'string' && input.id.trim() ? input.id.trim() : `rule-${index + 1}`,
    label: typeof input.label === 'string' && input.label.trim() ? input.label.trim() : `规则 ${index + 1}`,
    enabled: input.enabled !== false,
    timeMode,
    days,
    windows,
    provider,
    model,
    reasoningEffort: typeof input.reasoningEffort === 'string' && input.reasoningEffort.trim()
      ? input.reasoningEffort.trim()
      : undefined,
    fallbacks,
  }
}

export function normalizeRules(rules) {
  const out = []
  const seen = new Set()
  for (const [index, rule] of (Array.isArray(rules) ? rules : []).entries()) {
    const normalized = normalizeRule(rule, index)
    if (!normalized) continue
    let id = normalized.id
    let suffix = 2
    while (seen.has(id)) id = `${normalized.id}-${suffix++}`
    seen.add(id)
    out.push({ ...normalized, id })
  }
  return out
}

/**
 * Make each rule start where the previous rule ends, so the schedule has no
 * blank gaps between adjacent rules. Only the first window's start moves; extra
 * windows inside one rule keep their own times.
 */
export function chainRuleWindows(rules) {
  for (let index = 1; index < rules.length; index += 1) {
    const previous = rules[index - 1]
    const current = rules[index]
    if (previous.timeMode !== 'custom' || current.timeMode !== 'custom') continue
    if (!previous.windows.length || !current.windows.length) continue
    const previousEnd = previous.windows[previous.windows.length - 1].end
    const previousEndMin = parseHHMM(previousEnd)
    if (previousEndMin === null) continue
    if (current.windows[0].start === previousEnd) continue
    current.windows[0] = { ...current.windows[0], start: previousEnd, startMin: previousEndMin }
  }
  return rules
}

export function defaultSchedule(options = {}) {
  const deepSeekProvider = (typeof options === 'string' ? options : options.deepSeekProvider)
    || DEEPSEEK_API_PROVIDER
  return {
    version: 2,
    // Deliberately opt-in: the sample routes are common DeepSeek setups, but
    // installing a plugin must not silently move live sessions before the
    // user has reviewed and enabled them.
    enabled: false,
    paused: false,
    timeZone: DEFAULT_TIME_ZONE,
    tickSeconds: 20,
    probeOnSwitch: true,
    guardContextWindow: true,
    chainWindows: true,
    officialFallback: false,
    rules: [
      {
        id: 'deepseek-peak',
        label: 'DeepSeek 官方忙时',
        enabled: true,
        timeMode: 'deepseek-peak',
        days: [],
        windows: [],
        provider: 'volcengine',
        model: 'deepseek-v4.1-flash',
        fallbacks: [],
      },
      {
        id: 'deepseek-offpeak',
        label: 'DeepSeek 官方闲时',
        enabled: true,
        timeMode: 'deepseek-offpeak',
        days: [],
        windows: [],
        provider: deepSeekProvider === DEEPSEEK_ACCOUNT_PROVIDER ? DEEPSEEK_ACCOUNT_PROVIDER : DEEPSEEK_API_PROVIDER,
        model: 'deepseek-flash',
        fallbacks: [],
      },
    ],
  }
}

/** Merge a stored document over the defaults; returns { schedule, issues }. */
export function normalizeSchedule(input, options = {}) {
  const base = defaultSchedule(options)
  const source = input && typeof input === 'object' ? input : {}
  const issues = []
  const chainWindows = source.chainWindows !== false
  const rules = normalizeRules(source.rules)
  const suppliedRules = Array.isArray(source.rules)
  const fellBackToDefaults = !rules.length && suppliedRules
  if (fellBackToDefaults) {
    issues.push('没有可用规则（每条规则都需要 provider、model，以及自定义星期/时段或 DeepSeek 官方时段），已回退到默认两条规则。')
  } else if (suppliedRules && rules.length < source.rules.length) {
    issues.push(`已忽略 ${source.rules.length - rules.length} 条不完整规则。`)
  }
  if (chainWindows && rules.length) chainRuleWindows(rules)
  const tickSeconds = Number(source.tickSeconds)
  let timeZone = base.timeZone
  if (typeof source.timeZone === 'string' && source.timeZone.trim()) {
    const candidate = source.timeZone.trim()
    try {
      new Intl.DateTimeFormat('en-US', { timeZone: candidate }).format()
      timeZone = candidate
    } catch {
      issues.push(`无效时区“${candidate}”，已回退到 ${base.timeZone}。`)
    }
  }
  return {
    schedule: {
      version: 2,
      // Never turn on fallback sample routes because the user's rule list was invalid.
      enabled: fellBackToDefaults ? false : typeof source.enabled === 'boolean' ? source.enabled : base.enabled,
      paused: source.paused === true,
      timeZone,
      tickSeconds: Number.isFinite(tickSeconds) ? Math.min(3600, Math.max(5, Math.round(tickSeconds))) : base.tickSeconds,
      probeOnSwitch: source.probeOnSwitch !== false,
      guardContextWindow: source.guardContextWindow !== false,
      chainWindows,
      officialFallback: source.officialFallback === true,
      rules: rules.length ? rules.map(toStoredRule) : base.rules,
    },
    issues,
  }
}

function toStoredRule(rule) {
  const out = {
    id: rule.id,
    label: rule.label,
    enabled: rule.enabled,
    timeMode: rule.timeMode,
    days: rule.days,
    windows: rule.windows.map((window) => ({ start: window.start, end: window.end })),
    provider: rule.provider,
    model: rule.model,
    fallbacks: rule.fallbacks,
  }
  if (rule.reasoningEffort) out.reasoningEffort = rule.reasoningEffort
  return out
}

export function describeRule(rule) {
  if (!rule) return '无规则'
  return `${rule.label}（${rule.provider}/${rule.model}）`
}

/**
 * Decide what one live session should do for the current schedule rule.
 *
 * - An explicit pin (the user chose a model in the plugin's own panel) keeps
 *   that session away from the schedule across slot boundaries.
 * - A manual change made in the harness UI is respected for the rest of the
 *   current slot only; crossing into another slot re-asserts the schedule.
 */
export function decideSessionAction(input) {
  const currentKey = input.current ? `${input.current.provider}/${input.current.model}` : null
  const targetKey = input.target ? `${input.target.provider}/${input.target.model}` : null

  if (input.explicitKey) {
    if (currentKey === input.explicitKey) return { action: 'keep', reason: '面板显式钉住，保留你的选择' }
    return { action: 'proceed', dropExplicit: true }
  }
  if (input.manualKey) {
    if (!input.slotChanged && currentKey === input.manualKey) {
      return { action: 'keep', reason: '本档内被手动改过，保留用户选择' }
    }
    return { action: 'proceed' }
  }
  // Host callers that observe model/selection pass manualKnown: true, so an
  // expired override cannot be mistaken for a new manual choice here.
  if (input.manualKnown !== true
    && !input.slotChanged
    && currentKey
    && input.previous
    && currentKey !== input.previous
    && currentKey !== targetKey) {
    return { action: 'keep', reason: '本档内被手动改过，保留用户选择' }
  }
  return { action: 'proceed' }
}
