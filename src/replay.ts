// A replay of a run: what you played, sampled 20 times a second, next to
// what the song wanted at that moment. Kept in the browser (the last few
// runs), so you can go back over a run as a "diff" against the song: where
// you were in tune, out of tune, on the wrong note, or still looking.
// No audio is kept, only pitch: playback resynthesises it.
//
// Pure: no DOM or audio. replayView.ts draws and plays it.

import { REACTION, WRONG_MIN, WRONG_NOTE, type Session } from './session.ts'
import type { Store } from './history.ts'

/** Seconds between samples. */
export const STEP = 0.05

export type Replay = {
  v: 1
  /** ISO time the run finished: matches its history entry. */
  date: string
  song: string
  title: string
  mode: string
  speed: number
  tolerance: number
  /** The song's sounding notes: [midi, start beat, length in beats]. */
  notes: [number, number, number][]
  /** Per sample: index into `notes` of the note under the line, or -1. */
  target: number[]
  /** Per sample: the pitch heard, in hundredths of a semitone (MIDI × 100), or null for silence. */
  heard: (number | null)[]
}

export class ReplayRecorder {
  private replay: Replay
  private index = new Map<object, number>()
  private carry = 0

  constructor(session: Session) {
    const sounding = session.states.filter(s => s.note.midi !== null)
    sounding.forEach((s, i) => this.index.set(s, i))
    this.replay = {
      v: 1, date: '', song: session.song.id, title: session.song.title, mode: session.opts.mode,
      speed: session.opts.speed, tolerance: session.opts.tolerance,
      notes: sounding.map(s => [s.note.midi!, s.note.start, s.note.dur]),
      target: [], heard: [],
    }
  }

  /** Call once a frame while the run is going, after session.update. The count-in is skipped. */
  push(dt: number, heard: number | null, session: Session) {
    if (session.beat < 0) return
    this.carry += dt
    while (this.carry >= STEP) {
      this.carry -= STEP
      const cur = session.current()
      this.replay.target.push(cur ? this.index.get(cur) ?? -1 : -1)
      this.replay.heard.push(heard === null ? null : Math.round(heard * 100))
    }
  }

  get seconds() {
    return this.replay.target.length * STEP
  }

  finish(date = new Date().toISOString()): Replay {
    return { ...this.replay, date }
  }
}

/** What a sample shows, against the note the song wanted then. */
export type Kind = 'tune' | 'off' | 'wrong' | 'silent' | 'rest'

export function kindAt(r: Replay, i: number): Kind {
  const t = r.target[i], h = r.heard[i]
  if (t < 0) return 'rest'
  if (h === null) return 'silent'
  const d = Math.abs(h / 100 - r.notes[t][0])
  return d * 100 <= r.tolerance ? 'tune' : d < WRONG_NOTE ? 'off' : 'wrong'
}

export type Mistake = {
  /** Seconds from the start of the run. */
  t: number
  dur: number
  /** `late`: still playing the note before when this one came. */
  kind: 'wrong' | 'late' | 'flat' | 'sharp' | 'searching'
  /** Index into replay.notes. */
  note: number
  wanted: number
  /** What was played: the commonest semitone for a wrong note, the mean pitch for out of tune. */
  played: number | null
}

/**
 * The list of things that went wrong, in order: each wrong note, each
 * stretch out of tune, and each wait for a note to start. Short blips are
 * left out: a wrong note shorter than WRONG_MIN (sliding through it), out
 * of tune for under 0.25 s, or silence within the time to react.
 */
