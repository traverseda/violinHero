// The song format and its parser. A song is a small text file:
//
//   title: Ode to Joy
//   tempo: 96
//   meter: 4
//   ---
//   F#4 F#4 G4 A4 | A4 G4 F#4 E4 | D4 D4 E4 F#4 | F#4:1.5 E4:0.5 E4:2
//
// Each token is a note name with an optional duration in beats (default 1).
// `r` is a rest. A trailing `_` slurs the note into the next one, so both are
// played in the same bow. `@4` asks for the 4th finger instead of an open
// string (A4@4 is played on the D string). `|` marks a bar line and is
// checked against the meter. A `#` at the start of a line or after a space starts a comment.

import { fingeringFor, nameToMidi, type Fingering } from './violin.ts'

export type Bow = 'down' | 'up'

export type Note = {
  /** null for a rest */
  midi: number | null
  /** Start, in beats from the beginning of the song. */
  start: number
  /** Length in beats. */
  dur: number
  fingering: Fingering | null
  bow: Bow
  /** Where on the bow the stroke is at the start and end of this note: 0 = frog, 1 = tip. */
  bowFrom: number
  bowTo: number
  /** Source token, for messages. */
  token: string
}

export type Song = {
  id: string
  title: string
  tempo: number
  /** Beats per bar. */
  meter: number
  notes: Note[]
  /** Total length in beats. */
  length: number
}

export class SongError extends Error {}

// A comment is a # at the start of a line or after a space; C#5 is a note.
const COMMENT = /(^|\s)#.*/
const TOKEN = /^([A-Ga-g][#b]?-?\d|r)(?::(\d+(?:\.\d+)?|\d*\.\d+))?(?:@([0-4]))?(_)?$/

export function parseSong(text: string, id = 'custom'): Song {
  const [head, body] = text.includes('\n---') ? splitOnce(text, /\n---[^\n]*\n?/) : ['', text]
  const meta: Record<string, string> = {}
  for (const line of head.split('\n')) {
    const m = /^\s*(\w+)\s*:\s*(.*?)\s*$/.exec(line.replace(COMMENT, ''))
    if (m) meta[m[1].toLowerCase()] = m[2]
  }
  const tempo = Number(meta.tempo ?? 90)
  const meter = Number(meta.meter ?? 4)
  if (!(tempo > 0)) throw new SongError(`tempo must be a positive number, got "${meta.tempo}"`)
  if (!(meter > 0)) throw new SongError(`meter must be a positive number of beats, got "${meta.meter}"`)

  const notes: Note[] = []
  let beat = 0
  let barStart = 0
  let bar = 1
  let slurIn = false
  let bow: Bow = 'up' // flipped to down for the first stroke

  const tokens = body.split('\n').flatMap((line, i) =>
    line.replace(COMMENT, '').split(/\s+/).filter(Boolean).map(t => ({ t, line: i + 1 })))

  for (const { t, line } of tokens) {
    const where = `line ${line}, bar ${bar}, "${t}"`
    if (t === '|') {
      const len = beat - barStart
      // The first bar may be a pickup.
      if (bar > 1 && Math.abs(len - meter) > 1e-6)
        throw new SongError(`${where}: bar ${bar} has ${len} beats, the meter is ${meter}`)
      barStart = beat
      bar++
      continue
    }
    const m = TOKEN.exec(t)
    if (!m) throw new SongError(`${where}: not a note. Write e.g. A4, F#5:2, r:1, E5_ or A4@4`)
    const dur = m[2] === undefined ? 1 : Number(m[2])
    if (!(dur > 0)) throw new SongError(`${where}: duration must be positive`)

    if (m[1] === 'r') {
      if (slurIn) throw new SongError(`${where}: cannot slur into a rest`)
      notes.push({ midi: null, start: beat, dur, fingering: null, bow, bowFrom: 0, bowTo: 0, token: t })
      beat += dur
      continue
    }
    const midi = nameToMidi(m[1])!
    const finger = m[3] === undefined ? undefined : Number(m[3])
    const fingering = fingeringFor(midi, finger)
    if (!fingering)
      throw new SongError(finger === undefined
        ? `${where}: out of first position (G3 to B5)`
        : `${where}: cannot be played with finger ${finger} in first position`)
    if (!slurIn) bow = bow === 'down' ? 'up' : 'down'
    notes.push({ midi, start: beat, dur, fingering, bow, bowFrom: 0, bowTo: 0, token: t })
    beat += dur
    slurIn = m[4] === '_'
  }
  if (slurIn) throw new SongError('the last note is slurred into nothing')
  if (!notes.some(n => n.midi !== null)) throw new SongError('the song has no notes')

  planBow(notes)
  return { id, title: meta.title || id, tempo, meter, notes, length: beat }
}

function splitOnce(text: string, sep: RegExp): [string, string] {
  const m = sep.exec(text)!
  return [text.slice(0, m.index), text.slice(m.index + m[0].length)]
}

/**
 * Decide how much bow each stroke uses. Longer strokes use more bow; each
 * stroke starts where the last one ended, and a stroke that would run off
 * the end of the bow is shifted back so it fits. This is a guide for a
 * beginner, not an editorial bowing.
 */
export function planBow(notes: Note[]) {
  let pos = 0.15
  for (let i = 0; i < notes.length;) {
    if (notes[i].midi === null) { i++; continue }
    let j = i
    // A slur (a token ending in _) keeps the next note in the same stroke.
    while (j + 1 < notes.length && notes[j].token.endsWith('_')) j++
    const stroke = notes.slice(i, j + 1)
    const beats = stroke.reduce((s, n) => s + n.dur, 0)
    const travel = Math.min(0.85, 0.2 + 0.2 * beats)
    const dir = notes[i].bow === 'down' ? 1 : -1
    let from = pos
    if (from + dir * travel > 0.95) from = 0.95 - travel
    if (from + dir * travel < 0.05) from = 0.05 + travel
    let p = from
    for (const n of stroke) {
      n.bowFrom = p
      p += dir * travel * (n.dur / beats)
      n.bowTo = p
    }
    pos = p
    i = j + 1
  }
}

