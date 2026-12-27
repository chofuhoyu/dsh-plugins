import { describe, expect, it } from 'vitest'
import {
  buildCommandStringView,
  extractCommandStrings,
  layoutShell,
  mapCommandStringAnnotations,
  tokenizeShell,
  wrapShellLine,
} from '../../src/client/shell.js'

function charMeasure(value: string): number {
  return Array.from(value).length
}

function rowText(line: { readonly text: string }, row: { readonly start: number; readonly end: number }): string {
  return line.text.slice(row.start, row.end)
}

describe('lossless shell tokenization', () => {
  it('covers every physical line with contiguous tokens and keeps hard line breaks', () => {
    const command = [
      'set -euo pipefail',
      'rm -rf build/ &&',
      'git add -A &&',
      'git commit -m "release: 0.6.0" &&',
      'git push --force-with-lease origin main',
    ].join('\n')
    const lines = tokenizeShell(command)
    expect(lines.map(line => line.text)).toEqual(command.split('\n'))
    for (const line of lines) {
      expect(line.tokens.map(token => line.text.slice(token.start, token.end)).join('')).toBe(line.text)
      expect(line.text).toBe(command.slice(line.start, line.end))
      let cursor = 0
      for (const token of line.tokens) {
        expect(token.start).toBe(cursor)
        cursor = token.end
      }
      expect(cursor).toBe(line.text.length)
    }
    expect(lines[0]!.tokens.map(token => token.kind)).toEqual(['command', 'whitespace', 'option', 'whitespace', 'plain'])
  })

  it('keeps quotes, continuations, comments, and heredoc bodies as source text', () => {
    const command = [
      "echo 'one # not a comment' # real comment",
      'echo foo#bar',
      'printf "line one\\n',
      'line two\\n"',
      'cat <<\'EOF\'',
      '  $notExpanded',
      'EOF',
      'echo trailing \\',
      'next',
    ].join('\n')
    const lines = tokenizeShell(command)
    expect(lines.map(line => line.text)).toEqual(command.split('\n'))
    for (const line of lines) {
      expect(line.tokens.map(token => line.text.slice(token.start, token.end)).join('')).toBe(line.text)
    }
    expect(lines[0]!.tokens.some(token => token.kind === 'comment' && lineText(lines[0]!, token).startsWith('# real'))).toBe(true)
    expect(lines[1]!.tokens.some(token => token.kind === 'comment')).toBe(false)
    expect(lines[2]!.kind).toBe('code')
    expect(lines[3]!.tokens.some(token => token.kind === 'string')).toBe(true)
    expect(lines[5]!.kind).toBe('heredoc')
    expect(lines[6]!.kind).toBe('heredoc-delimiter')
    expect(lines[7]!.text.endsWith('\\')).toBe(true)
    expect(lines[8]!.text).toBe('next')
  })

  it('handles here-strings, operators, and variables without changing bytes', () => {
    const lines = tokenizeShell('cat <<<"$VALUE" | grep -E "x|y" || { echo ${HOME}; }')
    expect(lines).toHaveLength(1)
    expect(lines[0]!.tokens.map(token => lines[0]!.text.slice(token.start, token.end)).join('')).toBe(lines[0]!.text)
    expect(lines[0]!.tokens.some(token => token.kind === 'variable')).toBe(true)
    expect(lines[0]!.tokens.some(token => token.kind === 'operator')).toBe(true)
  })

  function lineText(line: ReturnType<typeof tokenizeShell>[number], token: { start: number; end: number }): string {
    return line.text.slice(token.start, token.end)
  }
})

