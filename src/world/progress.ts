import { activitiesFor, JOURNEY, REGION_BY_ID } from '../data/regions'
import { activityUnlocked, isPassed, regionUnlocked, wardOpen, type PlayerState } from '../engine/store'
import type { Activity } from '../games/types'
import { TALE_BY_ID, taleStage } from '../story/tales/engine'
import { roadTale } from '../story/tales/road'
import { locateActivity } from './maps'

export type Objective =
  | { kind: 'trial'; activity: Activity }
  | { kind: 'ward'; activity: Activity; en: string; jp: string }
  | { kind: 'complete' }

function wardObjective(p: PlayerState, activity: Activity): Objective {
  const tale = roadTale(activity.region)
  const step = TALE_BY_ID.get(tale)?.stages[taleStage(p, tale)]
  if (step) return { kind: 'ward', activity, en: step.en, jp: step.jp }
  const place = locateActivity(activity.id)?.map.spec ?? REGION_BY_ID.get(activity.region)!
  return {
    kind: 'ward',
    activity,
    en: activity.id === 'r1-boss'
      ? 'Talk to the Kana Oni at the north gate of the village to find out how to break the ward.'
      : `Find ${activity.title} in ${place.name}. Talk to the guardian to learn how to break the ward.`,
    jp: activity.id === 'r1-boss'
      ? 'むらの きたの もんで かなの おにに はなしかけよう。'
      : `${place.jp}で「${activity.jp}」に はなしかけよう。`,
  }
}

/**
 * Follow the story before suggesting optional mastery trials. A sealed road
 * is a real objective, even when there are no playable trials left.
 */
export function nextObjective(p: PlayerState, region?: number): Objective {
  const order = region ? [region, ...JOURNEY.filter((id) => id !== region)] : JOURNEY
  let optional: Activity | undefined
  for (const id of order) {
    if (!regionUnlocked(p, id)) continue
    for (const activity of activitiesFor(id)) {
      if (isPassed(p, activity.id)) continue
      if (activity.stage === 'boss' && !wardOpen(p, id)) return wardObjective(p, activity)
      if (!activityUnlocked(p, activity)) continue
      if (activity.stage === 'mastery' && activity.game !== 'boss-dragon') optional ??= activity
      else return { kind: 'trial', activity }
    }
  }
  return optional ? { kind: 'trial', activity: optional } : { kind: 'complete' }
}

export function nextActivity(p: PlayerState, region?: number): Activity | undefined {
  const next = nextObjective(p, region)
  return next.kind === 'trial' ? next.activity : undefined
}
