// node --experimental-strip-types scripts/export-unreal-art.mjs
// Bake Fude's original CPU pixel art without a browser, a display or network access.
import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import sharp from 'sharp'
import './ts-resolve.mjs'

const { imgToRgba } = await import('../src/art/canvas.ts')
const { Img } = await import('../src/art/raster.ts')
const { buildSprite } = await import('../src/art/sprites/build.ts')
const { normaliseNb, renderTile } = await import('../src/art/tilegen.ts')
const { computeNeighbours, tileFrame, tileVariant } = await import('../src/art/tiles.ts')
const { getMap, REGION_MAPS } = await import('../src/world/maps/index.ts')
const { tileSolid } = await import('../src/world/mapdef.ts')

const directory = new URL('../Unreal/Fude/Content/Data/', import.meta.url)
const tileSize = 16
await mkdir(directory, { recursive: true })

async function savePng(name, img) {
  const raw = { width: img.w, height: img.h, channels: 4 }
  const png = await sharp(imgToRgba(img), { raw }).png({ compressionLevel: 9 }).toBuffer()
  await writeFile(new URL(name, directory), png)
}

// Same layering, procedural variants and connected edges as Renderer.setMap.
// Props sit on the actual terrain. Characters are drawn separately in Unreal.
const tiles = new Map()
function background(map) {
  const { w, h, ground, obj, over } = map
  const image = new Img(w * tileSize, h * tileSize)
  for (const layer of [ground, obj, over]) {
    const get = (x, y) => {
      if (x < 0 || y < 0 || x >= w || y >= h) return null
      return layer[y * w + x] ?? ground[y * w + x]
    }
    for (let i = 0; i < layer.length; i++) {
      const id = layer[i]
      if (!id) continue
      const x = i % w
      const y = Math.floor(i / w)
      const variant = tileVariant(id, x, y)
      const frame = tileFrame(id, 0, x, y)
      const nb = normaliseNb(id, computeNeighbours(get, x, y))
      const under = layer === ground ? undefined : id
      const key = [id, variant, frame, nb, under].join('|')
      if (!tiles.has(key)) tiles.set(key, renderTile(id, { variant, frame, nb, under }))
      image.blit(tiles.get(key), x * tileSize, y * tileSize)
    }
  }
  return image
}

// Hand-placed on clear ground near the original entrance. Check both routes
// below so map edits can't leave a character stranded or blocking the other.
// Columns: teacher X/Y, guardian X/Y, guardian sprite.
const encounters = {
  village:    [14, 15, 18, 16, 'oni'],
  fields:     [23, 27, 22, 22, 'golem'],
  forest:     [ 4, 17,  9, 18, 'treant'],
  shrine:     [19, 32, 20, 25, 'wisp'],
  tower:      [21, 29, 20, 24, 'dragon'],
  harbour:    [30,  4, 29,  9, 'umibozu'],
  onsen:      [ 3, 24,  9, 25, 'yamanba'],
  castletown: [ 4, 18, 10, 19, 'nurarihyon'],
  snowtemple: [13, 36, 12, 29, 'yuki-onna'],
  clouds:     [ 8, 22, 13, 23, 'raijin'],
  ekimae:     [ 4, 18,  9, 19, 'nopperabo'],
  kokoro:     [ 4, 20, 10, 21, 'hannya'],
}

function distance(solid, spawn, target, blocked) {
  const queue = [{ ...spawn, steps: 0 }]
  const visited = solid.map((row) => row.split(''))
  visited[blocked.y][blocked.x] = '1'
  visited[spawn.y][spawn.x] = '1'
  for (const { x, y, steps } of queue) {
    if (x === target.x && y === target.y) return steps
    for (const [nx, ny] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]]) {
      if (visited[ny]?.[nx] !== '0') continue
      visited[ny][nx] = '1'
      queue.push({ x: nx, y: ny, steps: steps + 1 })
    }
  }
  return Infinity
}

function mapData(map) {
  const { id, spec, w: width, h: height } = map
  const { x, y } = map.points[spec.spawn]
  const spawn = { x, y }
  const [tx, ty, bx, by] = encounters[id]
  const teacher = { x: tx, y: ty }
  const boss = { x: bx, y: by }
  // Row-major, top-left origin. '1' is blocked terrain and '0' is walkable.
  const solid = Array.from({ length: height }, (_, row) =>
    Array.from({ length: width }, (_, col) => tileSolid(map, col, row) ? '1' : '0').join(''),
  )
  assert(solid[y]?.[x] === '0', `Blocked spawn in ${id}`)
  const near = distance(solid, spawn, teacher, boss)
  const far = distance(solid, spawn, boss, teacher)
  assert(near > 0 && near <= 4 && far > near && far <= 12, `Check ${id} encounters: ${near}, ${far} steps`)
  return { region: spec.region, id, width, height, solid, spawn, teacher, boss }
}

// Four 16px cells per row. Mage directions, floating Fude, elder, UI icons.
function actorSheet() {
  const sheet = new Img(64, 128)
  const directions = ['down', 'left', 'right', 'up']
  const icons = ['star', 'heart', 'star-empty', 'scroll', 'exclaim', 'question', 'lock', 'book']
  for (let frame = 0; frame < 4; frame++) {
    const x = frame * tileSize
    directions.forEach((dir, row) =>
      sheet.blit(buildSprite('mage', { dir, anim: 'walk', frame }), x, row * tileSize),
    )
    sheet.blit(buildSprite('fude', { anim: 'idle', frame: [0, 1, 3, 4][frame] }), x, 64)
    sheet.blit(buildSprite('elder', { anim: 'idle', frame }), x, 80)
  }
  icons.forEach((id, i) => sheet.blit(buildSprite(id), (i % 4) * tileSize, 96 + Math.floor(i / 4) * tileSize))
  return sheet
}

// The dragon is native 64px. Enlarge 32px guardians with nearest-neighbour scaling.
function bossStrip(maps) {
  const sheet = new Img(64 * maps.length, 64)
  for (const { id, region } of maps) {
    const sprite = buildSprite(encounters[id][4])
    const scale = 64 / sprite.w
    assert(sprite.w === sprite.h && Number.isInteger(scale), `Unexpected sprite size for ${id}`)
    for (let y = 0; y < sprite.h; y++)
      for (let x = 0; x < sprite.w; x++)
        sheet.rect(64 * (region - 1) + x * scale, y * scale, scale, scale, sprite.get(x, y))
  }
  return sheet
}

const outdoor = REGION_MAPS.map(getMap).sort((a, b) => a.spec.region - b.spec.region)
const maps = outdoor.map(mapData)
assert(maps.every((map, i) => map.region === i + 1), 'Expected consecutive region IDs for the guardian strip')
for (const map of outdoor) await savePng(`map-${map.spec.region}.png`, background(map))
await savePng('actors.png', actorSheet())
await savePng('bosses.png', bossStrip(maps))
await writeFile(new URL('Maps.json', directory), JSON.stringify({ version: 1, tileSize, maps }) + '\n', 'utf8')
console.log(`Maps.json: ${maps.length} reachable maps, actors.png and bosses.png`)
