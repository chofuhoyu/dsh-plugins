/** Validation and anchoring helpers shared by the annotation pass and the card. */
import type { ReviewAnnotation } from './types.js';
/** Upper bounds kept generous enough for real commands while bounding untrusted model output. */
export declare const MAX_ANNOTATION_QUOTE_CHARS = 2000;
export declare const MAX_ANNOTATION_TITLE_CHARS = 80;
export declare const MAX_ANNOTATION_NOTE_CHARS = 1000;
/**
 * Locate one verbatim quote when it occurs exactly once in the command.
 * Repeated or missing fragments cannot be anchored safely and are dropped.
 * @param command - original command string.
 * @param quote - exact substring emitted by the annotation model.
 * @returns source offsets, or undefined when the quote is absent or ambiguous.
 */
export declare function findUniqueQuote(command: string, quote: string): {
    readonly start: number;
    readonly end: number;
} | undefined;
/**
 * Validate and anchor raw model annotations against the original command.
 * @param command - original shell command, never normalized.
 * @param candidates - untrusted `annotations` array from the model.
 * @param maxCount - configured annotation ceiling.
 * @returns accepted annotations with source offsets, ordered by position.
 */
export declare function validateAnnotations(command: string, candidates: unknown, maxCount: number): ReviewAnnotation[];
/**
 * Compute the 1-based original line containing one source offset.
 * @param command - original command string.
 * @param offset - UTF-16 offset inside the command.
 * @returns the physical line number.
 */
export declare function lineNumberAtOffset(command: string, offset: number): number;
