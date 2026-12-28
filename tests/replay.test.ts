import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Session } from '../src/session.ts'
import { parseSong } from '../src/song.ts'
import { KEEP, ReplayRecorder, breakdown, kindAt, loadReplays, mistakes, saveReplay, tendencies, type Replay } from '../src/replay.ts'

const song = parseSong('tempo: 60\nmeter: 4\n---\nA4 B4 C#5 D5 |')
const opts = { mode: 'wait' as const, speed: 1, tolerance: 40, leadIn: 0, bowChanges: false }

/** Play the song and record it. `heard` gets the note under the line and the seconds since it got there. */
function record(heard: (want: number, t: number) => number | null) {
  const s = new Session(song, opts)
  const rec = new ReplayRecorder(s)
  let cur: unknown = null, since = 0
  for (let t = 0; t < 30 && !s.finished; t += 1 / 60) {
    const c = s.current()
    if (c !== cur) { cur = c; since = 0 }
    since += 1 / 60
    const h = c ? heard(c.note.midi!, since) : null
    s.update(1 / 60, h)
    rec.push(1 / 60, h, s)
  }
  return rec.finish('2026-12-28T00:00:00.000Z')
}

const scale = [69, 71, 73, 74]

test('a clean run records the notes and has nothing to fix', () => {
  const r = record(want => want)
  assert.deepEqual(r.notes.map(n => n[0]), scale)
  assert.ok(r.target.length > 75 && r.target.length < 110, String(r.target.length))
  assert.equal(kindAt(r, 10), 'tune')
  assert.deepEqual(mistakes(r), [])
  assert.ok(breakdown(r).tune > 0.95)
})

test('the diff lists the wrong note, the search and the flat note, in order', () => {
  // A4: a wrong note (A#4) for half a second first. B4: a second of silence first. C#5: 50 cents flat... then in tune.
  const r = record((want, t) =>
    want === 69 ? (t < 0.5 ? 70 : 69) :
    want === 71 ? (t < 1 ? null : 71) :
    want === 73 ? (t < 0.5 ? 72.5 : 73) : want)
  const m = mistakes(r)
  assert.deepEqual(m.map(x => x.kind), ['wrong', 'searching', 'flat'])
  assert.equal(m[0].played, 70)
  assert.equal(m[0].wanted, 69)
  assert.ok(Math.abs(m[0].dur - 0.5) < 0.1)
  assert.equal(m[1].wanted, 71)
  assert.ok(m[1].t > m[0].t && m[2].t > m[1].t)
  assert.ok(Math.abs(m[2].played! - 72.5) < 0.05)
})

test('carrying on with the note before is told apart from a wrong note', () => {
  const r = record((want, t) => (want === 71 && t < 0.4 ? 69 : want))
  const m = mistakes(r)
  assert.equal(m.length, 1)
  assert.equal(m[0].kind, 'late')
  assert.equal(m[0].played, 69)
})

test('replays are kept in storage, newest last, up to a limit', () => {
  const data = new Map<string, string>()
  const store = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) }
  const r = record(want => want)
  for (let i = 0; i < KEEP + 3; i++) saveReplay(store, { ...r, date: String(i) })
  const kept = loadReplays(store)
  assert.equal(kept.length, KEEP)
  assert.equal(kept.at(-1)!.date, String(KEEP + 2))
})

test('a full browser store drops the oldest replays until the new one fits', () => {
  let saved = ''
  const store = {
    getItem: () => saved || null,
    setItem: (_k: string, v: string) => { if (v.length > 2500) throw new Error('QuotaExceededError'); saved = v },
  }
  const small: Replay = { v: 1, date: '', song: 's', title: 't', mode: 'wait', speed: 1, tolerance: 40, notes: [], target: [], heard: Array(100).fill(6900) }
  for (let i = 0; i < 10; i++) saveReplay(store, { ...small, date: String(i) })
  const kept = loadReplays(store)
  assert.ok(kept.length >= 1 && kept.length < 10)
  assert.equal(kept.at(-1)!.date, '9')
})

test('tendencies: how you usually play each note, from earlier replays of the same song', () => {
  const flatB = record(want => (want === 71 ? 70.8 : want)) // B4 20 cents flat
  const t = tendencies([flatB, flatB], song.id, scale)
  assert.ok(Math.abs(t[1]! + 20) < 1, String(t[1]))
  assert.ok(Math.abs(t[0]!) < 1)
  // A different song with the same id (edited since) is ignored.
  assert.deepEqual(tendencies([flatB], song.id, [69, 71, 73]), [null, null, null])
})
