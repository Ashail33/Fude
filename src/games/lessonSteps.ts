import { atOrBefore, regionRank } from '../data/journey'
import { VOCAB, type Word } from '../data/vocab'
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
