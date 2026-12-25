/**
 * Lossless shell display helpers.
 *
 * The original command is never rewritten: tokenization only produces style
 * spans, and layout only chooses visual row boundaries. Every character stays
 * in the source model so copying and annotation anchors keep their meaning.
 */

/** Presentation-only token categories. */
export type ShellTokenKind =
  | 'plain'
  | 'command'
  | 'option'
  | 'string'
  | 'operator'
  | 'variable'
  | 'comment'
  | 'whitespace'
  | 'heredoc'
  | 'word'

/** One token range relative to its physical line. */
export interface ShellToken {
  readonly start: number
  readonly end: number
  readonly kind: ShellTokenKind
}

/** One physical line: hard newlines are never joined or added. */
export interface ShellLine {
  readonly index: number
  readonly text: string
  readonly start: number
  readonly end: number
  readonly tokens: readonly ShellToken[]
  readonly kind: 'code' | 'heredoc' | 'heredoc-delimiter'
}

/** One visual row inside a physical line, as offsets relative to that line. */
export interface VisualRow {
  readonly start: number
  readonly end: number
  /** Visual continuation indent in monospace columns; never part of the source text. */
  readonly indent: number
}

/** One physical line plus its soft-wrapped visual rows. */
export interface ShellLayoutLine extends ShellLine {
  readonly rows: readonly VisualRow[]
}

interface PhysicalLine {
  readonly index: number
  readonly text: string
  readonly start: number
  readonly end: number
}

type QuoteState = 'none' | 'single' | 'double'

interface Heredoc {
  readonly delimiter: string
  readonly stripTabs: boolean
}

interface LexerState {
  quote: QuoteState
  readonly heredocs: Heredoc[]
}

const CONNECTORS = new Set(['&&', '||', '|', '|&', ';', '&'])
const OPERATORS = ['<<<', '<<-', '&>>', '&&', '||', '|&', ';;', '>>', '<<', '<>', '>&', '<&', '>|', '&>', ';', '|', '&', '<', '>', '(', ')']

function isInlineWhitespace(char: string): boolean {
  return char === ' ' || char === '\t'
}

function splitPhysicalLines(command: string): PhysicalLine[] {
  const lines: PhysicalLine[] = []
  const pattern = /\r\n|\n|\r/g
  let cursor = 0
  let index = 0
  for (;;) {
    pattern.lastIndex = cursor
    const match = pattern.exec(command)
    const end = match === null ? command.length : match.index
    lines.push({ index, text: command.slice(cursor, end), start: cursor, end })
    index += 1
    if (match === null) break
    cursor = match.index + match[0].length
  }
  return lines
}

function readQuoted(text: string, start: number, quote: '"' | "'"): { end: number; closed: boolean } {
  let index = start + 1
  while (index < text.length) {
    const char = text.charAt(index)
    if (quote === '"' && char === '\\') {
      index += Math.min(2, text.length - index)
      continue
    }
    index += 1
    if (char === quote) return { end: index, closed: true }
  }
  return { end: text.length, closed: false }
}

function unquoteDelimiter(raw: string): string {
  let value = raw
  if (value.length >= 2) {
    const first = value.charAt(0)
    const last = value.charAt(value.length - 1)
    if ((first === "'" || first === '"') && last === first) value = value.slice(1, -1)
  }
  return value.replace(/\\(.)/gs, '$1')
}

/**
 * Tokenize a shell command for display only. Unterminated quotes and heredoc
 * boundaries degrade to safe spans; no source text is normalized.
 * @param command - original command string.
 * @returns physical lines with covering token spans.
 */
