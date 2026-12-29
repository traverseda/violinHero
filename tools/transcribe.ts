// Run Basic Pitch over a recording and print the notes it finds.
//   node tools/transcribe.ts recordings/<file>.flac|.wav
// For checking how well it hears a violin, outside the browser.
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import * as tf from '@tensorflow/tfjs'
import { BasicPitch, addPitchBendsToNoteEvents, noteFramesToTime, outputToNotesPoly } from '@spotify/basic-pitch'
import { midiToName } from '../src/violin.ts'

const path = process.argv[2]
const wav = path.endsWith('.flac') ? execFileSync('flac', ['-d', '-c', '--silent', path], { maxBuffer: 1 << 30 }) : readFileSync(path)
const rate = wav.readUInt32LE(24), at = wav.indexOf('data') + 8, n = (wav.length - at) / 2
const x = new Float32Array(n)
for (let i = 0; i < n; i++) x[i] = wav.readInt16LE(at + i * 2) / 0x8000

// Basic Pitch wants 22050 Hz mono. Low-pass (a short windowed sinc at 10 kHz), then interpolate.
const OUT = 22050
const taps = 31, fc = 10000 / rate
const h = Array.from({ length: taps }, (_, k) => {
  const m = k - (taps - 1) / 2
  const sinc = m === 0 ? 2 * fc : Math.sin(2 * Math.PI * fc * m) / (Math.PI * m)
  return sinc * (0.54 - 0.46 * Math.cos((2 * Math.PI * k) / (taps - 1)))
})
const y = new Float32Array(Math.floor((n * OUT) / rate))
for (let j = 0; j < y.length; j++) {
  const c = Math.round((j * rate) / OUT)
  let s = 0
  for (let k = 0; k < taps; k++) { const i = c + k - (taps - 1) / 2; if (i >= 0 && i < n) s += x[i] * h[k] }
  y[j] = s
}
// Remove the microphone's DC offset.
const mean = y.reduce((a, b) => a + b, 0) / y.length
for (let j = 0; j < y.length; j++) y[j] -= mean

const dir = 'node_modules/@spotify/basic-pitch/model/'
const json = JSON.parse(readFileSync(dir + 'model.json', 'utf8'))
const bin = readFileSync(dir + json.weightsManifest[0].paths[0])
const model = tf.loadGraphModel(tf.io.fromMemory({
  modelTopology: json.modelTopology, weightSpecs: json.weightsManifest[0].weights,
  weightData: bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.byteLength),
}))
const frames: number[][] = [], onsets: number[][] = [], contours: number[][] = []
const t0 = Date.now()
await new BasicPitch(model).evaluateModel(y, (f, o, c) => { frames.push(...f); onsets.push(...o); contours.push(...c) }, () => {})
const notes = noteFramesToTime(addPitchBendsToNoteEvents(contours, outputToNotesPoly(frames, onsets, 0.5, 0.3, 11)))
  .sort((a, b) => a.startTimeSeconds - b.startTimeSeconds)
console.error(`${notes.length} notes in ${((Date.now() - t0) / 1000).toFixed(1)} s`)
for (const nt of notes) console.log(`${nt.startTimeSeconds.toFixed(2)}\t${nt.durationSeconds.toFixed(2)}\t${midiToName(nt.pitchMidi)}\t${nt.amplitude.toFixed(2)}`)
