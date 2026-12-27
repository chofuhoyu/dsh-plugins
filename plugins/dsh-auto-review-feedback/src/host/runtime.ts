/** Host runtime: observe review asks, collect the browser note, and attach it once. */
import type { Context } from '@deepseek-ai/cordis'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type { Session, SessionEvent, SessionId } from '@deepseek-ai/dsh-session'
import type { PostToolDecision, ToolExecution, ToolExecutionResult } from '@deepseek-ai/dsh-tools'
import type { ApprovalOutcome, ApprovalRequestEvent } from '@deepseek-ai/dsh-user-approval/types'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import type {
  AnnotationView,
  DeliveryMode,
  DeliveryState,
  FeedbackSubmitRequest,
  FeedbackSubmitResult,
  PublicConfig,
  ReviewAnnotationView,
  ReviewServiceEvent,
  ReviewSnapshot,
  ReviewTranslationView,
  TranslationView,
} from '../shared/types.js'
import { buildFeedbackMessage, buildToolResultFeedback, truncateReviewerReason } from '../shared/template.js'
import { parseReviewAsk } from '../shared/parse.js'
import { AnnotationService, type AnnotationResult, type AnnotationRuntime } from './annotate.js'
import { loadCardAsset } from './card-asset.js'
import type { ResolvedConfig } from './config.js'
import { normalizeLocale, publicConfig, resolveTargetLanguage } from './config.js'
import { DeliveredSet, deliveryKey } from './dedup.js'
import { errorResponse, isRecord, jsonResponse, readJsonBody, stringField, booleanField } from './http.js'
import { AUTO_REVIEW_FEEDBACK_SERVICE, type AutoReviewFeedbackService } from './service.js'
import { TranslationService, translationRouteOf, type TranslationResult, type TranslationRuntime } from './translate.js'

/** One review ask awaiting a browser answer/note. */
interface PendingReview {
  readonly key: string
  readonly sessionId: string
  readonly callId: string
  readonly agent: Agent
  toolName: string
  reason: string | undefined
  rawReason: string | undefined
  displayReason: { readonly en: string; readonly [locale: string]: string } | undefined
  command: string | undefined
  isReview: boolean
  targetLanguage: string
  annotationTargetLanguage: string
  note: string | undefined
  forward: boolean | undefined
  noteSubmitted: boolean
  translation: TranslationResult | undefined
  translationPromise: Promise<TranslationResult> | undefined
  annotations: AnnotationResult | undefined
  annotationsPromise: Promise<AnnotationResult> | undefined
  readonly at: number
}

export type { DeliveryState } from '../shared/types.js'

/** One prepared message waiting for its committed tool result (legacy modes). */
interface PendingDelivery {
  readonly agent: Agent
  readonly sessionId: string
  readonly callId: string | undefined
  readonly text: string
  readonly at: number
}

/** One prepared feedback waiting to be appended to a rejected tool result. */
interface PendingEnrichment {
  readonly sessionId: string
  readonly callId: string | undefined
  readonly toolName: string
  readonly text: string
  readonly at: number
}

/** Concrete delivery destination after resolving the configured mode. */
export type DeliveryTarget = 'tool-result' | 'inject' | 'followup'

/** Structural lookup for the optional agent registry. */
interface AgentLookup {
  get(id: SessionId): Agent | undefined
}

/** Structural subset of `ctx.connection` used here (type-only). */
interface ConnectionFetchRoute {
  readonly path: string
  readonly methods: readonly ('GET' | 'HEAD' | 'POST')[]
  readonly requestBody: 'buffered' | 'streaming'
  readonly fetch: (request: Request) => Promise<Response>
}

interface ConnectionLike {
  readonly fetch: {
    register(route: ConnectionFetchRoute): () => Promise<void>
  }
}

/** How long an unanswered pending review is retained before pruning. */
const PENDING_TTL_MS = 60 * 60 * 1000

/**
 * Resolve where prepared feedback text goes.
 *
 * `tool-result` appends to the rejected call's own result. `auto` is kept as a
 * deprecated alias for that default. `inject` and `followup` preserve the
 * legacy synthetic-user-message behavior.
 * @param configured - configured delivery mode.
 * @returns the concrete destination.
 */
export function resolveDeliveryTarget(configured: DeliveryMode): DeliveryTarget {
  switch (configured) {
    case 'inject': return 'inject'
    case 'followup': return 'followup'
    case 'auto':
    case 'tool-result': return 'tool-result'
  }
}

/** Whether a result is the tools runtime's canonical rejection for `toolName`. */
function isRejectionResult(result: Readonly<ToolExecutionResult>, toolName: string): boolean {
  return result.isError
    && result.error?.message.startsWith(`the user rejected tool "${toolName}"`) === true
}

/** Map feedback validation codes onto the browser-facing HTTP status. */
function noteStatus(code: string): number {
  switch (code) {
    case 'approval-not-pending': return 404
    case 'note-too-long':
    case 'note-disabled':
    case 'bad-request':
      return 400
    default: return 400
  }
}

