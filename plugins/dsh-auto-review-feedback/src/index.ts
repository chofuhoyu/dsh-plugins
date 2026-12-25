/**
 * dsh-auto-review-feedback host half: observe Auto review asks, collect the browser
 * note, and return the reviewer reason to the same working agent.
 *
 * This plugin never answers the approval waterfall itself; it observes the
 * outcome with a prepended listener and always returns it unchanged.
 */
import type { Context } from '@deepseek-ai/cordis'
import { Config, resolveConfig, type AutoReviewFeedbackConfig } from './host/config.js'
import { AutoReviewFeedbackRuntime } from './host/runtime.js'

/** Cordis plugin name used by Loader diagnostics. */
export const name = 'auto-review-feedback'

/** Required Host service: the approval waterfall we observe. */
export const inject = ['approval']

export { Config }
export type { AutoReviewFeedbackConfig } from './host/config.js'
export type { AutoReviewFeedbackService } from './host/service.js'
export type {
  FeedbackSubmitRequest,
  FeedbackSubmitResult,
  ReviewAnnotationView,
  ReviewCardAsset,
  ReviewServiceEvent,
  ReviewSnapshot,
  ReviewTranslationView,
  TranslationView,
} from './shared/types.js'

/**
 * Install the observer, the authenticated client routes, and the feedback
 * queues. Invalid configuration throws here, at load time.
 * @param ctx - Host plugin context.
 * @param config - raw or resolved plugin config.
 */
export function apply(ctx: Context, config?: AutoReviewFeedbackConfig): void {
  const resolved = resolveConfig(config)
  if (!resolved.enabled) {
    ctx.logger.info('auto-review-feedback: disabled by configuration')
    return
  }
  new AutoReviewFeedbackRuntime(ctx, resolved).install()
}
