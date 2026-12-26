/** Pure layout-budget helpers for the approval card. */
/** The reviewer reason is shown in full up to this many rendered lines. */
export declare const REVIEW_LINE_LIMIT = 3;
/** The compact card may use most of the conversation scrollport so its content stays visible. */
export declare const CARD_VIEWPORT_RATIO = 0.8;
/** Largest whole-pixel footprint that still fits under a scrollport height. */
export declare function footprintHeight(viewportHeight: number): number;
/** Whether rendered text needs more than its allowed number of lines. */
export declare function exceedsLineLimit(renderedHeight: number, lineHeight: number, lineLimit: number): boolean;
/** Numeric line height for a hidden text meter, with the native 14px/1.55 content fallback. */
export declare function resolveLineHeight(computedLineHeight: string, computedFontSize: string): number;
