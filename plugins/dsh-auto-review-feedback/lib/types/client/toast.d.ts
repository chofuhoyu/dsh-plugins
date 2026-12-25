/** One lightweight app-wide toast for successful feedback submission. */
import { type ReactNode } from 'react';
/** Current toast value. */
export interface FeedbackToastState {
    readonly id: number;
    readonly text: string;
    readonly error: boolean;
}
/**
 * Show one feedback toast, replacing any previous one and restarting its hold.
 * @param text - already-localized copy.
 * @param error - whether the banner renders the error tone.
 */
export declare function showFeedbackToast(text: string, error?: boolean): void;
/** Subscribe to toast changes. */
export declare function subscribeFeedbackToast(listener: () => void): () => void;
/** Read the current toast. */
export declare function feedbackToastSnapshot(): FeedbackToastState | null;
/** Clear the toast and its timer on plugin disposal. */
export declare function disposeFeedbackToast(): void;
/** The overlay banner; renders nothing while no toast is active. */
export declare function FeedbackToastView(): ReactNode;
