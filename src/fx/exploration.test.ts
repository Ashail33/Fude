import { afterEach, describe, expect, it, vi } from 'vitest'
import { canRender3D, explorationQuality } from './quality'

describe('village launch', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('starts phones in 3D Lite and preserves deliberate preferences', () => {
    expect(explorationQuality('high', false, true)).toBe('low')
    expect(explorationQuality('high', true, true)).toBe('high')
    expect(explorationQuality('low', true, false)).toBe('low')
    expect(explorationQuality('classic', true, false)).toBe('high')
    expect(explorationQuality('off', true, true)).toBe('low')
  })

  it('offers 2D when the browser blocks graphics or lacks WebGL 2', () => {
    const getContext = vi.fn().mockReturnValue(null)
    vi.stubGlobal('document', { createElement: () => ({ getContext }) })
    expect(canRender3D(true)).toBe(false)
    getContext.mockImplementation(() => { throw new Error('unavailable') })
    expect(canRender3D(true)).toBe(false)
  })

  it('allows the software renderer only for an explicit choice and releases the probe', () => {
    const loseContext = vi.fn()
    const getContext = vi.fn().mockReturnValue({ getExtension: () => ({ loseContext }) })
    vi.stubGlobal('document', { createElement: () => ({ getContext }) })
    expect(canRender3D(true)).toBe(true)
    expect(getContext).toHaveBeenLastCalledWith('webgl2', { failIfMajorPerformanceCaveat: false })
    expect(canRender3D(false)).toBe(true)
    expect(getContext).toHaveBeenLastCalledWith('webgl2', { failIfMajorPerformanceCaveat: true })
    expect(loseContext).toHaveBeenCalledTimes(2)
  })
})
