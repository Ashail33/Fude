// Run after the two export-unreal scripts. Builds an offline glyph texture
// from Noto Sans CJK JP Bold. Prebuilt files ship with the project.
import { readFile, writeFile } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'
import sharp from 'sharp'

const root = new URL('../Unreal/Fude/Content/Data/', import.meta.url)
const read = async path => JSON.parse(await readFile(new URL(path, root), 'utf8'))
const { regions, words, lessons } = await read('Fude.json')
const { maps } = await read('Maps.json')
const glyphs = new Set(Array.from({ length: 95 }, (_, i) => String.fromCharCode(i + 32)))
const names = ['', 'Kana Oni', 'Radical Golem', 'Particle Guardian', 'Silent Librarian', 'Void Dragon',
  'Counting Umibozu', 'Knotting Yamanba', 'Nurarihyon', 'Yuki-onna', 'Raijin', 'Nopperabo', 'Hannya']
const lines = ['FUDE1']
const add = (...fields) => {
  for (const field of fields) assert(field !== undefined && !/[\r\n\t]/.test(String(field)))
  lines.push(fields.join('\t'))
}
for (const c of '言葉の魔法筆・一二三四五六七八九十') glyphs.add(c)
for (const r of regions) {
  const m = maps.find(m => m.region === r.id)
  add('R',r.id,m.width,m.height,m.spawn.x,m.spawn.y,m.teacher.x,m.teacher.y,m.boss.x,m.boss.y,
      r.name,r.jp,names[r.id],m.solid.join(''))
  for (const c of r.name + r.jp) glyphs.add(c)
  for (const l of lessons.filter(l => l.region === r.id)) {
    add('L',l.id,l.title,l.stage === 'practice' ? 12 : 10)
    for (const c of l.title) glyphs.add(c)
    for (const id of l.wordIds) {
      const w = words[id]
      const text = [w.jp,w.kana,w.en,w.romaji || '']
      add('W',id,...text)
      for (const c of text.join('')) glyphs.add(c)
    }
  }
}

const family = 'Noto Sans CJK JP'
assert(execFileSync('fc-match', [family + ':style=Bold'], { encoding: 'utf8' }).includes(family),
  'Install Noto Sans CJK JP Bold before rebuilding the text texture.')
const glyphList = [...glyphs].sort()
// Append title-only glyphs so existing lesson text keeps its atlas coordinates.
for (const char of 'Kotoba no Mahō') if (!glyphList.includes(char)) glyphList.push(char)
const cell = 64
const width = 32 * cell
const height = Math.ceil(glyphList.length/32) * cell
const table = glyphList.map((char,i) => ({char, x:(i%32)*cell, y:Math.floor(i/32)*cell}))
const markup = table.map(({char,x,y}) =>
  '<text x="'+ (x+5) +'" y="'+(y+48)+'">&#'+char.codePointAt(0)+';</text>').join('')
const svg = '<svg width="'+width+'" height="'+height+'" xmlns="http://www.w3.org/2000/svg"><g font-family="'+family+'" font-size="46" font-weight="700" fill="white">'+markup+'</g></svg>'
const alpha = await sharp(Buffer.from(svg)).extractChannel('alpha').raw().toBuffer()
const pixels = Buffer.alloc(width*height*4,255)
for(let i=0;i<alpha.length;i++) pixels[4*i+3]=alpha[i]
for(const {char,x,y} of table){
  let lo=cell,hi=-1
  for(let dy=0;dy<cell;dy++) for(let dx=0;dx<cell;dx++) if(alpha[(y+dy)*width+x+dx]>20){
    lo=Math.min(lo,dx)
    hi=Math.max(hi,dx)
  }
  if(char===' '){add('G',char,x,y,0,13);continue}
  assert(hi>=lo, 'Missing glyph '+char)
  const span=hi-lo+1
  add('G',char,x+lo,y,span,char.codePointAt(0)>=0x3000 ? 48 : span+5)
}
await sharp(pixels,{raw:{width,height,channels:4}}).png({palette:true,colours:32,dither:0}).toFile(fileURLToPath(new URL('letters.png',root)))
await writeFile(new URL('Book.tsv',root), lines.join('\n')+'\n','utf8')
console.log('Packaged',lessons.length,'lessons,',glyphList.length,'glyphs and',maps.length,'maps.')
