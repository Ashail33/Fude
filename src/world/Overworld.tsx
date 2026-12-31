/**
 * The explorable overworld (route `/`). One canvas driven by a rAF loop;
 * React only renders the overlays (HUD, dialogue, battle, cutscenes, menu).
 */
import { worldRecording } from '../engine/voiceLines'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { toggleLandscape } from '../engine/orientation'
import { useNavigate } from 'react-router-dom'
import type { Dir, SpriteId } from '../art'
import Battle, { type BattleOutcome } from '../battle/Battle'
import { ITEM_BY_ID } from '../battle/items'
import { ACTIVITY_BY_ID, bossOf, nextRegion, prevRegion, regionMap, REGIONS } from '../data/regions'
import { WORD_BY_ID } from '../data/vocab'
import { item } from '../engine/items'
import { playMusic } from '../engine/music'
import { dueItems } from '../engine/quests'
import { xpForLevel } from '../engine/rewards'
import { sfx } from '../engine/sfx'
import { speak } from '../engine/speech'
import { strength } from '../engine/srs'
import { activityUnlocked, addItem, FREE_PLAY_FLAG, freePlay, getState, grantRewards, isPassed, level, markOpened, recordEpisodes, regionUnlocked, setFlag, setState, setWorldPos, usePlayer, type PlayerState } from '../engine/store'
import type { Activity } from '../games/types'
import { fadingAnchors, placeAt } from '../engine/palace'
import { ensureStories, placesOf } from '../engine/palaceAI'
import { ENTITY_HD } from '../art/hd'
import { autoScene, deferScenes, returnScenes } from './storyQueue'
import { Cutscene, hasScene } from '../story/Cutscene'
import { GameMenu } from '../ui/GameMenu'
import { Bi, Dialog, type ReviewStep, type Step } from './Dialog'
import { palaceSteps } from './palaceSteps'
import { nextActivity, nextObjective } from './progress'
import { OPPOSITE, World } from './engine'
import { HINT_FLAG as TRAVEL_HINT, isCheatWord, isTravelWord, TRAVEL_WORDS, travelReady, travelTaught } from './travel'
import { TravelMap } from './TravelMap'
import { castScript, taleLog, entityGhost, entityMoved, entityVisible, fizzle, makeCtx, mapCastScript, storyMarkers, talkScript } from '../story/tales/engine'
import { claimCache } from '../arcade/story'
import type { CacheLoot } from '../arcade/ninja/data'
import { makeEntities } from './entities'
import { tileSolid } from './mapdef'
import { getMap, locateActivity } from './maps'
import { Renderer, smoothstep, type MarkerKind, type RenderInfo } from './render'
import { CAM_MODES, canRender3D, Renderer3D, type CamMode } from '../world3d/Renderer3D'
import { fxQuality } from '../fx/quality'
import type { Entity, Exit, GameMap, Line } from './types'
import { Sprite } from './Sprite'
import './Overworld.css'

const fx = (name: string) => {
  try {
    ;(sfx as unknown as Record<string, (() => void) | undefined>)[name]?.()
  } catch {
    /* audio unavailable */
  }
}

const reducedMotion = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches

const KEY_DIR: Record<string, Dir> = {
  ArrowUp: 'up',
  ArrowDown: 'down',
  ArrowLeft: 'left',
  ArrowRight: 'right',
  w: 'up',
  s: 'down',
  a: 'left',
  d: 'right',
  W: 'up',
  S: 'down',
  A: 'left',
  D: 'right',
}

/** Exterior map of a region (interiors resolve to their region's exterior). */
function exteriorOf(m: GameMap): GameMap {
  return m.spec.interior ? getMap(regionMap(m.spec.region))! : m
}

function ghostIds(p: PlayerState, m: GameMap): Set<string> {
  const out = new Set<string>()
  const now = Date.now()
  for (const e of m.entitySpecs) {
    if (!e.word) continue
    const c = p.srs[item.word(e.word)]
    if (c && c.seen > 0 && strength(c, now) < 0.5) out.add(e.id)
  }
  for (const e of m.entitySpecs) if (entityGhost(p, e.id)) out.add(e.id)
  return out
}

function markerMap(p: PlayerState, m: GameMap): Map<string, MarkerKind> {
  const out = new Map<string, MarkerKind>()
  const story = storyMarkers(p)
  for (const e of m.entitySpecs) if (story.has(e.id)) out.set(e.id, 'tale')
  const next = nextActivity(p, m.spec.region)
  for (const e of m.entitySpecs) {
    const acts = e.activities ?? []
    if (!acts.length) continue
    if (out.has(e.id)) continue
    if (next && acts.includes(next.id)) out.set(e.id, 'next')
    else if (acts.every((id) => isPassed(p, id))) out.set(e.id, 'done')
  }
  // memory-palace places whose memories are fading call you back
  for (const id of fadingAnchors(p, m.spec.id)) if (!out.has(id) || out.get(id) === 'done') out.set(id, 'palace')
  return out
}

/** Things word magic does something to: anything with a cast story, a landmark word, or a word-locked chest still shut. */
function castableFor(e: Entity): boolean {
  if (castScript(e.spec.id)) return true
  if (e.spec.word) return true
  return e.spec.kind === 'chest' && !!e.spec.chest?.lock && !getState().opened.includes(e.spec.id)
}

function exitLockedFor(ex: Exit): boolean {
  const t = getMap(ex.to)
  return !!t && !regionUnlocked(getState(), t.spec.region)
}

