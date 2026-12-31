import { Furi } from '../components/Furigana'
import { Component, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { FitScreen } from '../components/FitScreen'
import { StatBar } from '../components/Journal'
import { useCountUp } from '../components/motion'
import { PixelStar, T, useBurst } from '../components/ui'
import { ACTIVITY_BY_ID, REGION_BY_ID } from '../data/regions'
import { dueItems, featuredToday, FEATURED_MULTIPLIER, questActivity } from '../engine/quests'
import { playJingle } from '../engine/music'
import { levelForXp, titleFor, xpForLevel } from '../engine/rewards'
import { sfx } from '../engine/sfx'
import { getState, recordResult, usePlayer, recordEpisodes, type Outcome, type PlayerState } from '../engine/store'
import { gameComponent } from '../games/registry'
import { owedMemories } from '../story/chronicle'
import { homeOf, info, LOCI, MEMORY_BY_ITEM, placed } from '../engine/palace'
import { nextObjective } from '../world/progress'
import { locateActivity } from '../world/maps'
import { ensureStories, placesOf } from '../engine/palaceAI'
import { isChunkError, reloadForNewBuild } from '../engine/staleBuild'
import type { Activity, GameResult } from '../games/types'

function resolveActivity(path: string): { activity?: Activity } {
  const rest = path.replace(/^\/play\/?/, '')
  if (rest === 'review') {
    const ids = dueItems(getState(), 20)
    return {
      activity: {
        id: 'review',
        region: 0,
        stage: 'practice',
        game: 'review',
        title: 'Grimoire Review',
        jp: 'まどうしょのふくしゅう',
        description: 'Re-ink fading words.',
        params: { itemIds: ids },
      },
    }
  }
  if (rest.startsWith('palace/')) {
    const room = Number(rest.slice(7))
    const r = REGION_BY_ID.get(room)
    if (!r) return {}
    return {
      activity: {
        id: `palace-r${room}`,
        region: room,
        stage: 'practice',
        game: 'palace',
        title: `Palace Walk: ${r.name.replace(/^The /, '')}`,
        jp: `きおくの やかた・${r.jp}`,
        description: 'Walk the memory palace and recall what lives at each place.',
        params: { room },
      },
    }
  }
  if (rest.startsWith('quest/')) {
    const qid = rest.slice(6)
    const q = getState().quests.list.find((x) => x.id === qid)
    return q ? { activity: questActivity(q) } : {}
  }
  return { activity: ACTIVITY_BY_ID.get(rest) }
}

class GameErrorBoundary extends Component<{ children: ReactNode; onExit: () => void }, { error?: Error }> {
  state: { error?: Error } = {}
  static getDerivedStateFromError(error: Error) {
    return { error }
  }
  componentDidCatch(error: Error) {
    // an old page after a new deploy: fetch the new version instead of failing
    if (isChunkError(error)) reloadForNewBuild()
  }
  render() {
    if (this.state.error)
      return (
        <div className="card center" style={{ marginTop: 40 }}>
          <div style={{ fontSize: '3rem' }}>💥</div>
          <h2>{isChunkError(this.state.error) ? 'Updating to the newest version…' : 'The spell backfired!'}</h2>
          <p className="muted">{isChunkError(this.state.error) ? 'A new version of the game was released. Reload the page if it doesn’t refresh by itself.' : this.state.error.message}</p>
          <button type="button" className="btn btn-primary" onClick={this.props.onExit}>
            Return
          </button>
        </div>
      )
    return this.props.children
  }
}

export default function Play() {
  const loc = useLocation()
  const nav = useNavigate()
  // Resolve once per route so review/quest params stay stable during play.
  const { activity } = useMemo(() => resolveActivity(loc.pathname), [loc.pathname])
  const [run, setRun] = useState(0)
  const [outcome, setOutcome] = useState<{ o: Outcome; r: GameResult } | null>(null)
  const startedAt = useRef(Date.now())
  // memory-palace items already placed when the game began (to show what's new)
  const placedBefore = useRef(new Set(placedItems(getState())))
  const finished = useRef(false)

  // Back to the overworld, where the player is standing next to the trial.
  const exitTo = '/'
  const onExit = useCallback(() => nav(exitTo), [nav, exitTo])

  const onFinish = useCallback(
    (r: GameResult) => {
      if (!activity || finished.current) return
      finished.current = true
      const featured = featuredToday(getState()).some((a) => a.id === activity.id)
      const o = recordResult(activity, r, Date.now() - startedAt.current, featured ? FEATURED_MULTIPLIER : 1)
      // the memory palace is built by playing: what this trial taught lives with whoever hosts it
      const host = activity.game === 'palace' ? undefined : locateActivity(activity.id)
      if (host) {
        const after = getState()
        const items = [...new Set(r.reviews.map((x) => x.itemId))].filter((id) => MEMORY_BY_ITEM.has(id) && !after.episodes?.[id]?.length && placed(after, MEMORY_BY_ITEM.get(id)!))
        recordEpisodes(items, { map: host.map.spec.id, anchor: host.entityId, how: 'learned', what: activity.title })
        void ensureStories(placesOf(getState(), items))
      }
      if (o.stars > 0) sfx.win()
      else sfx.lose()
      if (o.levelAfter > o.levelBefore) setTimeout(() => sfx.levelUp(), 600)
      setOutcome({ o, r })
    },
    [activity],
  )

  if (!activity)
    return (
      <div className="card center" style={{ marginTop: 40 }}>
        <p>That trial could not be found.</p>
        <Link className="btn" to="/">
          Back to the world
        </Link>
      </div>
    )

  if (outcome)
    return (
      <Results
        activity={activity}
        outcome={outcome.o}
        result={outcome.r}
        newlyPlaced={placedItems(getState()).filter((id) => !placedBefore.current.has(id))}
        onRetry={() => {
          placedBefore.current = new Set(placedItems(getState()))
          finished.current = false
          startedAt.current = Date.now()
          setOutcome(null)
          setRun(run + 1)
        }}
        onBack={onExit}
      />
    )

  const Game = gameComponent(activity.game)
  return (
    <GameErrorBoundary onExit={onExit}>
      <Suspense fallback={<div className="loading">✨</div>}>
        <FitScreen>
          <Game key={run} activity={activity} params={activity.params} onFinish={onFinish} onExit={onExit} />
        </FitScreen>
      </Suspense>
    </GameErrorBoundary>
  )
}

const STAR_GAP_MS = 380

function Results({
  activity,
  outcome,
  result,
  onRetry,
  onBack,
  newlyPlaced = [],
}: {
  activity: Activity
  outcome: Outcome
  result: GameResult
  onRetry: () => void
  onBack: () => void
  newlyPlaced?: string[]
}) {
  const p = usePlayer()
  const nav = useNavigate()
  const [burst, fire] = useBurst()
  const acc = result.maxScore > 0 ? Math.round((result.score / result.maxScore) * 100) : 100
  const passed = outcome.stars > 0
  const objective = nextObjective(p, activity.region || undefined)
  const nextAct = objective.kind === 'trial' ? objective.activity : undefined
  const reviewedIds = new Set(result.reviews.map((r) => r.itemId))
  const placedThisRun = newlyPlaced.filter((id) => reviewedIds.has(id))
  const correct = result.reviews.filter((r) => r.correct).length
  const isBoss = activity.stage === 'boss' || activity.game.startsWith('boss')
  const { xp: gained, questXp } = outcome
  const actionBar = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    // Autofocus normally scrolls the results past the victory heading on small phones.
    window.scrollTo(0, 0)
    actionBar.current?.querySelector<HTMLButtonElement>('.btn-primary')?.focus({ preventScroll: true })
  }, [])
  const starsDone = 300 + outcome.stars * STAR_GAP_MS

  // XP bar for the current level: fills from where this run started.
  const [xpBar] = useState(() => {
    const now = getState().xp
    const lvl = levelForXp(now)
    const cur = xpForLevel(lvl)
    const span = xpForLevel(lvl + 1) - cur
    const from = outcome.levelAfter > outcome.levelBefore ? 0 : Math.max(0, now - gained - cur)
    return { lvl, span, from, to: now - cur }
  })
  const [xpFill, setXpFill] = useState(xpBar.from)
  const xpShown = useCountUp(gained, starsDone)
  const shardsShown = useCountUp(outcome.shards, starsDone + 200)

  useEffect(() => {
    if (passed) playJingle('victory')
    const timers: ReturnType<typeof setTimeout>[] = []
    for (let i = 0; i < outcome.stars; i++)
      timers.push(
        setTimeout(() => {
          sfx.correct()
          fire(50 + (i - 1) * 14, 22, 8)
        }, 300 + i * STAR_GAP_MS),
      )
    timers.push(setTimeout(() => setXpFill(xpBar.to), starsDone))
    if (passed) timers.push(setTimeout(() => fire(50, 40, 22), starsDone + 400))
    return () => timers.forEach(clearTimeout)
  }, [passed, fire, outcome.stars, starsDone, xpBar.to])

  return (
    <div className={`results card ${passed ? 'won' : 'lost'}`}>
      {burst}
      <div className="results-banner" lang="ja">
        {passed ? (isBoss ? 'だいしょうり！' : 'しょうり！') : 'ざんねん…'}
      </div>
      <div className="results-emoji">{passed ? (isBoss ? '🏆' : '✨') : '💫'}</div>
      <h1>{passed ? <T en="Victory!" jp="クリア！" /> : <T en="Not yet…" jp="もういちど！" />}</h1>
      <p className="muted">
        {activity.title} <span lang="ja"><Furi text={activity.jp} /></span>
      </p>
      <div className="results-stars" aria-label={`${outcome.stars} of 3 stars`}>
        {[0, 1, 2].map((i) => (
          <span key={i} className={`results-star ${i < outcome.stars ? 'on' : ''}`} style={{ animationDelay: `${300 + i * STAR_GAP_MS}ms` }}>
            <PixelStar on={i < outcome.stars} size={52} />
          </span>
        ))}
      </div>
      <div className="results-xp">
        <StatBar label={`Lv ${xpBar.lvl}`} value={xpFill} max={xpBar.span} kind="xp" />
        <small><T en={`${xpBar.span - xpBar.to} XP to level ${xpBar.lvl + 1}`} jp={`レベル${xpBar.lvl + 1}まで あと${xpBar.span - xpBar.to} XP`} /></small>
      </div>
      <div className="results-stats">
        <div>
          <strong>{acc}%</strong>
          <span className="muted small">
            <T en="score" jp="スコア" />
          </span>
        </div>
        <div className={xpShown > 0 && xpShown < gained ? 'rolling' : ''}>
          <strong>+{xpShown}</strong>
          <span className="muted small">EXP</span>
        </div>
        <div className={shardsShown > 0 && shardsShown < outcome.shards ? 'rolling' : ''}>
          <strong>+{shardsShown}</strong>
          <span className="muted small">💠</span>
        </div>
        {result.reviews.length > 0 && (
          <div>
            <strong>
              {correct}/{result.reviews.length}
            </strong>
            <span className="muted small">
              <T en="words reviewed" jp="ふくしゅう" />
            </span>
          </div>
        )}
      </div>
      {!passed && <RetryTip activity={activity} result={result} />}
      {passed && objective.kind === 'ward' && (
        <p className="results-tip"><T en={objective.en} jp={objective.jp} /></p>
      )}
      {result.notes?.map((n) => (
        <p key={n} className="muted small">
          {n}
        </p>
      ))}
      <div className="results-unlocks">
        {outcome.levelAfter > outcome.levelBefore && (
          <div className="unlock glow-text pop">
            ⬆️ <T en={`Level up! You are now level ${outcome.levelAfter}`} jp={`レベルアップ！レベル${outcome.levelAfter}`} />
          </div>
        )}
        {titleFor(outcome.levelAfter)[0] !== titleFor(outcome.levelBefore)[0] && (
          <div className="unlock glow-text pop">
            🎓 <T en={`New title: ${titleFor(outcome.levelAfter)[0]}`} jp={`あたらしい しょうごう：${titleFor(outcome.levelAfter)[1]}`} /> <span lang="ja">{titleFor(outcome.levelAfter)[1]}</span>
          </div>
        )}
        {owedMemories(p).length > 0 && (
          <div className="unlock glow-text pop">
            📖 <T en="Fude’s brush is trembling… a memory is waiting in the world." jp="フデの ふでが ふるえている… きおくが まっている。" />
          </div>
        )}
        {questXp > 0 && <div className="unlock pop">⏳ Quest complete! +{questXp} XP</div>}

        {outcome.unlockedRegion && (
          <div className="unlock glow-text pop">
            🗺️ <T en="New region unlocked:" jp="あたらしいちいき：" /> {REGION_BY_ID.get(outcome.unlockedRegion)?.name} <span lang="ja"><Furi text={REGION_BY_ID.get(outcome.unlockedRegion)?.jp ?? ''} /></span>
          </div>
        )}
        {outcome.unlockedActivities
          .filter((a) => a.region !== outcome.unlockedRegion && a.id !== nextAct?.id)
          .map((a) => (
            <div key={a.id} className="unlock pop">
              🔓 {a.title}
            </div>
          ))}
        {outcome.newOutfits.map((o) => (
          <div key={o} className="unlock pop">
            👘 <T en="New outfit:" jp="あたらしいふく：" /> {o}
          </div>
        ))}
        {outcome.newEffects.map((e) => (
          <div key={e} className="unlock pop">
            ✨ <T en="New spell effect:" jp="あたらしいエフェクト：" /> {e}
          </div>
        ))}
      </div>
      <div ref={actionBar} className="row results-actions">
        <button type="button" className="btn" onClick={onBack}>
          <T en="Back to world" jp="せかいへ" />
        </button>
        {passed && (
          <button type="button" className="btn" onClick={onRetry}>
            <T en="Again" jp="もういちど" />
          </button>
        )}
        {!passed ? (
          <button type="button" className="btn btn-primary" onClick={onRetry}>
            <T en="Try again" jp="もういちど" />
          </button>
        ) : outcome.unlockedRegion ? (
          <button type="button" className="btn btn-primary" onClick={() => nav(`/region/${outcome.unlockedRegion}`)}>
            <T en="Journey onward" jp="すすむ" />
          </button>
        ) : nextAct && nextAct.id !== activity.id ? (
          <button type="button" className="btn btn-primary" onClick={() => nav(`/play/${nextAct.id}`)}>
            <T en="Next" jp="つぎ" /> → {nextAct.title}
          </button>
        ) : null}
      </div>
      {placedThisRun.length > 0 && (
        <details className="results-palace">
          <summary><T en="View new memories" jp="あたらしい きおく" /> · {placedThisRun.length}</summary>
          <PlacedNote ids={placedThisRun} />
        </details>
      )}
    </div>
  )
}

