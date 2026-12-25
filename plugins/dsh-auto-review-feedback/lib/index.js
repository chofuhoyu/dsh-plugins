import { Config, resolveConfig } from './host/config.js';
import { AutoReviewFeedbackRuntime } from './host/runtime.js';
/** Cordis plugin name used by Loader diagnostics. */
export const name = 'auto-review-feedback';
/** Required Host service: the approval waterfall we observe. */
export const inject = ['approval'];
export { Config };
/**
 * Install the observer, the authenticated client routes, and the feedback
 * queues. Invalid configuration throws here, at load time.
 * @param ctx - Host plugin context.
 * @param config - raw or resolved plugin config.
 */
export function apply(ctx, config) {
    const resolved = resolveConfig(config);
    if (!resolved.enabled) {
        ctx.logger.info('auto-review-feedback: disabled by configuration');
        return;
    }
    new AutoReviewFeedbackRuntime(ctx, resolved).install();
}
//# sourceMappingURL=index.js.map