describe('lossless soft wrapping', () => {
  it('reconstructs every physical line exactly from its visual rows', () => {
    const command = [
      'set -euo pipefail',
      'if [ -f package.json ]; then pnpm --filter @acme/web run build --mode production --outDir dist/release && git add -A && git commit -m "release candidate"; fi',
      'curl --header "Authorization: Bearer abcdefghijklmnopqrstuvwxyz0123456789" https://example.invalid/very/long/path/that/keeps/going && echo done',
      'cat <<\'EOF\'',
      'a heredoc line that is long enough to wrap at whitespace while keeping every byte intact',
      'EOF',
    ].join('\n')
    for (const width of [16, 24, 40, 80]) {
      const lines = layoutShell(command, width, charMeasure)
      expect(lines.map(line => line.text)).toEqual(command.split('\n'))
      for (const line of lines) {
        const rows = line.rows.map(row => rowText(line, row))
        expect(rows.join('')).toBe(line.text)
        for (const row of line.rows) {
          expect(row.indent + charMeasure(rowText(line, row))).toBeLessThanOrEqual(width)
        }
      }
    }
  })

  it('never starts a wrapped visual row with a connector token', () => {
    const line = tokenizeShell('echo alpha alpha alpha && echo beta beta beta && echo gamma gamma gamma')[0]!
    const rows = wrapShellLine(line, 28, charMeasure)
    expect(rows.length).toBeGreaterThan(2)
    expect(rowText(line, rows[0]!).trimEnd().endsWith('&&')).toBe(true)
    for (const row of rows.slice(1)) {
      expect(rowText(line, row).trimStart()).not.toMatch(/^(?:&&|\|\||\||;|&)/)
    }
    expect(rows.map(row => rowText(line, row)).join('')).toBe(line.text)
  })

  it('breaks a single oversized token by grapheme and never needs horizontal scrolling', () => {
    const line = tokenizeShell(`echo ${'x'.repeat(83)}`)[0]!
    const rows = wrapShellLine(line, 20, charMeasure)
    expect(rows.map(row => rowText(line, row)).join('')).toBe(line.text)
    expect(rows.length).toBeGreaterThan(2)
    for (const row of rows) expect(charMeasure(rowText(line, row))).toBeLessThanOrEqual(20)
    expect(rows.some(row => rowText(line, row).includes('x'))).toBe(true)
  })

  it('starts a new row after every connector even when the command fits', () => {
    const line = tokenizeShell('echo one && echo two || echo three; echo four')[0]!
    const rows = wrapShellLine(line, 200, charMeasure)
    expect(rows.map(row => rowText(line, row).trimEnd())).toEqual([
      'echo one &&',
      'echo two ||',
      'echo three;',
      'echo four',
    ])
    expect(rows.map(row => row.indent)).toEqual([0, 0, 0, 0])
    expect(rows.map(row => rowText(line, row)).join('')).toBe(line.text)
  })

  it('puts each option on an indented row when a command segment overflows', () => {
    const line = tokenizeShell('git commit -a -m "message here" --amend')[0]!
    const rows = wrapShellLine(line, 30, charMeasure)
    expect(rows.map(row => rowText(line, row).trimEnd())).toEqual([
      'git commit',
      '-a',
      '-m "message here"',
      '--amend',
    ])
    expect(rows.map(row => row.indent)).toEqual([0, 2, 2, 2])
  })

  it('gives each short option its own row and keeps its value attached', () => {
    const line = tokenizeShell('grep -n -E pattern src/file.ts')[0]!
    const rows = wrapShellLine(line, 20, charMeasure)
    expect(rows.map(row => rowText(line, row).trimEnd())).toEqual([
      'grep',
      '-n',
      '-E pattern',
      'src/file.ts',
    ])
    expect(rows.map(row => row.indent)).toEqual([0, 2, 2, 2])
  })

  it('breaks a long option value onto its own row instead of splitting the value', () => {
    const line = tokenizeShell('git config --get extensions.submodulePathConfig')[0]!
    const rows = wrapShellLine(line, 36, charMeasure)
    expect(rows.map(row => rowText(line, row).trimEnd())).toEqual([
      'git config',
      '--get',
      'extensions.submodulePathConfig',
    ])
    expect(rows.map(row => row.indent)).toEqual([0, 2, 2])
  })

  it('keeps connectors at the end of the last option row before the next command', () => {
    const line = tokenizeShell('git commit -m "release: 0.6.0" -a --amend && git push --force-with-lease origin main')[0]!
    const rows = wrapShellLine(line, 36, charMeasure)
    expect(rows.map(row => rowText(line, row).trimEnd())).toEqual([
      'git commit',
      '-m "release: 0.6.0"',
      '-a',
      '--amend &&',
      'git push',
      '--force-with-lease origin main',
    ])
    expect(rows.map(row => row.indent)).toEqual([0, 2, 2, 2, 0, 2])
  })

  it('preserves empty lines and lines containing only whitespace', () => {
    const command = 'echo one\n\n   \necho two'
    const lines = layoutShell(command, 20, charMeasure)
    expect(lines.map(line => line.text)).toEqual(['echo one', '', '   ', 'echo two'])
    expect(lines.map(line => line.rows.map(row => rowText(line, row)).join(''))).toEqual(['echo one', '', '   ', 'echo two'])
  })
})

