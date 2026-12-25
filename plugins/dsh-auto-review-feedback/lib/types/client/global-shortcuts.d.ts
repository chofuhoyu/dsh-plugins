/** DSH-wide keyboard ownership for the mounted review card. */
import type { ShortcutFixedInput } from '@deepseek-ai/dsh-client-shortcuts/client';
import { type ApprovalShortcut } from './shortcuts.js';
export type ApprovalShortcutAction = ApprovalShortcut;
export interface GlobalApprovalShortcutState {
    /** The approval can still be answered. */
    readonly editable: boolean;
}
export interface ApprovalShortcutMatch {
    readonly action: ApprovalShortcutAction;
}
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
export declare function globalApprovalShortcut(input: ShortcutFixedInput, state: GlobalApprovalShortcutState, platform?: string): ApprovalShortcutMatch | null;
