import { test } from 'node:test'
import assert from 'node:assert/strict'
import { HOLD, Tuner, nearestString } from '../src/tuner.ts'
import { freqToMidi, midiToFreq } from '../src/violin.ts'

test('nearest open string', () => {
  assert.equal(nearestString(55.3), 0)
  assert.equal(nearestString(61), 1)
  assert.equal(nearestString(70), 2)
  assert.equal(nearestString(80), 3)
})

test('a flat A is told to tighten, a sharp one to loosen, and the tool depends on how far', () => {
  const t = new Tuner()
  assert.match(t.update(0.016, 69 - 0.5)!.advice, /tighten with the peg/)
  const u = new Tuner()
  assert.match(u.update(0.016, 69 + 0.1)!.advice, /loosen with the fine tuner/)
})

test('a string is ticked off after being held in tune', () => {
  const t = new Tuner()
  for (let s = 0; s < HOLD - 0.1; s += 0.016) t.update(0.016, 62.02)
  assert.equal(t.done[1], false)
  for (let s = 0; s < 0.2; s += 0.016) t.update(0.016, 62.02)
  assert.equal(t.done[1], true)
  assert.deepEqual(t.done, [false, true, false, false])
})

test('a locked string reads against that string', () => {
  const t = new Tuner()
  t.locked = 0
  const r = t.update(0.016, 62)!
  assert.equal(r.string, 0)
  assert.equal(Math.round(r.cents), 700)
})

test('A4 calibration moves every pitch', () => {
  assert.equal(midiToFreq(69, 442), 442)
  assert.ok(Math.abs(freqToMidi(442, 442) - 69) < 1e-12)
  assert.ok(Math.abs(freqToMidi(440, 442) - 69 + 0.0785) < 0.001) // 440 Hz is ~8 cents flat of A=442
})

test('the tuner remembers where each string was left', () => {
  const t = new Tuner()
  for (let i = 0; i < 60; i++) t.update(0.016, 69 - 0.03)
  t.update(0.016, null)
  assert.ok(Math.abs(t.measured[2] + 3) < 0.5)
  assert.equal(t.measured[0], 0)
})
