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
  /** 0 for the outer command; 1+ for tokens inside a command string argument. */
  readonly depth: number
  /** Wrapper command name recorded on the opening quote of a parsed command string. */
  readonly wrapper?: string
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
const MAX_COMMAND_STRING_DEPTH = 4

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

    if (state.heredocs.length > 0) {
      const current = state.heredocs[0]!
      const check = current.stripTabs ? text.replace(/^\t+/u, '') : text
      if (check === current.delimiter) {
        state.heredocs.shift()
        result.push({ ...physical, tokens: [{ start: 0, end: text.length, kind: 'string', depth: 0 }], kind: 'heredoc-delimiter' })
      } else {
        result.push({ ...physical, tokens: [{ start: 0, end: text.length, kind: 'heredoc', depth: 0 }], kind: 'heredoc' })
      }
      continue
    }

    const raw = tokenizePhysicalLine(text, state)
    result.push({
      ...physical,
      tokens: expandCommandStrings(text, classifyTokens(text, raw), 0, MAX_COMMAND_STRING_DEPTH),
      kind: 'code',
    })
  }

  return result
}

function tokenizePhysicalLine(text: string, state: LexerState): ShellToken[] {
  const tokens: ShellToken[] = []
  const push = (start: number, end: number, kind: ShellTokenKind): void => {
    if (end > start) tokens.push({ start, end, kind, depth: 0 })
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

  return tokens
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

interface CommandArg {
  readonly index: number
  readonly text: string
}

interface OptionSpec {
  readonly shortValues?: string
  readonly longValues?: readonly string[]
}

interface WrapperSpec extends OptionSpec {
  readonly operandsBeforeCommand?: number
  readonly skipAssignments?: boolean
}

const SHELL_COMMANDS = new Set(['sh', 'bash', 'zsh', 'dash', 'ksh', 'ash', 'mksh', 'fish', 'csh', 'tcsh'])
const REMOTE_SHELLS = new Set(['ssh', 'mosh'])
const CONTAINER_COMMANDS = new Set(['kubectl', 'docker', 'podman', 'nerdctl', 'crictl', 'oc'])
const FIND_EXEC_FLAGS = new Set(['-exec', '-execdir', '-ok', '-okdir'])
const SHELL_SHORT_VALUES = new Set(['o', 'O', 'C'])
const SHELL_LONG_VALUES = new Set(['--rcfile', '--init-file', '--init-command'])
const SSH_SHORT_VALUES = 'BbcdDEeFIiJLlmOopQRSWw'
const PREFIX_WRAPPERS = new Map<string, WrapperSpec>([
  ['sudo', { shortValues: 'agCDhpRrTtUu', longValues: ['--user', '--group', '--host', '--prompt', '--other-user', '--close-from', '--chdir', '--chroot', '--command-timeout', '--role', '--type', '--auth-type'] }],
  ['doas', { shortValues: 'Cu' }],
  ['env', { shortValues: 'uCS', longValues: ['--unset', '--split-string', '--chdir'], skipAssignments: true }],
  ['command', {}],
  ['exec', { shortValues: 'a' }],
  ['nohup', {}],
  ['time', { shortValues: 'fo', longValues: ['--format', '--output'] }],
  ['nice', { shortValues: 'n', longValues: ['--adjustment'] }],
  ['timeout', { shortValues: 'sk', longValues: ['--signal', '--kill-after'], operandsBeforeCommand: 1 }],
  ['stdbuf', { shortValues: 'ioe', longValues: ['--input', '--output', '--error'] }],
  ['setsid', { shortValues: 'c' }],
  ['xargs', { shortValues: 'aEdILnPs', longValues: ['--arg-file', '--eof', '--delimiter', '--replace', '--max-lines', '--max-args', '--max-procs', '--max-chars', '--process-slot-var'] }],
  ['sshpass', { shortValues: 'dfpP' }],
  ['nsenter', { shortValues: 'SGt', longValues: ['--target', '--setuid', '--setgid', '--wd', '--root'] }],
  ['chroot', { longValues: ['--userspec', '--groups'], operandsBeforeCommand: 1 }],
  ['taskset', { operandsBeforeCommand: 1 }],
  ['busybox', {}],
  ['toybox', {}],
])

function commandBasename(value: string): string {
  let name = value
  if (name.length >= 2) {
    const first = name.charAt(0)
    const last = name.charAt(name.length - 1)
    if ((first === "'" || first === '"') && last === first) name = name.slice(1, -1)
  }
  const slash = Math.max(name.lastIndexOf('/'), name.lastIndexOf('\\'))
  if (slash >= 0) name = name.slice(slash + 1)
  return name.replace(/\.exe$/iu, '').toLowerCase()
}

function quotedStringRange(text: string, token: ShellToken): { innerStart: number; innerEnd: number } | undefined {
  if (token.kind !== 'string' || token.end - token.start < 2) return undefined
  const quote = text.charAt(token.start)
  if (quote !== "'" && quote !== '"') return undefined
  if (text.charAt(token.end - 1) !== quote) return undefined
  return { innerStart: token.start + 1, innerEnd: token.end - 1 }
}

function commandArgs(text: string, tokens: readonly ShellToken[], start: number, end: number): CommandArg[] {
  const args: CommandArg[] = []
  for (let index = start; index < end; index += 1) {
    const token = tokens[index]!
    if (token.kind === 'whitespace' || token.kind === 'comment') continue
    args.push({ index, text: text.slice(token.start, token.end) })
  }
  return args
}

function commandRanges(text: string, tokens: readonly ShellToken[]): { start: number; end: number }[] {
  const ranges: { start: number; end: number }[] = []
  let start = 0
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index]!
    if (token.kind !== 'operator') continue
    const value = text.slice(token.start, token.end)
    if (!CONNECTORS.has(value) && value !== '(' && value !== ')') continue
    ranges.push({ start, end: index })
    start = index + 1
  }
  ranges.push({ start, end: tokens.length })
  return ranges
}