export function tokenizeShell(command: string): ShellLine[] {
  const state: LexerState = { quote: 'none', heredocs: [] }
  const result: ShellLine[] = []

  for (const physical of splitPhysicalLines(command)) {
    const text = physical.text
    const tokens: ShellToken[] = []

    if (state.heredocs.length > 0) {
      const current = state.heredocs[0]!
      const check = current.stripTabs ? text.replace(/^\t+/u, '') : text
      if (check === current.delimiter) {
        state.heredocs.shift()
        tokens.push({ start: 0, end: text.length, kind: 'string' })
        result.push({ ...physical, tokens, kind: 'heredoc-delimiter' })
      } else {
        tokens.push({ start: 0, end: text.length, kind: 'heredoc' })
        result.push({ ...physical, tokens, kind: 'heredoc' })
      }
      continue
    }

    const push = (start: number, end: number, kind: ShellTokenKind): void => {
      if (end > start) tokens.push({ start, end, kind })
    }
    let index = 0

    while (index < text.length) {
      if (state.quote !== 'none') {
        const end = readQuoted(text, index - 1, state.quote === 'single' ? "'" : '"')
        const start = index
        index = end.end
        const closes = end.closed
        push(start, index, 'string')
        if (closes) state.quote = 'none'
        continue
      }

      const char = text.charAt(index)
      if (isInlineWhitespace(char)) {
        let end = index + 1
        while (end < text.length && isInlineWhitespace(text.charAt(end))) end += 1
        push(index, end, 'whitespace')
        index = end
        continue
      }

      const previousChar = index === 0 ? ' ' : text.charAt(index - 1)
      const commentStart = index === 0 || isInlineWhitespace(previousChar) || ';|&()<>'.includes(previousChar)
      if (char === '#' && commentStart) {
        push(index, text.length, 'comment')
        index = text.length
        continue
      }

      if (char === "'" || char === '"') {
        const start = index
        const quote = char === "'" ? 'single' : 'double'
        const quoteChar = char === "'" ? "'" : '"'
        const scanned = readQuoted(text, index, quoteChar)
        index = scanned.end
        push(start, index, 'string')
        if (!scanned.closed) state.quote = quote
        continue
      }

      if (char === '\\') {
        const start = index
        index += Math.min(2, text.length - index)
        push(start, index, 'operator')
        continue
      }

      let operator: string | undefined
      for (const candidate of OPERATORS) {
        if (text.startsWith(candidate, index)) {
          operator = candidate
          break
        }
      }
      if (operator !== undefined) {
        push(index, index + operator.length, 'operator')
        index += operator.length
        if (operator === '<<' || operator === '<<-') {
          let delimiterStart = index
          while (delimiterStart < text.length && isInlineWhitespace(text.charAt(delimiterStart))) delimiterStart += 1
          if (delimiterStart > index) {
            push(index, delimiterStart, 'whitespace')
            index = delimiterStart
          }
          let delimiterEnd = index
          while (delimiterEnd < text.length && !isInlineWhitespace(text.charAt(delimiterEnd))) {
            const delimiterChar = text.charAt(delimiterEnd)
            if (delimiterChar === "'" || delimiterChar === '"') {
              const scanned = readQuoted(text, delimiterEnd, delimiterChar)
              delimiterEnd = scanned.end
            } else if (delimiterChar === '\\') {
              delimiterEnd += Math.min(2, text.length - delimiterEnd)
            } else {
              delimiterEnd += 1
            }
          }
          if (delimiterEnd > index) {
            const raw = text.slice(index, delimiterEnd)
            push(index, delimiterEnd, 'string')
            const delimiter = unquoteDelimiter(raw)
            if (delimiter !== '') state.heredocs.push({ delimiter, stripTabs: operator === '<<-' })
            index = delimiterEnd
          }
        }
        continue
      }

      if (char === '$' && index + 1 < text.length) {
        const next = text.charAt(index + 1)
        if (next === '{') {
          const start = index
          const close = text.indexOf('}', index + 2)
          index = close < 0 ? text.length : close + 1
          push(start, index, 'variable')
          continue
        }
        if (/[A-Za-z_]/u.test(next)) {
          const start = index
          let end = index + 2
          while (end < text.length && /[A-Za-z0-9_]/u.test(text.charAt(end))) end += 1
          index = end
          push(start, index, 'variable')
          continue
        }
      }

      let end = index + 1
      while (end < text.length) {
        const current = text.charAt(end)
        if (isInlineWhitespace(current) || current === "'" || current === '"' || current === '\\' || current === '$' || current === '(' || current === ')') break
        if (OPERATORS.some(candidate => text.startsWith(candidate, end))) break
        end += 1
      }
      push(index, end, 'word')
      index = end
    }

    result.push({ ...physical, tokens: classifyTokens(text, tokens), kind: 'code' })
  }

  return result
}