describe('commands passed as quoted strings', () => {
  it('tokenizes and wraps an ssh remote command after its own connectors', () => {
    const command = `ssh -o ConnectTimeout=10 tencent 'echo "== docker"; docker ps --format "{{.Names}}"'`
    const lines = tokenizeShell(command)
    const tokens = lines[0]!.tokens
    expect(tokens.map(token => lines[0]!.text.slice(token.start, token.end)).join('')).toBe(lines[0]!.text)
    expect(tokens.some(token => token.depth === 1 && token.kind === 'command')).toBe(true)
    expect(tokens.some(token => token.depth === 1 && token.kind === 'option')).toBe(true)
    expect(tokens.some(token => token.depth === 0 && token.kind === 'command')).toBe(true)

    const rows = wrapShellLine(lines[0]!, 60, charMeasure)
    expect(rows.map(row => rowText(lines[0]!, row).trimEnd())).toEqual([
      `ssh -o ConnectTimeout=10 tencent 'echo "== docker";`,
      `docker ps --format "{{.Names}}"'`,
    ])
    expect(rows.map(row => row.indent)).toEqual([0, 2])
    expect(rows.map(row => rowText(lines[0]!, row)).join('')).toBe(lines[0]!.text)
  })

  it('indents nested option rows below the nested command row', () => {
    const command = "ssh host 'echo start; git commit -a -m \"message here\" --amend'"
    const line = tokenizeShell(command)[0]!
    const rows = wrapShellLine(line, 34, charMeasure)
    expect(rows.map(row => rowText(line, row).trimEnd())).toEqual([
      `ssh host 'echo start;`,
      'git commit',
      '-a',
      '-m "message here"',
      "--amend'",
    ])
    expect(rows.map(row => row.indent)).toEqual([0, 2, 4, 4, 4])
    expect(rows.map(row => rowText(line, row)).join('')).toBe(line.text)
  })

  it.each([
    "ssh host 'echo one; echo two'",
    "sh -c 'echo one; echo two'",
    "bash -lc 'echo one; echo two'",
    "bash --rcfile /tmp/rc -c 'echo one; echo two'",
    "sudo sh -c 'echo one; echo two'",
    "env FOO=1 sh -c 'echo one; echo two'",
    "eval 'echo one; echo two'",
    "su - deploy -c 'echo one; echo two'",
    "runuser -u deploy -- sh -c 'echo one; echo two'",
    "kubectl exec pod -- sh -c 'echo one; echo two'",
    "docker exec container sh -c 'echo one; echo two'",
    "docker run --rm image sh -c 'echo one; echo two'",
    "find . -exec sh -c 'echo one; echo two' \\;",
    "xargs -I{} sh -c 'echo one; echo two'",
    "timeout 10 sh -c 'echo one; echo two'",
    "watch -n 1 'echo one; echo two'",
    "pwsh -NoProfile -Command 'echo one; echo two'",
    'cmd /c "echo one && echo two"',
    "mosh host -- 'echo one; echo two'",
    "sshpass -p secret ssh host 'echo one; echo two'",
  ])('parses the command string in %s', (command) => {
    const line = tokenizeShell(command)[0]!
    expect(line.tokens.some(token => token.depth === 1)).toBe(true)
    const rows = wrapShellLine(line, 60, charMeasure)
    expect(rows.length).toBeGreaterThan(1)
    expect(rows.map(row => rowText(line, row)).join('')).toBe(line.text)
  })

  it('keeps nested commands lossless and within the width at every depth', () => {
    const command = `ssh host 'sudo sh -c "echo one && echo two; git commit -a -m \\"message\\""' && echo outer`
    for (const width of [16, 24, 40, 80]) {
      const lines = layoutShell(command, width, charMeasure)
      for (const line of lines) {
        const rows = line.rows.map(row => rowText(line, row))
        expect(rows.join('')).toBe(line.text)
        for (const row of line.rows) {
          expect(row.indent + charMeasure(rowText(line, row))).toBeLessThanOrEqual(width)
        }
      }
      expect(lines[0]!.tokens.some(token => token.depth === 2)).toBe(true)
    }
  })

  it('does not treat ordinary quoted arguments as commands', () => {
    const commands = [
      'git commit -m "fix: a; b" && echo \'hello; world\'',
      "echo sh -c 'echo one; echo two'",
      "git log --grep sh -c 'echo one; echo two'",
      "ps aux | grep 'sh -c'",
    ]
    for (const command of commands) {
      const line = tokenizeShell(command)[0]!
      expect(line.tokens.every(token => token.depth === 0)).toBe(true)
    }
  })
})

