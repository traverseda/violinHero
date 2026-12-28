// One run through a song: the clock, the wait-for-me behaviour and the
// scoring. It knows nothing about the screen or the microphone; the caller
// feeds it elapsed time and the pitch it heard, and draws whatever it reports.
//
// A note is never won by one lucky frame. In play mode a note is graded on
// the fraction of its length you were in tune. In wait mode the song only
// moves through a note while you are in tune, so finishing a note means
// playing all of it; the grade then reflects how much of the time you spent
// on it, after first finding it, you were in tune.

import type { Note, Song } from './song.ts'

export type Mode = 'play' | 'wait' | 'listen'
export type Grade = 'perfect' | 'good' | 'ok' | 'miss'

export type Options = {
  mode: Mode
  /** Multiplier on the song's tempo. */
  speed: number
  /** How far off pitch still counts as the right note, in cents. */
  tolerance: number
  /** Beats of count-in before the first note. */
  leadIn: number
}

export type NoteState = {
  note: Note
  /** Seconds the right pitch was heard while the note was under the line. */
  heard: number
  /** Seconds the note was under the line (in wait mode, including time held). */
  open: number
  /** Seconds from the note reaching the line to first being in tune; null if never. */
  found: number | null
  grade: Grade | null
  /** The note's window has closed. */
  done: boolean
  /** Pitch error while near the note (within PITCH_WINDOW), time-weighted: Σcents·dt, Σcents²·dt, Σdt. */
  centsSum: number
  centsSq: number
  centsTime: number
}

export const POINTS: Record<Grade, number> = { perfect: 100, good: 70, ok: 30, miss: 0 }

/**
 * Grace at the ends of a note. Players stop a note a little early to change
 * bow or move to the next one, and the detector takes a moment to lock on
 * at the start. Neither should cost anything: the tail (the last quarter of
 * the note, at most END_GRACE seconds) is optional, and in play mode the
 * first START_GRACE seconds only count if you are already in tune.
 */
export const END_GRACE = 0.3
export const START_GRACE = 0.1

/** Pitch within this many semitones of a note counts towards its sharp/flat statistics. */
export const PITCH_WINDOW = 1.5

export function gradeFor(fraction: number): Grade {
  if (fraction >= 0.7) return 'perfect'
  if (fraction >= 0.4) return 'good'
  if (fraction >= 0.1) return 'ok'
  return 'miss'
}

/** The fraction a note's grade is based on. Time spent finding the note does not count against it. */
export function noteFraction(s: NoteState) {
  const open = s.open - (s.found ?? 0)
  return s.found === null || open <= 0 ? 0 : Math.min(1, s.heard / open)
}

export function meanCents(s: NoteState): number | null {
  return s.centsTime > 0.05 ? s.centsSum / s.centsTime : null
}

/** How much the pitch wandered while holding the note, in cents (standard deviation). */
export function wobbleCents(s: NoteState): number | null {
  if (s.centsTime <= 0.2) return null
  const m = s.centsSum / s.centsTime
  return Math.sqrt(Math.max(0, s.centsSq / s.centsTime - m * m))
}

export class Session {
  readonly song: Song
  readonly opts: Options
  /** Song position in beats. Negative during the count-in. */
  beat: number
  states: NoteState[]
  score = 0
  combo = 0
  bestCombo = 0
  finished = false
  /** Wait mode is holding the song: the note under the line is not in tune. */
  waiting = false
  /** Detected pitch matches the note under the line right now. */
  matching = false
  /** Seconds of real time the run has taken, count-in excluded. */
  elapsed = 0

  constructor(song: Song, opts: Options) {
    this.song = song
    this.opts = opts
    this.beat = opts.leadIn ? -opts.leadIn : 0
    this.states = song.notes.map(note => ({
      note, heard: 0, open: 0, found: null, grade: null, done: false, centsSum: 0, centsSq: 0, centsTime: 0,
    }))
  }

  get beatsPerSecond() {
    return (this.song.tempo * this.opts.speed) / 60
  }

  /** The multiplier the next graded note will score with. */
  get multiplier() {
    return 1 + Math.min(this.combo, 20) / 20
  }

  /** The sounding note under the play line, if any. */
  current(): NoteState | null {
    return this.states.find(s => s.note.midi !== null && s.note.start <= this.beat && this.beat < s.note.start + s.note.dur) ?? null
  }

  /** The next sounding note that has not started yet. */
  upcoming(): NoteState | null {
    return this.states.find(s => s.note.midi !== null && s.note.start > this.beat) ?? null
  }

