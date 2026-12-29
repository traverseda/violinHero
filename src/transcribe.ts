// From the notes a transcription model heard to a song the game can play.
// Basic Pitch (import.ts) hears every instrument and some things that are
// not notes at all. This module cleans that up, splits it into tracks you
// can mute, finds the tempo, snaps notes to the beat and writes the song
// format. Pure: notes in, text out.
//
// What a violin recording gave Basic Pitch trouble with, and the rule for it:
// - rumble and room noise heard as very low notes, and squeaks as very high
//   ones: keep the violin's range
// - the violin's strong overtones heard as a quieter note an octave (or an
//   octave and a fifth) above the real one: drop those
// - blips under a tenth of a second: drop

import { HIGHEST, LOWEST, midiToName } from './violin.ts'

export type RawNote = { start: number; dur: number; midi: number; amp: number }

const overlap = (a: RawNote, b: RawNote) => Math.max(0, Math.min(a.start + a.dur, b.start + b.dur) - Math.max(a.start, b.start))

/** The octave shift (in semitones) that puts the most notes in first position. */
export function autoTranspose(notes: RawNote[]) {
  let best = 0, bestN = -1
  for (const k of [0, 12, -12, 24, -24]) {
    const n = notes.filter(x => x.midi + k >= LOWEST && x.midi + k <= HIGHEST).length
    if (n > bestN) { best = k; bestN = n }
  }
  return best
}

export type CleanOptions = {
  transpose: number
  /** Seconds. */
  minDur: number
  /** 0–1, the model's confidence. */
  minAmp: number
}

export const CLEAN_DEFAULTS: CleanOptions = { transpose: 0, minDur: 0.1, minAmp: 0.3 }

/** Transpose, keep first position, drop blips and overtone ghosts. */
export function clean(notes: RawNote[], o: CleanOptions = CLEAN_DEFAULTS): RawNote[] {
  const kept = notes
    .map(n => ({ ...n, midi: n.midi + o.transpose }))
    .filter(n => n.midi >= LOWEST && n.midi <= HIGHEST && n.dur >= o.minDur && n.amp >= o.minAmp)
  return kept.filter(n => !kept.some(m =>
    m !== n && [12, 19, 24].includes(n.midi - m.midi) && overlap(n, m) >= 0.5 * n.dur && n.amp <= m.amp * 1.15))
}

/**
 * Two tracks: the top line (the highest note sounding at each moment, which
 * is usually the violin's melody) and everything below it. A note is in the
 * top line unless higher notes cover most of it.
 */
export function splitTracks(notes: RawNote[]) {
  const top: RawNote[] = [], below: RawNote[] = []
  for (const n of notes) {
    // How much of it higher notes cover, together (they rarely overlap each other).
    const covered = notes.reduce((t, m) => (m.midi > n.midi ? t + overlap(n, m) : t), 0)
    ;(covered > 0.5 * n.dur ? below : top).push(n)
  }
  return { top, below }
}

/** One note at a time: where notes overlap, the earlier one ends when the next starts. */
export function monophonic(notes: RawNote[]): RawNote[] {
  const s = notes.slice().sort((a, b) => a.start - b.start || b.midi - a.midi)
  const out: RawNote[] = []
  for (const n of s) {
    const prev = out.at(-1)
    if (prev && n.start < prev.start + 0.03) continue // two notes starting together: keep the higher
    if (prev && prev.start + prev.dur > n.start) prev.dur = n.start - prev.start
    out.push({ ...n })
  }
  return out
}

/**
 * A bow wobble or a scratch can split one held note in two: a short piece
 * and the rest, at the same pitch, with almost no gap. Join those: two
 * neighbours on the same pitch, at most `maxGap` apart, when either is
 * shorter than `shortest` seconds. Longer repeats are real repeated notes.
 */
export function joinFragments(notes: RawNote[], shortest = 0.25, maxGap = 0.08): RawNote[] {
  const out: RawNote[] = []
  for (const n of monophonic(notes)) {
    const prev = out.at(-1)
    const gap = prev ? n.start - (prev.start + prev.dur) : Infinity
    if (prev && prev.midi === n.midi && gap <= maxGap && (prev.dur < shortest || n.dur < shortest)) {
      prev.dur = n.start + n.dur - prev.start
      prev.amp = Math.max(prev.amp, n.amp)
    } else out.push({ ...n })
  }
  return out
}

