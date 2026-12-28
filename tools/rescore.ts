// Replay a recorded run's frames through the current scoring, to see what
// a change to the rules does to a real performance.
//   node tools/rescore.ts recordings/run-....json [replay.json]
// With a second argument, also writes the run as a replay (the format the
// game keeps in the browser under violinhero.replays).
// BOWS=1 also requires bow changes, detected from the run's FLAC as the game
// would hear them. In wait mode this is approximate: the recorded playing
// followed the song as it ran then, not as it would run now.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { BowChangeDetector } from '../src/bowchange.ts'
import { HighPass } from '../src/filter.ts'
import { ReplayRecorder } from '../src/replay.ts'
import { parseSong } from '../src/song.ts'
import { Session } from '../src/session.ts'
import { buildReport } from '../src/report.ts'

const log = JSON.parse(readFileSync(process.argv[2], 'utf8'))
const file = readFileSync(`songs/${log.song.id}.song`, 'utf8')
const bows = process.env.BOWS === '1'
const s = new Session(parseSong(file, log.song.id), { ...log.options, bowChanges: bows })
const changes = bows ? bowChanges(process.argv[2].replace(/\.json$/, '.flac')) : []
const rec = new ReplayRecorder(s)
let last = log.frames[0][0]
for (const f of log.frames) {
  const change = changes.some(t => t > last && t <= f[0])
  s.update(f[0] - last, f[4], change)
  rec.push(f[0] - last, f[4], s)
  last = f[0]
}
// Play out the rest in silence. Wait mode would wait for ever, so stop after a minute.
const held = s.finished ? null : s.current()
for (let i = 0; i < 3600 && !s.finished; i++) s.update(0.016, null)
if (!s.finished) console.log(`  stuck at beat ${s.beat.toFixed(2)} (${held ? "note " + held.note.token : "between notes"}${s.waitingForBow ? ", waiting for a bow change" : ""})`)
if (process.argv[3]) writeFileSync(process.argv[3], JSON.stringify(rec.finish(log.startedAt ?? new Date().toISOString())))
const r = buildReport(s)
const sum = s.summary()
console.log(`${log.song.title}: ${r.stars} stars, score ${sum.score}, grades ${JSON.stringify(sum.counts)}, pitch error ±${sum.pitchError?.toFixed(0)}¢, find ${sum.findTime.toFixed(1)} s`)
for (const t of r.tips) console.log('  - ' + t)
if (bows) console.log(`  bow changes: ${changes.length} heard, ${s.summary().sameBow} notes started in the same bow, waiting for a bow change at the end: ${s.waitingForBow}`)

function bowChanges(flac: string) {
  if (!existsSync(flac)) throw new Error(`BOWS=1 needs ${flac}`)
  const wav = execFileSync('flac', ['-d', '-c', '--silent', flac], { maxBuffer: 1 << 30 })
  const rate = wav.readUInt32LE(24), at = wav.indexOf('data') + 8, n = (wav.length - at) / 2
  const x = new Float32Array(n)
  for (let i = 0; i < n; i++) x[i] = wav.readInt16LE(at + i * 2) / 0x8000
  new HighPass(80, rate).process(x)
  const d = new BowChangeDetector(rate)
  const events: number[] = []
  for (let i = 0; i < n; i += 128) events.push(...d.push(x.subarray(i, Math.min(n, i + 128))))
  return events
}
