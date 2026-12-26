/** Browser half: install the locale/styles and elect the auto-review-feedback card. */
import type { Context as ClientContext } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-shortcuts/client'
import type {} from '@deepseek-ai/dsh-client-ui-chat/client'
import type { ComposerChainProps } from '@deepseek-ai/dsh-client-ui-conversation/client'
import type {} from '@deepseek-ai/dsh-client-ui-layout/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import { fetchConfig, uiLocale } from './api.js'
import { en, NS, zh } from './locales.js'
import { AutoReviewFeedbackPanel, type AutoReviewFeedbackInjected } from './panel.js'
import { compileClientPattern, matchApproval, type MatchedApproval } from './select.js'
import { installStyles } from './styles.js'
import { disposeFeedbackToast, FeedbackToastView } from './toast.js'
import { disposeDeliveryWatch } from './delivery-watch.js'

/** Required client services: slots, copy, keyboard input, and the shell actions the overlay reuses. */
export const inject = ['slots', 'locale', 'shortcuts', 'layout', 'uiWorkspace']

/**
 * Install the card only after the host config is available. A failed fetch or
 * invalid pattern leaves the official approval entry untouched.
 * @param ctx - Client plugin context.
 */
export function apply(ctx: ClientContext): void {
  ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'auto-review-feedback: locale')
  ctx.effect(() => installStyles(), 'auto-review-feedback: styles')
  const lifetime = new AbortController()
  ctx.effect(() => () => { lifetime.abort(); disposeFeedbackToast(); disposeDeliveryWatch() }, 'auto-review-feedback: lifetime')
  const getLocale = (): string => uiLocale(ctx.locale.getSnapshot().active)
  void install(ctx, getLocale, lifetime.signal)
}

async function install(ctx: ClientContext, getLocale: () => string, signal: AbortSignal): Promise<void> {
  const config = await fetchConfig(getLocale(), signal)
  if (signal.aborted) return
  if (config === undefined) {
    console.warn('auto-review-feedback: config endpoint unavailable; keeping the official approval card')
    return
  }
  if (!config.enabled) return
  let pattern: RegExp
  try {
    pattern = compileClientPattern(config)
  } catch (error: unknown) {
    console.warn('auto-review-feedback: invalid recognition pattern; keeping the official approval card', error)
    return
  }

  let entryDispose: (() => void) | undefined
  let degraded = false
  const select = ({ pendingInteraction }: ComposerChainProps): MatchedApproval | null => {
    if (degraded) return null
    return matchApproval(pendingInteraction, config, pattern)
  }

  try {
    ctx.slots.inject('shell.overlay', () => ctx.slots.register({
      name: 'shell.overlay',
      id: 'auto-review-feedback.toast',
      order: 100,
    }, FeedbackToastView))
  } catch (error: unknown) {
    console.warn('auto-review-feedback: toast overlay unavailable; card still active', error)
  }

  try {
    ctx.slots.inject('conversation.composer', () => {
      entryDispose = ctx.slots.register({
        name: 'conversation.composer',
        priority: 0,
        select,
        locale: NS,
        inject: (): AutoReviewFeedbackInjected => ({
          config,
          getLocale,
          resolveReason: (reason) => ctx.locale.resolveText(reason),
          shortcuts: ctx.shortcuts,
          toggleSidebar: () => { ctx.layout.toggleSidebar() },
          startSession: () => {
            const workspace = ctx.get('uiWorkspace') as unknown as { startSession?: () => void } | undefined
            workspace?.startSession?.()
          },
        }),
      }, AutoReviewFeedbackPanel)
      return entryDispose
    })
  } catch (error: unknown) {
    console.warn('auto-review-feedback: could not register the approval card; keeping the official card', error)
    return
  }

  // A chain entry crash does not abdicate by itself. Removing our entry bumps
  // the chain version, so the official priority-1 entry takes over immediately.
  ctx.effect(() => ctx.slots.onEntryError((key, entry, error) => {
    if (key !== 'conversation.composer') return
    if (entry.locale !== NS) return
    degraded = true
    console.error('auto-review-feedback: card crashed; falling back to the official approval card', error)
    entryDispose?.()
    entryDispose = undefined
  }), 'auto-review-feedback: crash fallback')
}
