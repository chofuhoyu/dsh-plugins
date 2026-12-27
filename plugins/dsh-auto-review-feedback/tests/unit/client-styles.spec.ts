import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const STYLES = readFileSync(new URL('../../src/client/styles.css', import.meta.url), 'utf8')
const REVIEW_MARKER = '/* Review surface styles */'
const REVIEW_STYLES = STYLES.slice(STYLES.indexOf(REVIEW_MARKER) + REVIEW_MARKER.length)

/** Read one top-level rule body without depending on the rest of the sheet's formatting. */
function blockIn(styles: string, selector: string): string {
  const start = styles.indexOf(`${selector} {`)
  expect(start, `missing CSS rule ${selector}`).toBeGreaterThanOrEqual(0)
  const open = styles.indexOf('{', start)
  const close = styles.indexOf('}', open)
  return styles.slice(open + 1, close)
}

function block(selector: string): string {
  return blockIn(STYLES, selector)
}

describe('auto review feedback card geometry', () => {
  it('centers the card in the composer seat with the official side clearance', () => {
    const root = block('.arf-root')
    expect(root).toContain('align-items: center;')
    expect(root).toContain('padding: 8px calc(var(--dsh-composer-side-clearance, 16px) + 16px) 12px;')
  })

  it('caps the card at the shared chat content width', () => {
    const card = block('.arf-card')
    expect(card).toContain('width: 100%;')
    expect(card).toContain('max-width: var(--dsh-chat-content-width, 880px);')
    expect(card).toContain('box-sizing: border-box;')
  })

  it('uses the official warning surface tokens for the card', () => {
    const card = block('.arf-card')
    expect(card).toContain('border: 1px solid var(--dsw-alias-state-warn-secondary, #f7ad31);')
    expect(card).toContain('border-radius: var(--dsw-radius-xl, 20px);')
    expect(card).toContain('background: var(--dsw-specific-input-major, #fff);')
    expect(card).toContain('box-shadow: var(--dsw-shadow-lv2,')
    expect(card).toContain('overflow: hidden;')
  })

  it('gives the card the official warning strip', () => {
    const strip = block('.arf-strip')
    expect(strip).toContain('background: var(--dsw-alias-state-warn-tertiary, #fef5e7);')
    expect(strip).toContain('color: var(--dsw-alias-state-warn-primary, #f59e0b);')
    expect(strip).toContain('padding: 10px 16px;')
  })

  it('caps the whole card footprint at most of the measured conversation viewport', () => {
    const root = block('.arf-root')
    expect(root).toContain('--arf-footprint-max: min(640px, 80dvh);')
    expect(root).toContain('max-height: var(--arf-footprint-max);')
    expect(root).toContain('box-sizing: border-box;')
    const card = block('.arf-card')
    expect(card).toContain('max-height: calc(var(--arf-footprint-max) - 20px);')
    expect(card).toContain('min-height: 0;')
    const body = block('.arf-body')
    expect(body).toContain('flex: 1 1 auto;')
    expect(body).toContain('min-height: 0;')
    expect(body).toContain('overflow: hidden;')
    expect(body).toContain('padding: 12px 16px 0;')
    expect(body).not.toContain('max-height: var(--dsh-composer-text-max-height')
    expect(block('.arf-detail')).toContain('flex: 0 1 auto;')
  })

  it('scrolls the reviewer reason independently instead of the whole body', () => {
    const reason = block('.arf-reason')
    expect(reason).toContain('flex: 0 1 auto;')
    expect(reason).toContain('min-height: 0;')
    expect(reason).not.toContain('max-height: 220px;')
    expect(block('.arf-reason-scroll')).toContain('overflow-y: auto;')
    const clamped = block('.arf-reason-text--clamped')
    expect(clamped).toContain('-webkit-line-clamp: 3;')
    expect(clamped).toContain('overflow: hidden;')
    expect(block('.arf-reason-measure')).toContain('visibility: hidden;')
    expect(block('.arf-reason-section')).toContain('flex: 0 1 auto;')
  })

  it('folds overflowing command text without hiding its full expanded value', () => {
    const collapsed = block('.arf-command-code')
    expect(collapsed).toContain('white-space: nowrap;')
    expect(collapsed).toContain('overflow: hidden;')
    expect(collapsed).toContain('text-overflow: ellipsis;')
    const expanded = block('.arf-command--expanded')
    expect(expanded).toContain('flex: 1 1 100px;')
    expect(expanded).toContain('max-height: 100px;')
    expect(block('.arf-command-full')).toContain('overflow-y: auto;')
    const fullCode = block('.arf-command-code--expanded')
    expect(fullCode).toContain('white-space: pre-wrap;')
    expect(fullCode).toContain('overflow-wrap: anywhere;')
  })

  it('keeps the note pinned to three rows and only the detail area shrinkable', () => {
    expect(block('.arf-note')).toContain('flex: none;')
    expect(block('.arf-note-head')).toContain('display: flex;')
    expect(block('.arf-note-head')).toContain('align-items: baseline;')
    const textarea = block('.arf-textarea')
    expect(textarea).toContain('resize: none;')
    expect(textarea).toContain('min-height: 72px;')
  })

  it('keeps the translation notice and character counter out of the vertical content budget', () => {
    expect(STYLES).not.toContain('.arf-privacy {')
    expect(STYLES).not.toContain('.arf-row {')
    expect(block('.arf-info')).toContain('cursor: help;')
    expect(block('.arf-reason-label')).toContain('display: inline-flex;')
    expect(block('.arf-counter')).toContain('white-space: nowrap;')
    expect(block('.arf-detail:has(.arf-command--expanded) .arf-reason-section')).toContain('min-height: 72px;')
  })

  it('puts the forward choice and actions in the official action row', () => {
    const row = block('.arf-action-row')
    expect(row).toContain('padding: 14px 16px;')
    expect(row).toContain('flex-wrap: wrap;')
    expect(block('.arf-check')).toContain('flex: 1 1 200px;')
    expect(block('.arf-actions')).toContain('margin-left: auto;')
  })

  it('uses the official danger hover treatment for the reject action', () => {
    expect(STYLES).toContain('.arf-btn-reject:hover:not(:disabled)')
    expect(STYLES).toContain('var(--dsw-alias-interactive-bg-hover-danger, rgba(214, 69, 69, 0.08))')
    expect(STYLES).toContain('var(--dsw-alias-state-error-primary, #d64545)')
    expect(STYLES).toContain('--dsh-button-outline-color: transparent;')
  })

  it('matches the official button dimensions and outline hairline', () => {
    const button = block('.arf-btn')
    expect(button).toContain('height: 36px;')
    expect(button).toContain('border-radius: var(--dsw-radius-md, 12px);')
    expect(button).toContain('padding: 0 14px;')
    expect(button).toContain('font-size: calc(var(--arf-font-size) + 1px);')
    expect(block('.arf-btn:disabled')).toContain('opacity: 0.4;')
    expect(block('.arf-btn-outline')).toContain('box-shadow: inset 0 0 0 var(--dsh-hairline-width, 0.5px)')
  })

  it('renders the shortcut hints as muted unboxed keycaps', () => {
    const shortcut = block('.arf-shortcut')
    expect(shortcut).toContain('display: inline-flex;')
    expect(shortcut).toContain('color: var(--dsw-alias-label-tertiary, #6b7280);')
    expect(shortcut).toContain('font-size: var(--arf-font-size-secondary);')
    expect(shortcut).toContain('font-weight: 400;')
    expect(STYLES).toContain('.arf-shortcut kbd { font: inherit; }')
    expect(STYLES).toContain('.arf-btn-primary .arf-shortcut { color: inherit; opacity: 0.7; }')
  })

  it('keeps the original auto-review type baseline while following the content font size gently', () => {
    expect(STYLES).toContain('--arf-font-size: clamp(13px, calc(var(--dsh-content-font-size, 14px) - 3px), 15px);')
    expect(STYLES).toContain('--arf-font-size-secondary: var(--arf-font-size);')
    expect(STYLES).toContain('--arf-code-font-size: max(var(--dsh-code-font-size, 11px), var(--arf-font-size));')
    expect(STYLES).toContain('--arf-font-size-title: calc(var(--arf-font-size) + 2px);')
    expect(STYLES).not.toMatch(/font-size:\s*[0-9.]+px/)
    expect(REVIEW_STYLES).not.toMatch(/font-size:\s*[0-9.]+px/)
  })

  it('keeps a readable gap under a reviewer reason card even without a disclosure footer', () => {
    expect(blockIn(REVIEW_STYLES, '.arf-review-surface .arf-verdict-reason')).toContain('padding: 7px 11px 10px;')
    expect(blockIn(REVIEW_STYLES, '.arf-review-surface .arf-verdict--overflow .arf-verdict-reason')).toContain('padding-bottom: 0;')
  })
})

