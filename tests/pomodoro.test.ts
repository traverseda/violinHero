import { test } from 'node:test'
import assert from 'node:assert/strict'
import { left, newTimer, parseTimer, pause, reset, resume, start, tick, clockText } from '../src/pomodoro.ts'

const t0 = new Date(2026, 11, 28, 10, 0, 0).getTime()
const min = 60_000

test('a practice block, then a break, then ready for the next', () => {
  let s = start(newTimer(t0, 25), t0)
  assert.equal(clockText(left(s, t0 + 60_500)), '24:00')
  let r = tick(s, t0 + 24 * min)
  assert.equal(r.event, null)
  r = tick(r.state, t0 + 25 * min)
  assert.equal(r.event, 'practice-done')
  assert.equal(r.state.phase, 'break')
  assert.equal(r.state.done, 1)
  assert.equal(left(r.state, t0 + 25 * min), 5 * min)
  r = tick(r.state, t0 + 30 * min)
  assert.equal(r.event, 'break-done')
  assert.equal(r.state.phase, 'idle') // the next block waits for you
})

test('every fourth block earns a long break', () => {
  let s = { ...newTimer(t0), done: 3 }
  s = start(s, t0)
  const r = tick(s, t0 + 25 * min)
  assert.equal(r.state.done, 4)
  assert.equal(left(r.state, t0 + 25 * min), 15 * min)
})

test('pausing stops the clock', () => {
  let s = start(newTimer(t0, 15), t0)
  s = pause(s, t0 + 5 * min)
  assert.equal(left(s, t0 + 60 * min), 10 * min)
  assert.equal(tick(s, t0 + 60 * min).event, null)
  s = resume(s, t0 + 60 * min)
  assert.equal(tick(s, t0 + 70 * min).event, 'practice-done')
})

test('the count starts again on a new day', () => {
  let s = { ...newTimer(t0), done: 5 }
  s = reset(s, t0 + 24 * 60 * min)
  assert.equal(s.done, 0)
})

test('a saved timer survives a reload, and junk does not break it', () => {
  const s = start(newTimer(t0, 45), t0)
  const back = parseTimer(JSON.stringify(s), t0 + min)
  assert.equal(back.phase, 'practice')
  assert.equal(left(back, t0 + min), 44 * min)
  assert.equal(parseTimer('{nonsense', t0).phase, 'idle')
  assert.equal(parseTimer(JSON.stringify({ ...s, minutes: 7 }), t0).phase, 'idle')
})
