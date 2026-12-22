import { atOrBefore, regionRank } from '../data/journey'
import { VOCAB, WORD_BY_ID, type Word } from '../data/vocab'
import { item } from '../engine/items'
import { distractors, shuffle } from '../engine/random'
import type { Review } from '../engine/srs'
import { buildChoices } from './recognition'

type Quiz = { kind: 'quiz'; word: Word; dir: 'jp-en' | 'en-jp'; options: Word[] }
export type Step = { kind: 'meet'; word: Word } | Quiz
export const CHUNK = 5

/** Village questions never include a word from a later group. */
export function buildSteps(words: Word[], village = false): Step[] {
  const steps: Step[] = []
  for (let i = 0; i < words.length; i += CHUNK) {
    const chunk = words.slice(i, i + CHUNK)
    chunk.forEach((word) => steps.push({ kind: 'meet', word }))
    shuffle(chunk).forEach((word, j) => {
      const dir = j % 2 === 0 ? 'jp-en' : 'en-jp'
      if (village) {
        const options = buildChoices(word, words.slice(0, i + CHUNK), dir === 'jp-en' ? 'en' : 'jp', i === 0 ? 3 : 4)
        steps.push({ kind: 'quiz', word, dir, options })
      } else {
        const pool = VOCAB.filter((w) => w.pos === word.pos && (atOrBefore(w.region, word.region) || regionRank(w.region) <= 2))
        const options = shuffle([word, ...distractors(pool.length >= 4 ? pool : VOCAB, word, 3, (w) => w.en)])
        steps.push({ kind: 'quiz', word, dir, options })
      }
    })
  }
  return steps
}

/** One extra try per missed word, in a different order. No repeat credit. */
export function secondChance(steps: Step[], reviews: Review[]): Quiz[] {
  const missed = new Set(reviews.filter((r) => !r.correct).map((r) => r.itemId))
  return shuffle(steps.filter((s): s is Quiz => s.kind === 'quiz' && missed.has(item.word(s.word.id))))
    .map((s) => ({ ...s, options: shuffle(s.options) }))
}

/** Persist word IDs instead of duplicating vocabulary, example sentences and artwork in the save. */
interface SavedQuiz {
  id: string
  dir: Quiz['dir']
  options: string[]
}

export interface LessonDraft {
  words: string[]
  quizzes: SavedQuiz[]
  retry?: SavedQuiz[]
  index: number
  picked: string | null
  reviews: Review[]
}

export function packQuiz(q: Quiz): SavedQuiz {
  return { id: q.word.id, dir: q.dir, options: q.options.map((w) => w.id) }
}

/** Ignore outdated decks after curriculum updates. Keep the exact prompt and choice order on resume. */
export function resumeLesson(words: Word[], saved?: LessonDraft) {
  if (!saved || !Array.isArray(saved.words) || saved.words.length !== words.length ||
      words.some((w, i) => saved.words[i] !== w.id) || !Array.isArray(saved.reviews) ||
      !Array.isArray(saved.quizzes) || saved.quizzes.length !== words.length ||
      (saved.retry !== undefined && !Array.isArray(saved.retry))) return null
  const allowed = new Set(saved.words)
  const unpack = (q: SavedQuiz): Quiz | undefined => {
    if (!q || !allowed.has(q.id) || !Array.isArray(q.options) || !q.options.includes(q.id) ||
        q.options.some((id) => !WORD_BY_ID.has(id)) || (q.dir !== 'jp-en' && q.dir !== 'en-jp')) return
    return { kind: 'quiz', word: WORD_BY_ID.get(q.id)!, dir: q.dir, options: q.options.map((id) => WORD_BY_ID.get(id)!) }
  }
  const steps: Step[] = []
  for (let i = 0; i < words.length; i += CHUNK) {
    const group = words.slice(i, i + CHUNK)
    group.forEach((word) => steps.push({ kind: 'meet', word }))
    const remaining = new Set(group.map((w) => w.id))
    for (const q of saved.quizzes.slice(i, i + CHUNK)) {
      const step = unpack(q)
      if (!step || !remaining.delete(step.word.id)) return null
      steps.push(step)
    }
  }
  const retry: Quiz[] | null = saved.retry ? [] : null
  const missed = new Set(saved.reviews.slice(0, words.length).filter((r) => r && !r.correct).map((r) => r.itemId))
  for (const q of saved.retry ?? []) {
    const step = unpack(q)
    if (!step || !missed.delete(item.word(q.id))) return null
    retry?.push(step)
  }
  const round = retry ?? steps
  const step = round[saved.index]
  if (!step || !Number.isInteger(saved.index) || (saved.picked !== null &&
    (step.kind !== 'quiz' || !step.options.some((w) => w.id === saved.picked)))) return null
  const answered = [...(retry ? steps : []), ...round.slice(0, saved.index + (saved.picked ? 1 : 0))]
    .filter((s) => s.kind === 'quiz')
  if (answered.length !== saved.reviews.length ||
      answered.some((s, i) => saved.reviews[i]?.itemId !== item.word(s.word.id))) return null
  return { steps, retry, index: saved.index, picked: saved.picked, reviews: saved.reviews }
}
