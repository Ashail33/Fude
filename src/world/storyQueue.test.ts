import { describe, expect, it } from 'vitest'
import { freshState } from '../engine/store'
import { owedMemories } from '../story/chronicle'
import { archivedScenes, autoScene, deferScenes, quickStart, returnScenes } from './storyQueue'
import { travelReady, travelTaught } from './travel'

const won = { stars: 1, plays: 1, best: 65, lastPlayed: 100 }

describe('starting and deferring story scenes', () => {
  it('starts fresh players at their first trial without losing either opening scene', () => {
    const initial = freshState()
    expect(autoScene(initial, 'arrive-village')).toBe(true)
    const p = quickStart(initial)
    expect(p).toMatchObject({ name: 'Mage', onboarded: true, settings: { immersion: 'auto' }, xp: 0 })
    expect(p.seenScenes).toEqual([])
    expect(archivedScenes(p).map((scene) => scene.id)).toEqual(['intro', 'arrive-village'])
    expect(autoScene(p, 'arrive-village')).toBe(false)
    expect(autoScene(p, 'arrive-fields')).toBe(true)
    expect(quickStart(p)).toBe(p)
    expect(returnScenes(p)).toEqual([])
  })

  it('never counts a deferred page as read or loses it after a save round-trip', () => {
    const p = { ...freshState(), progress: { 'r1-boss': won, 'r2-boss': won } }
    const queue = returnScenes(p)
    expect(queue).toContain('post-boss-r1')
    expect(queue).toContain('memory-1')
    const deferred = JSON.parse(JSON.stringify(deferScenes(p, queue)))
    expect(returnScenes(deferred)).toEqual([])
    expect(archivedScenes(deferred).map((s) => s.id)).toContain('post-boss-r1')
    expect(owedMemories(deferred)).toEqual(['memory-1'])
    expect(travelReady(deferred)).toBe(true)
    expect(travelTaught(deferred)).toBe(false)
    deferred.seenScenes.push('memory-1')
    expect(returnScenes(deferred)).toEqual(['memory-3']) // Region 2 core, without Region 1's bonus seals.
  })

  it('lists watched scenes for replay without replaying them on every return', () => {
    const p = { ...freshState(), seenScenes: ['intro', 'arrive-village', 'post-boss-r1', 'memory-1'], progress: { 'r1-boss': won } }
    expect(returnScenes(p)).toEqual([])
    expect(autoScene(p, 'arrive-village')).toBe(false)
    expect(autoScene(p, 'not-a-scene')).toBe(false)
    expect(archivedScenes(p).map((s) => s.id)).toEqual(['intro', 'arrive-village', 'post-boss-r1'])
  })
})
