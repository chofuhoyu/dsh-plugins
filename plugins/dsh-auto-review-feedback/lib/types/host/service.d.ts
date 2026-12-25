/** Versioned host service consumed directly by sibling plugins such as dsh-notify and dsh-relay. */
import type { DeliveryState, FeedbackSubmitRequest, FeedbackSubmitResult, ReviewAnnotationView, ReviewCardAsset, ReviewServiceEvent, ReviewSnapshot, TranslationView } from '../shared/types.js';
/** Service name registered on the Cordis context. */
export declare const AUTO_REVIEW_FEEDBACK_SERVICE = "autoReviewFeedback";
/**
 * Public surface for reading a pending review and staging feedback. The
 * snapshot carries every display datum needed by a remote renderer, while the
 * plugin's own browser bundle is provided separately as an asset.
 */
export interface AutoReviewFeedbackService {
    readonly protocol: 1;
    /** Current snapshot for one pending approval, or undefined when unknown. */
    describe(sessionId: string, callId: string): ReviewSnapshot | undefined;
    /**
     * Start or await the annotation result for a pending review. Hosts that
     * render the card remotely call this when the reader opens the inspector,
     * so annotation work stays lazy until it is actually needed.
     */
    annotations(sessionId: string, callId: string, locale?: string): Promise<ReviewAnnotationView | undefined>;
    /**
     * Start or await the translation of a pending review, optionally for a
     * sibling consumer's locale. Returns undefined when the review is not pending.
     */
    translation(sessionId: string, callId: string, locale?: string): Promise<TranslationView | undefined>;
    /** Validate and stage a note/forward decision on one pending approval. */
    submit(request: FeedbackSubmitRequest): Promise<FeedbackSubmitResult>;
    /** Delivery state recorded for one rejected call. */
    delivery(sessionId: string, callId: string): DeliveryState | undefined;
    /** Follow snapshot updates and removals for live rendering. */
    subscribe(listener: (event: ReviewServiceEvent) => void): () => void;
    /** The plugin's own client bundle, when this installation ships one. */
    cardAsset(): Promise<ReviewCardAsset | undefined>;
}
