import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { SongError, parseSong } from '../src/song.ts'

test('every bundled song parses', () => {
  for (const f of readdirSync('songs').filter(f => f.endsWith('.song'))) {
    const song = parseSong(readFileSync('songs/' + f, 'utf8'), f)
    assert.ok(song.notes.length > 0, f)
  }
})

test('header, durations, rests and bars', () => {
  const s = parseSong('title: T\ntempo: 120\nmeter: 3\n---\nA4:2 B4 | r C#5:0.5 D5:1.5 |')
  assert.equal(s.title, 'T')
  assert.equal(s.tempo, 120)
  assert.deepEqual(s.notes.map(n => [n.midi, n.start, n.dur]), [[69, 0, 2], [71, 2, 1], [null, 3, 1], [73, 4, 0.5], [74, 4.5, 1.5]])
  assert.equal(s.length, 6)
})

test('bows alternate, slurs keep the bow', () => {
  const s = parseSong('A4 B4_ C#5 D5 | r E5:3 |', 'x')
  const bows = s.notes.filter(n => n.midi !== null).map(n => n.bow)
  assert.deepEqual(bows, ['down', 'up', 'up', 'down', 'up'])
})

test('bow plan stays on the bow and moves the right way', () => {
  const s = parseSong('A4:4 A4:4 A4 A4 A4 A4 | A4:0.5_ B4:0.5_ C#5:0.5_ D5:0.5 A4:2 |')
  for (const n of s.notes) {
    assert.ok(n.bowFrom >= 0.05 - 1e-9 && n.bowFrom <= 0.95 + 1e-9)
    assert.ok(n.bowTo >= 0.05 - 1e-9 && n.bowTo <= 0.95 + 1e-9)
    assert.equal(Math.sign(n.bowTo - n.bowFrom), n.bow === 'down' ? 1 : -1)
  }
  // A slurred stroke is continuous.
  const [a, b] = s.notes.slice(6, 8)
  assert.equal(a.bowTo, b.bowFrom)
})

test('a pickup bar is allowed, a short bar later is not', () => {
  parseSong('meter: 3\n---\nA3 | D4:3 |')
  assert.throws(() => parseSong('meter: 3\n---\nA3 | D4:2 | D4:3 |'), /bar 2 has 2 beats/)
})

test('errors say where and what', () => {
  assert.throws(() => parseSong('A4 Q4'), (e: unknown) => e instanceof SongError && /"Q4"/.test(e.message))
  assert.throws(() => parseSong('C6'), /out of first position/)
  assert.throws(() => parseSong('A4_'), /slurred into nothing/)
  assert.throws(() => parseSong('B4@4'), /finger 4/)
})
