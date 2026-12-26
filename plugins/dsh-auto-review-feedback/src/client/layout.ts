/** Pure layout-budget helpers for the approval card. */

/** The reviewer reason is shown in full up to this many rendered lines. */
export const REVIEW_LINE_LIMIT = 3

/** The compact card may use most of the conversation scrollport so its content stays visible. */
export const CARD_VIEWPORT_RATIO = 0.8

/** Largest whole-pixel footprint that still fits under a scrollport height. */
export function footprintHeight(viewportHeight: number): number {
  if (!Number.isFinite(viewportHeight) || viewportHeight <= 0) return 0
  return Math.floor(viewportHeight * CARD_VIEWPORT_RATIO)
}

/** Whether rendered text needs more than its allowed number of lines. */
export function exceedsLineLimit(renderedHeight: number, lineHeight: number, lineLimit: number): boolean {
  if (!Number.isFinite(renderedHeight) || !Number.isFinite(lineHeight)) return false
  if (renderedHeight <= 0 || lineHeight <= 0 || lineLimit <= 0) return false
  // Subpixel layout can put an exactly-on-limit box a fraction above the
  // mathematical line-height product. Only a real extra line should fold.
  return renderedHeight > lineHeight * lineLimit + 0.5
}

/** Numeric line height for a hidden text meter, with the native 14px/1.55 content fallback. */
export function resolveLineHeight(computedLineHeight: string, computedFontSize: string): number {
  const explicit = Number.parseFloat(computedLineHeight)
  if (Number.isFinite(explicit) && explicit > 0) return explicit
  const fontSize = Number.parseFloat(computedFontSize)
  return Number.isFinite(fontSize) && fontSize > 0 ? fontSize * 1.55 : 21.7
}
