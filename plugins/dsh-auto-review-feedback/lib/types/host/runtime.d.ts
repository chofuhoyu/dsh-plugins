/** Host runtime: observe review asks, collect the browser note, and attach it once. */
import type { Context } from '@deepseek-ai/cordis';
import type { DeliveryMode } from '../shared/types.js';
import type { ResolvedConfig } from './config.js';
export type { DeliveryState } from '../shared/types.js';
/** Concrete delivery destination after resolving the configured mode. */
export type DeliveryTarget = 'tool-result' | 'inject' | 'followup';
/**
 * Resolve where prepared feedback text goes.
 *
 * `tool-result` appends to the rejected call's own result. `auto` is kept as a
 * deprecated alias for that default. `inject` and `followup` preserve the
 * legacy synthetic-user-message behavior.
 * @param configured - configured delivery mode.
 * @returns the concrete destination.
 */
export declare function resolveDeliveryTarget(configured: DeliveryMode): DeliveryTarget;
/** Host-only feedback runtime. */
export declare class AutoReviewFeedbackRuntime {
    private readonly ctx;
    private readonly config;
    private readonly translator;
    private readonly annotator;
    private readonly delivered;
    private readonly pendingReviews;
    private readonly pendingDeliveries;
    private readonly pendingEnrichments;
    private readonly pendingToolEnrichments;
    private readonly deliveryStatus;
    private readonly reviewListeners;
    private readonly service;
    private clientLocale;
    private httpReady;
    private disposed;
    constructor(ctx: Context, config: ResolvedConfig);
    /** Install listeners, routes, and disposal. */
    install(): void;
    /** Whether the authenticated client routes registered successfully (diagnostics/tests). */
    get httpAvailable(): boolean;
    /** Unanswered review asks (diagnostics/tests). */
    get pendingReviewCount(): number;
    /** Messages waiting for their tool result (diagnostics/tests). */
    get pendingDeliveryCount(): number;
    /** Build the current host-facing snapshot for one pending approval. */
    private describeReview;
    /** Start or await annotations for a sibling-plugin renderer. */
    private annotationsForReview;
    /** Start or await translation for a sibling-plugin push. */
    private translationForReview;
    /** Stage feedback through the same validation used by the browser route. */
    private submitFeedback;
    private deliveryStateFor;
    /** Project one pending approval into the versioned review snapshot. */
    private snapshotOf;
    /** Tell host plugins that one pending review is ready to render. */
    private notifyReviewUpdated;
    private notifyReviewRemoved;
    private emitReview;
    /** Clear every in-memory structure and abort active translations. */
    dispose(): void;
    /** Observe one approval without changing its semantics. */
    private readonly onApproval;
    /**
     * Deliver legacy messages after the matching tool/result is committed, and
     * fail any tool-result enrichment that never reached post-execute.
     */
    private readonly onSessionEvent;
    /** Legacy path: forward a final Auto review denial that never asked the user. */
    private maybeForwardDirectDeny;
    /**
     * Append staged feedback to the rejected call's own result. This runs before
     * the tool result is materialized and appended to the Session, so the model
     * sees the note at tool priority and the conversation shows no synthetic
     * user message.
     */
    private readonly onPostExecute;
    /** Match one staged feedback to this call and fold it onto the result content. */
    private enrichPostExecute;
    /** Take the oldest no-callId feedback staged for this session/tool, if any. */
    private takeToolEnrichment;
    /** Append one text block while preserving the downstream decision. */
    private appendFeedback;
    /** Attach the structured reason of a final Auto review denial that never asked. */
    private enrichDirectDeny;
    /** Drop queued feedback for a closed turn and surface their failure. */
    private failPendingEnrichments;
    /** Queue one feedback for the next matching rejected result. */
    private stageEnrichment;
    private stageDelivery;
    private deliver;
    private startTranslation;
    private translationView;
    private startAnnotations;
    private annotationView;
    private annotationsFor;
    private translationFor;
    private configResponse;
    private noteResponse;
    /** Validate and stage one note while the approval is still pending. */
    private applyNote;
    private translationResponse;
    private annotationsResponse;
    private installHttp;
    private guard;
    private deliveryResponse;
    private recordDelivery;
    private rememberLocale;
    private pendingKey;
    private deliveryMapKey;
    private toolEnrichmentKey;
    private prune;
}
