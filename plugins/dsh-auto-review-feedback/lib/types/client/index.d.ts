/** Browser half: register the locale/styles and elect the auto-review-feedback card. */
import type { Context as ClientContext } from '@deepseek-ai/cordis';
import './styles.css';
/** Required client services: slots, copy, keyboard input, and the shell actions the overlay reuses. */
export declare const inject: string[];
/**
 * Install the card only after the host config is available. A failed fetch or
 * invalid pattern leaves the official approval entry untouched.
 * @param ctx - Client plugin context.
 */
export declare function apply(ctx: ClientContext): void;
