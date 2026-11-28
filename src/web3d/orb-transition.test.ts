import { describe, expect, it } from 'vitest'
import { orbTransitionSwap, transitionFrame } from './orb-transition'

describe('orb transition', () => {
  it('heats into fire and swaps at the configured threshold', () => {
    expect(transitionFrame(0, true).heat).toBe(0)
    expect(transitionFrame(orbTransitionSwap, true).heat).toBeGreaterThan(0.9)
    expect(transitionFrame(1, true).heat).toBe(1)
    expect(transitionFrame(1, false).heat).toBe(0)
  })

  it('emits a bounded transformation pulse', () => {
    const pulse = transitionFrame(orbTransitionSwap, true).pulse
    expect(pulse).toBeGreaterThan(0)
    expect(pulse).toBeLessThanOrEqual(1)
    expect(transitionFrame(0, true).sparks).toBe(0)
    expect(transitionFrame(1, true).sparks).toBe(1)
  })
})
