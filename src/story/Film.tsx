/**
 * A scene told as a short film (public/art/video/<id>.film.mp4, with its spoken
 * lines timed in <id>.film.json): the film plays full screen with its own voices
 * and score, and the game shows each line in the usual window, with furigana.
 * Hold to skip works as in any scene.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { Furi } from '../components/Furigana'
import { Weave } from '../components/Weave'
import { stopMusic } from '../engine/music'
import { immersionOf, markScene, usePlayer } from '../engine/store'

export interface FilmCue {
  t: number
  end: number
  who: 'N' | 'F' | 'Y'
  jp: string
  en: string
}

const base = () => import.meta.env?.BASE_URL ?? '/'
const SKIP_HOLD_MS = 650
const NAMES = { F: { jp: 'フデ', en: 'Fude', color: '#f4d58d' }, Y: { jp: 'あなた', en: 'You', color: '#9fc4ff' } } as const

let films: Set<string> | null = null
let loading: Promise<void> | null = null
function loadFilms(): Promise<void> {
  loading ??= fetch(`${base()}art/video/available.json`)
    .then((r) => (r.ok ? r.json() : {}))
    .then((j: { film?: unknown }) => {
      films = new Set(Array.isArray(j?.film) ? j.film.filter((x): x is string => typeof x === 'string') : [])
    })
    .catch(() => {
      films = new Set()
    })
  return loading
}
void loadFilms()

/** Whether a scene has a film: true / false, or null while the list loads. */
export function useHasFilm(id: string): boolean | null {
  const [, bump] = useState(0)
  useEffect(() => {
    if (!films) void loadFilms().then(() => bump((n) => n + 1))
  }, [])
  if (!films) return null
  if (typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches) return false
  return films.has(id)
}

export function Film({ id, onDone, onFail }: { id: string; onDone: () => void; onFail: () => void }) {
  const p = usePlayer()
  const imm = immersionOf(p)
  const [cues, setCues] = useState<FilmCue[]>([])
  const [now, setNow] = useState(0)
  const [skipHold, setSkipHold] = useState(0)
  const done = useRef(false)
  const video = useRef<HTMLVideoElement>(null)

  const finish = useCallback(() => {
    if (done.current) return
    done.current = true
    markScene(id)
    onDone()
  }, [id, onDone])

  useEffect(() => {
    stopMusic()
    fetch(`${base()}art/video/${id}.film.json`)
      .then((r) => (r.ok ? r.json() : []))
      .then((c: FilmCue[]) => setCues(Array.isArray(c) ? c : []))
      .catch(() => setCues([]))
  }, [id])

  // follow the film's clock for the subtitles
  useEffect(() => {
    let raf = 0
    const tick = () => {
      if (video.current) setNow(video.current.currentTime)
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [])

  const holdStart = useRef(0)
  const holdRaf = useRef(0)
  const startHold = useCallback(() => {
    holdStart.current = performance.now()
    const tick = () => {
      const f = Math.min(1, (performance.now() - holdStart.current) / SKIP_HOLD_MS)
      setSkipHold(f)
      if (f >= 1) finish()
      else holdRaf.current = requestAnimationFrame(tick)
    }
    cancelAnimationFrame(holdRaf.current)
    holdRaf.current = requestAnimationFrame(tick)
  }, [finish])
  const endHold = useCallback(() => {
    cancelAnimationFrame(holdRaf.current)
    setSkipHold(0)
  }, [])
  useEffect(() => () => cancelAnimationFrame(holdRaf.current), [])

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      e.stopImmediatePropagation()
      if (e.key === 'Escape' || e.key === 'x' || e.key === 'X') {
        e.preventDefault()
        if (!e.repeat) startHold()
      }
    }
    const up = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === 'x' || e.key === 'X') endHold()
    }
    window.addEventListener('keydown', down, true)
    window.addEventListener('keyup', up, true)
    return () => {
      window.removeEventListener('keydown', down, true)
      window.removeEventListener('keyup', up, true)
    }
  }, [startHold, endHold])

  // the line on screen: from its cue until a little after it is spoken
  const cue = cues.find((c) => now >= c.t && now < Math.max(c.end + 1.2, c.t + 3))
  const name = cue && cue.who !== 'N' ? NAMES[cue.who] : null

  return (
    <div className="cutscene film" role="dialog" aria-label="Prologue">
      <div className="cs-bar cs-bar-top" />
      <div className="cs-stage illustrated">
        <video
          ref={video}
          className="film-video"
          src={`${base()}art/video/${id}.film.mp4`}
          autoPlay
          playsInline
          disablePictureInPicture
          onEnded={finish}
          onError={() => {
            if (!done.current) {
              done.current = true
              onFail()
            }
          }}
          onClick={(e) => {
            // a tap starts it if the browser held autoplay back
            const v = e.currentTarget
            if (v.paused) void v.play()
          }}
        />
      </div>
      <div className="cs-dock">
        {cue ? (
          <div key={cue.t} className={`cs-window card film-line ${name ? 'no-portrait' : 'narration'}`}>
            {name && (
              <div className="cs-name" style={{ color: name.color }}>
                {imm >= 2 ? <Furi text={name.jp} /> : name.en}
              </div>
            )}
            <div className="cs-text">
              <p className="cs-primary" lang="ja">
                <Furi text={cue.jp} />
              </p>
              {imm <= 2 && (
                <p className={`cs-secondary ${imm === 2 ? 'dim' : ''}`}>
                  <Weave text={cue.en} />
                </p>
              )}
            </div>
          </div>
        ) : (
          <div className="cs-window card narration film-idle" aria-hidden />
        )}
      </div>
      <button
        type="button"
        className="cs-skip"
        aria-label="Hold to skip scene"
        onClick={(e) => {
          e.stopPropagation()
          if (e.detail === 0) finish()
        }}
        onPointerDown={(e) => {
          e.stopPropagation()
          startHold()
        }}
        onPointerUp={endHold}
        onPointerLeave={endHold}
        onPointerCancel={endHold}
      >
        <span className="cs-skip-fill" style={{ width: `${skipHold * 100}%` }} />
        <span className="cs-skip-label">Hold to skip ▶▶</span>
      </button>
      <div className="cs-bar cs-bar-bottom" />
    </div>
  )
}
