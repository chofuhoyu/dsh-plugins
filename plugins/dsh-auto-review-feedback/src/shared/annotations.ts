/** Validation and anchoring helpers shared by the annotation pass and the card. */
import type { ReviewAnnotation } from './types.js'

/** Upper bounds kept generous enough for real commands while bounding untrusted model output. */
export const MAX_ANNOTATION_QUOTE_CHARS = 2000
export const MAX_ANNOTATION_TITLE_CHARS = 80
export const MAX_ANNOTATION_NOTE_CHARS = 1000

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function cleanText(value: unknown, max: number, collapseWhitespace: boolean): string | undefined {
  if (typeof value !== 'string') return undefined
  const cleaned = (collapseWhitespace ? value.replace(/\s+/gu, ' ') : value).trim()
  if (cleaned === '') return undefined
  return cleaned.slice(0, max)
}

/**
 * Locate one verbatim quote when it occurs exactly once in the command.
 * Repeated or missing fragments cannot be anchored safely and are dropped.
 * @param command - original command string.
 * @param quote - exact substring emitted by the annotation model.
 * @returns source offsets, or undefined when the quote is absent or ambiguous.
 */
export function findUniqueQuote(command: string, quote: string): { readonly start: number; readonly end: number } | undefined {
  if (quote === '') return undefined
  const start = command.indexOf(quote)
  if (start < 0) return undefined
  if (command.indexOf(quote, start + 1) >= 0) return undefined
  return { start, end: start + quote.length }
}

/**
 * Validate and anchor raw model annotations against the original command.
 * @param command - original shell command, never normalized.
 * @param candidates - untrusted `annotations` array from the model.
 * @param maxCount - configured annotation ceiling.
 * @returns accepted annotations with source offsets, ordered by position.
 */
export function validateAnnotations(
  command: string,
  candidates: unknown,
  maxCount: number,
): ReviewAnnotation[] {
  if (!Array.isArray(candidates) || !Number.isSafeInteger(maxCount) || maxCount <= 0) return []
  const accepted: ReviewAnnotation[] = []
  for (const candidate of candidates) {
    if (accepted.length >= maxCount) break
    if (!isRecord(candidate)) continue
    const rawQuote = candidate['quote']
    if (typeof rawQuote !== 'string' || rawQuote.length === 0 || rawQuote.length > MAX_ANNOTATION_QUOTE_CHARS) continue
    const title = cleanText(candidate['title'], MAX_ANNOTATION_TITLE_CHARS, true)
    const note = cleanText(candidate['note'], MAX_ANNOTATION_NOTE_CHARS, false)
    if (title === undefined || note === undefined) continue
    const range = findUniqueQuote(command, rawQuote)
    if (range === undefined) continue
    if (accepted.some(item => range.start < item.end && item.start < range.end)) continue
    accepted.push({ ...range, quote: rawQuote, title, note })
  }
  accepted.sort((left, right) => left.start - right.start)
  return accepted
}

/**
 * Compute the 1-based original line containing one source offset.
 * @param command - original command string.
 * @param offset - UTF-16 offset inside the command.
 * @returns the physical line number.
 */
export function lineNumberAtOffset(command: string, offset: number): number {
  const upto = Math.max(1, Math.min(command.length, offset))
  let line = 1
  for (let index = 0; index < upto; index += 1) {
    if (command.charCodeAt(index) === 10) line += 1
  }
  return line
}