export type Tempo = { bpm: number; /** Seconds: when a beat falls. */ phase: number }

/**
 * The tempo whose beats line up best with the note starts. Each candidate
 * BPM is scored by how tightly the onsets cluster on its beat (the length of
 * the mean of e^(2πi·t/period)), with a mild preference for 60–140 BPM, since
 * half and double the true tempo also line up.
 */
export function estimateTempo(onsets: number[], lo = 50, hi = 180): Tempo {
  let best = { score: -1, bpm: 100, phase: 0 }
  if (!onsets.length) return { bpm: 100, phase: 0 }
  for (let bpm = lo; bpm <= hi; bpm += 0.5) {
    const period = 60 / bpm
    let re = 0, im = 0
    for (const t of onsets) {
      const a = (2 * Math.PI * t) / period
      re += Math.cos(a)
      im += Math.sin(a)
    }
    const fit = Math.hypot(re, im) / onsets.length
    const prior = Math.exp(-(Math.log2(bpm / 100) ** 2) / (2 * 0.6 ** 2))
    const score = fit * prior
    if (score > best.score) {
      const angle = Math.atan2(im, re)
      const phase = (((angle / (2 * Math.PI)) * period) % period + period) % period
      best = { score, bpm, phase }
    }
  }
  return { bpm: best.bpm, phase: best.phase }
}

export type QNote = { midi: number | null; beat: number; dur: number }

export type QuantizeOptions = Tempo & {
  /** Smallest note value, in beats. */
  grid: number
}

/** Snap a one-voice line to the beat. Gaps become rests. Beat 0 is the beat at or before the first note. */
export function quantize(notes: RawNote[], o: QuantizeOptions): QNote[] {
  const period = 60 / o.bpm
  const toBeat = (t: number) => (t - o.phase) / period
  const snap = (b: number) => Math.round(b / o.grid) * o.grid
  const mono = monophonic(notes)
  if (!mono.length) return []
  const origin = Math.floor(snap(toBeat(mono[0].start)))
  const out: QNote[] = []
  let end = snap(toBeat(mono[0].start)) - origin
  for (const n of mono) {
    let b = snap(toBeat(n.start)) - origin
    let e = snap(toBeat(n.start + n.dur)) - origin
    if (b < end) b = end // snapped onto the previous note: start after it
    if (e <= b) e = b + o.grid
    if (b > end + 1e-9) out.push({ midi: null, beat: end, dur: b - end })
    out.push({ midi: n.midi, beat: b, dur: e - b })
    end = e
  }
  return out
}

const fmt = (x: number) => String(+x.toFixed(3))

/**
 * The song file. Bars are `meter` beats from beat 0 shifted by `downbeat`;
 * the first bar may be a pickup. A note that crosses a bar line is split
 * there and slurred into its second half.
 */
export function toSongText(q: QNote[], o: { title: string; bpm: number; meter: number; downbeat?: number; source?: string }) {
  const meter = o.meter, down = o.downbeat ?? 0
  const tokens: string[] = []
  if (q.length) {
    const first = q[0].beat
    // The bar line after the first note's start.
    let nextBar = Math.floor((first - down) / meter) * meter + down + meter
    if (nextBar - first < 1e-9) nextBar += meter
    for (const n of q) {
      let b = n.beat, left = n.dur
      while (left > 1e-9) {
        const piece = Math.min(left, nextBar - b)
        left -= piece
        const name = n.midi === null ? 'r' : midiToName(n.midi)
        tokens.push(name + (Math.abs(piece - 1) < 1e-9 ? '' : ':' + fmt(piece)) + (left > 1e-9 && n.midi !== null ? '_' : ''))
        b += piece
        if (nextBar - b < 1e-9) {
          tokens.push('|')
          nextBar += meter
        }
      }
    }
  }
  while (tokens.at(-1) === '|') tokens.pop()
  // Lines of four bars, for reading.
  const lines: string[] = []
  let line: string[] = [], bars = 0
  for (const t of tokens) {
    line.push(t)
    if (t === '|' && ++bars % 4 === 0) { lines.push(line.join(' ')); line = [] }
  }
  if (line.length) lines.push(line.join(' '))
  return `title: ${o.title}
tempo: ${fmt(o.bpm)}
meter: ${meter}
# Transcribed${o.source ? ` from ${o.source}` : ''} with Basic Pitch. Check it by ear: timing and repeated notes need a human.
---
${lines.join('\n')}
`
}
