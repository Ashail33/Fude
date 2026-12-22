import { bossOf, REGIONS } from '../data/regions'
import { flagOf, isPassed, type PlayerState } from '../engine/store'
import { owedMemories, PAGES } from '../story/chronicle'
import { SCENES } from '../story/scenes'

const laterKey = (id: string) => 'scene.later.' + id

/** A deferred scene remains unread. Its story prerequisites and page count stay unchanged. */
export function deferScenes(p: PlayerState, ids: string[]): PlayerState {
  const flags = { ...p.flags }
  for (const id of ids) if (SCENES[id] && !p.seenScenes.includes(id)) flags[laterKey(id)] = 1
  return { ...p, flags }
}

export function quickStart(p: PlayerState): PlayerState {
  if (p.onboarded) return p
  return deferScenes({ ...p, onboarded: true, name: p.name.trim() || 'Mage' }, ['intro', 'arrive-village'])
}

export function autoScene(p: PlayerState, id: string): boolean {
  return !!SCENES[id] && !p.seenScenes.includes(id) && !flagOf(p, laterKey(id))
}

/** Only queue scenes earned at the time of return. A replay never chains into another scene. */
export function returnScenes(p: PlayerState): string[] {
  const post = REGIONS.filter((r) => isPassed(p, bossOf(r.id).id)).map((r) => 'post-boss-r' + r.id)
  if (isPassed(p, 'r5-dragon')) post.push('ending')
  return [...post, ...owedMemories(p)].filter((id) => autoScene(p, id))
}

/** Chronicle pages have their own reading order. Opening and world scenes live alongside them. */
export function archivedScenes(p: PlayerState) {
  const pages = new Set(PAGES.map((pg) => pg.scene))
  return Object.values(SCENES)
    .filter(({ id }) => !pages.has(id) && (p.seenScenes.includes(id) || flagOf(p, laterKey(id)) > 0))
    .sort((a, b) => Number(p.seenScenes.includes(a.id)) - Number(p.seenScenes.includes(b.id)))
}
