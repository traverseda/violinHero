import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PitchSmoother, detectPitch } from '../src/pitch.ts'
import { midiToFreq, freqToMidi, LOWEST, HIGHEST } from '../src/violin.ts'

const SR = 48000

/** A bowed-string-like tone: a sawtooth's harmonics, with a weak fundamental for good measure. */
function tone(freq: number, n = 2048, fundamental = 0.5) {
  const buf = new Float32Array(n)
  for (let k = 1; k * freq < SR / 2; k++) {
    const amp = (k === 1 ? fundamental : 1) / k
    for (let i = 0; i < n; i++) buf[i] += amp * Math.sin((2 * Math.PI * k * freq * i) / SR + k)
  }
  for (let i = 0; i < n; i++) buf[i] *= 0.2
  return buf
}

test('every first-position note is found within 5 cents', () => {
  for (let midi = LOWEST; midi <= HIGHEST; midi++) {
    const p = detectPitch(tone(midiToFreq(midi)), SR)
    assert.ok(p, `no pitch for ${midi}`)
    const cents = (freqToMidi(p.freq) - midi) * 100
    assert.ok(Math.abs(cents) < 5, `midi ${midi}: off by ${cents.toFixed(1)} cents`)
  }
})

test('a slightly sharp note reads sharp', () => {
  const p = detectPitch(tone(midiToFreq(69.2)), SR)!
  assert.ok(Math.abs(freqToMidi(p.freq) - 69.2) < 0.03)
})

test('silence and noise give no pitch', () => {
  assert.equal(detectPitch(new Float32Array(2048), SR), null)
  let seed = 1
  const noise = new Float32Array(2048).map(() => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 0.5)
  assert.equal(detectPitch(noise, SR), null)
})

test('a DC offset does not stop detection once high-passed', async () => {
  const { HighPass } = await import('../src/filter.ts')
  const x = tone(midiToFreq(62), SR * 0.2)
  for (let i = 0; i < x.length; i++) x[i] = x[i] * 0.05 - 0.1 // quiet violin, big offset
  new HighPass(80, SR).process(x)
  const p = detectPitch(x.subarray(x.length - 2048), SR)!
  assert.ok(Math.abs(freqToMidi(p.freq) - 62) < 0.05)
})

test('octave jumps mid-note are folded back', () => {
  const s = new PitchSmoother(5)
  const out = [69.9, 69.9, 69.9, 81.9, 82.0, 81.9, 69.9].map(m => s.push(m))
  assert.ok(out.every(m => m === null || Math.abs(m - 69.9) < 0.2), String(out))
})

test('a real octave leap is believed once it holds', () => {
  const s = new PitchSmoother(5)
  for (let i = 0; i < 10; i++) s.push(62)
  let out: number | null = null
  for (let i = 0; i < 20; i++) out = s.push(74)
  assert.equal(out, 74)
})

test('nothing above first position is reported', () => {
  // E6 is the second harmonic of the open E; the detector must not pick it.
  const p = detectPitch(tone(midiToFreq(88)), SR)
  assert.ok(p === null || freqToMidi(p.freq) < 84)
})

test('the smoother ignores a single wrong frame', () => {
  const s = new PitchSmoother(5)
  for (const m of [69, 69, 81, 69, 69]) s.push(m)
  assert.equal(s.push(69), 69)
  const t = new PitchSmoother(5)
  t.push(null); t.push(null); t.push(null)
  assert.equal(t.push(69), null)
})
