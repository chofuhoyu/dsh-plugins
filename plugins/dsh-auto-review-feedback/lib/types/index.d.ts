/**
 * dsh-auto-review-feedback host half: observe Auto review asks, collect the browser
 * note, and return the reviewer reason to the same working agent.
 *
 * This plugin never answers the approval waterfall itself; it observes the
 * outcome with a prepended listener and always returns it unchanged.
 */
import type { Context } from '@deepseek-ai/cordis';
import { Config, type AutoReviewFeedbackConfig } from './host/config.js';
/** Cordis plugin name used by Loader diagnostics. */
export declare const name = "auto-review-feedback";
/** Required Host service: the approval waterfall we observe. */
export declare const inject: string[];
export { Config };
export type { AutoReviewFeedbackConfig } from './host/config.js';
export type { AutoReviewFeedbackService } from './host/service.js';
export type { FeedbackSubmitRequest, FeedbackSubmitResult, ReviewAnnotationView, ReviewCardAsset, ReviewServiceEvent, ReviewSnapshot, ReviewTranslationView, TranslationView, } from './shared/types.js';
/**
 * Install the observer, the authenticated client routes, and the feedback
 * queues. Invalid configuration throws here, at load time.
 * @param ctx - Host plugin context.
 * @param config - raw or resolved plugin config.
 */
export declare function apply(ctx: Context, config?: AutoReviewFeedbackConfig): void;