describe('command string cards', () => {
  it('extracts nested command strings with wrapper and parent metadata', () => {
    const command = `ssh host 'sudo sh -c "echo one; echo two"'`
    const strings = extractCommandStrings(command)
    expect(strings).toHaveLength(2)
    expect(strings[0]).toMatchObject({ id: 1, depth: 1, parent: null, wrapper: 'ssh' })
    expect(strings[1]).toMatchObject({ id: 2, depth: 2, parent: 1, wrapper: 'sh' })
    for (const entry of strings) {
      expect(command.charAt(entry.start)).toMatch(/['"]/u)
      expect(command.charAt(entry.end - 1)).toBe(command.charAt(entry.start))
      expect(entry.innerStart).toBe(entry.start + 1)
      expect(entry.innerEnd).toBe(entry.end - 1)
    }
  })

  it('collapses direct children into markers and maps their annotations', () => {
    const command = `ssh host 'echo one; echo two' && echo outer`
    const strings = extractCommandStrings(command)
    const view = buildCommandStringView(command, 0, strings, null, () => '命令1')
    expect(view.text).toBe('ssh host 命令1 && echo outer')
    expect(view.markers).toHaveLength(1)
    expect(view.markers[0]).toMatchObject({ id: 1, start: 9, end: 12 })
    expect(view.replacements).toHaveLength(1)

    const annotations = [
      { start: 0, end: 3 },
      { start: command.indexOf('echo one'), end: command.indexOf('echo two') },
      { start: command.indexOf('echo outer'), end: command.length },
    ]
    const mapped = mapCommandStringAnnotations(annotations, 0, command.length, strings, view.replacements)
    expect(mapped).toEqual([
      { start: 0, end: 3, index: 0 },
      { start: view.text.indexOf('echo outer'), end: view.text.length, index: 2 },
    ])
  })

  it('gives nested cards their own view coordinates and annotations', () => {
    const command = `ssh host 'sudo sh -c "echo one; echo two"'`
    const strings = extractCommandStrings(command)
    const outer = strings[0]!
    const inner = strings[1]!
    const outerText = command.slice(outer.innerStart, outer.innerEnd)
    const outerView = buildCommandStringView(outerText, outer.innerStart, strings, outer.id, () => '命令2')
    expect(outerView.text).toBe('sudo sh -c 命令2')
    const nested = mapCommandStringAnnotations(
      [{ start: inner.innerStart + 'echo one'.length, end: inner.innerEnd }],
      outer.innerStart,
      outer.innerEnd,
      strings.filter(entry => entry.parent === outer.id),
      outerView.replacements,
    )
    expect(nested).toEqual([])

    const innerText = command.slice(inner.innerStart, inner.innerEnd)
    const innerView = buildCommandStringView(innerText, inner.innerStart, strings, inner.id, () => '')
    expect(innerView.text).toBe(innerText)
    const innerAnnotations = mapCommandStringAnnotations(
      [{ start: inner.start, end: inner.end }],
      inner.innerStart,
      inner.innerEnd,
      strings.filter(entry => entry.parent === inner.id),
      innerView.replacements,
    )
    expect(innerAnnotations).toEqual([
      { start: 0, end: innerText.length, index: 0 },
    ])
  })
})
