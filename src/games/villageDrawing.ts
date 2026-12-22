import { item } from '../engine/items'
import type { SrsCard } from '../engine/srs'
import { characterPoints } from '../engine/stroke'

/** Blank Scroll tests only kana the player has met, including previous misses. */
export function villageRecallPool(chars: string[], cards: Record<string, SrsCard>) {
  const seen = chars.filter((c) => cards[item.kana(c)]?.seen > 0)
  // An old save can reach the scroll with no kana history. Teach the shapes first.
  return seen.length ? { pool: seen, guided: false } : { pool: chars, guided: true }
}

/** Called only once the player has drawn every stroke in order. */
export function villageCharacter(scores: number[], trace: boolean, mistakes: number, hints: number) {
  if (!scores.length) return { points: 0, correct: false }
  const quality = characterPoints(scores, 0, 0)
  // The trace demo can be replayed freely. A missed recall stroke also
  // shows the answer, so it counts as assisted even without tapping Hint.
  const independent = trace ? mistakes < 2 : mistakes === 0 && hints === 0
  const correct = quality >= 60 && independent
  const ceiling = !correct ? 70 : mistakes ? 90 : 100
  return { points: Math.min(ceiling, Math.max(60, quality)), correct }
}