function RetryTip({ activity, result }: { activity: Activity; result: GameResult }) {
  const tips: Record<string, [string, string]> = {
    'r1-shop': ['Ask for each spell with をください, then thank Mina.', '「をください」で たのんで、おれいを いおう。'],
    'r1-spot': ['Compare the strokes before you tap. A wrong tap costs three seconds.', 'せんを よく みてね。まちがえると ３びょう へるよ。'],
    'r1-listen': ['Listen again or check the kana before choosing. There’s no timer.', 'もういちど きくか、かなを みよう。じかんは あるよ。'],
    'r1-boss': ['Say each kana aloud before you choose. Completed phases stay saved.', 'こえに だしてから えらぼう。クリアした だんかいは のこるよ。'],
  }
  const tip = tips[activity.id]
  if (tip) return <p className="results-tip"><T en={tip[0]} jp={tip[1]} /></p>
  if (activity.game === 'lesson') {
    const target = Math.ceil(result.maxScore * 0.6)
    return <p className="results-tip"><T en={`You recalled ${result.score} words. Aim for ${target} on your next try.`} jp={`${result.score}もん せいかい。つぎは ${target}もん めざそう！`} /></p>
  }
  if (result.passed === false) return <p className="results-tip"><T en="Your practice is saved. Try again when you’re ready." jp="れんしゅうを きろくしたよ。また ちょうせんしよう。" /></p>
  return <p className="results-tip"><T en="Aim for 60% to clear this trial. Your practice is saved." jp="60%でクリア。れんしゅうを きろくしたよ。" /></p>
}

