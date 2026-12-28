import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fingerOffsetMm, fingeringFor, midiToName, nameToMidi, stopFraction, wrongNoteHint } from '../src/violin.ts'

test('note names round-trip', () => {
  for (const n of ['G3', 'C#5', 'A4', 'B5']) assert.equal(midiToName(nameToMidi(n)!), n)
  assert.equal(nameToMidi('Bb4'), nameToMidi('A#4'))
  assert.equal(nameToMidi('H4'), null)
})

test('first-position fingerings a teacher would give', () => {
  const f = (n: string, finger?: number) => {
    const r = fingeringFor(nameToMidi(n)!, finger)
    return r && `${'GDAE'[r.string]} ${r.label}`
  }
  assert.equal(f('G3'), 'G open')
  assert.equal(f('B3'), 'G high 2')
  assert.equal(f('D4'), 'D open') // not 4th finger on G
  assert.equal(f('F#4'), 'D high 2')
  assert.equal(f('F4'), 'D low 2')
  assert.equal(f('C5'), 'A low 2')
  assert.equal(f('G5'), 'E low 2')
  assert.equal(f('B5'), 'E 4')
  assert.equal(f('A4', 4), 'D 4')
  assert.equal(f('C6'), null)
  assert.equal(f('F3'), null)
  assert.equal(f('B4', 4), null)
})

test('stop positions follow the equal-tempered string', () => {
  assert.equal(stopFraction(0), 0)
  assert.ok(Math.abs(stopFraction(12) - 0.5) < 1e-12) // the octave is half the string
  assert.ok(stopFraction(2) < stopFraction(4))
})

test('pitch error maps to finger distance', () => {
  // 10 cents sharp at the first finger is about 1.7 mm towards the bridge.
  const mm = fingerOffsetMm(2.1, 2)
  assert.ok(mm > 1.6 && mm < 1.8, String(mm))
  assert.ok(fingerOffsetMm(4.9, 5) < 0) // flat: too close to the scroll
  assert.equal(fingerOffsetMm(3, 3), 0)
  // The same pitch error is a smaller distance further up the string.
  assert.ok(fingerOffsetMm(7.1, 7) < fingerOffsetMm(2.1, 2))
})

test('a wrong note is explained by string or by finger', () => {
  const g = fingeringFor(55)! // open G
  assert.equal(wrongNoteHint(62, g), 'That is the D string: raise your bow arm to the G')
  const e = fingeringFor(76)!
  assert.equal(wrongNoteHint(69, e), 'That is the A string: lower your bow arm to the E')
  const cs = fingeringFor(73)! // C#5, high 2 on A
  assert.equal(wrongNoteHint(72, cs), 'You are playing C5 (low 2 on A), a little low')
})