export function mistakes(r: Replay): Mistake[] {
  const out: Mistake[] = []
  let i = 0
  while (i < r.target.length) {
    const t = r.target[i]
    const kind = mistakeKind(r, i)
    if (t < 0 || kind === null) { i++; continue }
    let j = i
    const pitches: number[] = []
    while (j < r.target.length && r.target[j] === t && mistakeKind(r, j) === kind) {
      if (r.heard[j] !== null) pitches.push(r.heard[j]! / 100)
      j++
    }
    const dur = (j - i) * STEP
    const min = kind === 'wrong' ? WRONG_MIN : kind === 'searching' ? REACTION + 0.2 : 0.25
    if (dur >= min - 1e-9) {
      let played: number | null = null
      if (kind === 'wrong') played = mode(pitches.map(Math.round))
      else if (pitches.length) played = pitches.reduce((a, b) => a + b, 0) / pitches.length
      const atStart = i === 0 || r.target[i - 1] !== t
      const late = kind === 'wrong' && atStart && t > 0 && played === r.notes[t - 1][0]
      out.push({ t: i * STEP, dur, kind: late ? 'late' : kind, note: t, wanted: r.notes[t][0], played })
    }
    i = j
  }
  return out
}

function mistakeKind(r: Replay, i: number): Mistake['kind'] | null {
  const k = kindAt(r, i)
  if (k === 'wrong') return 'wrong'
  if (k === 'off') return r.heard[i]! / 100 < r.notes[r.target[i]][0] ? 'flat' : 'sharp'
  // Silence counts as looking for the note only before the note was first found.
  if (k === 'silent' && !foundBefore(r, i)) return 'searching'
  return null
}

function foundBefore(r: Replay, i: number) {
  const t = r.target[i]
  for (let j = i - 1; j >= 0 && r.target[j] === t; j--) if (kindAt(r, j) === 'tune') return true
  return false
}

function mode(xs: number[]) {
  const n = new Map<number, number>()
  for (const x of xs) n.set(x, (n.get(x) ?? 0) + 1)
  return [...n].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null
}

/** Fractions of the run's time in each kind, rests left out. */
export function breakdown(r: Replay) {
  const counts = { tune: 0, off: 0, wrong: 0, silent: 0 }
  for (let i = 0; i < r.target.length; i++) {
    const k = kindAt(r, i)
    if (k !== 'rest') counts[k]++
  }
  const total = counts.tune + counts.off + counts.wrong + counts.silent || 1
  return { tune: counts.tune / total, off: counts.off / total, wrong: counts.wrong / total, silent: counts.silent / total }
}

// ------------------------------------------------------------ storage

const KEY = 'violinhero.replays'
/** Replays kept. At 20 samples a second a minute of playing is about 15 kB. */
export const KEEP = 25

export function loadReplays(store: Store): Replay[] {
  try {
    const r = JSON.parse(store.getItem(KEY) ?? '[]')
    return Array.isArray(r) ? r.filter(x => x?.v === 1) : []
  } catch {
    return []
  }
}

/** Keep the newest KEEP replays; if the browser's storage is full, drop the oldest until it fits. */
export function saveReplay(store: Store, replay: Replay) {
  const all = [...loadReplays(store), replay].slice(-KEEP)
  while (all.length) {
    try {
      store.setItem(KEY, JSON.stringify(all))
      return all
    } catch {
      all.shift()
    }
  }
  return all
}

/**
 * How you have tended to play each note of a song, from your earlier
 * replays of it: the mean cents off, over the time you were near the note
 * (wrong notes left out). Only replays of the same notes count, so editing
 * a song does not misplace them. Null where there is too little to go on.
 */
export function tendencies(replays: Replay[], song: string, notes: number[], runs = 3): (number | null)[] {
  const same = replays.filter(r => r.song === song && r.notes.length === notes.length && r.notes.every((n, i) => n[0] === notes[i])).slice(-runs)
  const sum = notes.map(() => 0), n = notes.map(() => 0)
  for (const r of same)
    for (let i = 0; i < r.target.length; i++) {
      const t = r.target[i], h = r.heard[i]
      if (t < 0 || h === null) continue
      const d = h / 100 - notes[t]
      if (Math.abs(d) >= WRONG_NOTE) continue
      sum[t] += d * 100
      n[t]++
    }
  // Half a second of playing, at least.
  return notes.map((_, i) => (n[i] >= 10 ? sum[i] / n[i] : null))
}
