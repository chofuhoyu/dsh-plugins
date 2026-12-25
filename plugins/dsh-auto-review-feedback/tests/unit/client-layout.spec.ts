import { describe, expect, it } from 'vitest'
import { exceedsLineLimit, halfViewportHeight, resolveLineHeight } from '../../src/client/layout.js'

describe('approval card layout limits', () => {
  it('uses at most half of the measured conversation viewport and rounds down', () => {
    expect(halfViewportHeight(1001)).toBe(500)
    expect(halfViewportHeight(900)).toBe(450)
    expect(halfViewportHeight(0)).toBe(0)
    expect(halfViewportHeight(-10)).toBe(0)
    expect(halfViewportHeight(Number.NaN)).toBe(0)
  })

  it('folds only when rendered text is taller than the allowed line count', () => {
    expect(exceedsLineLimit(20 * 3, 20, 3)).toBe(false)
    expect(exceedsLineLimit(20 * 3 + 0.4, 20, 3)).toBe(false)
    expect(exceedsLineLimit(20 * 4, 20, 3)).toBe(true)
    expect(exceedsLineLimit(0, 20, 3)).toBe(false)
    expect(exceedsLineLimit(80, 0, 3)).toBe(false)
  })

  it('prefers the measured line height and falls back to the card typography', () => {
    expect(resolveLineHeight('20.15px', '13px')).toBe(20.15)
    expect(resolveLineHeight('normal', '13px')).toBeCloseTo(20.15, 2)
    expect(resolveLineHeight('normal', '')).toBe(20.15)
  })
})
