/**
 * Platform-aware approval shortcuts and their keycap labels. DSH's review
 * composer names the platform on the document and falls back to the browser
 * platform.
 */
export type ApprovalShortcut = 'allow' | 'reject';
export interface ApprovalShortcutModifiers {
    readonly meta: boolean;
    readonly control: boolean;
    readonly alt: boolean;
    readonly shift: boolean;
}
export interface ApprovalShortcutHint {
    /** Unboxed keycap labels, with '+' kept as its own token for a Ctrl chord. */
    readonly keys: readonly string[];
    /** `aria-keyshortcuts` value for the same action. */
    readonly aria: string;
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
export declare function approvalShortcutAction(modifiers: ApprovalShortcutModifiers, platform?: string): ApprovalShortcut | null;
/**
 * Describe one approval shortcut in the platform's native keycap spelling.
 * @param shortcut - the card action whose keys should be shown.
 * @param platform - optional platform override for tests.
 * @returns the visible key tokens and the accessible shortcut value.
 */
export declare function approvalShortcutHint(shortcut: ApprovalShortcut, platform?: string): ApprovalShortcutHint;
