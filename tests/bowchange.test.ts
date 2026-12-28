import { test } from 'node:test'
import assert from 'node:assert/strict'
import { BowChangeDetector } from '../src/bowchange.ts'

const SR = 48000

/** A bowed-ish tone whose pitch and level follow the given functions of time. */
function signal(seconds: number, freq: (t: number) => number, level: (t: number) => number) {
  const x = new Float32Array(Math.round(SR * seconds))
  let phase = 0
  for (let i = 0; i < x.length; i++) {
    const t = i / SR
    phase += (2 * Math.PI * freq(t)) / SR
    x[i] = level(t) * (Math.sin(phase) + 0.5 * Math.sin(2 * phase) + 0.3 * Math.sin(3 * phase))
  }
  return x
}

function events(x: Float32Array) {
  const d = new BowChangeDetector(SR)
  const out: number[] = []
  for (let i = 0; i < x.length; i += 128) out.push(...d.push(x.subarray(i, i + 128)))
  return out
}

test('a pitch change within one bow is not a bow change', () => {
  assert.deepEqual(events(signal(2, t => (t < 1 ? 440 : 494), () => 0.05)), [])
})

test('a short dip in the level is a bow change, found at its bottom', () => {
  // 40 ms down to near silence at t = 1 s, as when the bow reverses.
  const e = events(signal(2, () => 440, t => (Math.abs(t - 1) < 0.02 ? 0.002 : 0.05)))
  assert.equal(e.length, 1)
  assert.ok(Math.abs(e[0] - 1) < 0.03, String(e))
})

test('two notes on the same pitch, with a bow change between, are heard as two strokes', () => {
  const e = events(signal(3, () => 440, t => (Math.abs(t - 1) < 0.03 || Math.abs(t - 2) < 0.03 ? 0.001 : 0.05)))
  assert.equal(e.length, 2)
})

test('an uneven stroke (level wobbling 6 dB) is not a bow change', () => {
  assert.deepEqual(events(signal(2, () => 440, t => 0.05 * (1 + 0.5 * Math.sin(t * 2 * Math.PI * 3)))), [])
})

test('a click in a silent room is not a bow change', () => {
  assert.deepEqual(events(signal(2, () => 440, t => (Math.abs(t - 1) < 0.005 ? 0.1 : 0.0005))), [])
})

test('a shaky reversal that dips twice counts once', () => {
  const e = events(signal(2, () => 440, t => (Math.abs(t - 1) < 0.02 || Math.abs(t - 1.12) < 0.02 ? 0.001 : 0.05)))
  assert.equal(e.length, 1)
})