/** Find the original shell command for one pending tool call in the session log. */
function commandForCall(agent: Agent, callId: string): string | undefined {
  const events = agent.session.snapshotEvents()
  for (let index = events.length - 1; index >= 0; index -= 1) {
    const event = events[index]
    if (event?.type !== 'tool/call' || String(event.data.callId) !== callId) continue
    try {
      const args: unknown = JSON.parse(event.data.arguments)
      if (isRecord(args) && typeof args['command'] === 'string') return args['command']
    } catch {
      return undefined
    }
    return undefined
  }
  return undefined
}

/** Host-only feedback runtime. */
export class AutoReviewFeedbackRuntime {
  private readonly translator: TranslationService
  private readonly annotator: AnnotationService
  private readonly delivered = new DeliveredSet()
  private readonly pendingReviews = new Map<string, PendingReview>()
  private readonly pendingDeliveries = new Map<string, PendingDelivery>()
  private readonly pendingEnrichments = new Map<string, PendingEnrichment>()
  private readonly pendingToolEnrichments = new Map<string, PendingEnrichment[]>()
  private readonly deliveryStatus = new Map<string, { state: DeliveryState; at: number }>()
  private readonly reviewListeners = new Set<(event: ReviewServiceEvent) => void>()
  private readonly service: AutoReviewFeedbackService
  private clientLocale: string | undefined
  private httpReady = false
  private disposed = false

  constructor(
    private readonly ctx: Context,
    private readonly config: ResolvedConfig,
  ) {
    const llm = ctx.get('llm') as TranslationRuntime['llm']
    const translationRuntime: TranslationRuntime = {
      ...llm === undefined ? {} : { llm },
      get: (name) => ctx.get(name),
      logger: ctx.logger,
    }
    this.translator = new TranslationService(translationRuntime, config)
    const annotationRuntime: AnnotationRuntime = {
      ...llm === undefined ? {} : { llm },
      logger: ctx.logger,
    }
    this.annotator = new AnnotationService(annotationRuntime, config)
    this.service = {
      protocol: 1,
      describe: (sessionId, callId) => this.describeReview(sessionId, callId),
      annotations: (sessionId, callId, locale) => this.annotationsForReview(sessionId, callId, locale),
      translation: (sessionId, callId, locale) => this.translationForReview(sessionId, callId, locale),
      submit: request => this.submitFeedback(request),
      delivery: (sessionId, callId) => this.deliveryStateFor(sessionId, callId),
      subscribe: (listener) => {
        this.reviewListeners.add(listener)
        return () => { this.reviewListeners.delete(listener) }
      },
      cardAsset: () => loadCardAsset(),
    }
  }

  /** Install listeners, routes, and disposal. */
  install(): void {
    this.ctx.on('approval/request', this.onApproval, { prepend: true })
    this.ctx.on('tools/post-execute', this.onPostExecute)
    this.ctx.on('session/event', this.onSessionEvent)
    this.ctx.inject(['connection'], (scope) => { this.installHttp(scope) })
    this.ctx.provide(AUTO_REVIEW_FEEDBACK_SERVICE, this.service)
    this.ctx.effect(() => () => { this.dispose() }, 'auto-review-feedback: dispose')
    this.ctx.logger.info(
      `auto-review-feedback: active (forwardMode=${this.config.forwardMode}, delivery=${this.config.delivery}, translation=${this.config.translate ? this.config.translationProvider : 'off'})`,
    )
  }

  /** Whether the authenticated client routes registered successfully (diagnostics/tests). */
  get httpAvailable(): boolean {
    return this.httpReady
  }

  /** Unanswered review asks (diagnostics/tests). */
  get pendingReviewCount(): number {
    return this.pendingReviews.size
  }

  /** Messages waiting for their tool result (diagnostics/tests). */
  get pendingDeliveryCount(): number {
    let total = this.pendingDeliveries.size + this.pendingEnrichments.size
    for (const queue of this.pendingToolEnrichments.values()) total += queue.length
    return total
  }

  /** Build the current host-facing snapshot for one pending approval. */
  private describeReview(sessionId: string, callId: string): ReviewSnapshot | undefined {
    const pending = this.pendingReviews.get(this.pendingKey(sessionId, callId))
    return pending === undefined ? undefined : this.snapshotOf(pending)
  }

  /** Start or await annotations for a sibling-plugin renderer. */
  private async annotationsForReview(
    sessionId: string,
    callId: string,
    locale?: string,
  ): Promise<ReviewAnnotationView | undefined> {
    const pending = this.pendingReviews.get(this.pendingKey(sessionId, callId))
    if (pending === undefined) return undefined
    const target = resolveTargetLanguage(this.config, locale ?? this.clientLocale)
    return this.annotationsFor(pending, target)
  }

  /** Start or await translation for a sibling-plugin push. */
  private async translationForReview(
    sessionId: string,
    callId: string,
    locale?: string,
  ): Promise<TranslationView | undefined> {
    const pending = this.pendingReviews.get(this.pendingKey(sessionId, callId))
    if (pending === undefined) return undefined
    const target = resolveTargetLanguage(this.config, locale ?? this.clientLocale)
    return this.translationFor(pending, target)
  }

  /** Stage feedback through the same validation used by the browser route. */
  private async submitFeedback(request: FeedbackSubmitRequest): Promise<FeedbackSubmitResult> {
    if (typeof request.sessionId !== 'string' || request.sessionId === ''
      || typeof request.callId !== 'string' || request.callId === ''
      || typeof request.note !== 'string' || typeof request.forward !== 'boolean') {
      return { ok: false, code: 'bad-request', message: 'sessionId, callId, note and forward are required' }
    }
    const result = this.applyNote(request)
    if (result.ok) return { ok: true }
    return result
  }

