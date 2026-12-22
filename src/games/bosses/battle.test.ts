import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ACTIVITY_BY_ID } from '../../data/regions'
import { exportSave, freshState, getState, importSave, recordResult, setState } from '../../engine/store'
import type { GameResult } from '../types'
import { useBossBattle, type Battle } from './battle'

// Exercise the real battle callbacks without graphics, audio or real time.
vi.mock('../../components/ui', () => ({ useBurst: () => [null, () => {}] }))
const oni = ACTIVITY_BY_ID.get('r1-boss')!

function attempt(activity = oni, phaseAt = [8, 4], maxHp = 12) {
  const capture = vi.fn<(battle: Battle) => void>()
  let phase = -1
  let result: GameResult | undefined
  function Mount() {
    const battle = useBossBattle({
      activityId: activity.id,
      maxHp,
      phaseAt,
      hearts: 5,
      onFinish: (r) => { result = r },
      onNext: (ph) => { phase = ph },
    })
    capture(battle)
    return null
  }
  renderToStaticMarkup(createElement(Mount))
  const game = capture.mock.calls[0][0]
  game.start()
  return {
    game,
    phase: () => phase,
    answer(ok: boolean, count: number) {
      for (let n = 0; n < count; n++) {
        game.resolve(ok, [{ itemId: 'w:mizu', correct: ok }])
        vi.runAllTimers()
      }
    },
    finish() {
      expect(result).toBeDefined()
      return { result: result!, outcome: recordResult(activity, result!, 1000) }
    },
  }
}

beforeEach(() => {
  vi.useFakeTimers()
  setState(() => {
    const s = freshState()
    return { ...s, settings: { ...s.settings, sound: false } }
  })
})
afterEach(() => { vi.useRealTimers() })

describe('boss phase saves', () => {
  it('resumes after leaving or losing and records only newly answered prompts', () => {
    const first = attempt()
    first.answer(true, 3)
    expect(getState().bossCheckpoints?.[oni.id]).toBeUndefined()
    first.answer(true, 1)
    expect(first.phase()).toBe(1)
    expect(getState().srs['w:mizu'].seen).toBe(4)
    expect(getState().xp).toBe(0)
    expect(getState().progress[oni.id]).toBeUndefined()
    importSave(exportSave())
    const second = attempt()
    expect(second.phase()).toBe(1)
    expect(second.game.hp).toBe(8)
    second.answer(true, 5)
    second.answer(false, 5)
    const lost = second.finish()
    expect(lost.outcome.stars).toBe(0)
    expect(lost.result.savedReviewCount).toBe(4)
    expect(getState().srs['w:mizu'].seen).toBe(14)
    expect(getState().bossCheckpoints?.[oni.id]).toBe(2)
    const third = attempt()
    expect(third.game.hp).toBe(4)
    expect(third.phase()).toBe(2)
    expect(third.game.hearts).toBe(5)
    third.answer(true, 4)
    const won = third.finish()
    expect(won.result).toMatchObject({ resumed: true, score: 4, maxScore: 4 })
    expect(won.result.reviews).toHaveLength(4)
    expect(won.outcome.stars).toBe(1)
    expect(getState().srs['w:mizu'].seen).toBe(18)
    expect(getState().bossCheckpoints?.[oni.id]).toBeUndefined()
    const replay = attempt()
    expect(replay.phase()).toBe(0)
    expect(replay.game.checkpoints).toBe(false)
    replay.answer(true, 8)
    expect(getState().bossCheckpoints?.[oni.id]).toBeUndefined()
    replay.answer(true, 4)
    expect(replay.finish().outcome.stars).toBe(3)
    expect(getState().srs['w:mizu'].seen).toBe(30)
  })

  it('keeps full rewards for an uninterrupted clear and never duplicates reviews', () => {
    const first = attempt()
    first.answer(true, 12)
    const won = first.finish()
    expect(won.result).toMatchObject({ resumed: false, savedReviewCount: 8 })
    expect(won.outcome.stars).toBe(3)
    expect(getState().bossCheckpoints?.[oni.id]).toBeUndefined()
    expect(getState().srs['w:mizu'].seen).toBe(12)
  })

  it('supports different phase boundaries and ignores invalid or unrelated saves', () => {
    const dragon = ACTIVITY_BY_ID.get('r5-dragon')!
    setState((s) => ({ ...s, bossCheckpoints: { [dragon.id]: 1, [oni.id]: 3 } }))
    expect(attempt().phase()).toBe(0)
    const resumed = attempt(dragon, [10, 5], 15)
    expect(resumed.phase()).toBe(1)
    expect(resumed.game.hp).toBe(10)
    resumed.answer(true, 10)
    expect(resumed.finish().outcome.stars).toBe(1)
    expect(getState().bossCheckpoints).toEqual({ [oni.id]: 3 })
  })
})
