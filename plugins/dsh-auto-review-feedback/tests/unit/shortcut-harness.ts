import { vi } from 'vitest'
import type {
  ShortcutContext,
  ShortcutFixedInput,
  ShortcutGesture,
  Shortcuts,
} from '@deepseek-ai/dsh-client-shortcuts/client'

type ShortcutListener = (input: ShortcutFixedInput) => void

export interface ShortcutHarness {
  readonly shortcuts: Pick<Shortcuts, 'observeFixedInput'>
  readonly listeners: Set<ShortcutListener>
  emit(input: ShortcutFixedInput): void
}

export function createShortcutHarness(): ShortcutHarness {
  const listeners = new Set<ShortcutListener>()
  return {
    shortcuts: {
      observeFixedInput(listener) {
        listeners.add(listener)
        return () => { listeners.delete(listener) }
      },
    },
    listeners,
    emit(input) {
      for (const listener of [...listeners]) listener(input)
    },
  }
}

interface ShortcutInputOverrides {
  readonly gesture?: Partial<ShortcutGesture>
  readonly context?: Partial<Pick<ShortcutContext, 'region' | 'modal' | 'target'>>
}

export function shortcutInput(overrides: ShortcutInputOverrides = {}) {
  const consume = vi.fn()
  const input: ShortcutFixedInput = {
    type: 'keydown',
    gesture: {
      code: 'Enter',
      control: false,
      alt: false,
      shift: false,
      meta: false,
      repeat: false,
      composing: false,
      defaultPrevented: false,
      ...overrides.gesture,
    },
    context: {
      region: 'page',
      modal: null,
      target: document.body,
      ...overrides.context,
    },
    consume,
  }
  return { input, consume }
}
