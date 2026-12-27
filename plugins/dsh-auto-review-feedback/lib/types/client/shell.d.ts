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
/**
 * Replace direct child command strings in a snippet with display labels.
 * @param source - original snippet text.
 * @param baseOffset - snippet start offset inside the full command.
 * @param commandStrings - all command strings extracted from the full command.
 * @param parent - descriptor id whose direct children are collapsed, or null for the outer command.
 * @param label - display label for one collapsed command string.
 * @returns the display text plus marker and replacement mappings.
 */
export declare function buildCommandStringView(source: string, baseOffset: number, commandStrings: readonly ShellCommandString[], parent: number | null, label: (commandString: ShellCommandString) => string): ShellCommandStringView;
/**
 * Map annotations that belong to one view into its display coordinates.
 * Annotations that touch a collapsed child are left for that child's card.
 * @param annotations - annotations in full-command coordinates.
 * @param viewStart - view start offset inside the full command.
 * @param viewEnd - view end offset inside the full command.
 * @param children - command strings collapsed in this view.
 * @param replacements - replacements for those children.
 * @returns annotation slices local to the view text, preserving source indices.
 */
export declare function mapCommandStringAnnotations(annotations: readonly {
    readonly start: number;
    readonly end: number;
}[], viewStart: number, viewEnd: number, children: readonly ShellCommandString[], replacements: readonly ShellCommandStringReplacement[]): ShellViewAnnotation[];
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
/** One replacement of a direct child command string in a display text. */
export interface ShellCommandStringReplacement {
    readonly start: number;
    readonly end: number;
    readonly displayStart: number;
    readonly displayEnd: number;
}
/** One clickable command-string marker in a display text. */
export interface ShellCommandStringMarker {
    readonly id: number;
    readonly start: number;
    readonly end: number;
    readonly originalStart: number;
    readonly originalEnd: number;
}
/** A command view whose direct child command strings were collapsed to markers. */
export interface ShellCommandStringView {
    readonly text: string;
    readonly markers: readonly ShellCommandStringMarker[];
    readonly replacements: readonly ShellCommandStringReplacement[];
}
/** One annotation mapped into a command view's local coordinates. */
export interface ShellViewAnnotation {
    readonly start: number;
    readonly end: number;
    readonly index: number;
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
export declare function wrapShellLine(line: ShellLine, maxWidth: number, measure: (value: string) => number): VisualRow[];
/**
 * Tokenize and soft-wrap the entire command.
 * @param command - original shell command.
 * @param maxWidth - usable content width in pixels.
 * @param measure - text width function matching the rendered font.
 * @returns physical lines paired with visual rows.
 */
export declare function layoutShell(command: string, maxWidth: number, measure: (value: string) => number): ShellLayoutLine[];
