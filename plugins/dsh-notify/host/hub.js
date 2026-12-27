/**
 * Notification hub: turns Host events that require the user into semantic
 * notifications, decides whether to raise them, routes them to the channels
 * registered through its service, and keeps a short in-memory trace of how
 * each one was assembled and delivered.
 *
 * Approvals and structured questions are observed on their answerer waterfalls
 * (prepended, and always delegated through `next()`), so notification never
 * changes what the user sees or decides. Relay is not mentioned here: optional
 * link providers lend channel-specific addresses through the service API.
 */

import { basename } from 'node:path'
import { hostname } from 'node:os'
import { randomUUID } from 'node:crypto'
import { isRouted } from './notify-config.js'
import { DEFAULT_TITLE_TEMPLATE, describeNotification, renderTemplate, sampleVars } from './messages.js'
import { errorMessage, sessionIdOf, truncate } from './util.js'
import { isReviewService, REVIEW_SERVICE } from './review.js'

const HOST_NAME = hostname()

/** Name under which the hub's registration API is provided to other plugins. */
export const NOTIFY_SERVICE = 'notify'

/** Opening of the audit reason auto-review writes when it asks the user to override a denial. */
const REVIEW_REASON_PREFIX = 'Auto review denied tool "'

/** Opening of the audit reason a sandbox escalation writes. */
const ESCALATION_REASON_PREFIX = 'escalate sandbox to '

/** Notification traces retained for the settings page (memory only). */
const RECENT_LIMIT = 50

/** Log a rate-limit warning at most this often per channel. */
const RATE_WARN_INTERVAL_MS = 60_000

/**
 * Format a timestamp for the `{time}` placeholder.
 * @param {Date} date - instant to show.
 * @returns {string} local `YYYY-MM-DD HH:mm`.
 */
