import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Session } from '../src/session.ts'
import { parseSong } from '../src/song.ts'
import { buildReport, noteLine, starsFor } from '../src/report.ts'
import { compare, loadRuns, saveRun, streakDays, type Run } from '../src/history.ts'

const song = parseSong('tempo: 60\nmeter: 4\n---\nB4 C#5 B4 C#5 | A4:4 |')

test('a consistently flat 1st finger becomes a millimetre tip', () => {
  const s = new Session(song, { mode: 'play', speed: 1, tolerance: 40, leadIn: 0 })
  for (let t = 0; t < 10 && !s.finished; t += 1 / 60) {
    const n = s.current()?.note
    // 1st finger 25 cents flat, everything else in tune.
    s.update(1 / 60, n ? n.midi! - (n.fingering!.finger === 1 ? 0.25 : 0) : null)
  }
  const r = buildReport(s)
  assert.equal(r.tendencies[0].label, '1 on A')
  assert.ok(Math.abs(r.tendencies[0].cents + 25) < 1)
  assert.match(r.tips[0], /1 on A was 25¢ flat.*mm towards the bridge/)
  // Four of five notes 25 cents flat: in tolerance, but nowhere near three stars.
  assert.ok(r.stars <= 1, String(r.stars))
})

test('open strings in tolerance but flat: few stars, and told to tune', () => {
  const s = new Session(parseSong('tempo: 60\nmeter: 4\n---\nA4 A4 D4 D4 |'), { mode: 'wait', speed: 1, tolerance: 40, leadIn: 0, bowChanges: false })
  for (let t = 0; t < 10 && !s.finished; t += 1 / 60) s.update(1 / 60, (s.current()?.note.midi ?? s.upcoming()?.note.midi ?? 69) - 0.18)
  const r = buildReport(s)
  assert.equal(r.stars, 2) // every note capped at good: in tolerance, but audibly flat
  assert.match(r.tips[0], /18¢ flat: the violin needs tuning/)
  assert.ok(Math.abs(s.summary().pitchError! - 18) < 1)
})

test('stars', () => {
  assert.deepEqual([0.9, 0.7, 0.5, 0.1].map(q => starsFor(q)), [3, 2, 1, 0])
})

function mem() {
  const m = new Map<string, string>()
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) }
}
const run = (score: number, date: string, song = 'twinkle'): Run =>
  ({ song, title: 'T', mode: 'play', speed: 1, tolerance: 40, date, score, accuracy: score / 1000, stars: 2, bestCombo: 3, seconds: 30 })

test('history: best, last and deltas are per song and mode', () => {
  const store = mem()
  saveRun(store, run(500, '2026-12-20T10:00:00'))
  saveRun(store, run(900, '2026-12-21T10:00:00', 'minuet'))
  saveRun(store, run(700, '2026-12-22T10:00:00'))
  const c = compare(loadRuns(store), run(650, '2026-12-23T10:00:00'))
  assert.equal(c.previousBest!.score, 700)
  assert.equal(c.scoreDelta, -50)
  assert.equal(c.newBest, false)
  assert.equal(c.runs, 3)
  assert.equal(compare(loadRuns(store), run(800, '2026-12-23T10:00:00')).newBest, true)
})

test('history: practice streak counts consecutive days', () => {
  const runs = ['2026-12-25T09:00:00', '2026-12-26T21:00:00', '2026-12-27T08:00:00', '2026-12-27T20:00:00'].map(d => run(1, d))
  assert.equal(streakDays(runs, new Date('2026-12-27T22:00:00')), 3)
  assert.equal(streakDays(runs, new Date('2026-12-28T12:00:00')), 3) // today not played yet: streak still alive
  assert.equal(streakDays(runs, new Date('2026-12-29T12:00:00')), 0)
})

test('history survives junk in storage', () => {
  const store = mem()
  store.setItem('violinhero.history', '{oops')
  assert.deepEqual(loadRuns(store), [])
})

test('the wrong note played most often is named, with its fingering', () => {
  const s = new Session(parseSong('tempo: 60\nmeter: 4\n---\nC#5 C#5 C#5 C#5 |'), { mode: 'wait', speed: 1, tolerance: 40, leadIn: 0, bowChanges: false })
  for (let t = 0; t < 30 && !s.finished; t += 1 / 60) {
    const c = s.current()
    // Each note: land on C natural (low 2) for half a second first.
    s.update(1 / 60, c ? (c.open < 0.5 ? 72 : 73) : null)
  }
  const r = buildReport(s)
  const tip = r.tips.find(t => t.includes('wrong notes'))!
  assert.match(tip, /4 wrong notes\. Most often C5 \(low 2 on A\) when the song wanted C#5 \(high 2 on A\), 4 times/)
})

test('a note line says how it went and why', () => {
  const s = new Session(parseSong('tempo: 60\nmeter: 4\n---\nC#5:4 |'), { mode: 'wait', speed: 1, tolerance: 40, leadIn: 0, bowChanges: false })
  for (let t = 0; t < 20 && !s.finished; t += 1 / 60) {
    const c = s.current()
    s.update(1 / 60, c ? (c.open < 0.5 ? 72 : 72.8) : null) // C natural first, then 20 cents flat
  }
  const l = noteLine(s.states[0], 'wait')
  assert.equal(l.title, 'C#5 · high 2 on A')
  assert.ok(l.bits.some(b => /^\d+¢ flat: \d\.\d mm to bridge$/.test(b)), l.bits.join(' | '))
  assert.ok(l.bits.includes('played C5'), l.bits.join(' | '))
  assert.ok(l.bits.some(b => b.startsWith('found in')))
})
