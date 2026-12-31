// npm run furigana
// Readings for every kanji word the game shows. Scans the source for Japanese text,
// splits it into words with kuromoji (a Japanese morphological analyser), and writes
// src/data/furigana.json: word → hiragana reading. The game's own vocabulary readings
// win over the analyser's guesses, and src/data/furigana-fixes.json wins over both.
import { readFileSync, readdirSync, statSync, writeFileSync, existsSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const require = createRequire(import.meta.url)
const kuromoji = require('kuromoji')

const KANJI = /[\u3400-\u9fff\u3005]/
const files = []
const walk = (d) => {
  for (const f of readdirSync(d)) {
    const p = join(d, f)
    if (statSync(p).isDirectory()) walk(p)
    else if (/\.(ts|tsx)$/.test(f) && !/\.test\./.test(f)) files.push(p)
  }
}
walk(join(root, 'src'))

// every string literal (quotes or backticks) with a kanji in it
const lines = new Set()
for (const f of files) {
  const src = readFileSync(f, 'utf8')
  for (const m of src.matchAll(/'((?:[^'\\\n]|\\.)*)'|"((?:[^"\\\n]|\\.)*)"|`((?:[^`\\]|\\.)*)`/g)) {
    const s = m[1] ?? m[2] ?? m[3]
    if (s && KANJI.test(s)) for (const part of s.split(/\$\{[^}]*\}/)) if (KANJI.test(part)) lines.add(part)
  }
}

const toHira = (s) => s.replace(/[\u30a1-\u30f6]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60))
const tokenizer = await new Promise((ok, fail) =>
  kuromoji.builder({ dicPath: join(root, 'node_modules/kuromoji/dict') }).build((e, t) => (e ? fail(e) : ok(t))),
)

// count each reading a word gets, and keep the commonest
const seen = new Map()
for (const line of lines) {
  for (const t of tokenizer.tokenize(line)) {
    if (!KANJI.test(t.surface_form) || !t.reading || t.reading === '*') continue
    const r = toHira(t.reading)
    const m = seen.get(t.surface_form) ?? new Map()
    m.set(r, (m.get(r) ?? 0) + 1)
    seen.set(t.surface_form, m)
  }
}
const out = {}
for (const [w, m] of seen) out[w] = [...m].sort((a, b) => b[1] - a[1])[0][0]

// the game's vocabulary says how its own words are read
const vocab = readFileSync(join(root, 'src/data/vocab.ts'), 'utf8')
for (const m of vocab.matchAll(/\['[^']*', '([^']+)', '([^']+)'/g)) if (KANJI.test(m[1])) out[m[1]] = m[2]

const fixesPath = join(root, 'src/data/furigana-fixes.json')
if (existsSync(fixesPath)) Object.assign(out, JSON.parse(readFileSync(fixesPath, 'utf8')))

const sorted = Object.fromEntries(Object.entries(out).sort(([a], [b]) => a.localeCompare(b, 'ja')))
writeFileSync(join(root, 'src/data/furigana.json'), JSON.stringify(sorted, null, 0).replace(/","/g, '",\n"') + '\n')
console.log(`Readings for ${Object.keys(sorted).length} words from ${lines.size} lines`)
