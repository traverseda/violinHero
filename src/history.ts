// Past runs, kept in the browser so you can see yourself improve. This is
// the one piece of state the game keeps that the repository cannot rebuild:
// it is your practice record. Export writes it to a file you own.

import type { Skills } from './progress.ts'

export type Run = {
  song: string
  title: string
  mode: string
  speed: number
  tolerance: number
  /** ISO time the run finished. */
  date: string
  score: number
  accuracy: number
  stars: number
  bestCombo: number
  seconds: number
  /** Skill measurements (progress.ts). Missing on runs saved before they were recorded. */
  skills?: Skills
}

export interface Store {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

const KEY = 'violinhero.history'

export function loadRuns(store: Store): Run[] {
  try {
    const runs = JSON.parse(store.getItem(KEY) ?? '[]')
    return Array.isArray(runs) ? runs : []
  } catch {
    return []
  }
}

export function saveRun(store: Store, run: Run) {
  const runs = loadRuns(store)
  runs.push(run)
  store.setItem(KEY, JSON.stringify(runs))
  return runs
}

/** Runs comparable to this one: same song and mode. Speed and tolerance are shown, not filtered. */
export function sameSong(runs: Run[], run: Pick<Run, 'song' | 'mode'>) {
  return runs.filter(r => r.song === run.song && r.mode === run.mode)
}

export type Comparison = {
  previousBest: Run | null
  last: Run | null
  newBest: boolean
  /** Change in score and accuracy against the previous run. */
  scoreDelta: number | null
  accuracyDelta: number | null
  runs: number
}

/** Compare a just-finished run with the runs before it. `earlier` must not include `run`. */
export function compare(earlier: Run[], run: Run): Comparison {
  const same = sameSong(earlier, run)
  const previousBest = same.reduce<Run | null>((b, r) => (!b || r.score > b.score ? r : b), null)
  const last = same.at(-1) ?? null
  return {
    previousBest,
    last,
    newBest: !previousBest || run.score > previousBest.score,
    scoreDelta: last ? run.score - last.score : null,
    accuracyDelta: last ? run.accuracy - last.accuracy : null,
    runs: same.length + 1,
  }
}

/** Consecutive days, ending today or yesterday, with at least one run. */
export function streakDays(runs: Run[], now = new Date()): number {
  const days = new Set(runs.map(r => localDay(new Date(r.date))))
  let day = localDay(now)
  if (!days.has(day)) day = shift(day, -1)
  let n = 0
  while (days.has(day)) {
    n++
    day = shift(day, -1)
  }
  return n
}

function localDay(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function shift(day: string, by: number) {
  const [y, m, d] = day.split('-').map(Number)
  return localDay(new Date(y, m - 1, d + by))
}
