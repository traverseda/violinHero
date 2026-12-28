// One run through a song: the clock, the wait-for-me behaviour and the
// scoring. It knows nothing about the screen or the microphone; the caller
// feeds it elapsed time and the pitch it heard, and draws whatever it reports.
//
// A note is never won by one lucky frame. In play mode a note is graded on
// the fraction of its length you were in tune. In wait mode the song only
// moves through a note while you are in tune, so finishing a note means
// playing all of it. The grade is how much of the time the note was under
// the line you were in tune, so searching for it and wrong notes count
// against it.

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
  /** Require a bow change between notes that are not slurred. Default true. */
  bowChanges?: boolean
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
  /** This note starts a new bow stroke, and bow changes are being checked. */
  needsChange: boolean
  /** A bow change was heard for this note (only meaningful when needsChange). */
  changed: boolean
  /** Play mode: the note started without a bow change. */
  sameBow: boolean
  /** Seconds spent on a clearly different note, and how many times you landed on one, by MIDI note. */
  wrongTime: number
  wrong: Map<number, number>
  /** Seconds the current wrong note has lasted (to count each one once). */
  wrongRun: number
  /** Wait mode: seconds held in tune at the note's start without a bow change heard. */
  bowWait: number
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

/**
 * When a bow change counts for a note: from halfway through the previous
 * note (players often change a little early) until BOW_GRACE seconds, or
 * 30% of the note, into it (play mode; wait mode simply holds).
 */
export const BOW_GRACE = 0.3

/**
 * Wait mode: how long to hold a new stroke in tune, waiting to hear the bow
 * change, before moving on anyway. The detector misses some real changes (a
 * smooth change barely dips), so it must never hold you for long: the note
 * goes on, marked as played in the same bow, and drops one grade.
 */
export const BOW_PATIENCE = 0.6

/** Pitch within this many semitones of a note counts towards its sharp/flat statistics. */
export const PITCH_WINDOW = 1.5

/** Further than this from the target (semitones) is a different note, not an out-of-tune one. */
export const WRONG_NOTE = 0.6
/** A wrong note must last this long to be counted as played, not passed through. */
export const WRONG_MIN = 0.08
/** Wait mode: seconds to react when a note reaches the line, before searching counts against you. */
export const REACTION = 0.3

/**
 * Being inside the tolerance is not the same as being in tune. A note that
 * leans more than CENTRE_PERFECT cents on average can be at most good, and
 * beyond CENTRE_GOOD at most OK. This scale is absolute; the tolerance only
 * decides what counts as the right note. (A beginner's open strings 15 to
 * 24 cents flat all scored perfect before this, December 2026.)
 */
export const CENTRE_PERFECT = 10
export const CENTRE_GOOD = 20

const ORDER: Grade[] = ['miss', 'ok', 'good', 'perfect']
const cap = (g: Grade, max: Grade) => (ORDER.indexOf(g) > ORDER.indexOf(max) ? max : g)
const down = (g: Grade) => ORDER[Math.max(0, ORDER.indexOf(g) - 1)]

/** A finished note's grade: time in tune, capped by how centred it was, one lower if played in the same bow. */
export function gradeNote(s: NoteState, reaction = REACTION): Grade {
  let g = gradeFor(noteFraction(s, reaction))
  const m = meanCents(s)
  if (m !== null && Math.abs(m) > CENTRE_GOOD) g = cap(g, 'ok')
  else if (m !== null && Math.abs(m) > CENTRE_PERFECT) g = cap(g, 'good')
  if (s.sameBow && g !== 'miss') g = down(g)
  return g
}

export function gradeFor(fraction: number): Grade {
  if (fraction >= 0.7) return 'perfect'
  if (fraction >= 0.4) return 'good'
  if (fraction >= 0.1) return 'ok'
  return 'miss'
}

/**
 * The fraction a note's grade is based on: time in tune over time under the
 * line, so searching for the note and wrong notes count against it. The
 * first `reaction` seconds are free in wait mode (play mode has its own
 * grace in credit()).
 */