function fudeHint(p: PlayerState, m: GameMap, n: number): Line {
  const due = dueItems(p).length
  const ghosts = ghostIds(p, m).size
  const objective = nextObjective(p, m.spec.region)
  if (objective.kind === 'ward' && n % 2 === 0) return objective
  const next = objective.kind === 'trial' ? objective.activity : undefined
  const options: Line[] = []
  const tale = taleLog(p).find((t) => !t.done)
  if (tale) {
    const st = tale.tale.stages[tale.stage]
    options.push({ jp: `『${tale.tale.jp}』── ${st.jp}`, en: `“${tale.tale.title}”: ${st.en}` })
  }
  if (!p.flags?.['hint.cast']) options.push({ jp: '✨ボタン（Cキー）で ことばの まほうを つかえるよ。いろんな ものに ためしてみて！', en: 'Press ✨ (or C) to cast word magic — try it on all sorts of things!' })
  if (next) {
    const loc = locateActivity(next.id)
    const host = loc?.map.entitySpecs.find((e) => e.id === loc.entityId)
    if (loc && loc.map.id === m.id) options.push({ jp: `『${next.jp}』は この ちかくだよ。「！」を さがして！`, en: `“${next.title}” is close by. Look for the “!”.` })
    else if (loc && host?.name) {
      const ext = exteriorOf(loc.map)
      const where = loc.map.spec.interior ? `${ext.spec.jp}の「${loc.map.spec.jp}」` : loc.map.spec.jp
      const whereEn = loc.map.spec.interior ? `the ${loc.map.spec.name} in ${ext.spec.name}` : ext.spec.name
      if (host.sprite) options.push({ jp: `つぎは『${next.jp}』！ ${where}の ${host.name.jp}に あいに いこう。`, en: `Next: “${next.title}”. Go see the ${host.name.en} — ${whereEn}.` })
      else options.push({ jp: `つぎは『${next.jp}』！ ${where}の「${host.name.jp}」へ いこう。`, en: `Next: “${next.title}”. Head for the ${host.name.en} — ${whereEn}.` })
    }
  } else if (objective.kind === 'ward') {
    options.push(objective)
  } else options.push({ jp: 'すごい！ ぜんぶの しれんを クリアしたね！', en: 'Amazing! You’ve cleared every trial!' })
  if (due > 0) options.push({ jp: `ことばが ${due}こ きえかけてる… メニューの「クエスト」で ふくしゅうしよう！`, en: `${due} words are fading… review them from Quests in the menu!` })
  if (ghosts > 0) options.push({ jp: 'あれ？ なにかが すけて 見える… しらべて みよう！', en: 'Huh? Something here looks see-through… let’s check it!' })
  if (m.spec.id === 'forest') options.push({ jp: 'きの 下を とおれる ばしょが あるかも…？', en: 'Maybe some paths run right under the trees…?' })
  if (m.spec.region !== 1 || isPassed(p, 'r1-first-spell')) options.push({ jp: 'たかい くさには まものが いるよ。きを つけてね。', en: 'Monsters lurk in tall grass. Be careful!' })
  return options[n % options.length]
}

/** Map whose name banner was shown last (so returning from a mini-game doesn't repeat it). */
let lastBanner = ''

interface DialogState {
  steps: Step[]
  speaker?: Line
  key?: number
}

