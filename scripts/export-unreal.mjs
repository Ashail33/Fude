// node --experimental-strip-types scripts/export-unreal.mjs
// Generate the native game's UTF-8 lesson catalogue entirely from local data.
import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import './ts-resolve.mjs'

// Evaluate the actual game rewards in memory, even on Node with Web Storage enabled.
Object.defineProperty(globalThis, 'localStorage', { value: { getItem: () => null, setItem: () => {} } })
const { REGIONS, activitiesFor } = await import('../src/data/regions.ts')
const { VOCAB } = await import('../src/data/vocab.ts')
const { CHUNK } = await import('../src/games/lessonSteps.ts')
const { xpForLevel } = await import('../src/engine/rewards.ts')
const { freshState, recordResult, setState } = await import('../src/engine/store.ts')

const words = Object.fromEntries(VOCAB.map((word) => [word.id, word]))
assert.equal(Object.keys(words).length, VOCAB.length, 'Duplicate word ID')

function exportLesson(activity) {
  const { id, region, title, jp, description, stage, params: { wordIds } } = activity
  assert(wordIds.length && new Set(wordIds).size === wordIds.length, `Invalid deck in ${id}`)
  for (const wordId of wordIds) {
    assert(Object.hasOwn(words, wordId), `Unknown word ${wordId} in ${id}`)
  }

  // Index by correct answers, including zero. The last fresh run is a perfect
  // clear, so every subsequent run earns replay XP without the first-clear bonus.
  const maxScore = wordIds.length
  const run = (score) => recordResult(activity, { score, maxScore, reviews: [] }, 0)
  const first = Array.from({ length: maxScore + 1 }, (_, score) => {
    setState(freshState)
    return run(score)
  })
  const target = first.findIndex((result) => result.stars > 0)
  assert(target > 0, `Invalid clear threshold for ${id}`)
  return {
    id, region, title, jp, description, stage, wordIds, target,
    secondChance: region === 1 || region === 2, // As in Lesson.tsx.
    stars: first.map((result) => result.stars),
    firstXp: first.map((result) => result.xp),
    replayXp: first.map((_, score) => run(score).xp),
  }
}

// REGIONS follows the journey, including expansion packs before the Tower.
const lessons = REGIONS.flatMap(({ id }) =>
  activitiesFor(id).filter((activity) => activity.game === 'lesson').map(exportLesson),
)
assert.equal(new Set(lessons.map((lesson) => lesson.id)).size, lessons.length, 'Duplicate lesson ID')
const data = {
  version: 1,
  chunkSize: CHUNK,
  xpForLevel: Array.from({ length: 100 }, (_, i) => xpForLevel(i + 1)),
  words,
  regions: REGIONS,
  lessons,
}

const directory = new URL('../Unreal/Fude/Content/Data/', import.meta.url)
const json = JSON.stringify(data) + '\n'
await mkdir(directory, { recursive: true })
await writeFile(new URL('Fude.json', directory), json, 'utf8')
console.log(`Fude.json: ${REGIONS.length} regions, ${lessons.length} lessons, ${VOCAB.length} words, ${Buffer.byteLength(json)} bytes`)
