import { test } from 'node:test'
import assert from 'node:assert/strict'
import { exportAll, importAll } from '../src/backup.ts'
import { loadLibrary, removeSong, saveSong, slug } from '../src/library.ts'
import { loadRuns } from '../src/history.ts'

const mem = () => {
  const m = new Map<string, string>()
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) }
}
const songText = (title: string, notes = 'A4 B4 C#5 D5 |') => `title: ${title}\ntempo: 80\nmeter: 4\n---\n${notes}`
const run = (date: string) => ({ song: 's', title: 'S', mode: 'wait', speed: 1, tolerance: 40, date, score: 1, accuracy: 0.5, stars: 1, bestCombo: 1, seconds: 10 })

test('songs are saved by title, and saving again replaces', () => {
  const s = mem()
  assert.equal(saveSong(s, songText('My Tune!')), 'my-tune')
  saveSong(s, songText('My Tune!', 'D5 C#5 B4 A4 |'))
  assert.equal(loadLibrary(s).length, 1)
  assert.match(loadLibrary(s)[0].text, /D5 C#5/)
  removeSong(s, 'my-tune')
  assert.equal(loadLibrary(s).length, 0)
  assert.throws(() => saveSong(s, 'title: broken\n---\nC9'))
  assert.equal(slug('  Ode to Joy (slow) '), 'ode-to-joy-slow')
})

test('a backup carries everything, and importing it elsewhere merges', () => {
  const a = mem(), b = mem()
  a.setItem('violinhero.history', JSON.stringify([run('2026-12-01'), run('2026-12-02')]))
  saveSong(a, songText('Lesson 1'))
  a.setItem('violinhero.custom', 'draft')
  const backup = JSON.parse(JSON.stringify(exportAll(a)))

  b.setItem('violinhero.history', JSON.stringify([run('2026-12-02'), run('2026-12-03')]))
  saveSong(b, songText('Lesson 1', 'D5 C#5 B4 A4 |')) // same name, different song
  const sum = importAll(b, backup)
  assert.deepEqual(sum, { runs: 1, replays: 0, songs: 1, custom: true })
  assert.deepEqual(loadRuns(b).map(r => r.date), ['2026-12-01', '2026-12-02', '2026-12-03'])
  assert.deepEqual(loadLibrary(b).map(s => s.id).sort(), ['lesson-1', 'lesson-1-2'])
  // Importing the same backup again changes nothing.
  assert.deepEqual(importAll(b, backup), { runs: 0, replays: 0, songs: 0, custom: false })
})

test('the old history export still imports; anything else is refused', () => {
  const s = mem()
  assert.equal(importAll(s, [run('2026-11-01')]).runs, 1)
  assert.throws(() => importAll(s, { hello: 1 }), /not a Violin Hero backup/)
})
