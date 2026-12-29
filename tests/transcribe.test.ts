import { test } from 'node:test'
import assert from 'node:assert/strict'
import { autoTranspose, clean, joinFragments, estimateTempo, quantize, splitTracks, toSongText, type RawNote } from '../src/transcribe.ts'
import { parseSong } from '../src/song.ts'

// D major scale at 90 BPM, one beat each, starting at 1.3 s, played a little unevenly.
const P = 60 / 90
const jitter = [0, 0.02, -0.03, 0.01, -0.02, 0.03, 0, -0.01]
const scale = [62, 64, 66, 67, 69, 71, 73, 74].map((midi, i): RawNote => ({ start: 1.3 + i * P + jitter[i], dur: P * 0.9, midi, amp: 0.7 }))

test('clean drops rumble, squeaks, blips and overtone ghosts, and keeps the notes', () => {
  const junk: RawNote[] = [
    { start: 2, dur: 0.3, midi: 34, amp: 0.4 }, // rumble (A#1)
    { start: 3, dur: 0.2, midi: 96, amp: 0.4 }, // squeak (C7)
    { start: 1.3, dur: P * 0.8, midi: 74, amp: 0.4 }, // the D4's octave, quieter
    { start: 4, dur: 0.05, midi: 69, amp: 0.8 }, // blip
  ]
  const c = clean([...scale, ...junk])
  assert.deepEqual(c.map(n => n.midi).sort(), scale.map(n => n.midi).sort())
})

test('a real octave leap is not an overtone', () => {
  const leap: RawNote[] = [{ start: 0, dur: 1, midi: 62, amp: 0.6 }, { start: 1, dur: 1, midi: 74, amp: 0.6 }]
  assert.equal(clean(leap).length, 2)
})

test('the top line is the melody; an accompaniment below it is its own track', () => {
  const piano = [50, 54, 57].map((midi, i): RawNote => ({ start: 1.3 + i * 2 * P, dur: 2 * P, midi, amp: 0.6 }))
  const { top, below } = splitTracks([...scale, ...piano])
  assert.deepEqual(top.map(n => n.midi), scale.map(n => n.midi))
  assert.equal(below.length, 3)
})

test('the tempo is found from the note starts', () => {
  const t = estimateTempo(scale.map(n => n.start))
  assert.ok(Math.abs(t.bpm - 90) <= 1, String(t.bpm))
  const beat = 60 / t.bpm
  const off = ((1.3 - t.phase) / beat) % 1
  assert.ok(Math.min(off, 1 - off) < 0.1, `phase ${t.phase}`)
})

test('notes snap to the beat, gaps become rests, and the result is a song the game can play', () => {
  const withGap = scale.filter((_, i) => i !== 3) // a beat's rest where G4 was
  const q = quantize(withGap, { bpm: 90, phase: 1.3 % P, grid: 0.5 })
  assert.deepEqual(q.map(n => [n.midi, n.beat, n.dur]), [
    [62, 0, 1], [64, 1, 1], [66, 2, 1], [null, 3, 1], [69, 4, 1], [71, 5, 1], [73, 6, 1], [74, 7, 1],
  ])
  const text = toSongText(q, { title: 'Scale', bpm: 90, meter: 4 })
  assert.match(text, /D4 E4 F#4 r \| A4 B4 C#5 D5/)
  const song = parseSong(text)
  assert.equal(song.notes.filter(n => n.midi !== null).length, 7)
})

test('a note across a bar line is split and slurred, and a pickup is allowed', () => {
  const q = [{ midi: 69, beat: 3, dur: 1 }, { midi: 71, beat: 4, dur: 2 }, { midi: 73, beat: 6, dur: 4 }]
  const text = toSongText(q, { title: 'T', bpm: 60, meter: 4 })
  assert.match(text, /A4 \| B4:2 C#5:2_ \| C#5:2/)
  assert.doesNotThrow(() => parseSong(text))
})

test('a held note split by a bow wobble is joined; real repeated notes are not', () => {
  const notes: RawNote[] = [
    { start: 0, dur: 0.15, midi: 62, amp: 0.6 }, { start: 0.17, dur: 1.2, midi: 62, amp: 0.7 }, // one D, nicked
    { start: 1.4, dur: 0.5, midi: 62, amp: 0.7 }, { start: 1.95, dur: 0.5, midi: 62, amp: 0.7 }, // two real Ds
  ]
  const j = joinFragments(notes)
  assert.equal(j.length, 3)
  assert.ok(Math.abs(j[0].dur - 1.37) < 1e-9)
  assert.equal(joinFragments(notes, 0).length, 4) // off
})

test('notes an octave too low are moved into first position', () => {
  assert.equal(autoTranspose(scale.map(n => ({ ...n, midi: n.midi - 12 }))), 12)
  assert.equal(autoTranspose(scale), 0)
})