function classifyTokens(text: string, tokens: readonly ShellToken[]): ShellToken[] {
  let atCommandStart = true
  return tokens.map((token) => {
    if (token.kind === 'whitespace' || token.kind === 'comment') return token
    if (token.kind === 'operator') {
      const value = text.slice(token.start, token.end)
      if (value === '&&' || value === '||' || value === '|' || value === '|&' || value === ';' || value === '&' || value === '(') {
        atCommandStart = true
      }
      return token
    }
    if (token.kind === 'string' || token.kind === 'variable') {
      if (atCommandStart) atCommandStart = false
      return token
    }
    if (token.kind === 'word') {
      const value = text.slice(token.start, token.end)
      let kind: ShellTokenKind = 'plain'
      if (value.startsWith('-')) kind = 'option'
      else if (atCommandStart) kind = 'command'
      if (kind === 'command') atCommandStart = false
      return { ...token, kind }
    }
    return token
  })
}

/** Connector tokens that must end a visual row rather than start the next one. */
export function isConnector(value: string): boolean {
  return CONNECTORS.has(value)
}

function isConnectorToken(text: string, token: ShellToken): boolean {
  if (token.kind !== 'operator') return false
  const value = text.slice(token.start, token.end)
  return isConnector(value) || value === '\\'
}

interface GraphemeRange {
  readonly start: number
  readonly end: number
}

const segmenter = typeof Intl !== 'undefined' && 'Segmenter' in Intl
  ? new Intl.Segmenter(undefined, { granularity: 'grapheme' })
  : undefined

function graphemeRanges(text: string): GraphemeRange[] {
  const ranges: GraphemeRange[] = []
  if (segmenter !== undefined) {
    for (const segment of segmenter.segment(text)) ranges.push({ start: segment.index, end: segment.index + segment.segment.length })
    return ranges
  }
  let offset = 0
  for (const character of Array.from(text)) {
    ranges.push({ start: offset, end: offset + character.length })
    offset += character.length
  }
  return ranges
}

interface Span {
  readonly start: number
  readonly end: number
}

function splitRange(
  graphemes: readonly GraphemeRange[],
  text: string,
  start: number,
  end: number,
  maxWidth: number,
  measure: (value: string) => number,
): Span[] {
  const rows: Span[] = []
  let rowStart = -1
  let rowEnd = -1
  let width = 0
  for (const grapheme of graphemes) {
    if (grapheme.end <= start || grapheme.start >= end) continue
    const clippedStart = Math.max(start, grapheme.start)
    const clippedEnd = Math.min(end, grapheme.end)
    if (clippedEnd <= clippedStart) continue
    const piece = text.slice(clippedStart, clippedEnd)
    const pieceWidth = measure(piece)
    if (rowStart >= 0 && width + pieceWidth > maxWidth + 0.01) {
      rows.push({ start: rowStart, end: rowEnd })
      rowStart = -1
      width = 0
    }
    if (rowStart < 0) rowStart = clippedStart
    rowEnd = clippedEnd
    width += pieceWidth
  }
  if (rowStart >= 0) rows.push({ start: rowStart, end: rowEnd })
  return rows.length > 0 ? rows : [{ start, end }]
}

interface Unit {
  readonly start: number
  readonly end: number
  readonly tokens: readonly ShellToken[]
  readonly option: boolean
}

interface Group {
  readonly start: number
  readonly end: number
  readonly tokens: readonly ShellToken[]
  readonly option: boolean
}

interface Segment {
  readonly start: number
  readonly end: number
  readonly tokens: readonly ShellToken[]
}

const CONTINUATION_INDENT = 2

function firstNonWhitespace(tokens: readonly ShellToken[]): ShellToken | undefined {
  return tokens.find(token => token.kind !== 'whitespace')
}

