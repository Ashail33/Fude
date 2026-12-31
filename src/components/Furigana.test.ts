import { describe, expect, it } from 'vitest'
import { furigana } from './Furigana'

describe('furigana', () => {
  it('reads kanji words and leaves kana alone', () => {
    const p = furigana('村の 森へ いこう。')
    expect(p.filter((x) => x.base).map((x) => [x.base, x.reading])).toEqual([['村', 'むら'], ['森', 'もり']])
    expect(p.map((x) => x.text).join('')).toBe('村の 森へ いこう。')
  })
  it('keeps okurigana out of the reading', () => {
    const p = furigana('言葉の魔法').filter((x) => x.base)
    expect(p.map((x) => [x.base, x.reading])).toEqual([['言葉', 'ことば'], ['魔法', 'まほう']])
  })
  it('leaves text without kanji as one plain piece', () => {
    expect(furigana('ひらがなだけ')).toEqual([{ text: 'ひらがなだけ' }])
  })
})
