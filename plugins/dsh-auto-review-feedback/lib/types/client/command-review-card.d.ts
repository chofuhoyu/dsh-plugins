/** Interactive shell command inspector for Auto review denials. */
import { type ReactNode } from 'react';
import type { AutoReviewFeedbackPanelProps } from './panel.js';
/** Props consumed by the command inspector. */
export interface CommandReviewCardProps extends AutoReviewFeedbackPanelProps {
    readonly command: string;
}
/**
 * Render the interactive command inspector, its annotations and approval decisions.
 * @param props - matched approval, shell command and injected card helpers.
 * @returns the inspector card.
 */
export declare function CommandReviewCard(props: CommandReviewCardProps): ReactNode;
