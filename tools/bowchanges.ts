// List the bow changes the game would hear in a recording.
//   node tools/bowchanges.ts recordings/<file>.flac
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { BowChangeDetector } from '../src/bowchange.ts'
import { HighPass } from '../src/filter.ts'

const path = process.argv[2]
const wav = path.endsWith('.flac') ? execFileSync('flac', ['-d', '-c', '--silent', path], { maxBuffer: 1 << 30 }) : readFileSync(path)
const rate = wav.readUInt32LE(24)
const at = wav.indexOf('data') + 8
const n = (wav.length - at) / 2
const x = new Float32Array(n)
for (let i = 0; i < n; i++) x[i] = wav.readInt16LE(at + i * 2) / 0x8000
new HighPass(80, rate).process(x)
const d = new BowChangeDetector(rate)
const events: number[] = []
for (let i = 0; i < n; i += 128) events.push(...d.push(x.subarray(i, Math.min(n, i + 128))))
console.log(events.map((t, i) => `${t.toFixed(2)} ${d.depths[i].toFixed(0)}dB`).join('\n'))
