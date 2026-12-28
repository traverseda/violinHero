// Run the game's pitch detector over a Capture or run recording, offline,
// and write a CSV of what it finds every 10 ms. Usage:
//   node tools/analyze-capture.ts recordings/capture-....flac > out.csv
// FLAC is decoded with the flac tool (in shell.nix); WAV is read directly.
import { readFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { detectPitch, PitchSmoother } from '../src/pitch.ts'
import { freqToMidi } from '../src/violin.ts'
import { HighPass } from '../src/filter.ts'

// Options: HPF=<Hz> (0 for none, default 80), MINRMS=<level> (default the detector's).
const hpf = Number(process.env.HPF ?? 80)
const minRms = process.env.MINRMS ? Number(process.env.MINRMS) : undefined

const path = process.argv[2]
const wav = path.endsWith('.flac') ? execFileSync('flac', ['-d', '-c', '--silent', path], { maxBuffer: 1 << 30 }) : readFileSync(path)
const rate = wav.readUInt32LE(24)
const dataAt = wav.indexOf('data') + 8
const n = (wav.length - dataAt) / 2
const x = new Float32Array(n)
for (let i = 0; i < n; i++) x[i] = wav.readInt16LE(dataAt + i * 2) / 0x8000
if (hpf > 0) new HighPass(hpf, rate).process(x)

const log = JSON.parse(readFileSync(path.replace(/\.(wav|flac)$/, '.json'), 'utf8'))
const stepAt = (t: number) => (log.steps ?? []).find((s: any) => t >= s.start && t < (s.end ?? Infinity))?.id ?? ''
const a4 = log.a4 ?? 440
const W = 2048, hop = Math.round(rate / 100)
const smoother = new PitchSmoother(5)
console.log('t,step,rms,hz,clarity,midi,smoothed')
for (let i = 0; i + W <= n; i += hop) {
  const t = (i + W) / rate
  const buf = x.subarray(i, i + W)
  const p = detectPitch(buf, rate, minRms === undefined ? {} : { minRms })
  let s = 0
  for (let k = 0; k < W; k++) s += buf[k] * buf[k]
  const midi = p ? freqToMidi(p.freq, a4) : null
  const sm = smoother.push(midi)
  console.log([t.toFixed(3), stepAt(t), Math.sqrt(s / W).toFixed(5), p?.freq.toFixed(2) ?? '', p?.clarity.toFixed(3) ?? '', midi?.toFixed(3) ?? '', sm?.toFixed(3) ?? ''].join(','))
}
