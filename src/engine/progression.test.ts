import { beforeEach, describe, expect, it } from 'vitest'
import { activitiesFor, ACTIVITY_BY_ID } from '../data/regions'
import { getWord, VOCAB } from '../data/vocab'
import { buildSteps, secondChance } from '../games/lessonSteps'
import { defenseOutcome, listeningHearts } from '../games/recognition'
import { generateQuests, questActivity } from './quests'
import { levelForXp, xpForLevel } from './rewards'
import { activityUnlocked, exportSave, freshState, getState, importSave, isPassed, recordResult, setState } from './store'
import { todayKey } from './random'

const first = ACTIVITY_BY_ID.get('r1-first-spell')!
const score = (n: number) => ({ score: n, maxScore: 5, reviews: [] })
const village = activitiesFor(1)
const lessons = village.filter((a) => a.game === 'lesson')
const cleared = { best: 80, stars: 2, plays: 1, lastPlayed: 100 }

beforeEach(() => setState(freshState))

describe('village progression', () => {
  it('levels up on the lowest first clear and keeps best stars through a failed replay', () => {
    const clear = recordResult(first, score(3), 25000)
    expect(clear).toMatchObject({ stars: 1, xp: 51, levelBefore: 1, levelAfter: 2 })
    expect(clear.unlockedActivities.map((a) => a.id)).toEqual(['r1-trace-1'])
    expect(recordResult(first, score(3), 10000).xp).toBe(34)
    expect(recordResult(first, score(1), 10000).stars).toBe(0)
    expect(getState().progress[first.id]).toMatchObject({ stars: 1, best: 60, plays: 3 })
    expect(activityUnlocked(getState(), village[1])).toBe(true)
  })

  it('counts attempts without allowing XP alone to skip lessons', () => {
    for (let i = 0; i < 4; i++) recordResult(first, score(2), 10000)
    expect(levelForXp(getState().xp)).toBeGreaterThan(1)
    expect(village.filter((a) => activityUnlocked(getState(), a))).toEqual([first])
    expect(recordResult(first, score(5), 10000).xp).toBe(75)
  })

  it('keeps increasing costs and never demotes existing players', () => {
    for (let l = 2; l <= 100; l++) {
      const previous = 30 * (l - 1) * (l + 2)
      expect(xpForLevel(l)).toBeLessThanOrEqual(previous)
      if (l >= 6) expect(xpForLevel(l)).toBe(previous)
      if (l > 2) expect(xpForLevel(l) - xpForLevel(l - 1)).toBeGreaterThan(xpForLevel(l - 1) - xpForLevel(l - 2))
    }
  })

  it('preserves old lesson clears on import and reload without skipping the merchant', () => {
    const old = { ...freshState(), xp: 60, progress: { 'r1-words-1': cleared } }
    importSave(JSON.stringify(old))
    expect(isPassed(getState(), first.id)).toBe(true)
    expect(activityUnlocked(getState(), ACTIVITY_BY_ID.get('r1-trace-1')!)).toBe(true)
    expect(activityUnlocked(getState(), ACTIVITY_BY_ID.get('r1-defense-1')!)).toBe(false)
    expect(activityUnlocked(getState(), ACTIVITY_BY_ID.get('r1-words-1')!)).toBe(true)
    const once = exportSave()
    importSave(once)
    expect(exportSave()).toBe(once)
    expect(getState().xp).toBe(60)
    for (const id of ['r1-trace-1', 'r1-shop']) recordResult(ACTIVITY_BY_ID.get(id)!, score(5), 10000)
    expect(activityUnlocked(getState(), ACTIVITY_BY_ID.get('r1-defense-1')!)).toBe(true)
  })

  it('does not turn a failed legacy attempt into a clear', () => {
    importSave(JSON.stringify({ ...freshState(), progress: { 'r1-words-1': { ...cleared, stars: 0 } } }))
    expect(isPassed(getState(), first.id)).toBe(false)
  })

  it('accounts for a daily reward once, including outfit and daily XP thresholds', () => {
    const list = generateQuests(getState())
    const quest = questActivity(list[0])
    setState((s) => ({ ...s, xp: 50, quests: { day: todayKey(), list } }))
    const result = recordResult(quest, score(5), 10000)
    expect(result).toMatchObject({ levelBefore: 2, levelAfter: 3, questXp: 40, xp: 130, newOutfits: ['Ember Kimono'] })
    expect(getState().daily[todayKey()].xp).toBe(130)
    expect(getState().quests.list[0].done).toBe(true)
    expect(recordResult(quest, score(5), 10000)).toMatchObject({ questXp: 0, xp: 60 })
    expect(getState().xp).toBe(240)
  })
})

describe('village curriculum', () => {
  it('covers all thirty words exactly once before they can appear in the timed trials', () => {
    expect(lessons.map((a) => a.params.wordIds.length)).toEqual([5, 10, 15])
    const taught = new Set<string>()
    for (const a of village) {
      if (a.game === 'lesson') for (const id of a.params.wordIds) {
        expect(taught.has(id)).toBe(false)
        taught.add(id)
      }
      if (a.game === 'spell-defense' || a.game === 'listening') {
        expect(a.params.wordIds.every((id) => taught.has(id))).toBe(true)
      }
    }
    expect([...taught]).toEqual(VOCAB.filter((w) => w.region === 1).map((w) => w.id))
  })

  it('offers only introduced choices and a single recheck of each missed word', () => {
    for (const { params } of lessons) {
      const steps = buildSteps(params.wordIds.map(getWord), true)
      const met = new Set<string>()
      for (const s of steps) {
        if (s.kind === 'meet') met.add(s.word.id)
        else {
          expect(s.options.every((w) => met.has(w.id))).toBe(true)
          expect(s.options.filter((w) => s.word.id === w.id)).toHaveLength(1)
          expect(s.options.length).toBe(met.size === 5 ? 3 : 4)
        }
      }
      const reviews = params.wordIds.map((id, i) => ({ itemId: 'w:' + id, correct: i % 2 === 0 }))
      const retry = secondChance(steps, reviews)
      expect(retry.map((s) => s.word.id).sort()).toEqual(params.wordIds.filter((_, i) => i % 2 === 1).sort())
    }
  })

  it('aligns listening hearts and defense outcomes with their actual goals', () => {
    expect(listeningHearts(1, 10)).toBe(5)
    expect(listeningHearts(4, 12)).toBe(3)
    expect(defenseOutcome(true, 6, 10)).toBe('win')
    expect(defenseOutcome(true, 5, 10)).toBe('practice')
    expect(defenseOutcome(false, 8, 10)).toBe('lose')
  })
})
