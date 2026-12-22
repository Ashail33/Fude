// Local file inventory and SteamPipe preview scripts. Never invokes SteamCMD.
import { lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const source = fileURLToPath(new URL('../Fude/Content/Data/', import.meta.url))
const template = name => readFileSync(new URL('./SteamPipe/' + name + '.vdf.in', import.meta.url), 'utf8')

function* files(root, dir = root) {
  for (const name of readdirSync(dir).sort()) {
    const path = join(dir, name)
    const stat = lstatSync(path)
    if (stat.isDirectory()) yield* files(root, path)
    else if (stat.isFile()) yield { path: relative(root, path).split(sep).join('/'), bytes: stat.size }
    else throw new Error('Links and special files cannot be staged: ' + path)
  }
}

function preview(args) {
  if (args.length !== 1 && args.length !== 3) {
    throw new Error('Usage: node New-SteamPreview.mjs <archive/Windows> [AppID DepotID]')
  }
  const [folder, app, depot] = args
  for (const id of args.slice(1)) {
    if (!/^[1-9][0-9]{0,9}$/.test(id) || Number(id) > 0xffffffff) throw new Error('Expected positive numeric Steam IDs.')
  }
  const root = resolve(folder)
  if (basename(root) !== 'Windows' || !lstatSync(root).isDirectory()) {
    throw new Error('Choose the Windows folder inside a Kotoba no Mahō archive.')
  }

  const appTemplate = template('app_build')
  const depotTemplate = template('depot_build')
  if (!/"Preview"\s+"1"/.test(appTemplate) || /"SetLive"/i.test(appTemplate)) {
    throw new Error('The app template must be preview-only.')
  }
  // Match the simple filename exclusions in the supplied recursive mapping.
  const filters = Array.from(depotTemplate.matchAll(/"FileExclusion"\s+"([^"]+)"/g), m => m[1].toLowerCase())
  const included = []
  const excluded = []
  for (const file of files(root)) {
    const name = basename(file.path).toLowerCase()
    if (filters.some(f => f.startsWith('*') ? name.endsWith(f.slice(1)) : name === f)) excluded.push(file.path)
    else included.push(file)
  }

  const sizes = new Map(included.map(file => [file.path, file.bytes]))
  for (const file of ['Fude.exe', 'Fude/Binaries/Win64/Fude-Win64-Shipping.exe']) {
    if (!sizes.get(file)) throw new Error('Missing or empty executable: ' + file)
  }
  for (const ext of ['.pak', '.utoc', '.ucas']) {
    if (!included.some(file => file.path.startsWith('Fude/Content/Paks/') && file.path.endsWith(ext) && file.bytes)) {
      throw new Error('No cooked container found for ' + ext)
    }
  }
  const data = 'Fude/Content/Data/'
  const expected = new Set()
  for (const { path } of files(source)) {
    expected.add(data + path)
    if (!sizes.has(data + path) || !readFileSync(join(source, path)).equals(readFileSync(join(root, data, path)))) {
      throw new Error('Missing or stale loose data: ' + path)
    }
  }
  for (const { path } of included) {
    if (path.startsWith(data) && !expected.has(path)) throw new Error('Unexpected loose data: ' + path)
  }

  // The relative ContentRoot stays valid if the whole archive is moved.
  const output = mkdtempSync(join(dirname(root), 'Preview-'))
  const inventory = { files: included, excluded, bytes: included.reduce((sum, f) => sum + f.bytes, 0) }
  writeFileSync(join(output, 'inventory.json'), JSON.stringify(inventory, null, 2) + '\n')
  if (app && depot) {
    mkdirSync(join(output, 'Cache'))
    writeFileSync(join(output, 'app_build.vdf'), appTemplate.replaceAll('@APP_ID@', app).replaceAll('@DEPOT_ID@', depot))
    writeFileSync(join(output, 'depot_build.vdf'), depotTemplate.replaceAll('@DEPOT_ID@', depot))
  }
  console.log(`Local inventory: ${included.length} files, ${inventory.bytes} bytes, ${excluded.length} excluded.`)
  console.log(app ? 'Preview-only VDF scripts generated.' : 'Supply both Steam IDs to also generate VDF scripts.')
  console.log(output)
}

try {
  preview(process.argv.slice(2))
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
