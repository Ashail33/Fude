import { describe, expect, it } from 'vitest'
import { newCard, review } from '../engine/srs'
import { starsFor } from '../engine/store'
import { villageCharacter, villageRecallPool } from './villageDrawing'

describe('Village handwriting', () => {
  const chars = ['あ', 'い', 'う', 'え']
  const stars = (points: number) => starsFor({ score: points, maxScore: 100, reviews: [] })

  it('only recalls practised kana, including misses, even for short histories', () => {
    const cards = {
      'k:あ': review(newCard('k:あ'), { itemId: 'k:あ', correct: true }),
      'k:う': review(newCard('k:う'), { itemId: 'k:う', correct: false }),
      'k:え': newCard('k:え'),
    }
    expect(villageRecallPool(chars, cards)).toEqual({ pool: ['あ', 'う'], guided: false })
  })

  it('guides players with no prior hiragana history', () => {
    expect(villageRecallPool(chars, {})).toEqual({ pool: chars, guided: true })
  })

  it('lets players replay a trace demo freely but distinguishes clean strokes from retries', () => {
    const first = villageCharacter([90, 90], true, 0, 5)
    const retry = villageCharacter([90, 90], true, 1, 0)
    const supported = villageCharacter([90, 90], true, 8, 8)
    expect([first, retry, supported].map((r) => stars(r.points))).toEqual([3, 2, 1])
    expect(supported.correct).toBe(false)
  })

  it('reserves recall credit for independent work and grants one star for finishing with help', () => {
    expect(villageCharacter([95, 98], false, 0, 0)).toEqual({ points: 100, correct: true })
    for (const result of [villageCharacter([95, 98], false, 0, 1), villageCharacter([95, 98], false, 1, 0), villageCharacter([62], false, 10, 4)]) {
      expect(stars(result.points)).toBe(1)
      expect(result.correct).toBe(false)
    }
    expect(villageCharacter([], false, 0, 0)).toEqual({ points: 0, correct: false })
  })
})