function formatTime(date) {
  const pad = value => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

function clone(value) {
  return JSON.parse(JSON.stringify(value))
}

/** Notification hub owned by one plugin activation. */
export class NotificationHub {
  /**
   * @param {import('@deepseek-ai/cordis').Context} ctx - Host plugin context.
   * @param {object} config - resolved hub configuration.
   */
  constructor(ctx, config) {
    this.ctx = ctx
    this.config = config
    this.disposed = false
    this.pending = new Map()
    this.idleTimers = new Map()
    this.timers = new Set()
    this.lastIdleTurn = new Map()
    this.dedupe = new Map()
    this.channels = new Map()
    this.linkProviders = new Map()
    this.channelRate = new Map()
    this.lastRateWarningAt = new Map()
    this.recent = []
    this.last = null
    this.counters = { raised: 0, delivered: 0, partial: 0, failed: 0, blocked: 0 }
    this.disposers = []
    this.reviewService = undefined
    this.service = {
      protocol: 1,
      registerChannel: channel => this.registerChannel(channel),
      registerLinkProvider: provider => this.registerLinkProvider(provider),
      channels: () => this.channelsSummary(),
      routes: () => this.routesSnapshot(),
      preview: (kind, vars) => this.preview(kind, vars),
    }
  }

  /** Subscribe to the events notifications are built from and publish the service. */
  install() {
    this.disposers.push(this.ctx.on('approval/request', this.onApproval, { prepend: true }))
    this.disposers.push(this.ctx.on('user-questions/request', this.onQuestion, { prepend: true }))
    this.disposers.push(this.ctx.on('agent/status', this.onStatus))
    this.disposers.push(this.ctx.on('agent/error', this.onError))
    this.disposers.push(this.ctx.on('agent/disposed', this.onDisposed))
    this.ctx.provide(NOTIFY_SERVICE, this.service)
    this.ctx.logger.info(`notify: active (${this.config.enabled ? 'enabled' : 'disabled'}; channels: ${[...this.channels.keys()].join(', ') || 'none'})`)
  }

  /** Drop timers, listeners, registrations, and per-session memory. */
  dispose() {
    if (this.disposed) return
    this.disposed = true
    for (const timer of this.idleTimers.values()) clearTimeout(timer)
    this.idleTimers.clear()
    for (const timer of this.timers) clearTimeout(timer)
    this.timers.clear()
    for (const dispose of this.disposers) {
      try { dispose() } catch (error) { this.ctx.logger.warn(`notify: listener disposal failed: ${errorMessage(error)}`) }
    }
    this.disposers = []
    this.pending.clear()
    this.lastIdleTurn.clear()
    this.dedupe.clear()
    this.channels.clear()
    this.linkProviders.clear()
    this.channelRate.clear()
    this.reviewService = undefined
  }

  /**
   * Register a notification channel. The returned disposer unregisters only
   * this channel instance, which makes reloading one channel component safe.
   * @param {{ id: string, label?: string, deliver: (notification: object) => Promise<object>, preview?: (notification: object) => object }} channel - channel adapter.
   * @returns {() => void} disposer.
   */
  registerChannel(channel) {
    if (typeof channel?.id !== 'string' || !/^[a-z0-9][a-z0-9-]{0,63}$/.test(channel.id)) {
      throw new Error('notify: channel id must contain lowercase letters, digits or hyphens')
    }
    if (typeof channel.deliver !== 'function') throw new Error(`notify: channel ${channel.id} has no deliver function`)
    if (this.channels.has(channel.id)) throw new Error(`notify: channel ${channel.id} is already registered`)
    this.channels.set(channel.id, channel)
    this.ctx.logger.info(`notify: channel registered: ${channel.id}`)
    return () => {
      if (this.channels.get(channel.id) === channel) {
        this.channels.delete(channel.id)
        this.channelRate.delete(channel.id)
        this.lastRateWarningAt.delete(channel.id)
      }
    }
  }

  /**
   * Register an optional link provider, e.g. the relay plugin offering a
   * one-click session address. A provider failure never blocks delivery.
   * @param {{ id: string, label?: string, linkFor: (notification: object) => Promise<{url:string}|undefined> }} provider - link provider.
   * @returns {() => void} disposer.
   */
  registerLinkProvider(provider) {
    if (typeof provider?.id !== 'string' || !/^[a-z0-9][a-z0-9-]{0,63}$/.test(provider.id)) {
      throw new Error('notify: link provider id must contain lowercase letters, digits or hyphens')
    }
    if (typeof provider.linkFor !== 'function') throw new Error(`notify: link provider ${provider.id} has no linkFor function`)
    if (this.linkProviders.has(provider.id)) throw new Error(`notify: link provider ${provider.id} is already registered`)
    this.linkProviders.set(provider.id, provider)
    return () => {
      if (this.linkProviders.get(provider.id) === provider) this.linkProviders.delete(provider.id)
    }
  }

  /** Replace the effective hub configuration without restarting the runtime. */
  applyConfig(config) {
    this.config = config
  }

  /** Registered channel summaries for the settings page. */
  channelsSummary() {
    return [...this.channels.values()].map(channel => ({
      id: channel.id,
      label: channel.label ?? channel.id,
      maxPerMinute: Number.isFinite(channel.maxPerMinute) ? channel.maxPerMinute : null,
    }))
  }

  /** Configured and effective per-channel routing. */
  routesSnapshot() {
    const channels = this.channelsSummary()
    return {
      channels,
      routes: Object.fromEntries(channels.map(channel => [
        channel.id,
        Object.fromEntries(Object.entries(this.config.routes?.[channel.id] ?? {}).map(([kind, enabled]) => [kind, enabled !== false])),
      ])),
      providers: [...this.linkProviders.values()].map(provider => ({ id: provider.id, label: provider.label ?? provider.id })),
    }
  }

  /** Whether at least one registered channel is routed for an event family. */
  hasRoute(kind) {
    return [...this.channels.keys()].some(id => isRouted(this.config, id, kind))
  }

  /** Runtime counters, registered channels, and recent traces for the settings page. */
  statusSnapshot() {
    return {
      enabled: this.config.enabled,
      channels: this.channelsSummary(),
      providers: [...this.linkProviders.values()].map(provider => ({ id: provider.id, label: provider.label ?? provider.id })),
      counters: { ...this.counters },
      last: this.last === null ? null : clone(this.last),
      recent: clone(this.recent),
    }
  }

  // -- events -------------------------------------------------------------

  /** Observe one approval without claiming it; always delegate the decision. */
  onApproval = (request, next) => {
    const sessionId = sessionIdOf(request.agent)
    if (sessionId === undefined) return next()
    this.pendingOf(sessionId).approvals += 1
    let settled = false
    const settle = () => {
      if (settled) return
      settled = true
      this.settlePending(sessionId, 'approvals')
    }
    let result
    try {
      result = next()
    } catch (error) {
      try { this.announceApproval(request, sessionId) } catch (caught) { this.ctx.logger.warn(`notify: approval notification failed: ${errorMessage(caught)}`) }
      settle()
      throw error
    }
    // Announce after calling next() so a downstream auto-review-feedback
    // handler has already staged the review before the notification reads it.
    try { this.announceApproval(request, sessionId) } catch (error) { this.ctx.logger.warn(`notify: approval notification failed: ${errorMessage(error)}`) }
    if (typeof result?.then === 'function') result.then(settle, settle)
    else settle()
    return result
  }

  /** Observe one structured question without claiming it. */
  onQuestion = (request, next) => {
    const sessionId = sessionIdOf(request.agent)
    if (sessionId === undefined) return next()
    this.pendingOf(sessionId).questions += 1
    let settled = false
    const settle = () => {
      if (settled) return
      settled = true
      this.settlePending(sessionId, 'questions')
    }
    try { this.announceQuestion(request, sessionId) } catch (error) { this.ctx.logger.warn(`notify: question notification failed: ${errorMessage(error)}`) }
    let result
    try {
      result = next()
    } catch (error) {
      settle()
      throw error
    }
    if (typeof result?.then === 'function') result.then(settle, settle)
    else settle()
    return result
  }

  /** Start or cancel the finished-session timer with the agent's running state. */
  onStatus = ({ agent, status }) => {
    const sessionId = sessionIdOf(agent)
    if (sessionId === undefined) return
    if (status !== 'idle') {
      this.clearIdleTimer(sessionId)
      return
    }
    this.scheduleIdle(agent, sessionId)
  }

  /** Raise a failed-run notification once per event position. */
  onError = ({ agent, turn, step, error }) => {
    const sessionId = sessionIdOf(agent)
    if (sessionId === undefined) return
    const vars = {
      ...this.sessionVars(agent.session),
      turn,
      error: truncate(errorMessage(error), 300),
    }
    // The same failure also reaches `idle`; do not send both notifications.
    if (this.config.enabled && this.eligible(agent.session) && this.hasRoute('error')) this.lastIdleTurn.set(sessionId, turn)
    void this.dispatch('error', vars, `error:${sessionId}:${turn}:${step}`, {
      session: agent.session,
      target: { sessionId, callId: '', turn, step },
    })
  }

  /** Forget per-session state that only the live agent could still need. */
  onDisposed = ({ agent }) => {
    const sessionId = sessionIdOf(agent)
    if (sessionId === undefined) return
    this.clearIdleTimer(sessionId)
    this.pending.delete(sessionId)
    this.lastIdleTurn.delete(sessionId)
  }

  // -- notification sources ----------------------------------------------

  /**
   * Classify and raise an approval request.
   * @param {object} request - approval request event.
   * @param {string} sessionId - requesting session.
   */
  announceApproval(request, sessionId) {
    const tool = typeof request.toolName === 'string' ? request.toolName : 'tool'
    const classified = classifyApproval(request, this.config.messageLocale)
    const callId = request.callId === undefined ? tool : String(request.callId)
    const vars = {
      ...this.sessionVars(request.agent?.session),
      tool,
      reason: classified.reason,
      mode: classified.mode ?? '',
    }
    const dedupeKey = `approval:${sessionId}:${callId}`
    if (classified.kind === 'review' && request.callId !== undefined) {
      void this.announceReviewApproval(vars, dedupeKey, sessionId, String(request.callId), request.agent?.session)
      return
    }
    void this.dispatch(classified.kind, vars, dedupeKey, {
      session: request.agent?.session,
      target: { sessionId, callId: String(callId), requestKind: classified.kind },
    })
  }

  /**
   * Raise one review with the translation auto-review-feedback owns. Falling
   * back to the reviewer's original text keeps notifications independent of
   * the sibling plugin's availability and translation result.
   */
  async announceReviewApproval(vars, dedupeKey, sessionId, callId, session) {
    try {
      const review = await this.reviewReason(sessionId, callId)
      if (review.skip) return
      await this.dispatch('review', review.reason === undefined ? vars : { ...vars, reason: review.reason }, dedupeKey, {
        session,
        target: { sessionId, callId, requestKind: 'review' },
      })
    } catch (error) {
      this.ctx.logger.warn(`notify: approval notification failed: ${errorMessage(error)}`)
    }
  }

  /**
   * Ask auto-review-feedback for the reviewer reason in the push language.
   * @param {string} sessionId - pending session.
   * @param {string} callId - pending tool call.
   * @returns {Promise<{ reason: string | undefined, skip: boolean }>} translated reason and whether the review was already answered.
   */
  async reviewReason(sessionId, callId) {
    const service = this.ctx.get(REVIEW_SERVICE)
    if (!isReviewService(service)) return { reason: undefined, skip: false }
    this.reviewService = service
    const id = String(sessionId)
    const call = String(callId)
    const pending = service.describe(id, call) !== undefined
    if (typeof service.translation === 'function') {
      const target = this.config.messageLocale === 'en' ? 'en' : 'zh-CN'
      try {
        const view = await service.translation(id, call, target)
        if (pending && service.describe(id, call) === undefined) return { reason: undefined, skip: true }
        if (view?.status === 'ok' && typeof view.text === 'string' && view.text.trim() !== '') {
          return { reason: truncate(view.text, 600), skip: false }
        }
      } catch (error) {
        this.ctx.logger.warn(`notify: review translation failed: ${errorMessage(error)}`)
      }
      return { reason: undefined, skip: false }
    }
    return { reason: undefined, skip: false }
  }

  /**
   * Raise a structured question.
   * @param {object} request - user-questions request event.
   * @param {string} sessionId - asking session.
   */
  announceQuestion(request, sessionId) {
    const questions = Array.isArray(request.questions) ? request.questions : []
    const first = questions[0] ?? {}
    const question = truncate(typeof first.question === 'string' ? first.question : '', 300)
    const requestDetail = truncate(typeof first.detail === 'string' ? first.detail : '', 200)
    const callId = request.wait?.callId
    const key = callId === undefined
      ? `question:${sessionId}:${questions.map(item => item?.id ?? '').join(',')}`
      : `question:${sessionId}:${String(callId)}`
    void this.dispatch('question', {
      ...this.sessionVars(request.agent?.session),
      question,
      questionCount: questions.length,
      requestDetail,
    }, key, {
      session: request.agent?.session,
      target: { sessionId, callId: callId === undefined ? '' : String(callId), requestKind: 'question' },
    })
  }

  /** Arm the delayed finished-session check for an idle agent. */
  scheduleIdle(agent, sessionId) {
    if (!this.config.enabled || !this.hasRoute('idle')) return
    if (this.idleTimers.has(sessionId)) return
    if (!this.eligible(agent.session)) return
    const delay = this.config.idleDelayMs
    const timer = setTimeout(() => {
      this.idleTimers.delete(sessionId)
      try {
        this.checkIdle(sessionId)
      } catch (error) {
        this.ctx.logger.warn(`notify: finished-session check failed: ${errorMessage(error)}`)
      }
    }, delay)
    timer.unref?.()
    this.idleTimers.set(sessionId, timer)
  }

  /** Decide whether the idle session is really waiting for the user, then notify. */
  checkIdle(sessionId) {
    if (this.disposed) return
    const agents = this.ctx.get('agents')
    const agent = agents?.get?.(sessionId)
    if (agent === undefined || agent.status !== 'idle') return
    const vars = this.sessionVars(agent.session)
    const pending = this.pending.get(sessionId)
    if (pending !== undefined && pending.approvals + pending.questions > 0) {
      this.recordBlocked('idle', vars, 'pending-request')
      return
    }
    const goal = this.goalOf(agent)
    // An armed active goal queues its next round by itself; that is not an end.
    if (goal !== undefined && goal.phase === 'active' && goal.activation === 'armed') {
      this.recordBlocked('idle', vars, 'goal-active')
      return
    }
    let boundary
    try {
      boundary = agents.turnBoundaryOf?.(agent.session)
    } catch {
      boundary = undefined
    }
    if (boundary !== undefined && boundary !== null && boundary.openTurnStartSeq !== null) {
      this.recordBlocked('idle', vars, 'turn-open')
      return
    }
    const inbox = agent.inbox
    if ((inbox?.nextTurn?.length ?? 0) > 0 || (inbox?.nextStep?.length ?? 0) > 0) {
      this.recordBlocked('idle', vars, 'input-queued')
      return
    }
    const turn = boundary?.lastTurn ?? 0
    if (turn === 0) return
    if (this.lastIdleTurn.get(sessionId) === turn) {
      this.recordBlocked('idle', vars, 'duplicate-turn')
      return
    }
    this.lastIdleTurn.set(sessionId, turn)
    void this.dispatch('idle', {
      ...vars,
      turn,
      goal: goal?.objective ?? '',
      goalPhase: goal?.phase ?? '',
      goalReason: goal?.blockedReason?.message ?? '',
    }, `idle:${sessionId}:${turn}`, {
      session: agent.session,
      target: { sessionId, turn },
    })
  }

  // -- composition and delivery -------------------------------------------

  /**
   * Compose the semantic notification and resolve optional links.
   * @param {string} kind - event family.
   * @param {Record<string, unknown>} vars - event variables.
   * @param {{ target?: object, test?: boolean }} options - composition options.
   * @returns {Promise<object>} notification passed to channels.
   */
  async compose(kind, vars, options = {}) {
    const at = Date.now()
    const locale = this.config.messageLocale === 'en' ? 'en' : 'zh'
    const semantic = describeNotification(kind, vars, locale)
    const sessionId = typeof vars.sessionId === 'string' ? vars.sessionId : ''
    const notification = {
      id: randomUUID(),
      kind,
      at,
      locale,
      source: options.test === true ? 'test' : 'event',
      sessionId,
      sessionTitle: String(vars.sessionTitle ?? ''),
      target: { sessionId, ...(options.target ?? {}) },
      kindLabel: semantic.kindLabel,
      detail: semantic.detail,
      vars: semantic.vars,
      title: truncate(renderTemplate(DEFAULT_TITLE_TEMPLATE, semantic.vars), 200) || semantic.kindLabel,
      body: semantic.detail,
      links: {},
    }
    for (const provider of this.linkProviders.values()) {
      try {
        const link = await provider.linkFor(notification)
        if (typeof link?.url === 'string' && link.url !== '') {
          notification.links[provider.id] = { url: link.url, ...(typeof link.label === 'string' ? { label: link.label } : {}) }
        }
      } catch (error) {
        this.ctx.logger.warn(`notify: link provider ${provider.id} failed: ${errorMessage(error)}`)
      }
    }
    return notification
  }

  /**
   * Preview the semantic notification and every registered channel's view
   * without sending anything.
   * @param {string} [kind] - event family to preview.
   * @param {Record<string, unknown>} [overrides] - optional sample variable overrides.
   * @returns {Promise<object>} preview document.
   */
  async preview(kind = 'review', overrides = {}) {
    const locale = this.config.messageLocale === 'en' ? 'en' : 'zh'
    const vars = { ...sampleVars(locale, formatTime(new Date()), HOST_NAME), ...(overrides ?? {}) }
    const notification = await this.compose(kind, vars, { test: true })
    return {
      kind,
      locale,
      notification: {
        kind: notification.kind,
        kindLabel: notification.kindLabel,
        title: notification.title,
        body: notification.body,
        detail: notification.detail,
        vars: notification.vars,
        target: notification.target,
        links: notification.links,
      },
      channels: [...this.channels.values()].map((channel) => {
        try {
          const rendered = typeof channel.preview === 'function' ? channel.preview(notification) : undefined
          return { id: channel.id, label: channel.label ?? channel.id, ok: true, ...rendered }
        } catch (error) {
          return { id: channel.id, label: channel.label ?? channel.id, ok: false, error: errorMessage(error) }
        }
      }),
    }
  }

  /** Send one test notification, bypassing the hub switch, routes and limits. */
  async sendTest(channelId) {
    if (channelId !== undefined && !this.channels.has(channelId)) {
      return { ok: false, error: 'no-channel' }
    }
    const locale = this.config.messageLocale === 'en' ? 'en' : 'zh'
    const vars = sampleVars(locale, formatTime(new Date()), HOST_NAME)
    const result = await this.dispatch('test', vars, `test:${randomUUID()}`, {
      test: true,
      ...(channelId === undefined ? {} : { channelId }),
    })
    return result.ok ? { ok: true } : { ok: false, error: result.error ?? 'delivery-failed' }
  }

  /**
   * Raise one notification through the whole pipeline.
   * @param {string} kind - event family.
   * @param {Record<string, unknown>} vars - event and session values.
   * @param {string} dedupeKey - identity of this occurrence.
   * @param {{ session?: object, target?: object, test?: boolean, channelId?: string }} [options] - pipeline options.
   * @returns {Promise<{ ok: boolean, trace: object, error?: string }>} delivery outcome.
   */
  async dispatch(kind, vars, dedupeKey, options = {}) {
    const at = Date.now()
    const trace = {
      id: randomUUID(),
      at,
      kind,
      source: options.test === true ? 'test' : 'event',
      sessionId: typeof vars?.sessionId === 'string' ? vars.sessionId : '',
      sessionTitle: String(vars?.sessionTitle ?? ''),
      status: 'pending',
      reason: null,
      channels: [],
      links: {},
      notification: null,
    }
    this.counters.raised += 1
    try {
      if (this.disposed) {
        trace.reason = 'disposed'
        return this.finish(trace, false)
      }
      if (options.test !== true) {
        if (!this.config.enabled) {
          trace.reason = 'disabled'
          return this.finish(trace, false)
        }
        if (!this.eligible(options.session)) {
          trace.reason = 'subagent'
          return this.finish(trace, false)
        }
        if (this.channels.size === 0) {
          trace.reason = 'no-channel'
          return this.finish(trace, false)
        }
        if (!this.hasRoute(kind)) {
          trace.reason = 'route-disabled'
          return this.finish(trace, false)
        }
        const now = Date.now()
        this.pruneState(now)
        if (this.dedupe.has(dedupeKey)) {
          trace.reason = 'duplicate'
          return this.finish(trace, false)
        }
        this.dedupe.set(dedupeKey, now)
      }

      let candidates = [...this.channels.values()]
      if (options.channelId !== undefined) candidates = candidates.filter(channel => channel.id === options.channelId)
      else if (options.test !== true) candidates = candidates.filter(channel => isRouted(this.config, channel.id, kind))
      if (candidates.length === 0) {
        trace.reason = 'no-channel'
        return this.finish(trace, false)
      }

      const notification = await this.compose(kind, vars, options)
      trace.notification = {
        title: notification.title,
        body: notification.body,
        detail: notification.detail,
        kindLabel: notification.kindLabel,
        target: notification.target,
        vars: notification.vars,
      }
      for (const [providerId, link] of Object.entries(notification.links)) trace.links[providerId] = link.url

      const results = await Promise.all(candidates.map(channel => this.deliverToChannel(channel, notification, options.test === true, at)))
      trace.channels = results
      const sent = results.filter(result => result.status === 'sent').length
      const failed = results.filter(result => result.status === 'failed').length
      const blocked = results.filter(result => result.status === 'blocked').length
      trace.status = sent > 0 ? (failed + blocked > 0 ? 'partial' : 'delivered') : (failed > 0 ? 'failed' : 'blocked')
      if (trace.status !== 'delivered') {
        trace.reason = results.find(result => result.status === 'failed')?.error
          ?? results.find(result => result.status === 'blocked')?.reason
          ?? 'failed'
      }
      return this.finish(trace, sent > 0)
    } catch (error) {
      trace.status = 'failed'
      trace.reason = errorMessage(error)
      this.ctx.logger.warn(`notify: could not deliver a ${kind} notification: ${trace.reason}`)
      return this.finish(trace, false)
    }
  }

  /** Deliver one notification to one channel, isolated from the other channels. */
  async deliverToChannel(channel, notification, isTest, at) {
    const base = { id: channel.id, label: channel.label ?? channel.id }
    if (!isTest && !this.allowRate(channel.id, channel.maxPerMinute, at)) {
      return { ...base, status: 'blocked', reason: 'rate-limited' }
    }
    try {
      const result = await channel.deliver(notification)
      const rendered = result?.rendered && typeof result.rendered === 'object' ? result.rendered : {}
      return {
        ...base,
        status: result?.ok === true ? 'sent' : 'failed',
        ...(result?.ok === true ? {} : { error: result?.error ?? 'delivery failed' }),
        ...(typeof rendered.title === 'string' ? { title: rendered.title } : {}),
        ...(typeof rendered.body === 'string' ? { body: rendered.body } : {}),
        ...(typeof rendered.url === 'string' && rendered.url !== '' ? { url: rendered.url } : {}),
      }
    } catch (error) {
      return { ...base, status: 'failed', error: errorMessage(error) }
    }
  }

  /** Sliding one-minute per-channel rate limit. */
  allowRate(channelId, limit, now) {
    if (!Number.isFinite(limit) || limit <= 0) return true
    const stamps = (this.channelRate.get(channelId) ?? []).filter(stamp => now - stamp < 60_000)
    if (stamps.length >= limit) {
      this.channelRate.set(channelId, stamps)
      if (now - (this.lastRateWarningAt.get(channelId) ?? 0) > RATE_WARN_INTERVAL_MS) {
        this.lastRateWarningAt.set(channelId, now)
        this.ctx.logger.warn(`notify: channel ${channelId} exceeded ${limit} notifications in a minute; dropping the rest`)
      }
      return false
    }
    stamps.push(now)
    this.channelRate.set(channelId, stamps)
    return true
  }

  /** Record one trace blocked before delivery. */
  recordBlocked(kind, vars, reason) {
    const at = Date.now()
    this.counters.raised += 1
    const trace = {
      id: randomUUID(),
      at,
      kind,
      source: 'event',
      sessionId: typeof vars?.sessionId === 'string' ? vars.sessionId : '',
      sessionTitle: String(vars?.sessionTitle ?? ''),
      status: 'blocked',
      reason,
      channels: [],
      links: {},
      notification: null,
    }
    this.finish(trace, false)
  }

  /** Store a finished trace and update the counters. */
  finish(trace, anySent) {
    if (trace.status === 'pending') trace.status = 'blocked'
    if (trace.status === 'delivered') this.counters.delivered += 1
    else if (trace.status === 'partial') this.counters.partial += 1
    else if (trace.status === 'failed') this.counters.failed += 1
    else this.counters.blocked += 1
    this.last = trace
    this.recent.unshift(trace)
    if (this.recent.length > RECENT_LIMIT) this.recent.length = RECENT_LIMIT
    return {
      ok: anySent,
      trace: clone(trace),
      ...(anySent ? {} : { error: trace.reason ?? 'delivery-failed' }),
    }
  }

  // -- helpers ------------------------------------------------------------

  /**
   * Whether a session belongs in the notification stream.
   * @param {object | undefined} session - event session.
   * @returns {boolean} true when its notifications are enabled.
   */
  eligible(session) {
    if (this.config.notifySubagents || session === undefined) return true
    const header = session.header
    if (header?.origin === 'subagent') return false
    return (header?.delegationDepth ?? 0) === 0
  }

  /** Session-derived placeholder values. */
  sessionVars(session) {
    const cwd = typeof session?.header?.cwd === 'string' ? session.header.cwd : ''
    let title = ''
    try {
      title = this.ctx.get('sessionTitle')?.get?.(session)?.title ?? ''
    } catch {
      title = ''
    }
    return {
      sessionId: typeof session?.id === 'string' ? session.id : '',
      sessionTitle: title || (cwd === '' ? 'DSH' : basename(cwd)),
      project: cwd === '' ? '' : basename(cwd),
      cwd,
      time: formatTime(new Date()),
      host: HOST_NAME,
    }
  }

  /** The live goal of an agent, when the goal service is composed. */
  goalOf(agent) {
    try {
      return this.ctx.get('goals')?.get?.(agent)
    } catch {
      return undefined
    }
  }

  /** Per-session pending counts. */
  pendingOf(sessionId) {
    let entry = this.pending.get(sessionId)
    if (entry === undefined) {
      entry = { approvals: 0, questions: 0 }
      this.pending.set(sessionId, entry)
    }
    return entry
  }

  /** Decrement one pending counter without going negative. */
  settlePending(sessionId, field) {
    const entry = this.pending.get(sessionId)
    if (entry === undefined) return
    entry[field] = Math.max(0, entry[field] - 1)
    if (entry.approvals === 0 && entry.questions === 0) this.pending.delete(sessionId)
  }

  /** Cancel one session's finished-session timer. */
  clearIdleTimer(sessionId) {
    const timer = this.idleTimers.get(sessionId)
    if (timer === undefined) return
    clearTimeout(timer)
    this.idleTimers.delete(sessionId)
  }

  /** Drop dedupe entries that can no longer suppress anything. */
  pruneState(now) {
    const window = Math.max(this.config.dedupeWindowMs, 1000)
    for (const [key, stamp] of this.dedupe) {
      if (now - stamp > window) this.dedupe.delete(key)
    }
  }
}

/**
 * Classify one approval request into the notification families.
 * @param {object} request - approval request event.
 * @param {'zh' | 'en'} locale - push copy language.
 * @returns {{ kind: 'review' | 'escalation' | 'approval', reason: string, mode?: string }} classification and human reason.
 */
export function classifyApproval(request, locale) {
  const raw = typeof request.reason === 'string' ? request.reason : ''
  const display = request.displayReason !== null && typeof request.displayReason === 'object'
    ? request.displayReason[locale] ?? request.displayReason.en
    : undefined

  if (raw.startsWith(REVIEW_REASON_PREFIX)) {
    const rest = raw.slice(REVIEW_REASON_PREFIX.length)
    const separator = rest.indexOf('":')
    const toolEnd = separator >= 0 ? separator : rest.indexOf('"')
    const tool = toolEnd >= 0 ? rest.slice(0, toolEnd) : ''
    const reviewer = separator >= 0 ? rest.slice(separator + 2).trim() : ''
    const fallback = tool === '' ? '' : `Auto review denied ${tool}`
    return { kind: 'review', reason: truncate(reviewer || display || fallback, 600) }
  }

  if (raw.startsWith(ESCALATION_REASON_PREFIX)) {
    const rest = raw.slice(ESCALATION_REASON_PREFIX.length)
    const separator = rest.indexOf(':')
    const mode = (separator >= 0 ? rest.slice(0, separator) : rest).trim()
    const justification = separator >= 0 ? rest.slice(separator + 1).trim() : ''
    return { kind: 'escalation', mode, reason: truncate(justification || display || '', 600) }
  }

  return { kind: 'approval', reason: truncate(display || raw || (typeof request.toolName === 'string' ? request.toolName : ''), 600) }
}