  private deliveryStateFor(sessionId: string, callId: string): DeliveryState | undefined {
    return this.deliveryStatus.get(this.deliveryMapKey(sessionId, callId))?.state
  }

  /** Project one pending approval into the versioned review snapshot. */
  private snapshotOf(pending: PendingReview): ReviewSnapshot {
    const targetLanguage = pending.targetLanguage
    const annotationTargetLanguage = pending.annotationTargetLanguage
    const translation: ReviewTranslationView = pending.translation !== undefined
      ? this.translationView(pending.translation, targetLanguage)
      : pending.translationPromise !== undefined
        ? { status: 'loading', targetLanguage }
        : { status: 'skipped', targetLanguage }
    const annotations: ReviewAnnotationView = pending.annotations !== undefined
      ? this.annotationView(pending.annotations, annotationTargetLanguage)
      : pending.annotationsPromise !== undefined
        ? { status: 'loading', targetLanguage: annotationTargetLanguage }
        : { status: 'skipped', targetLanguage: annotationTargetLanguage }
    return {
      protocol: 1,
      kind: pending.isReview ? 'review' : 'approval',
      sessionId: pending.sessionId,
      callId: pending.callId,
      toolName: pending.toolName,
      reason: {
        ...pending.rawReason === undefined ? {} : { raw: pending.rawReason },
        ...pending.displayReason === undefined ? {} : { displayReason: pending.displayReason },
        ...pending.reason === undefined ? {} : { reviewer: pending.reason },
      },
      ...pending.command === undefined ? {} : { command: pending.command },
      translation,
      annotations,
      config: publicConfig(this.config, targetLanguage),
    }
  }

  /** Tell host plugins that one pending review is ready to render. */
  private notifyReviewUpdated(pending: PendingReview): void {
    if (this.pendingReviews.get(pending.key) !== pending) return
    this.emitReview({ type: 'updated', snapshot: this.snapshotOf(pending) })
  }

  private notifyReviewRemoved(sessionId: string, callId: string): void {
    this.emitReview({ type: 'removed', sessionId, callId })
  }

  private emitReview(event: ReviewServiceEvent): void {
    for (const listener of [...this.reviewListeners]) {
      try {
        listener(event)
      } catch (error: unknown) {
        this.ctx.logger.warn(
          `auto-review-feedback: review listener failed: ${error instanceof Error ? error.message : String(error)}`,
        )
      }
    }
  }

