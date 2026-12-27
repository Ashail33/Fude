import { describe, expect, it } from 'vitest'
import { forPointer } from './pointerWords'

describe('forPointer', () => {
  it('says Click with a mouse', () => {
    expect(forPointer('Tap “Show me” to replay a stroke.', true)).toBe('Click “Show me” to replay a stroke.')
    expect(forPointer('Cast it. Tap, press 1–4 or type its reading.', true)).toBe('Cast it. Click, press 1–4 or type its reading.')
    expect(forPointer('Tapping a word says it aloud; tap again to hide.', true)).toBe('Clicking a word says it aloud; click again to hide.')
  })
  it('leaves other words and touch devices alone', () => {
    expect(forPointer('Tape the tapestry.', true)).toBe('Tape the tapestry.')
    expect(forPointer('Tap “Show me”.', false)).toBe('Tap “Show me”.')
  })
})
