/** DSH-wide keyboard ownership for the mounted review card. */
import type { ShortcutFixedInput } from '@deepseek-ai/dsh-client-shortcuts/client'
import { approvalShortcutAction, type ApprovalShortcut } from './shortcuts.js'

export type ApprovalShortcutAction = ApprovalShortcut

export interface GlobalApprovalShortcutState {
  /** The approval can still be answered. */
  readonly editable: boolean
}

export interface ApprovalShortcutMatch {
  readonly action: ApprovalShortcutAction
}

const KEY_OWNERS = [
  'a[href]', 'area[href]', 'button', 'summary',
  'input', 'select', 'textarea',
  '[contenteditable="true"]', '[contenteditable=""]',
  '[role="button"]', '[role="link"]', '[role="checkbox"]', '[role="radio"]', '[role="switch"]',
  '[role="tab"]', '[role="menuitem"]', '[role="menuitemcheckbox"]', '[role="menuitemradio"]',
  '[role="option"]', '[role="combobox"]', '[role="textbox"]', '[role="searchbox"]',
  '[role="slider"]', '[role="spinbutton"]',
].join(', ')

/**
 * Resolve a DSH-wide keydown that belongs to the mounted review card.
 *
 * The card's own keydown handler keeps its textarea rules, focused action
 * buttons, and IME handling. This resolver widens the same chords to the rest
 * of the DSH page. Editable fields, terminals, local controls, and an open
 * menu/dialog still own their keys.
 * @param input - fixed keyboard input from the DSH shortcut service.
 * @param state - whether the approval can still be answered.
 * @param platform - optional platform override for tests.
 * @returns the approval action to run, or null when another owner keeps the key.
 */
export function globalApprovalShortcut(
  input: ShortcutFixedInput,
  state: GlobalApprovalShortcutState,
  platform?: string,
): ApprovalShortcutMatch | null {
  if (input.type !== 'keydown') return null
  const { gesture, context } = input
  if (!state.editable || gesture.defaultPrevented || gesture.composing || gesture.repeat) return null
  if (context.modal !== null || context.region !== 'page') return null
  const target = context.target
  if (target === null || target.closest('[data-auto-review-feedback-card]') !== null) return null
  if (target.closest(KEY_OWNERS) !== null) return null

  if (gesture.code !== 'Enter') return null
  const action = approvalShortcutAction(gesture, platform)
  return action === null ? null : { action }
}