export default function Overworld() {
  const p = usePlayer()
  const nav = useNavigate()
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const R = useRef<Renderer | null>(null)
  const Wd = useRef<World | null>(null)
  const infoRef = useRef<RenderInfo>({ outfit: p.outfit, ghosts: new Set(), markers: new Map(), opened: new Set(p.opened), exitLocked: exitLockedFor, castable: castableFor })
  const modal = useRef(false)
  const busy = useRef(false) // map transition / battle intro in progress
  const fadeTarget = useRef(0)
  const onFaded = useRef<(() => void) | null>(null)
  const irisRef = useRef<HTMLDivElement>(null)
  /** Map transitions close an iris on the mage; the first load and battles use a plain fade. */
  const irisMode = useRef(false)
  const lastSave = useRef(0)
  const saveTimer = useRef(0)
  const heldStack = useRef<Dir[]>([])
  const hintN = useRef(0)
  const lineN = useRef(new Map<string, number>())

  const [mapId, setMapId] = useState<string>(() => (getMap(getState().world.map) ? getState().world.map : 'village'))
  const [dialog, setDialogRaw] = useState<DialogState | null>(null)
  const setDialog = useCallback((d: DialogState | null) => setDialogRaw(d ? { ...d, key: Date.now() + Math.random() } : null), [])
  const [battle, setBattle] = useState<number | null>(null)
  // words used in the world move into the player's palace; Claude retells their stories there
  const episodesRef = useRef(p.episodes)
  useEffect(() => {
    const prev = episodesRef.current ?? {}
    episodesRef.current = p.episodes
    const changed = Object.keys(p.episodes ?? {}).filter((k) => prev[k] !== p.episodes?.[k])
    if (!changed.length) return
    const t = setTimeout(() => void ensureStories(placesOf(getState(), changed)), 2500)
    return () => clearTimeout(t)
  }, [p.episodes])

  const [scenes, setScenes] = useState<{ id: string; then?: () => void; canDefer?: boolean }[]>([])
  const [menu, setMenu] = useState(false)
  const [travel, setTravel] = useState(false)
  const [banner, setBanner] = useState<{ jp: string; en: string; key: number } | null>(null)
  const [toast, setToast] = useState<{ line: Line; key: number; travel?: boolean } | null>(null)
  const [visible, setVisible] = useState(() => !document.hidden)
  const [run, setRun] = useState(false)
  /** Camera view (3D only): the angled diorama, overhead, or first person. */
  const [camMode, setCamModeState] = useState<CamMode | null>(null)
  const camRef = useRef<CamMode | null>(null)
  const cycleCam = useCallback(() => {
    const r = R.current
    if (!(r instanceof Renderer3D)) return
    const next = CAM_MODES[(CAM_MODES.indexOf(r.camMode) + 1) % CAM_MODES.length]
    r.setCamMode(next)
    camRef.current = next
    setCamModeState(next)
    fx('confirm')
  }, [])
  const [encountering, setEncountering] = useState(false)
  const [touch] = useState(() => typeof window !== 'undefined' && (window.matchMedia?.('(pointer: coarse)').matches || 'ontouchstart' in window))

  const map = getMap(mapId)!
  const isModal = !!dialog || battle !== null || scenes.length > 0 || menu || travel || encountering
  modal.current = isModal

  // Keep render info in sync with the save.
  infoRef.current = useMemo(
    () => ({ outfit: p.outfit, ghosts: ghostIds(p, map), markers: markerMap(p, map), opened: new Set(p.opened), exitLocked: exitLockedFor, castable: castableFor }),
    [p, map],
  )

  // ─── persistence ─────────────────────────────────────────────────
  const savePos = useCallback((force = false) => {
    const w = Wd.current
    if (!w) return
    const doSave = () => {
      lastSave.current = performance.now()
      const cur = getState().world
      const next = { map: w.map.id, x: w.player.x, y: w.player.y, dir: w.player.dir }
      if (cur.map !== next.map || cur.x !== next.x || cur.y !== next.y || cur.dir !== next.dir) setWorldPos(next)
    }
    clearTimeout(saveTimer.current)
    if (force || performance.now() - lastSave.current > 800) doSave()
    else saveTimer.current = window.setTimeout(doSave, 800)
  }, [])

  const showToast = useCallback((line: Line) => setToast({ line, key: Date.now() }), [])

  // ─── map loading ─────────────────────────────────────────────────
  const loadMap = useCallback(
    (id: string, x: number, y: number, dir: Dir, opts: { banner?: boolean } = {}) => {
      const m = getMap(id)!
      const s = getState()
      const ents = makeEntities(m, (eid) => {
        const spec = m.entitySpecs.find((e) => e.id === eid)!
        return !(spec.kind === 'boss' && spec.activities?.every((a) => isPassed(s, a))) && entityVisible(s, eid)
      })
      for (const e of ents) placeMoved(e, s)
      Wd.current!.teleport(m, ents, x, y, dir)
      Wd.current!.encounters = !m.spec.interior && (m.spec.region !== 1 || isPassed(s, 'r1-first-spell'))
      R.current!.setMap(m)
      setMapId(id)
      playMusic(m.spec.music)
      if (opts.banner !== false && lastBanner !== id) setBanner({ jp: m.spec.jp, en: m.spec.name, key: Date.now() })
      lastBanner = id
      savePos(true)
      const arrive = `arrive-${id}`
      if (!m.spec.interior && autoScene(s, arrive)) {
        setScenes((q) => q.some((entry) => entry.id === arrive) ? q : [...q, { id: arrive, canDefer: true }])
      }
    },
    [savePos],
  )

  /** Fade to black, run `fn`, fade back in. */
  const transition = useCallback((fn: () => void) => {
    busy.current = true
    irisMode.current = true
    fadeTarget.current = 1
    onFaded.current = () => {
      // whatever happens, the screen fades back in (never stuck on the dark iris)
      try {
        fn()
      } catch (err) {
        console.error('[overworld] transition failed', err)
      } finally {
        fadeTarget.current = 0
        setTimeout(() => (busy.current = false), 180)
      }
    }
  }, [])

  const goToPoint = useCallback(
    (id: string, point: string) => {
      const m = getMap(id)
      const pt = m?.points[point]
      if (!m || !pt) return
      fx('door')
      transition(() => loadMap(id, pt.x, pt.y, pt.dir))
    },
    [transition, loadMap],
  )

  // ─── interactions ───────────────────────────────────────────────
  const startActivity = useCallback(
    (a: Activity) => {
      savePos(true)
      setDialog(null)
      const go = () => nav(`/play/${a.id}`)
      const pre = `pre-boss-r${a.region}`
      if (a.stage === 'boss' && hasScene(pre) && !getState().seenScenes.includes(pre)) setScenes((q) => [...q, { id: pre, then: go }])
      else go()
    },
    [nav, savePos],
  )

  const openChest = useCallback((e: Entity): Step[] => {
    const c = e.spec.chest!
    markOpened(e.spec.id)
    fx('chest')
    if (c.item) addItem(c.item, c.n ?? 1)
    grantRewards(c.xp ?? 5, c.shards ?? 0)
    const it = c.item ? ITEM_BY_ID.get(c.item) : undefined
    const steps: Step[] = []
    if (it) steps.push({ kind: 'say', portrait: it.icon, line: { jp: `${it.jp}（${it.kana}）を ${c.n ?? 1}こ てに いれた！`, en: `You got ${c.n ?? 1} × ${it.name}!` }, voice: false })
    if (c.shards) steps.push({ kind: 'say', portrait: 'shard', line: { jp: `ことだまの かけら ${c.shards}こ！`, en: `${c.shards} spirit shards!` }, voice: false })
    if (c.ninja) steps.push({ kind: 'say', line: claimCache(c.ninja as CacheLoot), voice: false })
    return steps
  }, [])

  const interactSteps = useCallback(
    (e: Entity): DialogState => {
      const s = getState()
      const spec = e.spec
      const speaker = spec.name
      const portrait: SpriteId | undefined = spec.sprite
      const lines = spec.lines ?? []
      const hd = ENTITY_HD[spec.id]
      const say = (line: Line, voice = true): Step => ({ kind: 'say', speaker, portrait, line, voice, ...(hd ? { hd } : {}) })
      let steps: Step[] = []

      const story = talkScript(spec.id)?.(makeCtx(e, storyHooks.current))
      if (story) return { steps: story, speaker }

      if (spec.kind === 'chest') {
        const c = spec.chest!
        if (s.opened.includes(spec.id)) steps = [{ kind: 'say', line: { jp: 'からっぽだ。', en: 'It’s empty.' }, voice: false }]
        else if (c.lock) {
          steps = [
            { kind: 'say', portrait: 'chest', line: { jp: c.lock.jp, en: c.lock.en }, voice: false },
            {
              kind: 'kana',
              prompt: { jp: 'ことばを となえよ…', en: 'Speak the word… (type romaji)' },
              answer: c.lock.answer,
              onResult: (ok) => {
                if (ok) {
                  void speak(c.lock!.answer)
                  return [{ kind: 'say', line: { jp: 'カチッ… たからばこが ひらいた！', en: 'Click… the chest swings open!' }, voice: false }, ...openChest(e)]
                }
                return [{ kind: 'say', line: { jp: '…なにも おこらない。', en: '…Nothing happens.' }, voice: false }]
              },
            },
          ]
        } else steps = [{ kind: 'say', line: { jp: 'たからばこを あけた！', en: 'You opened the chest!' }, voice: false }, ...openChest(e)]
        return { steps }
      }

      if (spec.kind === 'sign') {
        const region = Wd.current?.map.spec.region ?? 1
        const open = nextRegion(region) !== undefined && isPassed(s, bossOf(region).id)
        // signs stay quiet unless the narrator recorded them (the device voice reading signs was more noise than help)
        steps = open ? [say({ jp: 'みちは ひらかれている。さあ、すすもう！', en: 'The road is open. Onward!' }, false)] : lines.map((l) => say(l, !!worldRecording(l.jp)))
        return { steps, speaker }
      }

      // Faded words are an invitation to practise. Only a deliberate answer counts.
      let review: ReviewStep | undefined
      if (spec.word && infoRef.current.ghosts.has(spec.id)) {
        const w = WORD_BY_ID.get(spec.word)!
        review = {
          kind: 'recall',
          wordId: w.id,
          onResult: (ok) => {
            if (!ok) return [{ kind: 'say', line: { jp: 'まだ すけている… また ためそう。', en: 'Still see-through… try again later.' }, voice: false }]
            const map = Wd.current?.map.spec.id
            if (map) recordEpisodes([item.word(w.id)], { map, anchor: spec.id, how: 'recall' })
            return [{ kind: 'say', line: { jp: `${w.jp}（${w.kana}）が もどった！`, en: `${w.en} is solid again!` } }]
          },
        }
        if (spec.kind === 'landmark') {
          const question = review
          steps.push({
            kind: 'choice',
            prompt: { jp: 'ことばを れんしゅうする？', en: 'Practise this fading word?' },
            options: [
              { id: 'later', label: { jp: 'あとで', en: 'Later' } },
              { id: 'practice', label: { jp: 'れんしゅう', en: 'Practise' } },
            ],
            onPick: (id) => id === 'practice' ? [question] : [],
          })
          return { steps, speaker }
        }
      }

      if (spec.kind === 'landmark') {
        steps.push(say(lines[0]))
        const w = spec.word ? WORD_BY_ID.get(spec.word) : undefined
        if (w) steps.push({ kind: 'say', line: { jp: `${w.jp}（${w.kana}）`, en: `${w.emoji} ${w.en}` } })
        return { steps, speaker }
      }

      if (spec.kind === 'npc') {
        const n = lineN.current.get(spec.id) ?? 0
        lineN.current.set(spec.id, n + 1)
        if (lines.length) steps.push(say(lines[n % lines.length]))
        return { steps, speaker }
      }

      // activity hosts & bosses
      if (lines.length) steps.push(say(lines[0]))
      const hosted = (spec.activities ?? []).map((id) => ACTIVITY_BY_ID.get(id)!).filter(Boolean)
      // A teacher can offer several lessons. Put the next one first and
      // retain the usual lock explanation if none are available yet.
      const open = hosted.filter((a) => activityUnlocked(s, a))
      const acts = open.length ? open.sort((a, b) => Number(isPassed(s, a.id)) - Number(isPassed(s, b.id))) : hosted
      if (acts.length === 1) steps.push({ kind: 'activity', activity: acts[0], speaker, portrait, review })
      else if (acts.length > 1)
        steps.push({
          kind: 'choice',
          prompt: { jp: 'どれに ちょうせんする？', en: 'Which will you attempt?' },
          options: acts.map((a) => ({ id: a.id, label: { jp: a.jp, en: a.title } })),
          onPick: (id) => [{ kind: 'activity', activity: ACTIVITY_BY_ID.get(id)!, speaker, portrait, review }],
        })
      return { steps, speaker }
    },
    [openChest],
  )

  // ─── story (tales, word magic) ──────────────────────────────────
  /** A game a keeper sent us to, opened when the talk ends. */
  const playRoute = useRef<string | null>(null)
  /** The travel spell was cast: unroll the map when the talk ends. */
  const travelPending = useRef(false)
  const storyHooks = useRef({
    sparkle: (e: Entity | null, kind: 'spark' | 'leaf' | 'dust' | 'ripple') => {
      const r = R.current
      const w = Wd.current
      if (!r || !w) return
      const x = e ? e.x * 16 + 8 : w.player.x * 16 + 8
      const y = e ? e.y * 16 + 10 : w.player.y * 16 + 10
      const now = performance.now()
      for (let i = 0; i < 3; i++) r.puff(x + (i - 1) * 5, y - i * 3, kind, now + i * 90, 0, true)
    },
    sfx: (name: string) => fx(name),
    scene: (id: string) => {
      if (hasScene(id)) setScenes((q) => (q.some((x) => x.id === id) ? q : [...q, { id }]))
    },
    play: (route: string) => {
      playRoute.current = route
    },
    map: () => Wd.current?.map.spec.id,
  })

  /** Word magic: cast a word at whatever the mage faces (or into the open). */
  const castWord = useCallback(() => {
    const w = Wd.current
    if (!w || modal.current || busy.current || w.moving) return
    // aim at what's ahead, or the one castable thing beside the mage (turning to face it)
    const aim = w.castTarget(castableFor)
    if (aim && aim.dir !== w.player.dir) w.player.dir = aim.dir
    const e = aim?.entity ?? null
    const c = makeCtx(e, storyHooks.current)
    const target = e?.spec.name
    if (!getState().flags?.['hint.cast']) setFlag('hint.cast')
    fx('cast')
    setDialog({
      steps: [
        c.cast(target ? { jp: `${target.jp}に ことばを となえる…`, en: `Cast a word at the ${target.en}…` } : { jp: 'ことばを となえる…', en: 'Cast a word…' }, (k) => {
          if (isCheatWord(k)) {
            const already = freePlay(getState())
            if (!already) setFlag(FREE_PLAY_FLAG)
            setFlag(TRAVEL_HINT)
            c.sparkle('spark')
            travelPending.current = true
            return [
              already
                ? c.fude('もう ぜんぶ ひらいてるよ。どこへ いく？', 'Everything is already open. Where to?')
                : c.fude('ずる！ …まあ、いっか。ぜんぶの みちを ひらいたよ！', 'Cheat! …Oh, fine. Every road, level and boss is open now!'),
              c.narrate('✦ みちの ちずが ひらいた！ どこへ とんで いく？', '✦ A map of the road unrolls before you! Where will you fly?'),
            ]
          }
          const script = e ? castScript(e.spec.id) : mapCastScript(w.map.id)
          const out = script?.(c, k)
          if (out) return out
          if (isTravelWord(k)) {
            if (!travelReady(getState())) return [c.fude('たびの じゅもん… でも まだ ほかに いける ところが ないよ。', 'The travel spell… but there is nowhere else to go yet. Open the road to the next region first!')]
            const vocab = TRAVEL_WORDS[k]
            if (vocab) c.learn(vocab)
            setFlag(TRAVEL_HINT)
            c.sparkle('spark')
            travelPending.current = true
            return [c.narrate('✦ みちの ちずが ひらいた！ どこへ とんで いく？', '✦ A map of the road unrolls before you! Where will you fly?')]
          }
          return fizzle(c, k)
        }),
      ],
    })
  }, [setDialog])

  /** Story state may have shown, hidden or moved people: bring the live entities in line. */
  const syncStory = useCallback(() => {
    const w = Wd.current
    if (!w) return
    const s = getState()
    const m = w.map
    const live = new Set(w.ents.map((e) => e.spec.id))
    const want = makeEntities(m, (eid) => {
      const spec = m.entitySpecs.find((e) => e.id === eid)!
      return !(spec.kind === 'boss' && spec.activities?.every((a) => isPassed(s, a))) && entityVisible(s, eid)
    })
    const keep = new Set(want.map((e) => e.spec.id))
    w.ents = w.ents.filter((e) => keep.has(e.spec.id))
    for (const e of want) if (!live.has(e.spec.id)) w.ents.push(e)
    for (const e of w.ents) placeMoved(e, s)
  }, [])

  // ─── world + renderer setup (once) ──────────────────────────────
  useEffect(() => {
    const canvas = canvasRef.current!
    const q = fxQuality()
    let r: Renderer
    try {
      r = (q === 'high' || q === 'low') && canRender3D() ? new Renderer3D(canvas) : new Renderer(canvas)
    } catch (err) {
      console.warn('[3d] unavailable, using 2D', err)
      r = new Renderer(canvas)
    }
    R.current = r
    camRef.current = r instanceof Renderer3D ? r.camMode : null
    setCamModeState(camRef.current)
    /** If the 3D view fails (a crash, or the phone reclaiming GPU memory) carry on in 2D instead of a blank screen. */
    const fallBackTo2D = (why: unknown) => {
      if (!(r instanceof Renderer3D)) return
      console.warn('[3d] falling back to 2D:', why)
      const old = r
      const next = new Renderer(canvas)
      next.fade = old.fade
      try {
        old.dispose()
      } catch {
        /* already gone */
      }
      r = next
      R.current = next
      camRef.current = null
      setCamModeState(null)
      resize()
      if (Wd.current) next.setMap(Wd.current.map)
    }
    if (r instanceof Renderer3D) r.onLost = () => fallBackTo2D('graphics context lost')
    const s = getState()
    let m = getMap(s.world.map) ?? getMap('village')!
    let { x, y } = s.world
    let dir: Dir = s.world.dir ?? 'down'
    if (tileSolid(m, x, y) || m.exits.has(y * m.w + x) || !getMap(s.world.map)) {
      m = getMap(s.world.map) ?? getMap('village')!
      const sp = m.points[m.spec.spawn]
      x = sp.x
      y = sp.y
      dir = sp.dir
    }
    const w = new World(m, [], x, y, dir, {
      onStep: () => {
        savePos()
        // (grass rustle / dust / ripples are spawned by the renderer on contact frames)
        if (Wd.current!.run) fx('step')
      },
      onExit: (ex) => goToPoint(ex.to, ex.point),
      onBump: () => fx('bump'),
      exitLocked: exitLockedFor,
      onInteract: (t) => {
        const wd = Wd.current!
        if (t.fude) {
          setDialog({ speaker: { jp: 'フデ', en: 'Fude' }, steps: [{ kind: 'say', portrait: 'fude', speaker: { jp: 'フデ', en: 'Fude' }, line: fudeHint(getState(), wd.map, hintN.current++) }] })
          return
        }
        if (t.exit) {
          const target = getMap(t.exit.to)!
          const boss = bossOf(prevRegion(target.spec.region) ?? target.spec.region)
          setDialog({
            steps: [
              { kind: 'say', line: { jp: 'ふしぎな けっかいが みちを ふさいでいる…', en: 'A strange barrier seals the way…' }, voice: false },
              { kind: 'say', line: { jp: `『${boss.jp}』を たおせば、けっかいは きえる。`, en: `Defeat ${boss.title} and the seal will break.` }, voice: false },
            ],
          })
          fx('wrong')
          return
        }
        const e = t.entity!
        if (e.spec.sprite && !e.big) e.dir = OPPOSITE[wd.player.dir]
        wd.talking = e
        const d = interactSteps(e)
        // A host's own activity or question comes first. The Palace panel
        // still offers these memories without interrupting the interaction.
        const hasAction = d.steps.some((step) => step.kind !== 'say')
        const locus = !hasAction && placeAt(getState(), wd.map.spec.id, e.spec.id)
        setDialog(locus ? { ...d, steps: [...d.steps, ...palaceSteps(locus)] } : d)
      },
      onEncounter: () => {
        busy.current = true
        setEncountering(true)
        setToast(null)
        fx('encounter')
        playMusic('battle')
        R.current!.startBattleFx(performance.now())
        setTimeout(() => setBattle(Wd.current!.map.spec.region), 1250)
      },
    })
    Wd.current = w
    if (import.meta.env.DEV) (window as unknown as { __ow: unknown }).__ow = { world: w, renderer: r, endBattle: (o: BattleOutcome) => endBattleRef.current(o) }
    const resize = () => {
      const rect = canvas.parentElement!.getBoundingClientRect()
      r.resize(rect.width, rect.height, Math.min(3, window.devicePixelRatio || 1))
    }
    resize()
    window.addEventListener('resize', resize)
    // phones report the new size late after a rotation: follow the stage itself, and re-measure once it settles
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => resize()) : null
    ro?.observe(canvas.parentElement!)
    const rotated = () => {
      resize()
      setTimeout(resize, 250)
      setTimeout(resize, 700)
    }
    window.addEventListener('orientationchange', rotated)
    screen.orientation?.addEventListener?.('change', rotated)
    r.fade = 1
    loadMap(m.id, x, y, dir)

    const owed = returnScenes(s)
    if (owed.length) setScenes((q) => [
      ...owed.map((id) => ({ id, canDefer: true })),
      ...q.filter(({ id }) => !owed.includes(id)),
    ])

    let raf = 0
    let last = performance.now()
    // rAF timestamps jitter by a millisecond or two; feeding that into the
    // simulation makes pixel steps uneven (1-1-2-0…). Lock dt to the
    // measured refresh period whenever a frame is "on time".
    let period = 1 / 60
    const iris = { x: 0, y: 0 }
    let irisShown = -1
    const times = new Float32Array(240)
    let ti = 0
    let fpLast: Dir | null = null
    let fpHold = 0
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop)
      const t0 = performance.now()
      const raw = Math.min(0.1, Math.max(0, (now - last) / 1000))
      last = now
      if (raw > 0.004 && raw < 0.05) period += (raw - period) * 0.05
      const dt = Math.min(0.05, Math.abs(raw - period) < period * 0.3 ? period : raw)
      // fades
      const ft = fadeTarget.current
      const closing = r.fade < ft
      if (closing) {
        r.fade = Math.min(ft, r.fade + dt * (irisMode.current ? 2.6 : 4.5))
        if (r.fade >= 1 && onFaded.current) {
          const f = onFaded.current
          onFaded.current = null
          f()
        }
      } else if (r.fade > ft) r.fade = Math.max(ft, r.fade - dt * (irisMode.current ? 2.2 : 3.2))
      w.frozen = modal.current || busy.current
      if (w.frozen) {
        w.held = null
        w.path = []
      } else {
        const raw = heldStack.current[heldStack.current.length - 1] ?? null
        if (camRef.current === 'fp') {
          // first person: up walks ahead, down turns back, left/right turn on the spot
          const p = w.player
          if (raw === 'left' || raw === 'right') {
            fpHold += dt
            if (raw !== fpLast || fpHold > 0.42) {
              w.pendingTurn = turnDir(p.dir, raw === 'right' ? 1 : -1)
              fpHold = 0
            }
            w.held = null
          } else w.held = raw === 'up' ? p.dir : raw === 'down' ? turnDir(p.dir, 2) : null
          fpLast = raw
        } else w.held = raw
      }
      try {
        w.update(dt, now)
        r.draw(w, now, dt, infoRef.current)
      } catch (err) {
        console.error('[overworld] frame failed', err)
        fallBackTo2D(err)
      }
      // iris / fade overlay (DOM, so it sits above the WebGL layer too)
      const el = irisRef.current
      if (el) {
        const e = smoothstep(Math.min(1, Math.max(0, r.fade)))
        if (e <= 0.001) {
          if (irisShown !== 0) {
            el.style.opacity = '0'
            irisShown = 0
          }
        } else {
          irisShown = 1
          if (irisMode.current && !reducedMotion) {
            r.playerScreen(w, iris)
            const rect = el.getBoundingClientRect()
            const far = Math.hypot(Math.max(iris.x, rect.width - iris.x), Math.max(iris.y, rect.height - iris.y))
            const px = r.scale / r.dpr
            const rad = Math.round(((1 - e) * (far + 24)) / (px * 2)) * px * 2
            el.style.opacity = '1'
            el.style.background = rad <= 0 ? '#05040c' : `radial-gradient(circle at ${iris.x.toFixed(1)}px ${iris.y.toFixed(1)}px, transparent ${rad}px, #05040c ${rad + 0.5}px)`
          } else {
            el.style.background = '#05040c'
            el.style.opacity = e.toFixed(3)
          }
        }
      }
      times[ti++ % times.length] = performance.now() - t0
    }
    if (import.meta.env.DEV) (window as unknown as { __owTimes: () => number[] }).__owTimes = () => Array.from(times.subarray(0, Math.min(ti, times.length)))
    raf = requestAnimationFrame(loop)
    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener('resize', resize)
      ro?.disconnect()
      window.removeEventListener('orientationchange', rotated)
      screen.orientation?.removeEventListener?.('change', rotated)
      r.dispose()
      clearTimeout(saveTimer.current)
      const cur = Wd.current
      if (cur) setWorldPos({ map: cur.map.id, x: cur.player.x, y: cur.player.y, dir: cur.player.dir })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Clear held input whenever an overlay opens.
  useEffect(() => {
    if (isModal) heldStack.current = []
    if (!dialog && Wd.current) Wd.current.talking = null
  }, [isModal, dialog])

  // Ordinary hints are available by asking Fude. Teach travel once, after
  // story scenes, map banners and menus have actually left the screen.
  useEffect(() => {
    const update = () => setVisible(!document.hidden)
    document.addEventListener('visibilitychange', update)
    return () => document.removeEventListener('visibilitychange', update)
  }, [])

  const canShowHint = visible && !isModal && !banner && !map.spec.interior
  const needsTravelHint = canShowHint && !toast && !travelTaught(p) && travelReady(p)
  useEffect(() => {
    if (!needsTravelHint) return
    const id = setTimeout(() => {
      if (modal.current || document.hidden || travelTaught(getState())) return
      setToast({
        line: { jp: '「たび」と となえると、ちずが ひらくよ。', en: 'Cast たび (journey) to travel. You can also use Menu → World map.' },
        key: Date.now(),
        travel: true,
      })
    }, 850)
    return () => clearTimeout(id)
  }, [needsTravelHint, mapId])

  useEffect(() => {
    if (!toast?.travel || !canShowHint) return
    const id = setTimeout(() => setFlag(TRAVEL_HINT), 1500)
    return () => clearTimeout(id)
  }, [toast, canShowHint])

  useEffect(() => {
    if (!toast || !visible || isModal || (toast.travel && !canShowHint)) return
    const id = setTimeout(() => setToast(null), 6500)
    return () => clearTimeout(id)
  }, [toast, visible, isModal, canShowHint])

  useEffect(() => {
    if (!banner) return
    const id = setTimeout(() => setBanner(null), 2800)
    return () => clearTimeout(id)
  }, [banner])

  useEffect(() => {
    if (Wd.current) Wd.current.run = run
  }, [run])

  // ─── keyboard ────────────────────────────────────────────────────
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) return
      if (modal.current) return
      const d = KEY_DIR[e.key]
      if (d) {
        e.preventDefault()
        if (!heldStack.current.includes(d)) heldStack.current.push(d)
        if (Wd.current && !e.repeat && camRef.current !== 'fp') Wd.current.pendingTurn = d
        return
      }
      if (e.key === 'Shift') {
        if (Wd.current) Wd.current.run = true
      }
      else if (e.key === 'z' || e.key === 'Z' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault()
        if (!e.repeat) Wd.current?.interact()
      } else if (e.key === 'v' || e.key === 'V') {
        e.preventDefault()
        if (!e.repeat) cycleCam()
      } else if (e.key === 'c' || e.key === 'C') {
        e.preventDefault()
        if (!e.repeat) castWord()
      } else if (e.key === 'Escape' || e.key === 'm' || e.key === 'M') {
        e.preventDefault()
        fx('confirm')
        setMenu(true)
      } else if (e.key === 'x' || e.key === 'X' || e.key === 'Backspace' || e.key === 'r' || e.key === 'R') {
        e.preventDefault()
        if (!e.repeat) setRun((v) => !v)
      }
    }
    const up = (e: KeyboardEvent) => {
      const d = KEY_DIR[e.key]
      if (d) heldStack.current = heldStack.current.filter((x) => x !== d)
      if (e.key === 'Shift' && Wd.current) Wd.current.run = run
    }
    const blur = () => (heldStack.current = [])
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    window.addEventListener('blur', blur)
    return () => {
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
      window.removeEventListener('blur', blur)
    }
  }, [run, castWord, cycleCam])

  // ─── touch / pointer ─────────────────────────────────────────────
  const onCanvasPointer = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (modal.current || busy.current) return
    const rect = e.currentTarget.getBoundingClientRect()
    const t = R.current!.tileAt(e.clientX - rect.left, e.clientY - rect.top)
    R.current!.tap = { x: t.x, y: t.y, at: performance.now() }
    Wd.current?.walkTo(t.x, t.y)
  }

  /** A full push of the joystick runs (on top of the B toggle). */
  const onPushRun = useCallback(
    (on: boolean) => {
      if (Wd.current) Wd.current.run = on || run
    },
    [run],
  )

  const pressA = () => {
    if (modal.current) window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z' }))
    else Wd.current?.interact()
  }
  const pressB = () => {
    if (modal.current) window.dispatchEvent(new KeyboardEvent('keydown', { key: 'x' }))
    else setRun((v) => !v)
  }

  const onTravel = (id: string) => {
    const m = getMap(id)
    if (!m || !regionUnlocked(getState(), m.spec.region)) return
    setMenu(false)
    const sp = m.points[m.spec.spawn]
    fx('door')
    transition(() => loadMap(id, sp.x, sp.y, sp.dir))
  }

  const onBattleEnd = (outcome: BattleOutcome) => {
    const w = Wd.current!
    const r = R.current!
    setBattle(null)
    setEncountering(false)
    r.battleFx = null
    irisMode.current = true
    r.fade = 1
    fadeTarget.current = 0
    w.stepsSinceBattle = 0
    if (outcome === 'lose') {
      const ext = exteriorOf(w.map)
      const pt = ext.points[ext.spec.inn ?? ext.spec.spawn]
      loadMap(ext.id, pt.x, pt.y, pt.dir, { banner: false })
      setDialog({
        steps: [
          { kind: 'say', portrait: 'fude', speaker: { jp: 'フデ', en: 'Fude' }, line: { jp: 'だいじょうぶ？ ここまで はこんで きたよ。', en: 'Are you okay? I carried you back here.' } },
          { kind: 'say', portrait: 'fude', speaker: { jp: 'フデ', en: 'Fude' }, line: { jp: 'おぼえた ことばは なくなって いないよ。また がんばろう！', en: 'You haven’t lost any words you learned. Let’s try again!' } },
        ],
      })
    } else playMusic(w.map.spec.music)
    setTimeout(() => (busy.current = false), 250)
  }

  const endBattleRef = useRef(onBattleEnd)
  endBattleRef.current = onBattleEnd
  const closeDialog = useCallback(() => {
    setDialog(null)
    syncStory()
    if (travelPending.current) {
      travelPending.current = false
      setTravel(true)
    }
    const route = playRoute.current
    if (route) {
      playRoute.current = null
      savePos(true)
      nav(route)
    }
  }, [setDialog, syncStory, savePos, nav])

  // ─── HUD values ──────────────────────────────────────────────────
  const lvl = level(p)
  const cur = xpForLevel(lvl)
  const nxt = xpForLevel(lvl + 1)
  const region = REGIONS.find((r) => r.id === map.spec.region)
  const scene = scenes[0]
  const starter = ACTIVITY_BY_ID.get('r1-first-spell')!
  const showStarter = !isModal && map.spec.region === 1 && !isPassed(p, starter.id)

  return (
    <div className="ow-root">
      <div className="ow-stage">
        <canvas ref={canvasRef} className="ow-canvas" onPointerDown={onCanvasPointer} aria-label={`${map.spec.name} — overworld`} />
      </div>
      <div className="ow-iris" ref={irisRef} aria-hidden />

      <div className="ow-hud" hidden={encountering || battle !== null}>
        <div className="win ow-stat">
          <div className="ow-lv">
            <span className="ow-lv-num">Lv {lvl}</span>
            <div className="ow-xp" title={`${p.xp - cur} / ${nxt - cur} XP`}>
              <span style={{ width: `${Math.max(4, ((p.xp - cur) / Math.max(1, nxt - cur)) * 100)}%` }} />
            </div>
          </div>
          <div className="ow-shards">
            <Sprite id="shard" scale={2} />
            <span>{p.shards}</span>
          </div>
        </div>
        {showStarter && (
          <button type="button" className="win ow-starter" onClick={() => startActivity(starter)}>
            <Sprite id="fude" scale={2} animate />
            <Bi line={p.lessonDrafts?.[starter.id]
              ? { jp: 'つづきから', en: 'Resume first spell' }
              : { jp: starter.jp, en: starter.title }} />
            <span aria-hidden>▶</span>
          </button>
        )}
        <div className="ow-right">
          <button type="button" className="win ow-menu-btn" onClick={() => setMenu(true)} aria-label="Menu">
            <span className="ow-burger" aria-hidden>
              <i />
              <i />
              <i />
            </span>
            <Bi line={{ jp: 'メニュー', en: 'Menu' }} />
          </button>
          {touch && (
            <button
              type="button"
              className="win ow-rotate-btn"
              aria-label="Rotate screen"
              title="Rotate screen"
              onClick={() => {
                void toggleLandscape().then((ok) => {
                  if (!ok) showToast({ jp: 'スマホを よこに むけてね！', en: 'Turn your phone sideways to play in landscape!' })
                })
              }}
            >
              <span aria-hidden>⟳</span>
            </button>
          )}
          {camMode && (
            <button type="button" className="win ow-view-btn" onClick={cycleCam} aria-label={`Camera: ${CAM_LABEL[camMode].en} (V to change)`} title={`${CAM_LABEL[camMode].en} — tap to change (V)`}>
              <span aria-hidden>{CAM_LABEL[camMode].icon}</span>
              <small>{CAM_LABEL[camMode].en.replace(' view', '')}</small>
            </button>
          )}
        </div>
      </div>

      {banner && !showStarter && (
        <div className="ow-banner win" key={banner.key} style={{ ['--region' as string]: region?.color ?? '#f7c948' }}>
          <span className="ow-banner-jp" lang="ja">
            {banner.jp}
          </span>
          <span className="ow-banner-en">{banner.en}</span>
        </div>
      )}

      {toast && !isModal && (!toast.travel || canShowHint) && (
        <button type="button" className="ow-toast" key={toast.key} onClick={() => {
          if (toast.travel) setFlag(TRAVEL_HINT)
          setToast(null)
        }}>
          <span className="ow-toast-face">
            <Sprite id="fude" scale={2} animate />
          </span>
          <span className="win ow-toast-bubble">
            <Bi line={toast.line} />
          </span>
        </button>
      )}

      {touch && !isModal && <TouchControls heldStack={heldStack} onA={pressA} onB={pressB} run={run} onPushRun={onPushRun} />}
      {touch && dialog && (
        <div className="ow-ab ow-ab-modal">
          <button type="button" className="ow-btn ow-btn-a" onPointerDown={(e) => (e.preventDefault(), pressA())}>
            A
          </button>
        </div>
      )}
      {!isModal && (
        <button type="button" className={`ow-cast ${touch ? 'touch' : ''}`} onPointerDown={(e) => (e.preventDefault(), castWord())} aria-label="Cast a word (C)">
          <span className="ow-cast-ico">✨</span>
          <Bi line={{ jp: 'まほう', en: 'Cast' }} />
        </button>
      )}
      {!touch && !isModal && (
        <div className="ow-keys-hint" aria-hidden>
          <span>←↑↓→ / WASD</span> <span>Z: しらべる</span> <span>C: まほう</span> <span>X: {run ? 'はしる ON' : 'はしる'}</span> <span>V: してん</span> <span>Esc: メニュー</span>
        </div>
      )}

      {dialog && <Dialog key={dialog.key} steps={dialog.steps} speaker={dialog.speaker} onClose={closeDialog} onStart={startActivity} />}

      {battle !== null && (
        <div className="ow-battle">
          <Battle region={battle} onEnd={onBattleEnd} />
        </div>
      )}

      {scene && (
        <div className="ow-scene">
          <Cutscene
            key={scene.id}
            id={scene.id}
            onLater={scene.canDefer ? () => {
              const later = scenes.filter((item) => item.canDefer)
              setState((s) => deferScenes(s, later.map((item) => item.id)))
              setScenes((q) => q.filter((item) => !item.canDefer))
              playMusic(map.spec.music)
            } : undefined}
            onDone={() => {
              // Cutscene marks this scene read. More pages remain in Memories
              // until the next visit to the world, so the queue stays finite.
              setScenes((q) => q.slice(1))
              if (!scene.then && scenes.length === 1) playMusic(map.spec.music)
              scene.then?.()
            }}
          />
        </div>
      )}

      {travel && (
        <TravelMap
          here={map.spec.region}
          onClose={() => setTravel(false)}
          onGo={(id) => {
            setTravel(false)
            fx('cast')
            storyHooks.current.sparkle(null, 'spark')
            onTravel(id)
          }}
        />
      )}
      {menu && (
        <div className="ow-menu">
          <GameMenu
            onClose={() => setMenu(false)}
            onTravel={onTravel}
            onReplay={(id) => {
              setMenu(false)
              if (hasScene(id)) setScenes((q) => [...q, { id }])
            }}
          />
        </div>
      )}
    </div>
  )
}

