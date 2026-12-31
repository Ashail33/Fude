import type { ReactNode } from 'react'
import READINGS from '../data/furigana.json'
import { usePlayer } from '../engine/store'

/**
 * Furigana: hiragana readings over kanji, so a learner can read any line before
 * they know its kanji. Readings come from src/data/furigana.json (built by
 * scripts/build-furigana.mjs from the game's own text); a line is split by matching
 * the longest known word at each kanji.
 */

const KANJI = /[\u3400-\u9fff\u3005]/
const R = READINGS as Record<string, string>
const LONGEST = Object.keys(R).reduce((n, w) => Math.max(n, [...w].length), 1)

/** A run of text: plain, or a word with its reading (`base` is the kanji part only). */
export interface Piece {
  text: string
  base?: string
  reading?: string
  /** kana before and after the kanji that the reading doesn't repeat (食[た]べる) */
  lead?: string
  tail?: string
}

/** Split a line into plain text and words with readings. */
export function furigana(line: string): Piece[] {
  const chars = [...line]
  const out: Piece[] = []
  let plain = ''
  for (let i = 0; i < chars.length; ) {
    if (!KANJI.test(chars[i])) {
      plain += chars[i++]
      continue
    }
    // the longest known word starting at this kanji
    let found = 0
    for (let n = Math.min(LONGEST, chars.length - i); n >= 1 && !found; n--) if (R[chars.slice(i, i + n).join('')]) found = n
    if (!found) {
      plain += chars[i++]
      continue
    }
    const word = chars.slice(i, i + found).join('')
    if (plain) out.push({ text: plain }), (plain = '')
    out.push(split(word, R[word]))
    i += found
  }
  if (plain) out.push({ text: plain })
  return out
}

/** Keep kana the word and its reading share at either end out of the ruby. */
function split(word: string, reading: string): Piece {
  const w = [...word]
  const r = [...reading]
  let a = 0
  while (a < w.length - 1 && a < r.length - 1 && !KANJI.test(w[a]) && toHira(w[a]) === r[a]) a++
  let b = 0
  while (b < w.length - a - 1 && b < r.length - a - 1 && !KANJI.test(w[w.length - 1 - b]) && toHira(w[w.length - 1 - b]) === r[r.length - 1 - b]) b++
  return {
    text: word,
    lead: w.slice(0, a).join(''),
    base: w.slice(a, w.length - b).join(''),
    reading: r.slice(a, r.length - b).join(''),
    tail: w.slice(w.length - b).join(''),
  }
}

const toHira = (c: string) => c.replace(/[\u30a1-\u30f6]/g, (k) => String.fromCharCode(k.charCodeAt(0) - 0x60))

/** Whether readings are shown (on unless the player turned them off). */
export function useFurigana(): boolean {
  return usePlayer().settings.furigana !== false
}

/**
 * Japanese text with readings over its kanji. With `shown`, only that many
 * characters are visible (for the typewriter); the rest keep their place so
 * the line doesn't jump as it types.
 */
export function Furi({ text, shown, ghostClass = 'tw-ghost' }: { text: string; shown?: number; ghostClass?: string }) {
  const on = useFurigana()
  if (!on || !KANJI.test(text)) {
    if (shown === undefined) return <>{text}</>
    const c = [...text]
    return (
      <>
        {c.slice(0, shown).join('')}
        <span className={ghostClass}>{c.slice(shown).join('')}</span>
      </>
    )
  }
  let left = shown ?? Infinity
  const nodes: ReactNode[] = []
  furigana(text).forEach((p, k) => {
    const len = [...p.text].length
    const visible = left >= len ? 'all' : left > 0 ? 'some' : 'none'
    left -= len
    const body = p.base ? (
      <>
        {p.lead}
        <ruby>
          {p.base}
          <rt>{p.reading}</rt>
        </ruby>
        {p.tail}
      </>
    ) : (
      p.text
    )
    if (visible === 'all') nodes.push(<span key={k}>{body}</span>)
    else if (visible === 'none') nodes.push(<span key={k} className={ghostClass}>{body}</span>)
    else {
      // part of this piece has typed: show the whole word with its reading once it starts
      nodes.push(p.base ? <span key={k}>{body}</span> : (
        <span key={k}>
          {[...p.text].slice(0, left + len).join('')}
          <span className={ghostClass}>{[...p.text].slice(left + len).join('')}</span>
        </span>
      ))
    }
  })
  return <>{nodes}</>
}
