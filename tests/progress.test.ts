import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Run } from '../src/history.ts'
import { practiceCalendar, progress, skillsOf } from '../src/progress.ts'
import { buildReport } from '../src/report.ts'
import { Session } from '../src/session.ts'
import { parseSong } from '../src/song.ts'

const run = (date: string, inTune: number, pitchError: number, extra: Partial<Run> = {}): Run => ({
  song: 'a', title: 'A', mode: 'wait', speed: 1, tolerance: 40, date, score: 100, accuracy: inTune, stars: 1, bestCombo: 1, seconds: 60,
  skills: { inTune, pitchError, rightNotes: 1, findTime: 1, steadiness: 10, bowChanges: null },
  ...extra,
})

test('progress compares your last three runs with the three before', () => {
  const runs = [
    run('2026-12-01T10:00:00Z', 0.4, 30), run('2026-12-02T10:00:00Z', 0.5, 28), run('2026-12-03T10:00:00Z', 0.5, 26),
    run('2026-12-04T10:00:00Z', 0.8, 12), run('2026-12-05T10:00:00Z', 0.8, 10), run('2026-12-06T10:00:00Z', 0.9, 8),
  ]
  const p = progress(runs.slice().reverse()) // order does not matter
  const inTune = p.skills.find(s => s.key === 'inTune')!
  assert.ok(Math.abs(inTune.now! - 0.833) < 0.01)
  assert.ok(Math.abs(inTune.before! - 0.467) < 0.01)
  assert.equal(inTune.latest, '90%')
  const into = p.skills.find(s => s.key === 'pitchError')!
  assert.ok(into.now! > into.before!)
  assert.equal(p.skills.find(s => s.key === 'bowChanges')!.points.length, 0) // never measured
  assert.equal(p.runs, 6)
  assert.equal(p.days, 6)
  assert.equal(p.overall.length, 6)
  assert.ok(p.overall[5].level > p.overall[0].level)
})

test('runs from before skills were recorded count for songs, not skills', () => {
  const old = run('2026-11-01T10:00:00Z', 0.6, 0, { skills: undefined })
  const p = progress([old])
  assert.equal(p.skills.find(s => s.key === 'inTune')!.points.length, 0)
  assert.equal(p.overall.length, 0)
  assert.equal(p.songs[0].runs, 1)
})

test('open strings are not a pitch skill: they measure tuning, timing and the right string', () => {
  const song = parseSong('tempo: 60\nmeter: 4\n---\nG3 D4 A4 E5 |')
  const s = new Session(song, { mode: 'play', speed: 1, tolerance: 40, leadIn: 0, bowChanges: false })
  // Each note started 0.25 s late.
  for (let t = 0; t < 6 && !s.finished; t += 1 / 60) {
    const c = s.current()
    s.update(1 / 60, c && t - c.note.start > 0.25 ? c.note.midi : null)
  }
  const k = skillsOf(s, buildReport(s))
  assert.equal(k.inTune, null)
  assert.equal(k.pitchError, null)
  assert.ok(k.timing! > 0.1 && k.timing! < 0.3, String(k.timing))
  assert.equal(k.rightNotes, 1)
})

test('a run is measured on the skills its mode can show', () => {
  const song = parseSong('tempo: 60\nmeter: 4\n---\nA4 B4 C#5 D5 |')
  const s = new Session(song, { mode: 'wait', speed: 1, tolerance: 40, leadIn: 0, bowChanges: false })
  for (let t = 0; t < 20 && !s.finished; t += 1 / 60) s.update(1 / 60, s.current()?.note.midi ?? null)
  const k = skillsOf(s, buildReport(s))
  assert.ok(k.inTune! > 0.95)
  assert.equal(k.timing, null) // wait mode: the song waits, so no timing
  assert.equal(k.rightNotes, 1)
  assert.notEqual(k.findTime, null)
  assert.equal(k.bowChanges, null) // wait mode, bow changes off
})

test('the practice calendar adds up each day and ends on the week of today', () => {
  const now = new Date(2026, 11, 29, 20) // a Tuesday
  const at = (d: number, h: number) => new Date(2026, 11, d, h).toISOString()
  const runs = [
    run(at(29, 9), 0.5, 20, { seconds: 120 }), run(at(29, 18), 0.5, 20, { seconds: 240 }), // 6 min
    run(at(27, 10), 0.5, 20, { seconds: 40 * 60 }),
    run(at(1, 10), 0.5, 20, { seconds: 60 }),
  ]
  const cal = practiceCalendar(runs, now, 5)
  assert.equal(cal.columns.length, 5)
  const last = cal.columns.at(-1)!
  assert.equal(last[0].day, '2026-12-27') // Sunday
  assert.deepEqual([last[0].step, last[2].step, last[1].step], [4, 2, 0])
  assert.equal(last[2].runs, 2)
  assert.equal(last[2].seconds, 360)
  assert.ok(last[3].future && !last[2].future)
  assert.equal(cal.columns[0][0].day, '2026-11-29')
  assert.equal(cal.days, 3)
  assert.equal(cal.seconds, 360 + 2400 + 60)
})
