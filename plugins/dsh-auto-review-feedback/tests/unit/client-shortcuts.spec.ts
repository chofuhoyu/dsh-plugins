import { describe, expect, it } from 'vitest'
import { approvalShortcutAction, approvalShortcutHint } from '../../src/client/shortcuts.js'

const plain = { meta: false, control: false, alt: false, shift: false }

describe('approval shortcut hints', () => {
  it('shows Ctrl+Enter for allow and Alt+Enter for reject outside Apple platforms', () => {
    for (const platform of ['Win32', 'Linux x86_64']) {
      expect(approvalShortcutHint('allow', platform)).toEqual({ keys: ['Ctrl', '+', 'Enter'], aria: 'Control+Enter' })
      expect(approvalShortcutHint('reject', platform)).toEqual({ keys: ['Alt', '+', 'Enter'], aria: 'Alt+Enter' })
    }
  })

  it('shows Command+Enter for allow and Option+Enter for reject on Apple platforms', () => {
    for (const platform of ['MacIntel', 'darwin']) {
      expect(approvalShortcutHint('allow', platform)).toEqual({ keys: ['⌘', 'Enter'], aria: 'Meta+Enter' })
      expect(approvalShortcutHint('reject', platform)).toEqual({ keys: ['⌥', 'Enter'], aria: 'Alt+Enter' })
    }
  })

  it('prefers the platform named on the document', () => {
    const previous = Object.getOwnPropertyDescriptor(globalThis, 'document')
    Object.defineProperty(globalThis, 'document', {
      configurable: true,
      value: { documentElement: { dataset: { platform: 'MacIntel' } } },
    })
    try {
      expect(approvalShortcutHint('allow').keys).toEqual(['⌘', 'Enter'])
      expect(approvalShortcutHint('reject').keys).toEqual(['⌥', 'Enter'])
    } finally {
      if (previous === undefined) delete (globalThis as { document?: unknown }).document
      else Object.defineProperty(globalThis, 'document', previous)
    }
  })
})

describe('approval shortcut matching', () => {
  it('maps Ctrl+Enter to allow and Alt+Enter to reject outside Apple platforms', () => {
    expect(approvalShortcutAction({ ...plain, control: true }, 'Win32')).toBe('allow')
    expect(approvalShortcutAction({ ...plain, alt: true }, 'Win32')).toBe('reject')
    expect(approvalShortcutAction({ ...plain, meta: true }, 'Win32')).toBeNull()
    expect(approvalShortcutAction({ ...plain }, 'Win32')).toBeNull()
  })

  it('maps Command+Enter to allow and Option+Enter to reject on Apple platforms', () => {
    expect(approvalShortcutAction({ ...plain, meta: true }, 'MacIntel')).toBe('allow')
    expect(approvalShortcutAction({ ...plain, alt: true }, 'MacIntel')).toBe('reject')
    expect(approvalShortcutAction({ ...plain, control: true }, 'MacIntel')).toBeNull()
    expect(approvalShortcutAction({ ...plain }, 'MacIntel')).toBeNull()
  })

  it('requires an unmodified platform chord', () => {
    for (const modifiers of [
      { control: true, shift: true },
      { control: true, alt: true },
      { control: true, meta: true },
    ]) {
      expect(approvalShortcutAction({ ...plain, ...modifiers }, 'Win32')).toBeNull()
    }
    expect(approvalShortcutAction({ ...plain, alt: true, shift: true }, 'Win32')).toBeNull()
    expect(approvalShortcutAction({ ...plain, alt: true, meta: true }, 'MacIntel')).toBeNull()
    expect(approvalShortcutAction({ ...plain, meta: true, control: true }, 'MacIntel')).toBeNull()
  })
})
