// Progress across all your runs, whatever the song: a handful of skills,
// each measured on every run, put on a common 0–100% level so they can be
// compared and averaged. Pure: the history comes in, numbers come out.

import type { Run } from './history.ts'
import type { Report } from './report.ts'
import { REACTION, meanCents, noteFraction, type Session } from './session.ts'

/**
 * What one run says about each skill. Null where the run cannot tell: the
 * wrong mode, or no notes of the kind the skill is about. The two pitch
 * skills count stopped notes only: an open string's pitch is the tuning,
 * not the player.
 */
export type Skills = {
  /** Fraction of the time under the line spent in tune, stopped notes. */
  inTune: number | null
  /** Average distance from the centre of each stopped note, cents. */
  pitchError: number | null
  /** Seconds late starting each note, play mode. A note never found counts as its whole length, up to 1 s. */
  timing?: number | null
  /** 1 − wrong notes per note. */
  rightNotes: number
  /** Seconds to find a note, wait mode only. */
  findTime: number | null
  /** How much the pitch wandered while holding a note, ± cents. */
  steadiness: number | null
  /** Fraction of new strokes started with a bow change heard, play mode with bow changes on. */
  bowChanges: number | null
}

export function skillsOf(session: Session, report: Report): Skills {
  const s = session.summary()
  const wait = session.opts.mode === 'wait'
  const graded = session.states.filter(x => x.note.midi !== null && x.done)
  const stopped = graded.filter(x => x.note.fingering!.finger > 0)
  const centred = stopped.filter(x => x.centsTime > 0.05)
  const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null)
  return {
    inTune: mean(stopped.map(x => noteFraction(x, wait ? REACTION : 0))),
    pitchError: mean(centred.map(x => Math.abs(meanCents(x)!))),
    timing: wait ? null : mean(graded.map(x => Math.min(1, x.found ?? x.note.dur / session.beatsPerSecond))),
    rightNotes: s.notes ? Math.max(0, 1 - s.wrongNotes / s.notes) : 1,
    findTime: wait && s.notes ? s.findTime : null,
    steadiness: report.wobble,
    bowChanges: !wait && session.opts.bowChanges !== false && s.bowNotes ? 1 - s.sameBow / s.bowNotes : null,
  }
}

export type SkillKey = keyof Skills

const clamp = (x: number) => Math.max(0, Math.min(1, x))

/**
 * Each skill, with how its raw value maps to a level: 100% is where a
 * teacher would stop commenting, 0% where it is the main problem.
 */
export const SKILLS: { key: SkillKey; name: string; what: string; level: (v: number) => number; show: (v: number) => string }[] = [
  { key: 'inTune', name: 'Holding notes in tune', what: 'Time under the line spent in tune, on fingered notes (open strings are the tuning, not you)', level: v => v, show: v => Math.round(v * 100) + '%' },
  { key: 'pitchError', name: 'Intonation', what: 'How far fingered notes sat from their centre: 5¢ is excellent, 40¢ the edge of the default tolerance', level: v => clamp((40 - v) / 35), show: v => Math.round(v) + '¢ off' },
  { key: 'timing', name: 'Timing', what: 'How late you start each note in Play along: 0.1 s is on the beat, 0.5 s is behind', level: v => clamp((0.5 - v) / 0.4), show: v => v.toFixed(2) + ' s late' },
  { key: 'rightNotes', name: 'Right notes', what: 'Notes played without landing on a wrong one: the wrong string, or the wrong finger', level: v => v, show: v => Math.round(v * 100) + '%' },
  { key: 'findTime', name: 'Finding notes', what: 'Seconds to find each note in Wait for me: half a second is reading ahead, 4 s is searching', level: v => clamp((4 - v) / 3.5), show: v => v.toFixed(1) + ' s' },
  { key: 'steadiness', name: 'Steady pitch', what: 'How much a held note wandered: ±5¢ is steady. On an open string it is the bow (uneven speed or pressure), on a fingered note also a sliding finger', level: v => clamp((30 - v) / 25), show: v => '±' + Math.round(v) + '¢' },
  { key: 'bowChanges', name: 'Bow changes', what: 'New notes started with a bow change, in Play along', level: v => v, show: v => Math.round(v * 100) + '%' },
]

/** A skill's raw value for a run. Runs saved before skills were recorded have none. */
export function skillValue(run: Run, key: SkillKey): number | null {
  return run.skills?.[key] ?? null
}

