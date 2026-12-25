/**
 * Platform-aware approval shortcuts and their keycap labels. DSH's review
 * composer names the platform on the document and falls back to the browser
 * platform.
 */
export type ApprovalShortcut = 'allow' | 'reject'

export interface ApprovalShortcutModifiers {
  readonly meta: boolean
  readonly control: boolean
  readonly alt: boolean
  readonly shift: boolean
}

export interface ApprovalShortcutHint {
  /** Unboxed keycap labels, with '+' kept as its own token for a Ctrl chord. */
  readonly keys: readonly string[]
  /** `aria-keyshortcuts` value for the same action. */
  readonly aria: string
}

function activePlatform(): string {
  if (typeof document !== 'undefined') {
    const declared = document.documentElement.dataset['platform']
    if (declared !== undefined && declared !== '') return declared
  }
  if (typeof navigator !== 'undefined' && typeof navigator.platform === 'string') return navigator.platform
  return ''
}

function usesCommand(platform: string): boolean {
  return /darwin|mac|iphone|ipad/iu.test(platform)
}

/**
 * Resolve the modified Enter chord for an approval action on this platform.
 * Apple platforms use Cmd+Enter to allow and Option+Enter to reject; other
 * platforms use Ctrl+Enter and Alt+Enter. Plain Enter, Escape, Shift chords,
 * and the other platform's primary modifier are deliberately not shortcuts.
 * @param modifiers - the modifier state of an Enter keydown.
 * @param platform - optional platform override for tests.
 * @returns the approval action for the chord, or null when another owner keeps it.
 */
export function approvalShortcutAction(
  modifiers: ApprovalShortcutModifiers,
  platform = activePlatform(),
): ApprovalShortcut | null {
  if (modifiers.shift) return null
  if (modifiers.alt) {
    return modifiers.meta || modifiers.control ? null : 'reject'
  }
  if (usesCommand(platform)) {
    return modifiers.meta && !modifiers.control ? 'allow' : null
  }
  return modifiers.control && !modifiers.meta ? 'allow' : null
}

/**
 * Describe one approval shortcut in the platform's native keycap spelling.
 * @param shortcut - the card action whose keys should be shown.
 * @param platform - optional platform override for tests.
 * @returns the visible key tokens and the accessible shortcut value.
 */
export function approvalShortcutHint(shortcut: ApprovalShortcut, platform = activePlatform()): ApprovalShortcutHint {
  const command = usesCommand(platform)
  if (shortcut === 'allow') {
    return command
      ? { keys: ['⌘', 'Enter'], aria: 'Meta+Enter' }
      : { keys: ['Ctrl', '+', 'Enter'], aria: 'Control+Enter' }
  }
  return command
    ? { keys: ['⌥', 'Enter'], aria: 'Alt+Enter' }
    : { keys: ['Alt', '+', 'Enter'], aria: 'Alt+Enter' }
}
