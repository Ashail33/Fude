import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { GameFrame, Intro, Jp, Progress, SpeakButton, T, useAnswerTimer, useBurst, useFlash } from '../components/ui'
import { regionRank } from '../data/journey'
import { getWord, type Word } from '../data/vocab'
import { item } from '../engine/items'
import { buildSteps, CHUNK, packQuiz, resumeLesson, secondChance } from './lessonSteps'
import { xpForLevel } from '../engine/rewards'
import { sfx } from '../engine/sfx'
import { speak } from '../engine/speech'
import type { Review } from '../engine/srs'
import { saveLesson, usePlayer } from '../engine/store'
import type { GameProps } from './types'
import { PixelSprite } from '../art'
import { Portrait } from './pixel'
import './Lesson.css'

export default function Lesson({ activity, params, onFinish, onExit }: GameProps<'lesson'>) {
  const p = usePlayer()
  const village = activity.region === 1
  const early = village || activity.region === 2
  const [words] = useState(() => params.wordIds.map(getWord))
  const [resume] = useState(() => resumeLesson(words, p.lessonDrafts?.[activity.id]))
  const [steps] = useState(() => resume?.steps ?? buildSteps(words, village))
  const [retry, setRetry] = useState<ReturnType<typeof secondChance> | null>(resume?.retry ?? null)
  const advanceTimer = useRef<number | undefined>(undefined)
  useEffect(() => () => clearTimeout(advanceTimer.current), [])
  const [started, setStarted] = useState(false)
  const [i, setI] = useState(resume?.index ?? 0)
  const [picked, setPicked] = useState<string | null>(resume?.picked ?? null)
  const [reviews, setReviews] = useState<Review[]>(resume?.reviews ?? [])
  const [score, setScore] = useState(() => reviews.filter((r) => r.correct).length)
  const scheduled = useRef(reviews.length)
  const [returning, setReturning] = useState(!!resume?.picked)
  const [burst, fire] = useBurst()
  const [flashCls, flash] = useFlash()
  const round = retry ?? steps
  const step = round[i]
  const elapsed = useAnswerTimer(step)
  const target = Math.ceil(words.length * 0.6)
  const correcting = step.kind === 'quiz' && !!picked && (returning || (early && picked !== step.word.id))

  useLayoutEffect(() => {
    if (!started) return
    saveLesson(activity.id, {
      words: words.map((w) => w.id),
      quizzes: steps.filter((s) => s.kind === 'quiz').map(packQuiz),
      retry: retry?.map(packQuiz),
      index: i, picked, reviews,
    }, scheduled.current)
    scheduled.current = reviews.length
  }, [activity.id, started, steps, retry, words, i, picked, reviews])

  useEffect(() => {
    if (started && step?.kind === 'meet') void speak(step.word.kana)
  }, [started, step])

  const next = (newReviews = reviews, newScore = score) => {
    setReturning(false)
    setPicked(null)
    if (i + 1 < round.length && !(retry && newScore >= target)) {
      setI(i + 1)
    } else if (early && !retry && newScore < target) {
      // Give each missed word one more chance. Stop as soon as the
      // learner has earned a clear, keeping both attempts in the SRS.
      setRetry(secondChance(steps, newReviews))
      setI(0)
    } else {
      onFinish({
        score: newScore, maxScore: words.length, reviews: newReviews, savedReviewCount: scheduled.current,
        notes: retry ? [`Recalled ${newScore} of ${words.length} words including second tries.`] : undefined,
      })
    }
  }

  const answer = (w: Word) => {
    if (picked || step.kind !== 'quiz') return
    const correct = w.id === step.word.id
    setPicked(w.id)
    const r = [...reviews, { itemId: item.word(step.word.id), correct, ms: elapsed() }]
    setReviews(r)
    const s = score + (correct ? 1 : 0)
    setScore(s)
    if (correct) {
      sfx.correct()
      fire(50, 30)
      flash('good')
      void speak(step.word.kana)
    } else {
      sfx.wrong()
      flash('bad')
    }
    if (early && !correct) {
      void speak(step.word.kana)
      return
    }
    advanceTimer.current = window.setTimeout(() => next(r, s), correct ? 700 : 1600)
  }

  useEffect(() => {
    if (!started || !step) return
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || (e.target instanceof HTMLButtonElement && e.target.classList.contains('btn-icon'))) return
      if ((step.kind === 'meet' || correcting) && (e.key === 'Enter' || e.key === ' ')) {
        e.preventDefault()
        next()
      }
      if (step.kind === 'quiz') {
        const n = Number(e.key)
        if (n >= 1 && n <= step.options.length) answer(step.options[n - 1])
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  if (!started)
    return (
      <GameFrame title={activity.title} jp={activity.jp} onExit={onExit}>
        <Intro
          title={activity.title}
          jp={activity.jp}
          onStart={() => setStarted(true)}
          resume={!!resume}
          lines={resume ? [
            `Your place is saved. You’ve recalled ${score} of ${words.length} words.`,
            retry ? 'Continue with the words you missed.' : 'Resume where you left off.',
          ] : early ? [
            words.length === CHUNK ? 'Listen to five words, then match them to their meanings. There’s no timer.' : `Learn ${words.length} words in groups of five. Take as long as you like.`,
            `Recall ${target} to pass. If you need another try, we’ll revisit just the words you missed.`,
          ] : [
            `You will meet ${words.length} new words of power, ${CHUNK} at a time.`,
            'Listen to each one, then prove you remember it in a short trial.',
            'Words you struggle with will return more often in future adventures.',
          ]}
        >
          {!resume && <div className="lesson-teacher">
            <Portrait id={regionRank(activity.region) <= 2 ? 'elder' : 'fude'} scale={4} ground={regionRank(activity.region) <= 2 ? 'grass' : 'tatami'} />
            <p className="lesson-teacher-say">
              {activity.id === 'r1-first-spell' && !p.progress[activity.id]?.stars && p.xp < xpForLevel(2)
                ? <T en="Clear this lesson to reach level 2!" jp="クリアすると レベル２に なるよ！" />
                : <T en="Here are today's words of power." jp="きょうの ことばは これだよ。" />}
            </p>
          </div>}
          <div className="lesson-preview">
            {words.map((w) => (
              <span key={w.id} title={w.en}>
                {w.emoji}
              </span>
            ))}
          </div>
          {!resume && <p className="muted small">You can leave and resume at any time.</p>}
        </Intro>
      </GameFrame>
    )

  return (
    <GameFrame title={activity.title} jp={activity.jp} onExit={onExit} right={<span className="chip">✦ {score}/{words.length}</span>}>
      {retry && score < target && <p className="lesson-retry" role="status">
        <T en={`Second chance · Recall ${target - score} more to pass`} jp={`もういちど・あと${target - score}もんで クリア！`} />
      </p>}
      <Progress value={i} max={round.length} />
      <div className={`card lesson-card ${flashCls}`} key={`${!!retry}-${i}`}>
        {burst}
        {step.kind === 'meet' ? (
          <div className="lesson-meet pop">
            <div className="lesson-stage">
              <span className="lesson-presenter" aria-hidden>
                <span className="lesson-say" lang="ja">
                  みて！
                </span>
                <PixelSprite id={regionRank(activity.region) <= 2 ? 'elder' : 'fude'} scale={4} dir="right" animate />
              </span>
              <div className="lesson-emoji float">{step.word.emoji}</div>
            </div>
            <Jp text={step.word.jp} reading={step.word.kana} big />
            <div className="lesson-en">{step.word.en}</div>
            {step.word.masu && (
              <div className="muted">
                <T en="polite form" jp="ていねいけい" />: <span lang="ja">{step.word.masu}</span>
              </div>
            )}
            {step.word.alt && <div className="muted small">also: {step.word.alt.join(', ')}</div>}
            <div className="row lesson-actions">
              <SpeakButton text={step.word.kana} />
              <button type="button" className="btn btn-primary" onClick={() => next()}>
                <T en="Got it" jp="わかった" /> →
              </button>
            </div>
          </div>
        ) : (
          <div className="lesson-quiz">
            <div className="prompt">
              <div className="prompt-label">
                {step.dir === 'jp-en' ? <T en="What does this mean?" jp="いみは？" /> : <T en="Which word is this?" jp="どのことば？" />}
              </div>
              {step.dir === 'jp-en' ? (
                <Jp text={step.word.jp} reading={p.settings.showRomaji ? step.word.kana : undefined} big />
              ) : (
                <div className="lesson-en-prompt">
                  <span className="lesson-emoji-sm">{step.word.emoji}</span> {step.word.en}
                </div>
              )}
            </div>
            <div className={step.options.length === 3 ? 'choices lesson-trio' : 'choices'}>
              {step.options.map((w, n) => {
                const state = picked ? (w.id === step.word.id ? 'correct' : w.id === picked ? 'wrong' : '') : ''
                return (
                  <button type="button" key={w.id} className={`choice ${state} ${step.dir === 'en-jp' ? 'choice-jp' : ''}`} disabled={!!picked} onClick={() => answer(w)}>
                    <span className="choice-key">{n + 1}</span>
                    {step.dir === 'jp-en' ? w.en : village ? <Jp text={w.jp} reading={w.kana} /> : w.jp}
                  </button>
                )
              })}
            </div>
            {correcting && (
              <div className="lesson-correction" role="status">
                <span>{step.word.emoji} <Jp text={step.word.jp} reading={step.word.kana} /> = {step.word.en}</span>
                <SpeakButton text={step.word.kana} />
                <button type="button" className="btn btn-primary" onClick={() => next()}>
                  <T en="Continue" jp="つぎへ" /> →
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </GameFrame>
  )
}
