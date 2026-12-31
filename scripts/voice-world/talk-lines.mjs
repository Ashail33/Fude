import '/home/claude/fude/scripts/ts-resolve.mjs'
Object.defineProperty(globalThis, 'localStorage', { value: { getItem: () => null, setItem: () => {} } })
const { CONTENT } = await import('/home/claude/fude/src/story/tales/content.ts')
const { getMap, MAP_SPECS } = await import('/home/claude/fude/src/world/maps/index.ts')
const fs = await import('node:fs')
const ent = new Map()
for (const s of MAP_SPECS) for (const e of getMap(s.id).entitySpecs) ent.set(e.id, e)
const JP = /[\u3040-\u30ff\u4e00-\u9fff]/
let rows = [], chars = 0
for (const c of CONTENT) for (const [id, fn] of Object.entries({ ...(c.talk ?? {}), ...(c.wrapTalk ?? {}), ...(c.cast ?? {}) })) {
  const src = fn.toString()
  for (const m of src.matchAll(/\.(say|fude|narrate|line)\(\s*(['"`])((?:\\.|(?!\2).)*)\2/g)) {
    const jp = m[3]; if (!JP.test(jp) || jp.includes('${')) continue
    const e = ent.get(id)
    rows.push({ id, how: m[1], sprite: e?.sprite ?? null, name: e?.name?.en, jp }); chars += jp.length
  }
}
fs.writeFileSync('/tmp/talklines.json', JSON.stringify(rows, null, 1))
console.log('talk lines', rows.length, 'chars', chars, 'entities', new Set(rows.map(r=>r.id)).size)