export type SkillProgress = {
  key: SkillKey
  name: string
  what: string
  /** Every run that measured it, oldest first. */
  points: { date: string; title: string; value: number; level: number }[]
  /** Mean level of the last RECENT runs, and of the RECENT before them. */
  now: number | null
  before: number | null
  /** The latest raw value, formatted. */
  latest: string | null
}

export const RECENT = 3

export function progress(runs: Run[]) {
  const sorted = runs.slice().sort((a, b) => a.date.localeCompare(b.date))
  const skills: SkillProgress[] = SKILLS.map(s => {
    const points = sorted.flatMap(r => {
      const v = skillValue(r, s.key)
      return v === null ? [] : [{ date: r.date, title: r.title, value: v, level: s.level(v) }]
    })
    const mean = (xs: typeof points) => (xs.length ? xs.reduce((a, p) => a + p.level, 0) / xs.length : null)
    return {
      key: s.key, name: s.name, what: s.what, points,
      now: mean(points.slice(-RECENT)),
      before: points.length > RECENT ? mean(points.slice(-2 * RECENT, -RECENT)) : null,
      latest: points.length ? s.show(points.at(-1)!.value) : null,
    }
  })
  // Overall, per run: the mean level of the skills that run measured. Runs that measured none are left out.
  const overall = sorted.flatMap(r => {
    const levels = SKILLS.flatMap(s => {
      const v = skillValue(r, s.key)
      return v === null ? [] : [s.level(v)]
    })
    return levels.length ? [{ date: r.date, title: r.title, level: levels.reduce((a, b) => a + b, 0) / levels.length }] : []
  })
  const measured = skills.filter(s => s.now !== null)
  const songs = new Map<string, { title: string; runs: number; bestScore: number; bestStars: number; last: string }>()
  for (const r of sorted) {
    const s = songs.get(r.song) ?? { title: r.title, runs: 0, bestScore: 0, bestStars: 0, last: r.date }
    s.runs++
    s.bestScore = Math.max(s.bestScore, r.score)
    s.bestStars = Math.max(s.bestStars, r.stars)
    s.last = r.date
    s.title = r.title
    songs.set(r.song, s)
  }
  return {
    skills,
    overall,
    /** Mean of each skill's recent level. */
    level: measured.length ? measured.reduce((a, s) => a + s.now!, 0) / measured.length : null,
    runs: sorted.length,
    seconds: sorted.reduce((a, r) => a + r.seconds, 0),
    days: new Set(sorted.map(r => r.date.slice(0, 10))).size,
    songs: [...songs.values()].sort((a, b) => b.last.localeCompare(a.last)),
  }
}

/** Minutes a day must reach for each step of the calendar's shading, after "none". */
export const CALENDAR_STEPS = [5, 15, 30]

export type CalendarDay = {
  /** Local YYYY-MM-DD. */
  day: string
  seconds: number
  runs: number
  /** 0 none, 1 under 5 min, 2 under 15, 3 under 30, 4 30 min or more. */
  step: number
  /** After today: drawn as blank. */
  future: boolean
}

const localDayOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

/**
 * A GitHub-style practice calendar: one column per week, Sunday to Saturday,
 * the last column holding today, `weeks` columns in all. Each day carries the
 * time played in runs that finished on it (local time). Days are binned by
 * fixed minutes, not by your own quartiles, so a square means the same on a
 * busy month as a quiet one.
 */
export function practiceCalendar(runs: Run[], now = new Date(), weeks = 53) {
  const byDay = new Map<string, { seconds: number; runs: number }>()
  for (const r of runs) {
    const k = localDayOf(new Date(r.date))
    const d = byDay.get(k) ?? { seconds: 0, runs: 0 }
    d.seconds += r.seconds
    d.runs++
    byDay.set(k, d)
  }
  const today = localDayOf(now)
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - now.getDay() - 7 * (weeks - 1))
  const columns: CalendarDay[][] = []
  let total = 0, active = 0
  for (let w = 0; w < weeks; w++) {
    const col: CalendarDay[] = []
    for (let i = 0; i < 7; i++) {
      const k = localDayOf(new Date(start.getFullYear(), start.getMonth(), start.getDate() + w * 7 + i))
      const d = byDay.get(k) ?? { seconds: 0, runs: 0 }
      const future = k > today
      const step = !d.runs ? 0 : 1 + CALENDAR_STEPS.filter(m => d.seconds >= m * 60).length
      if (!future && d.runs) { total += d.seconds; active++ }
      col.push({ day: k, seconds: d.seconds, runs: d.runs, step, future })
    }
    columns.push(col)
  }
  return { columns, seconds: total, days: active }
}
