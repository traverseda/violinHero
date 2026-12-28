// What a run tells you, in words: stars, where your intonation leans, which
// notes were hardest and what to practise. Built from a finished Session.

import { meanCents, noteFraction, wobbleCents, type NoteState, type Session } from './session.ts'
import { STRINGS, fingerOffsetMm, midiToName } from './violin.ts'

export type Tendency = {
  /** "high 2 on A" */
  label: string
  cents: number
  mm: number
  notes: number
}

export type Report = {
  stars: number
  accuracy: number
  tendencies: Tendency[]
  hardest: { name: string; label: string; fraction: number; cents: number | null }[]
  wobble: number | null
  findTime: number
  tips: string[]
}

export function starsFor(accuracy: number) {
  return accuracy >= 0.85 ? 3 : accuracy >= 0.65 ? 2 : accuracy >= 0.4 ? 1 : 0
}

export function buildReport(session: Session): Report {
  const notes = session.states.filter(s => s.note.midi !== null && s.done)
  const summary = session.summary()

  // Group pitch error by finger placement: the thing a player can correct.
  const groups = new Map<string, { cents: number; time: number; semis: number; notes: number }>()
  for (const s of notes) {
    const f = s.note.fingering!
    if (f.finger === 0 || s.centsTime <= 0.05) continue
    const key = `${f.label} on ${STRINGS[f.string].name}`
    const g = groups.get(key) ?? { cents: 0, time: 0, semis: f.semis, notes: 0 }
    g.cents += s.centsSum
    g.time += s.centsTime
    g.notes++
    groups.set(key, g)
  }
  const tendencies = [...groups].map(([label, g]) => {
    const cents = g.cents / g.time
    return { label, cents, mm: fingerOffsetMm(g.semis + cents / 100, g.semis), notes: g.notes }
  }).sort((a, b) => Math.abs(b.cents) - Math.abs(a.cents))

  const hardest = notes
    .map(s => ({ s, fraction: noteFraction(s) }))
    .filter(x => x.fraction < 0.7)
    .sort((a, b) => a.fraction - b.fraction)
    .slice(0, 3)
    .map(({ s, fraction }) => ({ name: midiToName(s.note.midi!), label: placement(s), fraction, cents: meanCents(s) }))

  const wobbles = notes.map(wobbleCents).filter((w): w is number => w !== null)
  const wobble = wobbles.length ? wobbles.reduce((a, b) => a + b, 0) / wobbles.length : null

  const tips: string[] = []
  for (const t of tendencies.slice(0, 2)) {
    if (Math.abs(t.cents) < 8 || t.notes < 2) continue
    const dir = t.cents < 0 ? 'flat' : 'sharp'
    const move = t.cents < 0 ? 'towards the bridge' : 'towards the scroll'
    tips.push(`Your ${t.label} was ${Math.abs(Math.round(t.cents))}¢ ${dir} on average: place it about ${Math.abs(t.mm).toFixed(1)} mm ${move}.`)
  }
  if (wobble !== null && wobble > 15)
    tips.push(`Your pitch wandered about ±${Math.round(wobble)}¢ while holding notes. Keep the finger planted, and keep the bow speed even.`)
  if (session.opts.mode === 'wait' && summary.findTime > 1.5)
    tips.push(`Finding each note took ${summary.findTime.toFixed(1)} s on average. Look at the hand view ahead of time: the next finger is already shown hovering over its spot.`)
  const open = notes.filter(s => s.note.fingering!.finger === 0 && (meanCents(s) ?? 0) !== 0)
  const openOff = open.filter(s => Math.abs(meanCents(s)!) > 12)
  if (openOff.length >= 2) tips.push('Several open strings were out of tune. Use the Tuner before your next run.')
  if (hardest.length && tips.length < 3) tips.push(`Practise ${hardest[0].name} (${hardest[0].label}) on its own, slowly, until it rings.`)
  if (!tips.length) tips.push(summary.accuracy > 0.85 ? 'Clean run. Try it faster, or with a tighter tolerance.' : 'Keep going: every run is saved, so you can watch your accuracy climb.')

  return { stars: starsFor(summary.accuracy), accuracy: summary.accuracy, tendencies, hardest, wobble, findTime: summary.findTime, tips }
}

function placement(s: NoteState) {
  const f = s.note.fingering!
  return f.finger === 0 ? `open ${STRINGS[f.string].name}` : `${f.label} on ${STRINGS[f.string].name}`
}
