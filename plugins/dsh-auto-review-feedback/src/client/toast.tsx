/** One lightweight app-wide toast for successful feedback submission. */
import { useSyncExternalStore, type ReactNode } from 'react'

/** Current toast value. */
export interface FeedbackToastState {
  readonly id: number
  readonly text: string
  readonly error: boolean
}

let nextId = 0
let current: FeedbackToastState | null = null
let timer: ReturnType<typeof setTimeout> | undefined
const listeners = new Set<() => void>()

function publish(next: FeedbackToastState | null): void {
  current = next
  for (const listener of [...listeners]) listener()
}

/**
 * Show one feedback toast, replacing any previous one and restarting its hold.
 * @param text - already-localized copy.
 * @param error - whether the banner renders the error tone.
 */
export function showFeedbackToast(text: string, error = false): void {
  if (typeof document === 'undefined') return
  nextId += 1
  publish({ id: nextId, text, error })
  if (timer !== undefined) clearTimeout(timer)
  timer = setTimeout(() => {
    timer = undefined
    publish(null)
  }, 4000)
}

/** Subscribe to toast changes. */
export function subscribeFeedbackToast(listener: () => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

/** Read the current toast. */
export function feedbackToastSnapshot(): FeedbackToastState | null {
  return current
}

/** Clear the toast and its timer on plugin disposal. */
export function disposeFeedbackToast(): void {
  if (timer !== undefined) clearTimeout(timer)
  timer = undefined
  publish(null)
  listeners.clear()
}

/** The overlay banner; renders nothing while no toast is active. */
export function FeedbackToastView(): ReactNode {
  const toast = useSyncExternalStore(subscribeFeedbackToast, feedbackToastSnapshot, feedbackToastSnapshot)
  if (toast === null) return null
  return (
    <div className={toast.error ? 'arf-toast arf-toast-error' : 'arf-toast'} role="status" aria-live="polite">
      {toast.text}
    </div>
  )
}