  isMatch(note: Note, midi: number | null) {
    return midi !== null && note.midi !== null && Math.abs(midi - note.midi) * 100 <= this.opts.tolerance
  }

  /** Seconds at the end of a note that need not be played. */
  tailSeconds(n: Note) {
    return Math.min(END_GRACE, (0.25 * n.dur) / this.beatsPerSecond)
  }

  /**
   * Book `secs` of listening against a note. `at` is where in the note this
   * time falls, in seconds from its start (play mode); in a grace zone,
   * time out of tune is not counted at all.
   */
  private credit(s: NoteState, secs: number, midi: number | null, at?: number) {
    const match = this.isMatch(s.note, midi)
    if (at !== undefined && !match) {
      const len = s.note.dur / this.beatsPerSecond
      if (at < START_GRACE || at > len - this.tailSeconds(s.note)) return false
    }
    s.open += secs
    if (match) {
      s.heard += secs
      if (s.found === null) s.found = s.open - secs
      this.matching = true
    }
    if (midi !== null && Math.abs(midi - s.note.midi!) < PITCH_WINDOW) {
      const c = (midi - s.note.midi!) * 100
      s.centsSum += c * secs
      s.centsSq += c * c * secs
      s.centsTime += secs
    }
    return match
  }

  /**
   * Advance by `dt` seconds with `midi` (fractional, or null for silence) as
   * what was heard during that time. Returns the notes graded in this step.
   */
  update(dt: number, midi: number | null): NoteState[] {
    if (this.finished) return []
    if (this.beat >= 0) this.elapsed += dt
    const step = dt * this.beatsPerSecond
    let next = this.beat + step
    this.matching = false
    this.waiting = false

    if (this.opts.mode === 'wait') {
      const cur = this.current()
      if (cur) {
        // Inside a note: the clock runs only while the note is in tune,
        // except in its optional tail, where letting go finishes it.
        const end = cur.note.start + cur.note.dur
        const inTail = end - this.beat <= this.tailSeconds(cur.note) * this.beatsPerSecond + 1e-9
        const match = this.isMatch(cur.note, midi)
        if (match || !inTail) this.credit(cur, dt, midi)
        if (match) next = Math.min(this.beat + step, end)
        else if (inTail && cur.found !== null) next = end
        else { next = this.beat; this.waiting = true }
      } else {
        // Between notes: run freely, but stop at the start of the next one.
        const up = this.upcoming()
        if (up && up.note.start < next) next = up.note.start
      }
    } else {
      // Play and listen: the clock always runs. Credit each note by its overlap with the step.
      for (const s of this.states) {
        const n = s.note
        if (n.midi === null || s.done) continue
        const from = Math.max(this.beat, n.start), to = Math.min(next, n.start + n.dur)
        if (to > from) this.credit(s, (to - from) / this.beatsPerSecond, midi, ((from + to) / 2 - n.start) / this.beatsPerSecond)
      }
    }

    // Grade the notes whose end has been reached.
    const graded: NoteState[] = []
    for (const s of this.states) {
      const n = s.note
      if (n.midi === null || s.done || next < n.start + n.dur) continue
      s.done = true
      if (this.opts.mode === 'listen') continue
      s.grade = gradeFor(noteFraction(s))
      this.score += POINTS[s.grade] * this.multiplier
      this.combo = s.grade === 'miss' ? 0 : this.combo + 1
      this.bestCombo = Math.max(this.bestCombo, this.combo)
      graded.push(s)
    }

    this.beat = next
    if (this.beat >= this.song.length + 1) this.finished = true
    return graded
  }

  summary() {
    const sounding = this.states.filter(s => s.note.midi !== null)
    const counts: Record<Grade, number> = { perfect: 0, good: 0, ok: 0, miss: 0 }
    for (const s of sounding) if (s.grade) counts[s.grade]++
    const graded = sounding.filter(s => s.done)
    const accuracy = graded.length ? graded.reduce((a, s) => a + noteFraction(s), 0) / graded.length : 0
    const found = sounding.filter(s => s.found !== null)
    return {
      score: Math.round(this.score),
      counts,
      notes: sounding.length,
      accuracy,
      bestCombo: this.bestCombo,
      /** Average seconds to find a note (wait mode). */
      findTime: found.length ? found.reduce((a, s) => a + s.found!, 0) / found.length : 0,
      elapsed: this.elapsed,
    }
  }
}
