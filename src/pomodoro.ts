// A practice timer, pomodoro style: a block of practice, then a short break,
// and a long break after every fourth block. Times are wall-clock
// milliseconds (Date.now()), so the timer keeps going while you are not
// playing and survives a reload. Pure: main.ts ticks it and shows it.

export type Phase = 'idle' | 'practice' | 'break'

export type TimerState = {
  phase: Phase
  /** Practice block length, minutes. */
  minutes: number
  /** When the running phase ends, or null while paused or idle. */
  endsAt: number | null
  /** Milliseconds left, while paused. */
  pausedLeft: number | null
  /** Practice blocks finished today, and which day that is (local YYYY-MM-DD). */
  done: number
  day: string
}

export const SHORT_BREAK = 5
export const LONG_BREAK = 15
/** A long break after this many practice blocks. */
export const LONG_EVERY = 4
export const LENGTHS = [15, 25, 45]

const MIN = 60_000

export function localDay(t: number) {
  const d = new Date(t)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export function newTimer(now: number, minutes = 25): TimerState {
  return { phase: 'idle', minutes, endsAt: null, pausedLeft: null, done: 0, day: localDay(now) }
}

/** Milliseconds left in the current phase (the full block when idle). */
export function left(s: TimerState, now: number) {
  if (s.phase === 'idle') return s.minutes * MIN
  if (s.pausedLeft !== null) return s.pausedLeft
  return Math.max(0, (s.endsAt ?? now) - now)
}

export function start(s: TimerState, now: number): TimerState {
  return { ...rollDay(s, now), phase: 'practice', endsAt: now + s.minutes * MIN, pausedLeft: null }
}

export function pause(s: TimerState, now: number): TimerState {
  if (s.phase === 'idle' || s.pausedLeft !== null) return s
  return { ...s, pausedLeft: left(s, now), endsAt: null }
}

export function resume(s: TimerState, now: number): TimerState {
  if (s.pausedLeft === null) return s
  return { ...s, endsAt: now + s.pausedLeft, pausedLeft: null }
}

export function reset(s: TimerState, now: number): TimerState {
  return { ...rollDay(s, now), phase: 'idle', endsAt: null, pausedLeft: null }
}

/** Minutes of the break that follows the block just finished. */
export function breakMinutes(done: number) {
  return done > 0 && done % LONG_EVERY === 0 ? LONG_BREAK : SHORT_BREAK
}

export type TimerEvent = 'practice-done' | 'break-done' | null

/**
 * Advance to `now`. A finished practice block counts and starts its break; a
 * finished break goes back to idle, ready for the next block, so practice
 * never starts behind your back.
 */
export function tick(s: TimerState, now: number): { state: TimerState; event: TimerEvent } {
  s = rollDay(s, now)
  if (s.endsAt === null || now < s.endsAt) return { state: s, event: null }
  if (s.phase === 'practice') {
    const done = s.done + 1
    return { state: { ...s, phase: 'break', done, endsAt: s.endsAt + breakMinutes(done) * MIN }, event: 'practice-done' }
  }
  return { state: { ...s, phase: 'idle', endsAt: null }, event: 'break-done' }
}

/** A new day starts the count again. */
function rollDay(s: TimerState, now: number): TimerState {
  const day = localDay(now)
  return day === s.day ? s : { ...s, day, done: 0 }
}

export function clockText(ms: number) {
  const secs = Math.ceil(ms / 1000)
  return `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`
}

/** Restore a saved timer, or start fresh if it is missing or malformed. */
export function parseTimer(text: string | null, now: number): TimerState {
  try {
    const s = JSON.parse(text ?? '')
    if (s && ['idle', 'practice', 'break'].includes(s.phase) && LENGTHS.includes(s.minutes)) return rollDay(s, now)
  } catch { /* fall through */ }
  return newTimer(now)
}