  /** Clear every in-memory structure and abort active translations. */
  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    this.translator.clear()
    this.annotator.clear()
    this.pendingReviews.clear()
    this.pendingDeliveries.clear()
    this.pendingEnrichments.clear()
    this.pendingToolEnrichments.clear()
    this.deliveryStatus.clear()
    this.delivered.clear()
    this.reviewListeners.clear()
  }

  /** Observe one approval without changing its semantics. */
  private readonly onApproval = async (
    request: ApprovalRequestEvent,
    next: () => Promise<ApprovalOutcome>,
  ): Promise<ApprovalOutcome> => {
    if (this.disposed || !this.config.enabled) return next()
    const parsed = parseReviewAsk({
      toolName: request.toolName,
      ...request.reason === undefined ? {} : { reason: request.reason },
      ...request.displayReason === undefined ? {} : { displayReason: request.displayReason },
    }, this.config.pattern)
    const isReview = parsed !== undefined
    if (!isReview && !this.config.noteForNonReviewApprovals) return next()

    const sessionId = String(request.agent.session.id)
    const callId = request.callId === undefined ? undefined : String(request.callId)
    if (callId === undefined) {
      const outcome = await next()
      if (outcome === 'rejected' && isReview && parsed !== undefined && this.config.forwardMode === 'always' && parsed.reason !== undefined) {
        const input = {
          toolName: parsed.toolName,
          reviewerReason: parsed.reason,
          maxForwardChars: this.config.maxForwardChars,
        }
        const target = resolveDeliveryTarget(this.config.delivery)
        if (target === 'tool-result') {
          const text = buildToolResultFeedback(input)
          if (text !== undefined) this.stageEnrichment(sessionId, undefined, request.toolName, text, parsed.reason)
        } else {
          const text = buildFeedbackMessage(input)
          if (text !== undefined) {
            this.stageDelivery(request.agent, sessionId, request.toolName, parsed.reason, undefined, text)
          }
        }
      }
      return outcome
    }

    this.prune()
    const key = this.pendingKey(sessionId, callId)
    let pending = this.pendingReviews.get(key)
    if (pending === undefined) {
      pending = {
        key,
        sessionId,
        callId,
        agent: request.agent,
        toolName: request.toolName,
        reason: parsed?.reason,
        rawReason: request.reason,
        displayReason: request.displayReason,
        command: undefined,
        isReview,
        targetLanguage: resolveTargetLanguage(this.config, this.clientLocale),
        annotationTargetLanguage: resolveTargetLanguage(this.config, this.clientLocale),
        note: undefined,
        forward: undefined,
        noteSubmitted: false,
        translation: undefined,
        translationPromise: undefined,
        annotations: undefined,
        annotationsPromise: undefined,
        at: Date.now(),
      }
      this.pendingReviews.set(key, pending)
    } else {
      pending.toolName = request.toolName
      pending.reason = parsed?.reason ?? pending.reason
      if (request.reason !== undefined) pending.rawReason = request.reason
      if (request.displayReason !== undefined) pending.displayReason = request.displayReason
      pending.isReview ||= isReview
    }
    if (pending.command === undefined) pending.command = commandForCall(request.agent, callId)
    if (pending.isReview && pending.reason !== undefined && this.config.translate) {
      this.startTranslation(pending)
    }
    this.notifyReviewUpdated(pending)

    let outcome: ApprovalOutcome
    try {
      outcome = await next()
    } catch (error: unknown) {
      this.pendingReviews.delete(key)
      this.notifyReviewRemoved(sessionId, callId)
      throw error
    }
    const settled = this.pendingReviews.get(key) ?? pending
    this.pendingReviews.delete(key)
    this.notifyReviewRemoved(sessionId, callId)
    if (outcome !== 'rejected') return outcome

    const shouldForward = this.config.forwardMode === 'always'
      ? true
      : this.config.forwardMode === 'never'
        ? false
        : settled.noteSubmitted && settled.forward === true
    const note = this.config.noteEnabled ? settled.note ?? '' : ''
    const reviewerReason = shouldForward && settled.isReview ? settled.reason : undefined
    const translation = shouldForward
      && this.config.translateForForward
      && settled.translation?.status === 'ok'
      ? settled.translation.text
      : undefined
    const annotations = shouldForward
      && settled.isReview
      && settled.annotations?.status === 'ok'
      && settled.annotations.annotations.length > 0
      ? settled.annotations.annotations
      : undefined
    const input = {
      toolName: settled.toolName,
      ...note === '' ? {} : { note },
      ...reviewerReason === undefined ? {} : { reviewerReason },
      ...translation === undefined ? {} : { translation },
      ...annotations === undefined ? {} : { annotations },
      targetLanguage: settled.targetLanguage,
      maxForwardChars: this.config.maxForwardChars,
    }
    const target = resolveDeliveryTarget(this.config.delivery)
    if (target === 'tool-result') {
      const text = buildToolResultFeedback(input)
      if (text === undefined) return outcome
      this.stageEnrichment(sessionId, callId, settled.toolName, text)
      return outcome
    }
    const text = buildFeedbackMessage(input)
    if (text === undefined) return outcome
    this.stageDelivery(settled.agent, sessionId, settled.toolName, reviewerReason, callId, text)
    return outcome
  }

  /**
   * Deliver legacy messages after the matching tool/result is committed, and
   * fail any tool-result enrichment that never reached post-execute.
   */
  private readonly onSessionEvent = (session: Session, event: SessionEvent): void => {
    if (this.disposed) return
    const sessionId = String(session.id)
    if (event.type === 'tool/result') {
      const callId = String(event.data.message.toolCallId)
      if (resolveDeliveryTarget(this.config.delivery) === 'tool-result') {
        const key = this.pendingKey(sessionId, callId)
        if (this.pendingEnrichments.delete(key)) {
          this.recordDelivery(sessionId, callId, 'failed')
          this.ctx.logger.warn('auto-review-feedback: tool result committed without feedback enrichment')
        }
        return
      }
      const key = this.deliveryMapKey(sessionId, callId)
      const delivery = this.pendingDeliveries.get(key)
      if (delivery !== undefined) {
        this.pendingDeliveries.delete(key)
        queueMicrotask(() => { this.deliver(delivery) })
        return
      }
      this.maybeForwardDirectDeny(session, event.data, callId)
      return
    }
    if (event.type === 'turn/end') {
      this.failPendingEnrichments(sessionId)
      const prefix = `${sessionId}\0`
      for (const key of this.pendingDeliveries.keys()) {
        if (key.startsWith(prefix)) this.pendingDeliveries.delete(key)
      }
    }
  }

  /** Legacy path: forward a final Auto review denial that never asked the user. */
  private maybeForwardDirectDeny(
    session: Session,
    data: Extract<SessionEvent, { type: 'tool/result' }>['data'],
    callId: string,
  ): void {
    if (!this.config.forwardOnDirectDeny) return
    const info = data.error
    if (info?.code !== 'AUTO_REVIEW_DENIED' || info.reason === undefined || info.reason.trim() === '') return
    const key = deliveryKey({ sessionId: String(session.id), callId: `${callId}:direct-deny`, toolName: 'tool', reason: info.reason })
    if (!this.delivered.mark(key)) return
    const agents = this.ctx.get('agents') as AgentLookup | undefined
    const agent = agents?.get(session.id)
    if (agent === undefined) return
    let toolName = 'tool'
    const events = session.snapshotEvents()
    for (let index = events.length - 1; index >= 0; index -= 1) {
      const event = events[index]
      if (event?.type !== 'tool/call' || String(event.data.callId) !== callId) continue
      toolName = event.data.name
      break
    }
    const reviewer = truncateReviewerReason(info.reason, this.config.maxForwardChars)
    const text = `Auto review rejected tool "${toolName}".\n\nReviewer reason (verbatim):\n${reviewer.text}`
    const delivery: PendingDelivery = { agent, sessionId: String(session.id), callId: undefined, text, at: Date.now() }
    queueMicrotask(() => { this.deliver(delivery) })
  }

  /**
   * Append staged feedback to the rejected call's own result. This runs before
   * the tool result is materialized and appended to the Session, so the model
   * sees the note at tool priority and the conversation shows no synthetic
   * user message.
   */
  private readonly onPostExecute = async (
    exec: ToolExecution,
    result: Readonly<ToolExecutionResult>,
    next: () => Promise<PostToolDecision>,
  ): Promise<PostToolDecision> => {
    const downstream = await next()
    if (this.disposed || !this.config.enabled) return downstream
    if (resolveDeliveryTarget(this.config.delivery) !== 'tool-result') return downstream
    try {
      return this.enrichPostExecute(exec, result, downstream)
    } catch (error: unknown) {
      this.ctx.logger.warn(
        `auto-review-feedback: post-execute enrichment failed: ${error instanceof Error ? error.message : String(error)}`,
      )
      return downstream
    }
  }

  /** Match one staged feedback to this call and fold it onto the result content. */
  private enrichPostExecute(
    exec: ToolExecution,
    result: Readonly<ToolExecutionResult>,
    decision: PostToolDecision,
  ): PostToolDecision {
    const sessionId = exec.agent === undefined ? undefined : String(exec.agent.session.id)
    if (sessionId !== undefined) {
      const callId = String(exec.callId)
      const key = this.pendingKey(sessionId, callId)
      const exact = this.pendingEnrichments.get(key)
      if (exact !== undefined) {
        if (!isRejectionResult(result, exec.name)) {
          this.pendingEnrichments.delete(key)
          this.recordDelivery(sessionId, callId, 'failed')
          this.ctx.logger.warn(`auto-review-feedback: pending feedback did not match the rejected result for tool "${exec.name}"`)
          return decision
        }
        const appended = this.appendFeedback(decision, exact.text, result)
        this.pendingEnrichments.delete(key)
        if (appended === undefined) {
          this.recordDelivery(sessionId, callId, 'failed')
          return decision
        }
        this.recordDelivery(sessionId, callId, 'delivered')
        this.ctx.logger.info(`auto-review-feedback: attached rejection notice to tool "${exec.name}" result`)
        return appended
      }
      const queued = this.takeToolEnrichment(sessionId, exec.name, result)
      if (queued !== undefined) {
        const appended = this.appendFeedback(decision, queued.text, result)
        if (appended !== undefined) {
          this.ctx.logger.info(`auto-review-feedback: attached rejection notice to tool "${exec.name}" result`)
          return appended
        }
      }
    }
    return this.enrichDirectDeny(exec, result, decision)
  }

  /** Take the oldest no-callId feedback staged for this session/tool, if any. */
  private takeToolEnrichment(
    sessionId: string,
    toolName: string,
    result: Readonly<ToolExecutionResult>,
  ): PendingEnrichment | undefined {
    if (!isRejectionResult(result, toolName)) return undefined
    const key = this.toolEnrichmentKey(sessionId, toolName)
    const queue = this.pendingToolEnrichments.get(key)
    if (queue === undefined || queue.length === 0) return undefined
    const pending = queue.shift()
    if (queue.length === 0) this.pendingToolEnrichments.delete(key)
    return pending
  }

  /** Append one text block while preserving the downstream decision. */
  private appendFeedback(
    decision: PostToolDecision,
    text: string,
    result: Readonly<ToolExecutionResult>,
  ): PostToolDecision | undefined {
    const block = { type: 'text' as const, text }
    if (decision.kind === 'block') {
      return { ...decision, feedback: [...decision.feedback, block] }
    }
    if (decision.value !== undefined) return undefined
    return { ...decision, content: [...(decision.content ?? result.content), block] }
  }

  /** Attach the structured reason of a final Auto review denial that never asked. */
  private enrichDirectDeny(
    exec: ToolExecution,
    result: Readonly<ToolExecutionResult>,
    decision: PostToolDecision,
  ): PostToolDecision {
    if (!this.config.forwardOnDirectDeny) return decision
    const info = result.error?.info
    if (info?.code !== 'AUTO_REVIEW_DENIED' || info.reason === undefined || info.reason.trim() === '') return decision
    const sessionId = exec.agent === undefined ? undefined : String(exec.agent.session.id)
    if (sessionId !== undefined) {
      const key = `direct:${deliveryKey({ sessionId, callId: String(exec.callId), toolName: exec.name, reason: info.reason })}`
      if (!this.delivered.mark(key)) return decision
    }
    const text = buildToolResultFeedback({
      toolName: exec.name,
      reviewerReason: info.reason,
      maxForwardChars: this.config.maxForwardChars,
    })
    if (text === undefined) return decision
    return this.appendFeedback(decision, text, result) ?? decision
  }

  /** Drop queued feedback for a closed turn and surface their failure. */
  private failPendingEnrichments(sessionId: string): void {
    const prefix = `${sessionId}\0`
    for (const [key, pending] of this.pendingEnrichments) {
      if (!key.startsWith(prefix)) continue
      this.pendingEnrichments.delete(key)
      if (pending.callId !== undefined) this.recordDelivery(sessionId, pending.callId, 'failed')
    }
    for (const key of this.pendingToolEnrichments.keys()) {
      if (key.startsWith(prefix)) this.pendingToolEnrichments.delete(key)
    }
  }

  /** Queue one feedback for the next matching rejected result. */
  private stageEnrichment(
    sessionId: string,
    callId: string | undefined,
    toolName: string,
    text: string,
    reason?: string | undefined,
  ): void {
    const key = deliveryKey({
      sessionId,
      toolName,
      ...callId === undefined ? {} : { callId },
      ...reason === undefined ? {} : { reason },
    })
    if (!this.delivered.mark(key)) {
      this.ctx.logger.warn(`auto-review-feedback: duplicate rejection ignored for tool "${toolName}"`)
      return
    }
    const pending: PendingEnrichment = { sessionId, callId, toolName, text, at: Date.now() }
    if (callId === undefined) {
      const queueKey = this.toolEnrichmentKey(sessionId, toolName)
      const queue = this.pendingToolEnrichments.get(queueKey)
      if (queue === undefined) this.pendingToolEnrichments.set(queueKey, [pending])
      else queue.push(pending)
      return
    }
    this.recordDelivery(sessionId, callId, 'pending')
    this.pendingEnrichments.set(this.pendingKey(sessionId, callId), pending)
  }

  private stageDelivery(
    agent: Agent,
    sessionId: string,
    toolName: string,
    reason: string | undefined,
    callId: string | undefined,
    text: string,
  ): void {
    const key = deliveryKey({ sessionId, toolName, reason, ...callId === undefined ? {} : { callId } })
    if (!this.delivered.mark(key)) {
      this.ctx.logger.warn(`auto-review-feedback: duplicate rejection ignored for tool "${toolName}"`)
      return
    }
    const delivery: PendingDelivery = { agent, sessionId, callId, text, at: Date.now() }
    if (callId === undefined) {
      queueMicrotask(() => { this.deliver(delivery) })
      return
    }
    this.recordDelivery(sessionId, callId, 'pending')
    this.pendingDeliveries.set(this.deliveryMapKey(sessionId, callId), delivery)
  }

  private deliver(delivery: PendingDelivery, attempt = 0): void {
    if (this.disposed) return
    const message = createUserMessage({
      content: [{ type: 'text', text: delivery.text }],
      source: { kind: 'user' },
    })
    const mode = resolveDeliveryTarget(this.config.delivery) === 'followup' ? 'followup' : 'inject'
    try {
      if (mode === 'followup') delivery.agent.followup(message)
      else delivery.agent.inject(message)
      this.recordDelivery(delivery.sessionId, delivery.callId, 'delivered')
      this.ctx.logger.info(`auto-review-feedback: delivered rejection notice via ${mode}`)
    } catch (error: unknown) {
      if (attempt === 0) {
        setTimeout(() => { this.deliver(delivery, 1) }, 50)
        return
      }
      this.recordDelivery(delivery.sessionId, delivery.callId, 'failed')
      this.ctx.logger.warn(
        `auto-review-feedback: failed to deliver rejection notice: ${error instanceof Error ? error.message : String(error)}`,
      )
    }
  }

  private startTranslation(pending: PendingReview): void {
    if (pending.reason === undefined || pending.translationPromise !== undefined) return
    const route = translationRouteOf(pending.agent)
    const target = pending.targetLanguage
    const promise = this.translator.translate({
      text: pending.reason,
      targetLanguage: target,
      route,
      sessionId: pending.sessionId,
    }).then((result) => {
      pending.translation = result
      this.notifyReviewUpdated(pending)
      return result
    }).catch((): TranslationResult => {
      const failed: TranslationResult = { status: 'failed', reason: 'provider' }
      pending.translation = failed
      this.notifyReviewUpdated(pending)
      return failed
    })
    pending.translationPromise = promise
    void promise
  }

  private translationView(result: TranslationResult, targetLanguage: string): TranslationView {
    switch (result.status) {
      case 'ok': return { status: 'ok', text: result.text, targetLanguage }
      case 'skipped': return { status: 'skipped', targetLanguage }
      case 'failed': return { status: 'failed', targetLanguage }
    }
  }

  private startAnnotations(pending: PendingReview): void {
    if (
      pending.reason === undefined
      || pending.command === undefined
      || pending.annotationsPromise !== undefined
      || !this.config.annotate
    ) return
    const route = translationRouteOf(pending.agent)
    const target = pending.annotationTargetLanguage
    const promise = this.annotator.annotate({
      command: pending.command,
      reason: pending.reason,
      targetLanguage: target,
      route,
      sessionId: pending.sessionId,
    }).then((result) => {
      pending.annotations = result
      this.notifyReviewUpdated(pending)
      return result
    }).catch((): AnnotationResult => {
      const failed: AnnotationResult = { status: 'failed', reason: 'provider' }
      pending.annotations = failed
      this.notifyReviewUpdated(pending)
      return failed
    })
    pending.annotationsPromise = promise
    void promise
  }

  private annotationView(result: AnnotationResult, targetLanguage: string): AnnotationView {
    switch (result.status) {
      case 'ok': return { status: 'ok', annotations: result.annotations, targetLanguage }
      case 'skipped': return { status: 'skipped', targetLanguage }
      case 'failed': return { status: 'failed', targetLanguage }
    }
  }

  private async annotationsFor(pending: PendingReview, targetLanguage: string): Promise<AnnotationView> {
    if (
      !pending.isReview
      || !this.config.annotate
      || pending.command === undefined
      || pending.reason === undefined
    ) {
      return { status: 'skipped', targetLanguage }
    }
    if (pending.annotationTargetLanguage !== targetLanguage) {
      pending.annotationTargetLanguage = targetLanguage
      pending.annotations = undefined
      pending.annotationsPromise = undefined
    }
    if (pending.annotations !== undefined) return this.annotationView(pending.annotations, targetLanguage)
    this.startAnnotations(pending)
    if (pending.annotationsPromise === undefined) {
      return { status: 'failed', targetLanguage }
    }
    return this.annotationView(await pending.annotationsPromise, targetLanguage)
  }

  private async translationFor(pending: PendingReview, targetLanguage: string): Promise<TranslationView> {
    if (!pending.isReview || pending.reason === undefined) {
      return { status: 'skipped', targetLanguage }
    }
    if (!this.config.translate || this.config.translationProvider === 'off') {
      return { status: 'skipped', targetLanguage }
    }
    if (pending.targetLanguage !== targetLanguage) {
      pending.targetLanguage = targetLanguage
      pending.translation = undefined
      pending.translationPromise = undefined
    }
    if (pending.translation !== undefined) return this.translationView(pending.translation, targetLanguage)
    this.startTranslation(pending)
    if (pending.translationPromise === undefined) {
      return { status: 'failed', targetLanguage }
    }
    return this.translationView(await pending.translationPromise, targetLanguage)
  }

  private configResponse(request: Request): Response {
    const url = new URL(request.url)
    this.rememberLocale(url.searchParams.get('locale'))
    const target = resolveTargetLanguage(this.config, this.clientLocale)
    return jsonResponse(200, publicConfig(this.config, target) satisfies PublicConfig)
  }

  private async noteResponse(request: Request): Promise<Response> {
    if (request.method !== 'POST') return errorResponse(405, 'method-not-allowed', 'method must be POST')
    const body = await readJsonBody(request)
    if (!body.ok) return body.response
    if (!isRecord(body.value)) return errorResponse(400, 'bad-request', 'body must be a JSON object')
    const sessionId = stringField(body.value, 'sessionId')
    const callId = stringField(body.value, 'callId')
    const note = stringField(body.value, 'note')
    const forward = booleanField(body.value, 'forward')
    const locale = stringField(body.value, 'locale')
    if (sessionId === undefined || sessionId === '' || callId === undefined || callId === '' || note === undefined || forward === undefined) {
      return errorResponse(400, 'bad-request', 'body must carry string sessionId/callId/note and boolean forward')
    }
    const result = this.applyNote({
      sessionId,
      callId,
      note,
      forward,
      ...locale === undefined ? {} : { locale },
    })
    if (!result.ok) return errorResponse(noteStatus(result.code), result.code, result.message)
    return jsonResponse(200, { ok: true, ...this.config.noteEnabled ? {} : { noteIgnored: true } })
  }

  /** Validate and stage one note while the approval is still pending. */
  private applyNote(request: FeedbackSubmitRequest): FeedbackSubmitResult {
    if (request.note.length > this.config.noteMaxChars) {
      return {
        ok: false,
        code: 'note-too-long',
        message: `note exceeds ${this.config.noteMaxChars} characters`,
      }
    }
    if (!this.config.noteEnabled && request.note.trim() !== '') {
      return { ok: false, code: 'note-disabled', message: 'notes are disabled by configuration' }
    }
    this.rememberLocale(request.locale)
    const pending = this.pendingReviews.get(this.pendingKey(request.sessionId, request.callId))
    if (pending === undefined) {
      return { ok: false, code: 'approval-not-pending', message: 'no pending approval matches this call' }
    }
    if (!pending.isReview && !this.config.noteForNonReviewApprovals) {
      return { ok: false, code: 'approval-not-pending', message: 'no pending approval matches this call' }
    }
    pending.note = request.note
    pending.forward = request.forward
    pending.noteSubmitted = true
    return { ok: true }
  }

  private async translationResponse(request: Request): Promise<Response> {
    if (request.method !== 'GET') return errorResponse(405, 'method-not-allowed', 'method must be GET')
    const url = new URL(request.url)
    const sessionId = url.searchParams.get('sessionId')
    const callId = url.searchParams.get('callId')
    if (sessionId === null || sessionId === '' || callId === null || callId === '') {
      return errorResponse(400, 'bad-request', 'sessionId and callId are required')
    }
    this.rememberLocale(url.searchParams.get('locale'))
    const pending = this.pendingReviews.get(this.pendingKey(sessionId, callId))
    if (pending === undefined) return errorResponse(404, 'approval-not-pending', 'no pending approval matches this call')
    const target = resolveTargetLanguage(this.config, url.searchParams.get('locale') ?? this.clientLocale)
    return jsonResponse(200, await this.translationFor(pending, target))
  }

  private async annotationsResponse(request: Request): Promise<Response> {
    if (request.method !== 'GET') return errorResponse(405, 'method-not-allowed', 'method must be GET')
    const url = new URL(request.url)
    const sessionId = url.searchParams.get('sessionId')
    const callId = url.searchParams.get('callId')
    if (sessionId === null || sessionId === '' || callId === null || callId === '') {
      return errorResponse(400, 'bad-request', 'sessionId and callId are required')
    }
    this.rememberLocale(url.searchParams.get('locale'))
    const pending = this.pendingReviews.get(this.pendingKey(sessionId, callId))
    if (pending === undefined) return errorResponse(404, 'approval-not-pending', 'no pending approval matches this call')
    const target = resolveTargetLanguage(this.config, url.searchParams.get('locale') ?? this.clientLocale)
    return jsonResponse(200, await this.annotationsFor(pending, target))
  }

  private installHttp(scope: Context): void {
    const connection = scope.get('connection') as ConnectionLike | undefined
    if (connection === undefined || typeof connection.fetch?.register !== 'function') {
      this.ctx.logger.warn('auto-review-feedback: no connection.fetch service; note UI will fall back to the official approval card')
      return
    }
    const register = (route: ConnectionFetchRoute): void => {
      try {
        void connection.fetch.register(route)
      } catch (error: unknown) {
        this.httpReady = false
        this.ctx.logger.warn(
          `auto-review-feedback: failed to register ${route.path}: ${error instanceof Error ? error.message : String(error)}`,
        )
      }
    }
    register({
      path: '/api/auto-review-feedback/config',
      methods: ['GET'],
      requestBody: 'buffered',
      fetch: (request) => this.guard(async () => this.configResponse(request)),
    })
    register({
      path: '/api/auto-review-feedback/note',
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: (request) => this.guard(() => this.noteResponse(request)),
    })
    register({
      path: '/api/auto-review-feedback/translation',
      methods: ['GET'],
      requestBody: 'buffered',
      fetch: (request) => this.guard(() => this.translationResponse(request)),
    })
    register({
      path: '/api/auto-review-feedback/annotations',
      methods: ['GET'],
      requestBody: 'buffered',
      fetch: (request) => this.guard(() => this.annotationsResponse(request)),
    })
    register({
      path: '/api/auto-review-feedback/delivery',
      methods: ['GET'],
      requestBody: 'buffered',
      fetch: (request) => this.guard(async () => this.deliveryResponse(request)),
    })
    this.httpReady = true
  }

  private async guard(handler: () => Promise<Response>): Promise<Response> {
    try {
      return await handler()
    } catch (error: unknown) {
      this.ctx.logger.warn(
        `auto-review-feedback: route failed: ${error instanceof Error ? error.message : String(error)}`,
      )
      return errorResponse(500, 'internal-error', 'auto-review-feedback route failed')
    }
  }

  private deliveryResponse(request: Request): Response {
    if (request.method !== 'GET') return errorResponse(405, 'method-not-allowed', 'method must be GET')
    const url = new URL(request.url)
    const sessionId = url.searchParams.get('sessionId')
    const callId = url.searchParams.get('callId')
    if (sessionId === null || sessionId === '' || callId === null || callId === '') {
      return errorResponse(400, 'bad-request', 'sessionId and callId are required')
    }
    const state = this.deliveryStateFor(sessionId, callId)
    if (state === undefined) return errorResponse(404, 'delivery-not-found', 'no delivery recorded for this call')
    return jsonResponse(200, { state })
  }

  private recordDelivery(sessionId: string, callId: string | undefined, state: DeliveryState): void {
    if (callId === undefined) return
    const key = this.deliveryMapKey(sessionId, callId)
    this.deliveryStatus.delete(key)
    this.deliveryStatus.set(key, { state, at: Date.now() })
    while (this.deliveryStatus.size > 2048) {
      const oldest = this.deliveryStatus.keys().next()
      if (oldest.done === true) break
      this.deliveryStatus.delete(oldest.value)
    }
  }

  private rememberLocale(value: string | null | undefined): void {
    const normalized = normalizeLocale(value)
    if (normalized !== undefined) this.clientLocale = normalized
  }

  private pendingKey(sessionId: string, callId: string): string {
    return `${sessionId}\0${callId}`
  }

  private deliveryMapKey(sessionId: string, callId: string): string {
    return `${sessionId}\0${callId}`
  }

  private toolEnrichmentKey(sessionId: string, toolName: string): string {
    return `${sessionId}\0tool\0${toolName}`
  }

  private prune(): void {
    const cutoff = Date.now() - PENDING_TTL_MS
    const removed: Array<{ readonly sessionId: string; readonly callId: string }> = []
    for (const [key, pending] of this.pendingReviews) {
      if (pending.at >= cutoff) continue
      this.pendingReviews.delete(key)
      removed.push({ sessionId: pending.sessionId, callId: pending.callId })
    }
    for (const pending of removed) this.notifyReviewRemoved(pending.sessionId, pending.callId)
    for (const [key, pending] of this.pendingEnrichments) {
      if (pending.at >= cutoff) continue
      this.pendingEnrichments.delete(key)
      if (pending.callId !== undefined) this.recordDelivery(pending.sessionId, pending.callId, 'failed')
    }
    for (const [key, queue] of this.pendingToolEnrichments) {
      const kept = queue.filter(pending => pending.at >= cutoff)
      if (kept.length === 0) this.pendingToolEnrichments.delete(key)
      else this.pendingToolEnrichments.set(key, kept)
    }
  }
}
