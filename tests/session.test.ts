import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Session, gradeFor, meanCents, noteFraction, wobbleCents } from '../src/session.ts'
import { parseSong } from '../src/song.ts'

const song = parseSong('tempo: 60\nmeter: 4\n---\nA4 B4 C#5 D5 |') // one beat = one second
const opts = { speed: 1, tolerance: 40, leadIn: 0, bowChanges: false }
const target = (s: Session) => s.current()?.note.midi ?? null

function run(s: Session, seconds: number, heard: (s: Session, t: number) => number | null, dt = 1 / 60) {
  for (let t = 0; t < seconds && !s.finished; t += dt) s.update(dt, heard(s, t))
}

test('play along: in tune all the way is perfect', () => {
  const s = new Session(song, { ...opts, mode: 'play' })
  run(s, 6, target)
  assert.ok(s.finished)
  assert.deepEqual(s.summary().counts, { perfect: 4, good: 0, ok: 0, miss: 0 })
  assert.equal(s.bestCombo, 4)
})

test('play along: silence misses, the song does not wait', () => {
  const s = new Session(song, { ...opts, mode: 'play' })
  run(s, 6, () => null)
  assert.ok(s.finished)
  assert.equal(s.summary().counts.miss, 4)
})

test('play along: a single in-tune frame is not enough', () => {
  const s = new Session(song, { ...opts, mode: 'play' })
  run(s, 6, (s, t) => (Math.abs(t - Math.floor(t) - 0.5) < 0.01 ? target(s) : null))
  assert.equal(s.summary().counts.miss, 4)
})

test('tolerance is in cents', () => {
  const s = new Session(song, { ...opts, mode: 'play' })
  assert.ok(s.isMatch(song.notes[0], 69.39))
  assert.ok(!s.isMatch(song.notes[0], 69.41))
  assert.equal(gradeFor(0.75), 'perfect')
  assert.equal(gradeFor(0.05), 'miss')
})

test('wait mode: the song holds until the note is played', () => {
  const s = new Session(song, { ...opts, mode: 'wait' })
  run(s, 3, () => null)
  assert.equal(s.beat, 0)
  assert.ok(s.waiting)
})

test('wait mode: a note only completes after its whole length in tune', () => {
  const s = new Session(song, { ...opts, mode: 'wait' })
  // One frame in tune moves the song by one frame, no more.
  s.update(1 / 60, 69)
  assert.ok(s.beat > 0 && s.beat < 0.02)
  // Half a second in tune, then silence: halfway through, held.
  run(s, 0.5, () => 69)
  run(s, 2, () => null)
  assert.ok(Math.abs(s.beat - 0.52) < 0.03, String(s.beat))
  assert.equal(s.states[0].grade, null)
  // Finish it.
  run(s, 0.55, () => 69)
  assert.ok(s.states[0].done)
  assert.notEqual(s.states[0].grade, null)
})

test('wait mode: letting go in the last quarter of a note finishes it', () => {
  const s = new Session(song, { ...opts, mode: 'wait' })
  run(s, 0.8, () => 69) // 80% of the one-second A, then stop
  run(s, 0.1, () => null)
  assert.ok(s.states[0].done)
  assert.equal(s.states[0].grade, 'perfect')
  assert.equal(s.beat, 1) // now waiting at the B
})

test('wait mode: letting go earlier than that still holds the song', () => {
  const s = new Session(song, { ...opts, mode: 'wait' })
  run(s, 0.5, () => 69)
  run(s, 1, () => null)
  assert.ok(!s.states[0].done)
  assert.ok(s.waiting)
})

test('play along: stopping just before the end, or locking on late, costs nothing', () => {
  const s = new Session(song, { ...opts, mode: 'play' })
  // Each note: silent for the first 80 ms and the last 200 ms, in tune in between.
  run(s, 6, s => {
    const c = s.current()
    if (!c) return null
    const at = (s.beat - c.note.start) / s.beatsPerSecond
    return at < 0.08 || at > 0.8 ? null : c.note.midi
  })
  assert.deepEqual(s.summary().counts, { perfect: 4, good: 0, ok: 0, miss: 0 })
  assert.ok(s.states.every(x => Math.abs(x.heard / x.open - 1) < 0.02))
})

test('wait mode: searching for a note counts against it, after a moment to react', () => {
  const quick = new Session(song, { ...opts, mode: 'wait' })
  run(quick, 0.25, () => null) // found within the reaction time
  run(quick, 1.05, () => 69)
  assert.equal(quick.states[0].grade, 'perfect')

  const slow = new Session(song, { ...opts, mode: 'wait' })
  run(slow, 2, () => null) // two seconds looking for the A
  run(slow, 1.05, () => 69)
  const a = slow.states[0]
  assert.ok(Math.abs(a.found! - 2) < 0.05)
  assert.ok(noteFraction(a) < 0.4, String(noteFraction(a)))
  assert.equal(a.grade, 'ok')
})

test('wrong notes are counted by what was played, and count against the note', () => {
  const s = new Session(song, { ...opts, mode: 'wait' })
  run(s, 0.5, () => 70) // A#4 instead of A4
  run(s, 0.3, () => null)
  run(s, 0.5, () => 68) // G#4
  run(s, 1.05, () => 69)
  const a = s.states[0]
  assert.deepEqual([...a.wrong], [[70, 1], [68, 1]])
  assert.ok(Math.abs(a.wrongTime - 1) < 0.05)
  assert.notEqual(a.grade, 'perfect')
  assert.equal(s.summary().wrongNotes, 2)
})