function isRedirectionOperator(value: string): boolean {
  return ['<', '>', '>>', '<<', '<<-', '<<<', '<>', '>&', '<&', '>|', '&>', '&>>'].includes(value)
}

function findCommandIndex(text: string, tokens: readonly ShellToken[], start: number, end: number): number | undefined {
  let index = start
  while (index < end) {
    const token = tokens[index]!
    if (token.kind === 'comment') return undefined
    if (token.kind === 'whitespace') {
      index += 1
      continue
    }
    if (token.kind === 'operator') {
      const value = text.slice(token.start, token.end)
      if (isRedirectionOperator(value)) {
        index += 2
        continue
      }
      return undefined
    }
    if (token.kind === 'word' || token.kind === 'command' || token.kind === 'plain') {
      const value = text.slice(token.start, token.end)
      if (value === '!') {
        index += 1
        continue
      }
      if (/^[A-Za-z_][A-Za-z0-9_]*=/u.test(value)) {
        index += 1
        continue
      }
      if (value.endsWith('=') && tokens[index + 1]?.kind === 'string') {
        index += 2
        continue
      }
      return index
    }
    if (token.kind === 'string') return index
    return undefined
  }
  return undefined
}

function advanceOption(args: readonly CommandArg[], index: number, spec: OptionSpec): number {
  const value = args[index]!.text
  if (value.startsWith('--')) {
    const equal = value.indexOf('=')
    if (equal < 0 && spec.longValues?.includes(value)) return 2
    return 1
  }
  const short = spec.shortValues ?? ''
  for (let position = 1; position < value.length; position += 1) {
    if (!short.includes(value.charAt(position))) continue
    return position === value.length - 1 ? 2 : 1
  }
  return 1
}