/** Every memory-palace item the player has placed so far. */
function placedItems(s: PlayerState): string[] {
  return LOCI.flatMap((l) => l.memories.filter((m) => placed(s, m)).map((m) => m.item))
}

/** “📍 あ → the Inn”: where this game’s new items now live in the palace. */
function PlacedNote({ ids }: { ids: string[] }) {
  const byPlace = new Map<string, string[]>()
  const names = new Map<string, { emoji: string; name: { en: string } }>()
  for (const id of ids) {
    const l = homeOf(getState(), id)
    const m = MEMORY_BY_ITEM.get(id)
    if (!l || !m) continue
    byPlace.set(l.id, [...(byPlace.get(l.id) ?? []), info(m)?.front ?? ''])
    names.set(l.id, l)
  }
  const rows = [...byPlace].slice(0, 4)
  return (
    <div className="small">
      🏯 <T en="Placed in your Memory Palace" jp="きおくの やかたに しまった：" />
      {rows.map(([lid, fronts]) => {
        const l = names.get(lid)!
        return (
          <div key={lid} className="small">
            <span lang="ja">{fronts.join(' ')}</span> → {l.emoji} {l.name.en}
          </div>
        )
      })}
      {byPlace.size > rows.length && <div className="small muted">+{byPlace.size - rows.length} more places</div>}
    </div>
  )
}