const COMPASS: Dir[] = ['up', 'right', 'down', 'left']
/** Turn a facing by quarter turns (1 = clockwise, 2 = about-face). */
function turnDir(d: Dir, q: number): Dir {
  return COMPASS[(COMPASS.indexOf(d) + q + 4) % 4]
}

const CAM_LABEL: Record<CamMode, { icon: string; jp: string; en: string }> = {
  iso: { icon: '🏯', jp: 'ななめ', en: 'Classic view' },
  top: { icon: '🗺️', jp: 'うえから', en: 'Overhead view' },
  fp: { icon: '👁️', jp: 'いちにんしょう', en: 'First person' },
}

/** Joystick reach (px) and the push past which the mage breaks into a run. */
const STICK_R = 54
const STICK_RUN = 0.86

function TouchControls({ heldStack, onA, onB, run, onPushRun }: { heldStack: React.MutableRefObject<Dir[]>; onA: () => void; onB: () => void; run: boolean; onPushRun: (on: boolean) => void }) {
  const zoneRef = useRef<HTMLDivElement>(null)
  const dirRef = useRef<Dir | null>(null)
  const pid = useRef<number | null>(null)
  // a floating stick: it appears under the thumb, the knob follows the drag
  const [stick, setStick] = useState<{ x: number; y: number; dx: number; dy: number } | null>(null)
  const [active, setActive] = useState<Dir | null>(null)
  const setDir = (d: Dir | null) => {
    dirRef.current = d
    heldStack.current = d ? [d] : []
    setActive(d)
  }
  const update = (ox: number, oy: number, cx: number, cy: number) => {
    let dx = cx - ox
    let dy = cy - oy
    const len = Math.hypot(dx, dy)
    if (len > STICK_R) {
      dx = (dx / len) * STICK_R
      dy = (dy / len) * STICK_R
    }
    setStick({ x: ox, y: oy, dx, dy })
    if (len < 12) {
      setDir(null)
      onPushRun(false)
      return
    }
    // four ways (the world is a grid); hold the current way near the diagonals so it doesn't flicker
    const horiz = Math.abs(dx) > Math.abs(dy)
    const cur = dirRef.current
    const curHoriz = cur === 'left' || cur === 'right'
    const keep = cur && (curHoriz ? Math.abs(dx) * 1.25 > Math.abs(dy) : Math.abs(dy) * 1.25 > Math.abs(dx))
    const useH = keep ? curHoriz : horiz
    const d: Dir = useH ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'down' : 'up'
    if (d !== cur) setDir(d)
    onPushRun(len >= STICK_R * STICK_RUN)
  }
  const release = () => {
    pid.current = null
    setStick(null)
    setDir(null)
    onPushRun(false)
  }
  const pushRun = useRef(onPushRun)
  useEffect(() => {
    pushRun.current = onPushRun
  }, [onPushRun])
  useEffect(
    () => () => {
      heldStack.current = []
      pushRun.current(false)
    },
    [heldStack],
  )
  const local = (e: React.PointerEvent) => {
    const r = zoneRef.current!.getBoundingClientRect()
    return [e.clientX - r.left, e.clientY - r.top] as const
  }
  const knob = stick ? Math.hypot(stick.dx, stick.dy) / STICK_R : 0
  return (
    <>
      <div
        ref={zoneRef}
        className="ow-stick-zone"
        onPointerDown={(e) => {
          if (pid.current !== null) return
          e.preventDefault()
          e.currentTarget.setPointerCapture(e.pointerId)
          pid.current = e.pointerId
          const [x, y] = local(e)
          update(x, y, x, y)
        }}
        onPointerMove={(e) => {
          if (e.pointerId !== pid.current || !stick) return
          const [x, y] = local(e)
          update(stick.x, stick.y, x, y)
        }}
        onPointerUp={(e) => e.pointerId === pid.current && release()}
        onPointerCancel={(e) => e.pointerId === pid.current && release()}
        role="group"
        aria-label="Movement joystick"
      >
        <div className={`ow-stick ${stick ? 'live' : ''} ${knob >= STICK_RUN ? 'run' : ''}`} style={stick ? { left: stick.x, top: stick.y } : undefined}>
          {(['up', 'down', 'left', 'right'] as Dir[]).map((d) => (
            <span key={d} className={`ow-stick-tick ow-stick-${d} ${active === d ? 'on' : ''}`} />
          ))}
          <span className="ow-stick-knob" style={stick ? { transform: `translate(${stick.dx}px, ${stick.dy}px)` } : undefined} />
        </div>
      </div>
      <div className="ow-ab">
        <button type="button" className={`ow-btn ow-btn-b ${run ? 'on' : ''}`} onPointerDown={(e) => (e.preventDefault(), onB())} aria-label="B (run)">
          B<small>{run ? 'RUN' : ''}</small>
        </button>
        <button type="button" className="ow-btn ow-btn-a" onPointerDown={(e) => (e.preventDefault(), onA())} aria-label="A (talk / check)">
          A
        </button>
      </div>
    </>
  )
}


/** Put an entity where the story says it now stands (e.g. a found cat back home). */
function placeMoved(e: Entity, s: PlayerState) {
  const to = entityMoved(s, e.spec.id)
  if (!to || (e.hx === to.x && e.hy === to.y)) return
  e.x = e.px = e.hx = to.x
  e.y = e.py = e.hy = to.y
  e.t = 1
}