function parseOperandStart(args: readonly CommandArg[], spec: WrapperSpec): number {
  let index = 0
  while (index < args.length) {
    const value = args[index]!.text
    if (value === '--') {
      index += 1
      break
    }
    if (!value.startsWith('-') || value === '-') break
    index += advanceOption(args, index, spec)
  }
  if (spec.skipAssignments === true) {
    while (index < args.length && /^[A-Za-z_][A-Za-z0-9_]*=/u.test(args[index]!.text)) index += 1
  }
  return index + (spec.operandsBeforeCommand ?? 0)
}

function shellCommandArgument(args: readonly CommandArg[]): number | undefined {
  let index = 0
  while (index < args.length) {
    const value = args[index]!.text
    if (value === '--') return undefined
    if (!value.startsWith('-') || value === '-') return undefined
    if (value.startsWith('--')) {
      if (value === '--command') return args[index + 1]?.index
      const equal = value.indexOf('=')
      const name = equal >= 0 ? value.slice(0, equal) : value
      if (equal < 0 && SHELL_LONG_VALUES.has(name)) {
        index += 2
        continue
      }
      index += 1
      continue
    }
    let consumeNext = false
    for (let position = 1; position < value.length; position += 1) {
      const character = value.charAt(position)
      if (character === 'c') return args[index + 1]?.index
      if (!SHELL_SHORT_VALUES.has(character)) continue
      if (position === value.length - 1) consumeNext = true
      break
    }
    index += consumeNext ? 2 : 1
  }
  return undefined
}

function flagArgument(args: readonly CommandArg[], flags: readonly string[]): number | undefined {
  for (let index = 0; index < args.length; index += 1) {
    const value = args[index]!.text.toLowerCase()
    for (const flag of flags) {
      if (value === flag) return args[index + 1]?.index
    }
  }
  return undefined
}

function findTerminator(value: string): boolean {
  if (value === '\\;' || value === ';' || value === '+') return true
  if (value.length >= 2) {
    const quote = value.charAt(0)
    if ((quote === "'" || quote === '"') && value.charAt(value.length - 1) === quote) {
      const inner = value.slice(1, -1)
      return inner === ';' || inner === '+'
    }
  }
  return false
}

function markQuotedString(
  text: string,
  tokens: readonly ShellToken[],
  index: number,
  marks: Map<number, string>,
  wrapper: string,
): boolean {
  const token = tokens[index]
  if (token === undefined || quotedStringRange(text, token) === undefined) return false
  if (!marks.has(index)) marks.set(index, wrapper)
  return true
}

