// Everything the game keeps in the browser, as one file you own, and
// back again. Importing merges: runs, replays and songs already here are
// kept, and only what is new is added, so a backup from another computer
// can be brought in without losing anything. Pure: the store is passed in.

import type { Run, Store } from './history.ts'
import { LIBRARY_KEY, loadLibrary, type SavedSong } from './library.ts'
import { KEEP, loadReplays, type Replay } from './replay.ts'

export const KEYS = {
  history: 'violinhero.history',
  replays: 'violinhero.replays',
  library: LIBRARY_KEY,
  custom: 'violinhero.custom',
}

export type Backup = {
  format: 'violinhero-backup/1'
  exported: string
  history: Run[]
  replays: Replay[]
  library: SavedSong[]
  /** The text in the "Your own songs" editor. */
  custom: string | null
}

const parse = <T>(text: string | null, fallback: T): T => {
  try {
    const v = JSON.parse(text ?? '')
    return Array.isArray(fallback) && !Array.isArray(v) ? fallback : v ?? fallback
  } catch {
    return fallback
  }
}

export function exportAll(store: Store, now = new Date()): Backup {
  return {
    format: 'violinhero-backup/1',
    exported: now.toISOString(),
    history: parse<Run[]>(store.getItem(KEYS.history), []),
    replays: loadReplays(store),
    library: loadLibrary(store),
    custom: store.getItem(KEYS.custom),
  }
}

export type ImportSummary = { runs: number; replays: number; songs: number; custom: boolean }

/** Merge a backup in. Also takes the older export, which was just the list of runs. */
export function importAll(store: Store, data: unknown): ImportSummary {
  const b: Partial<Backup> = Array.isArray(data) ? { history: data as Run[] } : (data as Partial<Backup>)
  if (!b || typeof b !== 'object' || (!Array.isArray(data) && b.format !== 'violinhero-backup/1'))
    throw new Error('This is not a Violin Hero backup.')
  const sum: ImportSummary = { runs: 0, replays: 0, songs: 0, custom: false }

  const runs = parse<Run[]>(store.getItem(KEYS.history), [])
  const runKey = (r: Run) => `${r.date}|${r.song}`
  const have = new Set(runs.map(runKey))
  for (const r of b.history ?? []) if (r?.date && r?.song && !have.has(runKey(r))) { runs.push(r); have.add(runKey(r)); sum.runs++ }
  runs.sort((x, y) => x.date.localeCompare(y.date))
  store.setItem(KEYS.history, JSON.stringify(runs))

  const replays = loadReplays(store)
  const dates = new Set(replays.map(r => r.date))
  for (const r of b.replays ?? []) if (r?.v === 1 && !dates.has(r.date)) { replays.push(r); dates.add(r.date); sum.replays++ }
  replays.sort((x, y) => x.date.localeCompare(y.date))
  store.setItem(KEYS.replays, JSON.stringify(replays.slice(-KEEP)))

  const lib = loadLibrary(store)
  for (const s of b.library ?? []) {
    if (typeof s?.id !== 'string' || typeof s?.text !== 'string') continue
    if (lib.some(x => x.text === s.text)) continue // already here, perhaps under another name
    // A different song with the same name: keep both.
    let id = s.id, k = 2
    while (lib.some(x => x.id === id)) id = `${s.id}-${k++}`
    lib.push({ ...s, id })
    sum.songs++
  }
  store.setItem(KEYS.library, JSON.stringify(lib))

  if (b.custom && !store.getItem(KEYS.custom)) {
    store.setItem(KEYS.custom, b.custom)
    sum.custom = true
  }
  return sum
}
