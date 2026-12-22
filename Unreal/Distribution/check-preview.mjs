// Exercise the preview against a temporary archive, without Unreal or Steam.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const temp = mkdtempSync(join(tmpdir(), 'Fude preview '))
const root = join(temp, 'Windows')
const generator = fileURLToPath(new URL('./New-SteamPreview.mjs', import.meta.url))
const call = (...ids) => spawnSync(process.execPath, [generator, root, ...ids], { encoding: 'utf8' })
function write(file) {
  const path = join(root, file)
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, 'fixture')
}
function output(...ids) {
  const result = call(...ids)
  assert.equal(result.status, 0, result.stderr)
  return result.stdout.trim().split(/\r?\n/).at(-1)
}

try {
  const data = 'Fude/Content/Data'
  cpSync(new URL('../Fude/Content/Data/', import.meta.url), join(root, data), { recursive: true })
  assert.match(call().stderr, /executable/)
  write('Fude.exe')
  write('Fude/Binaries/Win64/Fude-Win64-Shipping.exe')
  assert.match(call().stderr, /container/)
  for (const ext of ['pak', 'ucas', 'utoc']) write('Fude/Content/Paks/Fude.' + ext)
  const ignored = ['Fude/Binaries/Win64/Fude.PDB', 'Fude/output.log', 'Fude/output.sym', 'steam_appid.txt']
  for (const file of ignored) write(file)
  assert.match(call('1').stderr, /Usage/)
  assert.match(call('1"x', '2').stderr, /numeric/)
  const first = output()
  const manifest = JSON.parse(readFileSync(join(first, 'inventory.json'), 'utf8'))
  assert.deepEqual(manifest.excluded.sort(), ignored.sort())
  assert.ok(manifest.files.some(f => f.path === data + '/Noto-LICENSE.txt'))
  assert.ok(manifest.files.every(f => !ignored.includes(f.path)))
  const second = output('1000', '1001')
  assert.notEqual(first, second)
  const vdf = name => readFileSync(join(second, name + '_build.vdf'), 'utf8')
  const app = vdf('app')
  assert.match(app, /"AppID"\s+"1000"/)
  assert.match(app, /"1001"\s+"depot_build.vdf"/)
  assert.match(app, /"Preview"\s+"1"/)
  assert.doesNotMatch(app, /SetLive|@/)
  assert.equal(resolve(second, app.match(/"ContentRoot"\s+"([^"]+)"/)[1].replaceAll('\\', '/')), root)
  assert.match(vdf('depot'), /"DepotID"\s+"1001"/)
  assert.match(vdf('depot'), /"Recursive"\s+"1"/)
  write(data + '/untracked.txt')
  assert.match(call().stderr, /Unexpected loose data/)
  write(data + '/Book.tsv')
  assert.match(call().stderr, /stale loose data/)
  console.log('Local inventory, VDF templates, exclusions and rejection checks passed.')
} finally {
  rmSync(temp, { recursive: true, force: true })
}