function scanCommandRange(
  text: string,
  tokens: readonly ShellToken[],
  start: number,
  end: number,
  marks: Map<number, string>,
  budget: number,
): void {
  if (budget > 8) return
  const commandIndex = findCommandIndex(text, tokens, start, end)
  if (commandIndex === undefined) return
  const commandToken = tokens[commandIndex]!
  const name = commandBasename(text.slice(commandToken.start, commandToken.end))
  const args = commandArgs(text, tokens, commandIndex + 1, end)

  if (SHELL_COMMANDS.has(name)) {
    const command = shellCommandArgument(args)
    if (command !== undefined) markQuotedString(text, tokens, command, marks, name)
    return
  }
  if (name === 'pwsh' || name === 'powershell') {
    const command = flagArgument(args, ['-command', '-c', '/command', '/c'])
    if (command !== undefined) markQuotedString(text, tokens, command, marks, name)
    return
  }
  if (name === 'cmd' || name === 'command.com') {
    const command = flagArgument(args, ['/c', '/k'])
    if (command !== undefined) markQuotedString(text, tokens, command, marks, name)
    return
  }
  if (name === 'eval') {
    for (const arg of args) markQuotedString(text, tokens, arg.index, marks, name)
    return
  }
  if (name === 'su' || name === 'runuser') {
    const command = flagArgument(args, ['-c', '--command'])
    if (command !== undefined) markQuotedString(text, tokens, command, marks, name)
    return
  }
  if (REMOTE_SHELLS.has(name)) {
    const spec: WrapperSpec = name === 'mosh'
      ? { shortValues: 'p', longValues: ['--port', '--ssh', '--client', '--server', '--predict', '--family'] }
      : { shortValues: SSH_SHORT_VALUES }
    let index = parseOperandStart(args, spec)
    if (index >= args.length) return
    index += 1
    if (args[index]?.text === '--') index += 1
    const remote = args.slice(index)
    for (const arg of remote) markQuotedString(text, tokens, arg.index, marks, name)
    const first = remote[0]
    if (first !== undefined) scanCommandRange(text, tokens, first.index, end, marks, budget + 1)
    return
  }
  if (name === 'watch') {
    const spec: WrapperSpec = { shortValues: 'n', longValues: ['--interval'] }
    const index = parseOperandStart(args, spec)
    const first = args[index]
    if (first === undefined) return
    if (!markQuotedString(text, tokens, first.index, marks, name)) {
      scanCommandRange(text, tokens, first.index, end, marks, budget + 1)
    }
    return
  }
  if (name === 'find') {
    for (let index = 0; index < args.length; index += 1) {
      if (!FIND_EXEC_FLAGS.has(args[index]!.text)) continue
      const first = args[index + 1]
      if (first === undefined) continue
      let execEnd = end
      for (let terminator = index + 1; terminator < args.length; terminator += 1) {
        if (!findTerminator(args[terminator]!.text)) continue
        execEnd = args[terminator]!.index
        break
      }
      if (execEnd > first.index) scanCommandRange(text, tokens, first.index, execEnd, marks, budget + 1)
    }
    return
  }
  if (CONTAINER_COMMANDS.has(name)) {
    for (let index = 0; index < args.length; index += 1) {
      if (args[index]!.text !== '--') continue
      const first = args[index + 1]
      if (first !== undefined) scanCommandRange(text, tokens, first.index, end, marks, budget + 1)
      break
    }
    for (const arg of args) {
      const base = commandBasename(arg.text)
      if (!SHELL_COMMANDS.has(base) && !REMOTE_SHELLS.has(base)) continue
      scanCommandRange(text, tokens, arg.index, end, marks, budget + 1)
    }
    return
  }

  const wrapper = PREFIX_WRAPPERS.get(name)
  if (wrapper === undefined) return
  if (name === 'env') {
    for (let index = 0; index < args.length; index += 1) {
      const value = args[index]!.text
      if (value !== '-S' && value !== '--split-string') continue
      const command = args[index + 1]
      if (command !== undefined) markQuotedString(text, tokens, command.index, marks, name)
    }
  }
  const index = parseOperandStart(args, wrapper)
  const first = args[index]
  if (first !== undefined) scanCommandRange(text, tokens, first.index, end, marks, budget + 1)
}

function findCommandStringTokens(text: string, tokens: readonly ShellToken[]): Map<number, string> {
  const marks = new Map<number, string>()
  for (const range of commandRanges(text, tokens)) {
    scanCommandRange(text, tokens, range.start, range.end, marks, 0)
  }
  return marks
}

function parseCommandString(content: string, depth: number, remaining: number): ShellToken[] {
  if (content === '') return []
  const state: LexerState = { quote: 'none', heredocs: [] }
  const raw = tokenizePhysicalLine(content, state)
  return expandCommandStrings(content, classifyTokens(content, raw), depth, remaining)
}

function expandCommandStrings(
  text: string,
  tokens: readonly ShellToken[],
  depth: number,
  remaining: number,
): ShellToken[] {
  const marked = remaining > 0 ? findCommandStringTokens(text, tokens) : new Map<number, string>()
  const result: ShellToken[] = []
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index]!
    if (!marked.has(index)) {
      result.push({ ...token, depth })
      continue
    }
    const range = quotedStringRange(text, token)
    if (range === undefined) {
      result.push({ ...token, depth })
      continue
    }
    const wrapper = marked.get(index)
    result.push({
      start: token.start,
      end: range.innerStart,
      kind: 'string',
      depth,
      ...(wrapper === undefined ? {} : { wrapper }),
    })
    const inner = parseCommandString(text.slice(range.innerStart, range.innerEnd), depth + 1, remaining - 1)
    for (const innerToken of inner) {
      result.push({
        start: innerToken.start + range.innerStart,
        end: innerToken.end + range.innerStart,
        kind: innerToken.kind,
        depth: innerToken.depth,
        ...(innerToken.wrapper === undefined ? {} : { wrapper: innerToken.wrapper }),
      })
    }
    result.push({ start: range.innerEnd, end: token.end, kind: 'string', depth })
  }
  return result
}

