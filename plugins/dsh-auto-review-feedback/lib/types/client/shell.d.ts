/**
 * Lossless shell display helpers.
 *
 * The original command is never rewritten: tokenization only produces style
 * spans, and layout only chooses visual row boundaries. Every character stays
 * in the source model so copying and annotation anchors keep their meaning.
 */
/** Presentation-only token categories. */
export type ShellTokenKind = 'plain' | 'command' | 'option' | 'string' | 'operator' | 'variable' | 'comment' | 'whitespace' | 'heredoc' | 'word';
/** One token range relative to its physical line. */
export interface ShellToken {
    readonly start: number;
    readonly end: number;
    readonly kind: ShellTokenKind;
    /** 0 for the outer command; 1+ for tokens inside a command string argument. */
    readonly depth: number;
    /** Wrapper command name recorded on the opening quote of a parsed command string. */
    readonly wrapper?: string;
}
/** One physical line: hard newlines are never joined or added. */
export interface ShellLine {
    readonly index: number;
    readonly text: string;
    readonly start: number;
    readonly end: number;
    readonly tokens: readonly ShellToken[];
    readonly kind: 'code' | 'heredoc' | 'heredoc-delimiter';
}
/** One visual row inside a physical line, as offsets relative to that line. */
export interface VisualRow {
    readonly start: number;
    readonly end: number;
    /** Visual continuation indent in monospace columns; never part of the source text. */
    readonly indent: number;
    /** Command-string block that owns this row when the line was laid out with blocks. */
    readonly block?: number;
}
/** One physical line plus its soft-wrapped visual rows. */
export interface ShellLayoutLine extends ShellLine {
    readonly rows: readonly VisualRow[];
}
/**
 * Tokenize a shell command for display only. Unterminated quotes and heredoc
 * boundaries degrade to safe spans; no source text is normalized.
 * @param command - original command string.
 * @returns physical lines with covering token spans.
 */
export declare function tokenizeShell(command: string): ShellLine[];
/**
 * Find every quoted shell command string in source order.
 * @param command - original shell command.
 * @returns command-string ranges with their nesting relationships.
 */
export declare function extractCommandStrings(command: string): ShellCommandString[];
/** Connector tokens that must end a visual row rather than start the next one. */
export declare function isConnector(value: string): boolean;
/** One quoted string argument that contains a parsed shell command. */
export interface ShellCommandString {
    readonly id: number;
    readonly depth: number;
    readonly start: number;
    readonly end: number;
    readonly innerStart: number;
    readonly innerEnd: number;
    readonly lineIndex: number;
    readonly parent: number | null;
    readonly wrapper: string | undefined;
}
/** Region of a physical line that belongs to one framed command-string block. */
export interface ShellBlockRange {
    readonly id: number;
    readonly start: number;
    readonly end: number;
}
/**
 * Soft-wrap one physical line into visual rows. Connectors always end a row so
 * each command starts at the left edge. When a command segment is too wide,
 * every option (long or short, with its value) starts an indented continuation
 * row; remaining arguments wrap at whitespace, and a token wider than one row
 * is split by grapheme as a last resort.
 * @param line - tokenized physical line.
 * @param maxWidth - usable content width in pixels.
 * @param measure - text width function matching the rendered monospace font.
 * @returns rows covering the original line exactly, without inserted newlines.
 */
export declare function wrapShellLine(line: ShellLine, maxWidth: number, measure: (value: string) => number, blocks?: readonly ShellBlockRange[]): VisualRow[];
/**
 * Tokenize and soft-wrap the entire command.
 * @param command - original shell command.
 * @param maxWidth - usable content width in pixels.
 * @param measure - text width function matching the rendered font.
 * @returns physical lines paired with visual rows.
 */
export declare function layoutShell(command: string, maxWidth: number, measure: (value: string) => number, blocks?: readonly ShellBlockRange[]): ShellLayoutLine[];
