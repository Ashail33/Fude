import '/home/claude/fude/scripts/ts-resolve.mjs'
Object.defineProperty(globalThis, 'localStorage', { value: { getItem: () => null, setItem: () => {} } })
const { voiceFor, voiceKey, voiceId } = await import('/home/claude/fude/src/engine/audio/voices.ts')
const fs = await import('node:fs')
export function group(id) {
  const k = voiceKey(id)
  if (!k) return 'narrator'
  if (k === 'fude') return 'fude'
  const p = voiceFor(id)
  if (p.base < 95) return 'deep'
  const g = p.tts.gender, a = p.tts.age ?? 'adult'
  if (g === 'any') return 'narrator'
  if (a === 'child') return g === 'male' ? 'boy' : 'girl'
  return `${g}-${a}`
}
const world = JSON.parse(fs.readFileSync('/tmp/worldlines.json'))
const talk = JSON.parse(fs.readFileSync('/tmp/talklines.json'))
const rows = new Map()
const add = (g, jp, src) => { const k = g + '|' + jp; if (!rows.has(k)) rows.set(k, { g, jp, src }) }
for (const r of world) add(group(r.voice === 'narrator' ? null : r.voice), r.jp, r.kind)
for (const r of talk) if (r.how !== 'narrate') add(r.how === 'fude' ? 'fude' : group(voiceId(r.sprite, r.name)), r.jp, 'talk')
const all = [...rows.values()]
fs.writeFileSync('/tmp/alllines.json', JSON.stringify(all))
const by = {}
for (const r of all) { by[r.g] ??= { n: 0, c: 0 }; by[r.g].n++; by[r.g].c += r.jp.length }
console.log(all.length, all.reduce((a, r) => a + r.jp.length, 0)); console.log(by)
const bySrc = {}; for (const r of all) { bySrc[r.src] ??= 0; bySrc[r.src] += r.jp.length }; console.log(bySrc)
