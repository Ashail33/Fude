import { beforeEach, describe, expect, it } from 'vitest'
import { ACTIVITY_BY_ID } from '../data/regions'
import { getWord } from '../data/vocab'
import { item } from '../engine/items'
import { exportSave, freshState, getState, importSave, recordResult, saveLesson, setState } from '../engine/store'
import { buildSteps, packQuiz, resumeLesson, secondChance, type LessonDraft } from './lessonSteps'

const lesson = ACTIVITY_BY_ID.get('r1-first-spell')!
if (lesson.game !== 'lesson') throw Error('Missing opening lesson')
const words = lesson.params.wordIds.map(getWord)
const steps = buildSteps(words, true)
const quizzes = steps.filter((s) => s.kind === 'quiz')
const reviews = quizzes.map((q, i) => ({ itemId: item.word(q.word.id), correct: i < 2, ms: 3100 }))
const draft: LessonDraft = {
  words: words.map((w) => w.id), quizzes: quizzes.map(packQuiz), index: 8,
  picked: quizzes[3].options.find((o) => o.id !== quizzes[3].word.id)!.id,
  reviews: reviews.slice(0, 4),
}

describe('lesson saves', () => {
  beforeEach(() => setState(freshState))
  it('restores a pending correction and its exact shuffled options on import', () => {
    saveLesson(lesson.id, draft, 0)
    importSave(exportSave())
    const restored = resumeLesson(words, getState().lessonDrafts?.[lesson.id])
    expect(restored).toMatchObject({ index: 8, steps, picked: draft.picked, reviews: draft.reviews })
    expect(getState().xp).toBe(0)
    expect(getState().progress[lesson.id]).toBeUndefined()
    expect(Object.keys(getState().srs)).toHaveLength(4)
  })
  it('continues a retry round and awards each review once', () => {
    saveLesson(lesson.id, draft, 0)
    const retry = secondChance(steps, reviews)
    const next = { ...draft, retry: retry.map(packQuiz), picked: null, reviews, index: 0 }
    saveLesson(lesson.id, next, 4)
    importSave(exportSave())
    expect(resumeLesson(words, getState().lessonDrafts?.[lesson.id])?.retry).toEqual(retry)
    const last = { itemId: item.word(retry[0].word.id), correct: true }
    const result = recordResult(lesson, { score: 3, maxScore: 5, reviews: [...reviews, last], savedReviewCount: 5 }, 20000)
    expect(result.stars).toBe(1)
    expect(getState().xp).toBe(51)
    expect(getState().lessonDrafts?.[lesson.id]).toBeUndefined()
    expect(Object.values(getState().srs).reduce((n, c) => n + c.seen, 0)).toBe(6)
    expect(getState().srs[last.itemId]).toMatchObject({ seen: 2, correct: 1, wrong: 1 })
  })
  it('rejects stale curricula and invalid cursors', () => {
    expect(resumeLesson(words.slice(1), draft)).toBeNull()
    expect(resumeLesson(words, { ...draft, index: 111 })).toBeNull()
    expect(resumeLesson(words, { ...draft, reviews: [] })).toBeNull()
    expect(resumeLesson(words, { ...draft, quizzes: [] })).toBeNull()
  })
})
