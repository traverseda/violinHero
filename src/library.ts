// Your own songs, kept in the browser: from the importer, the song editor,
// or .song files you opened. Each is stored as its text, so it is exactly
// what you would download. Pure: the store is passed in.

import type { Store } from './history.ts'
import { parseSong } from './song.ts'

export type SavedSong = { id: string; text: string; saved: string }

export const LIBRARY_KEY = 'violinhero.library'

export function loadLibrary(store: Store): SavedSong[] {
  try {
    const l = JSON.parse(store.getItem(LIBRARY_KEY) ?? '[]')
    return Array.isArray(l) ? l.filter(s => typeof s?.id === 'string' && typeof s?.text === 'string') : []
  } catch {
    return []
  }
}

export function slug(title: string) {
  return title.toLowerCase().normalize('NFKD').replace(/[^\w\s-]/g, '').trim().replace(/[\s_-]+/g, '-').slice(0, 40) || 'song'
}

/**
 * Save a song by its title. Saving a song with the same title again replaces
 * it (you are editing it); the song must parse. Returns its id.
 */
export function saveSong(store: Store, text: string, now = new Date()): string {
  const song = parseSong(text, 'my')
  const id = slug(song.title)
  const lib = loadLibrary(store).filter(s => s.id !== id)
  lib.push({ id, text, saved: now.toISOString() })
  store.setItem(LIBRARY_KEY, JSON.stringify(lib))
  return id
}

export function removeSong(store: Store, id: string) {
  store.setItem(LIBRARY_KEY, JSON.stringify(loadLibrary(store).filter(s => s.id !== id)))
}