function buildUnits(text: string, tokens: readonly ShellToken[]): Unit[] {
  const units: Unit[] = []
  let current: ShellToken[] = []
  let hasNonWhitespace = false
  let previousNonWhitespace: ShellToken | null = null
  let whitespaceSince = false
  const flush = (): void => {
    if (current.length === 0) return
    const first = current[0]!
    const last = current[current.length - 1]!
    units.push({
      start: first.start,
      end: last.end,
      tokens: current,
      option: firstNonWhitespace(current)?.kind === 'option',
    })
    current = []
    hasNonWhitespace = false
    previousNonWhitespace = null
    whitespaceSince = false
  }
  for (const token of tokens) {
    if (token.kind === 'whitespace') {
      current.push(token)
      whitespaceSince = true
      continue
    }
    const connector = isConnectorToken(text, token)
    const breakBefore = hasNonWhitespace
      && !connector
      && (
        (previousNonWhitespace !== null && isConnectorToken(text, previousNonWhitespace))
        || whitespaceSince
      )
    if (breakBefore) flush()
    current.push(token)
    hasNonWhitespace = true
    previousNonWhitespace = token
    whitespaceSince = false
  }
  flush()
  return units
}

function isValueUnit(text: string, unit: Unit): boolean {
  const first = firstNonWhitespace(unit.tokens)
  if (first === undefined) return false
  if (first.kind === 'option' || first.kind === 'operator') return false
  return !isConnectorToken(text, first)
}

/**
 * Turn argument units into option groups. A long or short option stays with
 * its first value argument while the pair fits a continuation row; a value
 * that fits on its own row keeps its own row instead of being split mid-token.
 */
function buildGroups(
  text: string,
  units: readonly Unit[],
  splitLimit: number,
  measure: (value: string) => number,
): Group[] {
  const groups: Group[] = []
  for (let index = 0; index < units.length; index += 1) {
    const unit = units[index]!
    if (!unit.option) {
      groups.push({ start: unit.start, end: unit.end, tokens: unit.tokens, option: false })
      continue
    }
    const next = units[index + 1]
    if (next !== undefined && isValueUnit(text, next)) {
      const combinedWidth = measure(text.slice(unit.start, next.end))
      const valueWidth = measure(text.slice(next.start, next.end))
      if (combinedWidth <= splitLimit + 0.01 || valueWidth > splitLimit + 0.01) {
        groups.push({
          start: unit.start,
          end: next.end,
          tokens: [...unit.tokens, ...next.tokens],
          option: true,
        })
        index += 1
        continue
      }
    }
    groups.push({ start: unit.start, end: unit.end, tokens: unit.tokens, option: true })
  }
  return groups
}

function isLineBreakConnector(text: string, token: ShellToken): boolean {
  if (token.kind !== 'operator') return false
  return CONNECTORS.has(text.slice(token.start, token.end))
}

/** Split a physical line after every shell connector, keeping the connector with its row. */
function splitSegments(text: string, tokens: readonly ShellToken[]): Segment[] {
  const segments: Segment[] = []
  let current: ShellToken[] = []
  const flush = (): void => {
    if (current.length === 0) return
    segments.push({
      start: current[0]!.start,
      end: current[current.length - 1]!.end,
      tokens: current,
    })
    current = []
  }
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index]!
    current.push(token)
    if (!isLineBreakConnector(text, token)) continue
    while (index + 1 < tokens.length && tokens[index + 1]!.kind === 'whitespace') {
      index += 1
      current.push(tokens[index]!)
    }
    flush()
  }
  flush()
  if (segments.length === 0) {
    return [{ start: 0, end: text.length, tokens }]
  }
  return segments
}

