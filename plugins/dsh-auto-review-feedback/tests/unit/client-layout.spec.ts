import { describe, expect, it } from 'vitest'
import { exceedsLineLimit, footprintHeight, resolveLineHeight } from '../../src/client/layout.js'

describe('approval card layout limits', () => {
  it('uses most of the measured conversation viewport and rounds down', () => {
    expect(footprintHeight(1001)).toBe(800)
    expect(footprintHeight(900)).toBe(720)
    expect(footprintHeight(0)).toBe(0)
    expect(footprintHeight(-10)).toBe(0)
    expect(footprintHeight(Number.NaN)).toBe(0)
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
    expect(resolveLineHeight('normal', '14px')).toBeCloseTo(21.7, 2)
    expect(resolveLineHeight('normal', '')).toBe(21.7)
  })
})