test('passing through a wrong note on the way is not counted as playing it', () => {
  const s = new Session(song, { ...opts, mode: 'wait' })
  run(s, 0.05, () => 70) // a 50 ms slide through A#
  run(s, 1.05, () => 69)
  assert.equal(s.summary().wrongNotes, 0)
})

test('wait mode: wobbling off pitch mid-note costs grade', () => {
  const s = new Session(song, { ...opts, mode: 'wait' })
  // In tune for a frame, out for two, repeatedly: the note takes three times its length.
  let i = 0
  run(s, 4, () => (i++ % 3 === 0 ? 69 : 69.8))
  assert.ok(s.states[0].done)
  assert.equal(s.states[0].grade, 'ok')
})

test('sharp and flat tendencies are measured', () => {
  const s = new Session(song, { ...opts, mode: 'play' })
  run(s, 6, (s, t) => (target(s) === null ? null : target(s)! - 0.15 + Math.sin(t * 40) * 0.05))
  const m = meanCents(s.states[1])!
  assert.ok(Math.abs(m + 15) < 2, String(m))
  const w = wobbleCents(s.states[1])!
  assert.ok(w > 2 && w < 5, String(w))
})

test('count-in runs before the first note', () => {
  const s = new Session(song, { ...opts, leadIn: 4, mode: 'wait' })
  assert.equal(s.beat, -4)
  run(s, 2, () => null)
  assert.ok(Math.abs(s.beat + 2) < 0.05)
  assert.ok(!s.waiting)
})

const twin = parseSong('tempo: 60\nmeter: 4\n---\nA4 A4 A4_ A4 |') // repeated A: the third is slurred into the fourth
const bowed = { ...opts, bowChanges: true }

test('wait mode: two notes on one pitch need a bow change between them', () => {
  const s = new Session(twin, { ...bowed, mode: 'wait' })
  run(s, 1.2, () => 69) // the first A, and into the second without changing bow
  assert.ok(s.states[0].done)
  assert.equal(s.beat, 1)
  assert.ok(s.waitingForBow)
  // Change bow: the second note starts at once, with nothing against it.
  s.update(1 / 60, 69, true)
  run(s, 0.5, () => 69)
  assert.ok(s.beat > 1.3)
  assert.equal(s.states[1].sameBow, false)
})

test('wait mode: a bow change it does not hear holds you only briefly, and costs a grade', () => {
  const s = new Session(twin, { ...bowed, mode: 'wait' })
  run(s, 1.2, () => 69)
  assert.ok(s.waitingForBow)
  run(s, 0.15, () => 69) // still waiting, in tune
  assert.ok(s.waitingForBow)
  run(s, 0.6, () => 69) // past BOW_PATIENCE: on it goes
  assert.ok(!s.waitingForBow && s.beat > 1, String(s.beat))
  run(s, 1.2, () => 69)
  assert.equal(s.states[1].sameBow, true)
  assert.notEqual(s.states[1].grade, 'perfect')
})

test('wait mode: out of tune while waiting for the bow does not count towards moving on', () => {
  const s = new Session(twin, { ...bowed, mode: 'wait' })
  run(s, 1.2, () => 69)
  run(s, 2, () => 70) // wrong note: still holding
  assert.ok(s.waitingForBow && s.beat === 1)
})

test('wait mode: a change late in the previous note counts', () => {
  const s = new Session(twin, { ...bowed, mode: 'wait' })
  run(s, 0.6, () => 69)
  s.update(1 / 60, 69, true) // changed at 60%
  run(s, 0.7, () => 69)
  assert.ok(s.beat > 1.1, String(s.beat))
  assert.equal(s.states[1].sameBow, false)
})

test('wait mode: a slurred note needs no change', () => {
  const s = new Session(twin, { ...bowed, mode: 'wait' })
  run(s, 1.2, () => 69)
  s.update(1 / 60, 69, true); run(s, 1.2, () => 69)
  assert.ok(s.waitingForBow && Math.abs(s.beat - 2) < 1e-9)
  s.update(1 / 60, 69, true); run(s, 2.5, () => 69) // third and fourth, slurred, in one bow
  assert.ok(s.finished || s.beat >= 4)
  assert.equal(s.states[3].sameBow, false)
})

test('play mode: no bow change costs one grade and is flagged', () => {
  const s = new Session(twin, { ...bowed, mode: 'play' })
  run(s, 6, () => 69)
  const [a, b, c, d] = s.states
  assert.equal(a.grade, 'perfect') // the first note needs no change
  assert.ok(b.sameBow && c.sameBow)
  assert.equal(b.grade, 'good')
  assert.ok(!d.needsChange && !d.sameBow) // slurred
  assert.equal(s.summary().sameBow, 2)
})

test('play mode: a change at the boundary keeps the grade', () => {
  const s = new Session(twin, { ...bowed, mode: 'play' })
  let last = -1
  for (let t = 0; t < 6 && !s.finished; t += 1 / 60) {
    const cur = s.current()
    const change = cur !== null && cur.note.start !== last && cur.needsChange
    if (cur) last = cur.note.start
    s.update(1 / 60, 69, change)
  }
  assert.deepEqual(s.summary().counts, { perfect: 4, good: 0, ok: 0, miss: 0 })
})

test('bow changes can be turned off', () => {
  const s = new Session(twin, { ...opts, mode: 'wait' })
  run(s, 6, () => 69)
  assert.ok(s.finished)
})