function connectorSuffixStart(text: string, tokens: readonly ShellToken[], fallback: number): number {
  for (let index = tokens.length - 1; index >= 0; index -= 1) {
    const token = tokens[index]!
    if (token.kind === 'whitespace') continue
    return isConnectorToken(text, token) ? token.start : fallback
  }
  return fallback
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
export function wrapShellLine(
  line: ShellLine,
  maxWidth: number,
  measure: (value: string) => number,
): VisualRow[] {
  const text = line.text
  if (text === '') return [{ start: 0, end: 0, indent: 0 }]
  if (!(maxWidth > 0)) return [{ start: 0, end: text.length, indent: 0 }]
  const graphemes = graphemeRanges(text)
  let tokens = line.tokens
  let cursor = 0
  let covered = true
  for (const token of tokens) {
    if (token.start > cursor) { covered = false; break }
    cursor = Math.max(cursor, token.end)
  }
  if (cursor < text.length) covered = false
  if (!covered || tokens.length === 0) {
    tokens = [{ start: 0, end: text.length, kind: line.kind === 'heredoc' ? 'heredoc' : 'plain' }]
  }

  const indentWidth = measure(' '.repeat(CONTINUATION_INDENT))
  const indentation = indentWidth + 1 < maxWidth ? CONTINUATION_INDENT : 0
  const continuationWidth = indentation > 0 ? indentWidth : 0
  const splitLimit = Math.max(1, maxWidth - continuationWidth)
  const rows: VisualRow[] = []

  for (const segment of splitSegments(text, tokens)) {
    const segmentText = text.slice(segment.start, segment.end)
    if (measure(segmentText) <= maxWidth + 0.01) {
      rows.push({ start: segment.start, end: segment.end, indent: 0 })
      continue
    }
    const groups = buildGroups(text, buildUnits(text, segment.tokens), splitLimit, measure)
    const segmentRows: VisualRow[] = []
    let rowOpen = false
    let rowStart = -1
    let rowEnd = -1
    let rowWidth = 0
    let rowIndent = 0
    let rowCount = 0
    const flushRow = (): void => {
      if (rowOpen && rowStart >= 0) segmentRows.push({ start: rowStart, end: rowEnd, indent: rowIndent })
      rowOpen = false
      rowStart = -1
      rowEnd = -1
      rowWidth = 0
    }
    const beginRow = (): void => {
      rowIndent = rowCount === 0 ? 0 : indentation
      rowCount += 1
      rowOpen = true
      rowStart = -1
      rowEnd = -1
      rowWidth = 0
    }
    const rowAvailable = (): number => maxWidth - (rowIndent > 0 ? continuationWidth : 0)
    const appendRow = (start: number, end: number, width: number): void => {
      if (!rowOpen) beginRow()
      if (rowStart < 0) rowStart = start
      rowEnd = end
      rowWidth += width
    }

    for (const group of groups) {
      const groupText = text.slice(group.start, group.end)
      const groupWidth = measure(groupText)
      if (group.option && rowOpen) flushRow()
      if (!rowOpen) beginRow()
      if (rowStart >= 0 && rowWidth + groupWidth > rowAvailable() + 0.01) {
        flushRow()
        beginRow()
      }
      if (groupWidth <= rowAvailable() + 0.01) {
        appendRow(group.start, group.end, groupWidth)
        continue
      }
      if (rowStart >= 0) {
        flushRow()
        beginRow()
      }
      const suffixStart = connectorSuffixStart(text, group.tokens, group.end)
      const suffix = suffixStart < group.end ? text.slice(suffixStart, group.end) : ''
      const suffixWidth = suffix === '' ? 0 : measure(suffix)
      const reserveSuffix = suffix !== '' && suffixWidth < splitLimit && suffixStart > group.start
      const prefixEnd = reserveSuffix ? suffixStart : group.end
      const prefixLimit = reserveSuffix ? Math.max(1, splitLimit - suffixWidth) : splitLimit
      const pieces = splitRange(graphemes, text, group.start, prefixEnd, prefixLimit, measure)
      pieces.forEach((piece, index) => {
        if (index > 0) {
          flushRow()
          beginRow()
        }
        appendRow(piece.start, piece.end, measure(text.slice(piece.start, piece.end)))
        if (index === pieces.length - 1 && reserveSuffix) appendRow(suffixStart, group.end, suffixWidth)
      })
    }
    flushRow()
    rows.push(...segmentRows)
  }
  return rows.length > 0 ? rows : [{ start: 0, end: text.length, indent: 0 }]
}

/**
 * Tokenize and soft-wrap the entire command.
 * @param command - original shell command.
 * @param maxWidth - usable content width in pixels.
 * @param measure - text width function matching the rendered font.
 * @returns physical lines paired with visual rows.
 */
export function layoutShell(
  command: string,
  maxWidth: number,
  measure: (value: string) => number,
): ShellLayoutLine[] {
  return tokenizeShell(command).map(line => ({
    ...line,
    rows: wrapShellLine(line, maxWidth, measure),
  }))
}
