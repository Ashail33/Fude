import '/home/claude/fude/scripts/ts-resolve.mjs'
Object.defineProperty(globalThis, 'localStorage', { value: { getItem: () => null, setItem: () => {} } })
const { getMap, MAP_SPECS } = await import('/home/claude/fude/src/world/maps/index.ts')
const { voiceId } = await import('/home/claude/fude/src/engine/audio/voices.ts')
const fs = await import('node:fs')
const out = new Map()
let n = 0
for (const s of MAP_SPECS) for (const e of getMap(s.id).entitySpecs) {
  if (!['npc','landmark','host','boss','teacher'].includes(e.kind) && e.kind === 'chest') continue
  for (const l of e.lines ?? []) {
    if (!l?.jp) continue
    const v = voiceId(e.sprite, e.name?.en) ?? 'narrator'
    const k = v + '|' + l.jp
    if (!out.has(k)) { out.set(k, { voice: v, sprite: e.sprite ?? null, name: e.name?.en, kind: e.kind, jp: l.jp, map: s.id }); n += l.jp.length }
  }
}
const rows = [...out.values()]
fs.writeFileSync('/tmp/worldlines.json', JSON.stringify(rows, null, 1))
const voices = new Map(); for (const r of rows) voices.set(r.voice, (voices.get(r.voice) ?? 0) + 1)
console.log('lines', rows.length, 'chars', n, 'voices', voices.size, 'kinds', [...new Set(rows.map(r=>r.kind))])
console.log([...voices].sort((a,b)=>b[1]-a[1]).slice(0,25).map(x=>x.join(':')).join('  '))