function isCommandStringQuoteToken(text: string, token: ShellToken): boolean {
  if (token.kind !== 'string' || token.end - token.start !== 1) return false
  const quote = text.charAt(token.start)
  return quote === "'" || quote === '"'
}

/**
 * Find every quoted shell command string in source order.
 * @param command - original shell command.
 * @returns command-string ranges with their nesting relationships.
 */
export function extractCommandStrings(command: string): ShellCommandString[] {
  const result: ShellCommandString[] = []
  for (const line of tokenizeShell(command)) {
    const open = new Map<number, number>()
    for (const token of line.tokens) {
      if (!isCommandStringQuoteToken(line.text, token)) continue
      const existing = open.get(token.depth)
      if (existing !== undefined) {
        open.delete(token.depth)
        const current = result[existing]!
        result[existing] = {
          ...current,
          end: line.start + token.end,
          innerEnd: line.start + token.start,
        }
        continue
      }
      const parentOpen = token.depth > 0 ? open.get(token.depth - 1) : undefined
      const id = result.length + 1
      result.push({
        id,
        depth: token.depth + 1,
        start: line.start + token.start,
        end: line.start + token.end,
        innerStart: line.start + token.end,
        innerEnd: line.start + token.end,
        lineIndex: line.index,
        parent: parentOpen === undefined ? null : result[parentOpen]!.id,
        wrapper: token.wrapper,
      })
      open.set(token.depth, result.length - 1)
    }
  }
  return result
}

/**
 * Replace direct child command strings in a snippet with display labels.
 * @param source - original snippet text.
 * @param baseOffset - snippet start offset inside the full command.
 * @param commandStrings - all command strings extracted from the full command.
 * @param parent - descriptor id whose direct children are collapsed, or null for the outer command.
 * @param label - display label for one collapsed command string.
 * @returns the display text plus marker and replacement mappings.
 */
export function buildCommandStringView(
  source: string,
  baseOffset: number,
  commandStrings: readonly ShellCommandString[],
  parent: number | null,
  label: (commandString: ShellCommandString) => string,
): ShellCommandStringView {
  const sourceEnd = baseOffset + source.length
  const children = commandStrings
    .filter(child => child.parent === parent && child.start >= baseOffset && child.end <= sourceEnd)
    .slice()
    .sort((left, right) => left.start - right.start)
  const markers: ShellCommandStringMarker[] = []
  const replacements: ShellCommandStringReplacement[] = []
  let text = ''
  let cursor = 0
  for (const child of children) {
    const start = child.start - baseOffset
    const end = child.end - baseOffset
    if (start < cursor) continue
    text += source.slice(cursor, start)
    const displayStart = text.length
    text += label(child)
    const displayEnd = text.length
    markers.push({ id: child.id, start: displayStart, end: displayEnd, originalStart: start, originalEnd: end })
    replacements.push({ start, end, displayStart, displayEnd })
    cursor = end
  }
  text += source.slice(cursor)
  return { text, markers, replacements }
}