describe('demo-parity review surface', () => {
  it('renders the full-screen inspection entry as the demo accent button', () => {
    const button = blockIn(REVIEW_STYLES, '.arf-review-surface .arf-inspect-btn')
    expect(button).toContain('background: var(--arf-accent);')
    expect(button).toContain('min-height: 32px;')
    expect(button).toContain('font-weight: 700;')
  })

  it('uses the demo dark shell surface and full-height annotation marks', () => {
    expect(REVIEW_STYLES).toContain('--arf-code-bg: #101217;')
    expect(blockIn(REVIEW_STYLES, '.arf-review-surface .arf-stage')).toContain('background: var(--arf-code-bg);')
    const mark = blockIn(REVIEW_STYLES, '.arf-review-surface .arf-hit::before')
    expect(mark).toContain('inset: 0 -2px;')
    expect(mark).not.toContain('inset: 2px 0;')
    expect(blockIn(REVIEW_STYLES, '.arf-review-surface .arf-code-row')).toContain('height: var(--arf-code-line-height);')
  })

  it('constrains the fullscreen review to its host and clears cross-platform window chrome', () => {
    expect(REVIEW_STYLES).toContain('.arf-overlay.arf-review-surface {')
    expect(REVIEW_STYLES).toContain('var(--arf-chrome-inset-left, 0px)')
    expect(REVIEW_STYLES).toContain('var(--arf-chrome-inset-top, 0px)')
    expect(REVIEW_STYLES).toContain('env(safe-area-inset-top, 0px)')
    expect(REVIEW_STYLES).toContain('env(safe-area-inset-left, 0px)')
  })

  it('drops the controls that the demo does not show', () => {
    expect(REVIEW_STYLES).not.toContain('.arf-stage-foot')
    expect(REVIEW_STYLES).not.toContain('.arf-pager')
    expect(REVIEW_STYLES).not.toContain('.arf-links')
    expect(REVIEW_STYLES).not.toContain('.arf-compact-expand')
  })
})