export function noteFraction(s: NoteState, reaction = REACTION) {
  const open = Math.max(s.heard, s.open - reaction)
  return open <= 0 ? 0 : Math.min(1, s.heard / open)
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
  /** Wait mode is holding for a bow change rather than for pitch. */
  waitingForBow = false
  /** Song position of the last bow change heard. */
  lastChange = -Infinity
  /** Bow changes heard during the run. */
  bowChangesHeard = 0

  constructor(song: Song, opts: Options) {
    this.song = song
    this.opts = opts
    this.beat = opts.leadIn ? -opts.leadIn : 0
    this.states = song.notes.map(note => ({
      note, heard: 0, open: 0, found: null, grade: null, done: false, centsSum: 0, centsSq: 0, centsTime: 0,
      needsChange: false, changed: false, sameBow: false, wrongTime: 0, wrong: new Map(), wrongRun: 0, bowWait: 0,
    }))
    // Every sounding note after the first starts a new stroke unless the one before is slurred into it.
    if (opts.bowChanges !== false) {
      let prev: NoteState | null = null
      for (const s of this.states) {
        if (s.note.midi === null) continue
        s.needsChange = prev !== null && !prev.note.token.endsWith('_')
        prev = s
      }
    }
  }

  /** The sounding note before this one. */
  private previous(s: NoteState): NoteState | null {
    const i = this.states.indexOf(s)
    for (let j = i - 1; j >= 0; j--) if (this.states[j].note.midi !== null) return this.states[j]
    return null
  }

  /** Has a bow change been heard for this note yet? Marks it if so. */
  private checkChange(s: NoteState) {
    if (!s.needsChange || s.changed) return true
    const p = this.previous(s)!
    if (this.lastChange >= p.note.start + p.note.dur / 2) s.changed = true
    return s.changed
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
    // A clearly different note: count the time, and count it as one wrong note once it lasts.
    if (midi !== null && Math.abs(midi - s.note.midi!) >= WRONG_NOTE) {
      s.wrongTime += secs
      const before = s.wrongRun
      s.wrongRun += secs
      if (before < WRONG_MIN && s.wrongRun >= WRONG_MIN) {
        const m = Math.round(midi)
        s.wrong.set(m, (s.wrong.get(m) ?? 0) + 1)
      }
    } else {
      s.wrongRun = 0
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
  update(dt: number, midi: number | null, bowChange = false): NoteState[] {
    if (this.finished) return []
    if (bowChange) {
      this.lastChange = this.beat
      this.bowChangesHeard++
    }
    this.waitingForBow = false
    if (this.beat >= 0) this.elapsed += dt
    const step = dt * this.beatsPerSecond
    let next = this.beat + step
    this.matching = false
    this.waiting = false

    if (this.opts.mode === 'wait') {
      const cur = this.current()
      if (cur && !this.checkChange(cur) && this.isMatch(cur.note, midi) && (cur.bowWait += dt) >= BOW_PATIENCE) {
        // In tune, but no bow change heard: move on, marked.
        cur.sameBow = true
        cur.changed = true
      }
      if (cur && !this.checkChange(cur)) {
        // A new stroke: hold until the bow changes. Nothing is counted meanwhile.
        next = this.beat
        this.waiting = true
        this.waitingForBow = true
      } else if (cur) {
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
        // A note is played in the same bow when no change is heard by shortly after it starts.
        if (s.needsChange && !s.sameBow && to > from && !this.checkChange(s)) {
          const grace = Math.min(BOW_GRACE * this.beatsPerSecond, 0.3 * n.dur)
          if (to - n.start >= grace) s.sameBow = true
        }
      }
    }

    // Grade the notes whose end has been reached.
    const graded: NoteState[] = []
    for (const s of this.states) {
      const n = s.note
      if (n.midi === null || s.done || next < n.start + n.dur) continue
      s.done = true
      if (this.opts.mode === 'listen') continue
      s.grade = gradeNote(s, this.opts.mode === 'wait' ? REACTION : 0)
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
    const reaction = this.opts.mode === 'wait' ? REACTION : 0
    const accuracy = graded.length ? graded.reduce((a, s) => a + noteFraction(s, reaction), 0) / graded.length : 0
    const found = sounding.filter(s => s.found !== null)
    const weighted = graded.filter(s => s.centsTime > 0.05)
    const pitchError = weighted.length ? weighted.reduce((a, s) => a + Math.abs(meanCents(s)!), 0) / weighted.length : null
    // Run quality: the average note grade, perfect = 1.
    const quality = graded.length ? graded.reduce((a, s) => a + (s.grade ? POINTS[s.grade] : 0), 0) / (graded.length * POINTS.perfect) : 0
    return {
      score: Math.round(this.score),
      counts,
      notes: sounding.length,
      accuracy,
      quality,
      /** Average distance from the centre of each note, in cents. */
      pitchError,
      bestCombo: this.bestCombo,
      /** Notes that needed a new bow, and those played without one (play mode). */
      bowNotes: sounding.filter(s => s.needsChange).length,
      sameBow: sounding.filter(s => s.sameBow).length,
      /** Times a clearly wrong note was played, and seconds spent on wrong notes. */
      wrongNotes: sounding.reduce((a, s) => a + [...s.wrong.values()].reduce((x, y) => x + y, 0), 0),
      wrongTime: sounding.reduce((a, s) => a + s.wrongTime, 0),
      /** Average seconds to find a note (wait mode). */
      findTime: found.length ? found.reduce((a, s) => a + s.found!, 0) / found.length : 0,
      elapsed: this.elapsed,
    }
  }
}