function mapViewOffset(offset: number, replacements: readonly ShellCommandStringReplacement[]): number {
  let mapped = offset
  for (const replacement of replacements) {
    if (offset < replacement.end) {
      if (offset >= replacement.start) return replacement.displayStart
      break
    }
    mapped += (replacement.displayEnd - replacement.displayStart) - (replacement.end - replacement.start)
  }
  return mapped
}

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
export function mapCommandStringAnnotations(
  annotations: readonly { readonly start: number; readonly end: number }[],
  viewStart: number,
  viewEnd: number,
  children: readonly ShellCommandString[],
  replacements: readonly ShellCommandStringReplacement[],
): ShellViewAnnotation[] {
  const result: ShellViewAnnotation[] = []
  annotations.forEach((annotation, index) => {
    const overlapStart = Math.max(annotation.start, viewStart)
    const overlapEnd = Math.min(annotation.end, viewEnd)
    if (overlapEnd <= overlapStart) return
    if (children.some(child => annotation.start < child.end && annotation.end > child.start)) return
    const start = mapViewOffset(overlapStart - viewStart, replacements)
    const end = mapViewOffset(overlapEnd - viewStart, replacements)
    if (end > start) result.push({ start, end, index })
  })
  return result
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

/** One quoted string argument that contains a parsed shell command. */
export interface ShellCommandString {
  readonly id: number
  readonly depth: number
  readonly start: number
  readonly end: number
  readonly innerStart: number
  readonly innerEnd: number
  readonly lineIndex: number
  readonly parent: number | null
  readonly wrapper: string | undefined
}

/** One replacement of a direct child command string in a display text. */
export interface ShellCommandStringReplacement {
  readonly start: number
  readonly end: number
  readonly displayStart: number
  readonly displayEnd: number
}

/** One clickable command-string marker in a display text. */
export interface ShellCommandStringMarker {
  readonly id: number
  readonly start: number
  readonly end: number
  readonly originalStart: number
  readonly originalEnd: number
}

/** A command view whose direct child command strings were collapsed to markers. */
export interface ShellCommandStringView {
  readonly text: string
  readonly markers: readonly ShellCommandStringMarker[]
  readonly replacements: readonly ShellCommandStringReplacement[]
}

/** One annotation mapped into a command view's local coordinates. */
export interface ShellViewAnnotation {
  readonly start: number
  readonly end: number
  readonly index: number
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

function hasContentAfterConnector(tokens: readonly ShellToken[], index: number, depth: number): boolean {
  for (let cursor = index + 1; cursor < tokens.length; cursor += 1) {
    const token = tokens[cursor]!
    if (token.kind === 'whitespace') continue
    if (token.kind === 'comment') return false
    return token.depth >= depth
  }
  return false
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
    // A trailing inner connector before the closing quote has nothing to start
    // a new inner row; keep the quote and any outer connector on this row.
    if (!hasContentAfterConnector(tokens, index, token.depth)) continue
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
    tokens = [{ start: 0, end: text.length, kind: line.kind === 'heredoc' ? 'heredoc' : 'plain', depth: 0 }]
  }

  const rows: VisualRow[] = []

  for (const segment of splitSegments(text, tokens)) {
    const segmentText = text.slice(segment.start, segment.end)
    let baseIndent = (firstNonWhitespace(segment.tokens)?.depth ?? 0) * CONTINUATION_INDENT
    let baseWidth = baseIndent === 0 ? 0 : measure(' '.repeat(baseIndent))
    if (baseWidth + 1 >= maxWidth) {
      baseIndent = 0
      baseWidth = 0
    }
    if (measure(segmentText) <= maxWidth - baseWidth + 0.01) {
      rows.push({ start: segment.start, end: segment.end, indent: baseIndent })
      continue
    }
    const continuationIndent = baseIndent + CONTINUATION_INDENT
    const continuationIndentWidth = measure(' '.repeat(continuationIndent))
    const continuationColumns = continuationIndentWidth + 1 < maxWidth ? continuationIndent : baseIndent
    const continuationWidth = continuationColumns === baseIndent
      ? baseWidth
      : continuationIndentWidth
    const splitLimit = Math.max(1, maxWidth - continuationWidth)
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
      rowIndent = rowCount === 0 ? baseIndent : continuationColumns
      rowCount += 1
      rowOpen = true
      rowStart = -1
      rowEnd = -1
      rowWidth = 0
    }
    const rowAvailable = (): number => maxWidth - (rowIndent === 0 ? 0 : measure(' '.repeat(rowIndent)))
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
