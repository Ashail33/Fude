/**
 * FX quality preference + automatic step-down for weak devices.
 *
 * Preference (localStorage `fude.fx`): 'high' | 'low' | 'classic' | 'off' (default 'high').
 * 'high' / 'low' use the 3D overworld; 'classic' is the 2D view with the HD-2D post-process.
 * Levels: 3 = full, 2 = half-res blur passes, 1 = no depth of field, 0 = plain 2D.
 */
export type FxQuality = 'high' | 'low' | 'classic' | 'off'
export type FxLevel = 0 | 1 | 2 | 3

const KEY = 'fude.fx'
const listeners = new Set<(q: FxQuality) => void>()

function parse(v: unknown): FxQuality {
  return v === 'low' || v === 'off' || v === 'high' || v === 'classic' ? v : 'high'
}

/** The saved preference (defaults to 'high'; never throws). */
export function fxQuality(): FxQuality {
  try {
    return parse(typeof localStorage === 'undefined' ? null : localStorage.getItem(KEY))
  } catch {
    return 'high'
  }
}

/** Whether the player picked a quality themselves (otherwise it's the default). */
export function fxChosen(): boolean {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(KEY) !== null
  } catch {
    return false
  }
}

/** Phones and tablets (coarse pointer or little memory). */
export function touchDevice(): boolean {
  if (typeof window === 'undefined') return false
  const mem = (navigator as Navigator & { deviceMemory?: number }).deviceMemory
  return !!window.matchMedia?.('(pointer: coarse)').matches || (mem !== undefined && mem <= 4)
}

/** Save the preference and apply it live to any running overworld. */
export function setFxQuality(q: FxQuality) {
  const v = parse(q)
  try {
    localStorage.setItem(KEY, v)
  } catch {
    /* private mode — still apply for this session */
  }
  for (const f of listeners) f(v)
}

export function onFxQuality(f: (q: FxQuality) => void): () => void {
  listeners.add(f)
  return () => void listeners.delete(f)
}

export function startLevel(q: FxQuality): FxLevel {
  return q === 'high' || q === 'classic' ? 3 : q === 'low' ? 2 : 0
}

export interface GovernorOpts {
  /** Average frame time (ms) above which quality steps down. */
  threshold: number
  /** Frames averaged per decision. */
  window: number
  /** Frames ignored after start / each change (shader warm-up, texture allocation). */
  warmup: number
  /** Lowest level the governor steps down to. */
  floor: FxLevel
  /** Average frame time (ms) at or below which a window counts as comfortably smooth (a steady 60 Hz qualifies). */
  recover: number
  /** Smooth windows in a row before stepping back up one level. */
  upWindows: number
}

/**
 * Watches frame times and steps the level down when the running average
 * exceeds the threshold, and back up (never above the starting level) once
 * frames stay comfortably fast. Loading hitches no longer cost the whole
 * session's quality. A level that stutters right after a step up is not
 * tried again. Pure: feed it frame intervals in ms.
 */
export class QualityGovernor {
  level: FxLevel
  /** Highest level it may climb back to (the player's choice). */
  ceiling: FxLevel
  opts: GovernorOpts
  private skip: number
  private sum = 0
  private n = 0
  private good = 0
  /** Level reached by the last step up, until it has proved itself. */
  private trial: FxLevel | null = null

  constructor(level: FxLevel, opts: Partial<GovernorOpts> = {}) {
    this.level = level
    this.ceiling = level
    const threshold = opts.threshold ?? 22
    this.opts = { threshold, window: 90, warmup: 45, floor: 0, recover: threshold * 0.78, upWindows: 3, ...opts }
    this.skip = this.opts.warmup
  }

  /** Record one frame interval. Returns the new level when it changed, else null. */
  push(ms: number): FxLevel | null {
    if (this.level === 0) return null
    // Tab switches / breakpoints / long GC pauses aren't the GPU's fault.
    if (!(ms > 0) || ms > 250) return null
    if (this.skip > 0) {
      this.skip--
      return null
    }
    this.sum += ms
    this.n++
    if (this.n < this.opts.window) return null
    const avg = this.sum / this.n
    this.sum = 0
    this.n = 0
    if (avg > this.opts.threshold) {
      this.good = 0
      // The level we just climbed to can't hold its frame rate: stay below it.
      if (this.trial === this.level) this.ceiling = (this.level - 1) as FxLevel
      this.trial = null
      if (this.level <= this.opts.floor) return null
      return this.change((this.level - 1) as FxLevel)
    }
    if (this.trial === this.level) this.trial = null
    if (avg <= this.opts.recover && this.level < this.ceiling) {
      if (++this.good < this.opts.upWindows) return null
      this.good = 0
      this.trial = (this.level + 1) as FxLevel
      return this.change(this.trial)
    }
    this.good = 0
    return null
  }

  /** Restart measuring at `level`; pass `ceiling` when the player picks a quality. */
  reset(level: FxLevel, ceiling?: FxLevel) {
    this.level = level
    if (ceiling !== undefined) {
      this.ceiling = ceiling
      this.trial = null
    }
    this.sum = 0
    this.n = 0
    this.good = 0
    this.skip = this.opts.warmup
  }

  private change(level: FxLevel): FxLevel {
    this.level = level
    this.skip = this.opts.warmup
    return level
  }
}
