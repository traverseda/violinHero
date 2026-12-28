// What a run tells you, in words: stars, where your intonation leans, which
// notes were hardest and what to practise. Built from a finished Session.

import { REACTION, meanCents, noteFraction, wobbleCents, type NoteState, type Session } from './session.ts'
import { STRINGS, fingerOffsetMm, fingeringName, midiToName } from './violin.ts'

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

/**
 * Stars from the average note grade. Searching for notes and wrong notes
 * already count against each note's grade, so nothing else is added here.
 */
export function starsFor(quality: number) {
  return quality >= 0.85 ? 3 : quality >= 0.65 ? 2 : quality >= 0.4 ? 1 : 0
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
  if (session.opts.mode === 'wait' && summary.findTime > 1)
    tips.push(`Finding each note took ${summary.findTime.toFixed(1)} s on average. Look at the hand view ahead of time: the next finger is already shown hovering over its spot.`)
  // Open strings out of tune are a tuning problem, not a playing one: say so first.
  const open = notes.filter(s => s.note.fingering!.finger === 0 && meanCents(s) !== null)
  const openOff = open.filter(s => Math.abs(meanCents(s)!) > 10)
  if (openOff.length >= 2) {
    const avg = openOff.reduce((a, s) => a + meanCents(s)!, 0) / openOff.length
    tips.unshift(`Your open strings were about ${Math.abs(Math.round(avg))}¢ ${avg < 0 ? 'flat' : 'sharp'}: the violin needs tuning. Press Tuner before your next run.`)
  }
  // The wrong note played most often, said in terms of what to do with the finger.
  const pairs = new Map<string, { target: number; played: number; times: number }>()
  for (const s of notes) for (const [m, n] of s.wrong) {
    const key = `${s.note.midi}>${m}`
    const p = pairs.get(key) ?? { target: s.note.midi!, played: m, times: 0 }
    p.times += n
    pairs.set(key, p)
  }
  const worst = [...pairs.values()].sort((a, b) => b.times - a.times)[0]
  if (summary.wrongNotes >= 2 && worst) {
    const want = fingeringName(worst.target), got = fingeringName(worst.played)
    tips.push(`You played ${summary.wrongNotes} wrong notes. Most often ${midiToName(worst.played)}${got ? ` (${got})` : ''} when the song wanted ${midiToName(worst.target)}${want ? ` (${want})` : ''}` +
      (worst.times > 1 ? `, ${worst.times} times.` : '.'))
  }
  if (summary.sameBow > 0)
    tips.push(`${summary.sameBow} of ${summary.bowNotes} notes that start a new bow were played without changing direction. Change bow on every note unless it is slurred.`)
  if (hardest.length && tips.length < 3) tips.push(`Practise ${hardest[0].name} (${hardest[0].label}) on its own, slowly, until it rings.`)
  if (!tips.length) tips.push(summary.quality > 0.85 ? 'Clean run. Try it faster, or with a tighter tolerance.' : 'Keep going: every run is saved, so you can watch your accuracy climb.')

  return { stars: starsFor(summary.quality), accuracy: summary.accuracy, tendencies, hardest, wobble, findTime: summary.findTime, tips }
}

function placement(s: NoteState) {
  const f = s.note.fingering!
  return f.finger === 0 ? `open ${STRINGS[f.string].name}` : `${f.label} on ${STRINGS[f.string].name}`
}

/**
 * One line about one note, for the list beside the highway: what it was,
 * how it went, and the one or two things that explain it.
 */
export function noteLine(s: NoteState, mode: Session['opts']['mode']) {
  const f = s.note.fingering!
  const bits: string[] = []
  const reaction = mode === 'wait' ? REACTION : 0
  bits.push(`${Math.round(noteFraction(s, reaction) * 100)}% in tune`)
  const c = meanCents(s)
  if (c !== null && Math.abs(c) >= 8) {
    if (f.finger === 0) bits.push(`${Math.abs(Math.round(c))}¢ ${c < 0 ? 'flat' : 'sharp'}: tune the string`)
    else {
      const mm = Math.abs(fingerOffsetMm(f.semis + c / 100, f.semis))
      bits.push(`${Math.abs(Math.round(c))}¢ ${c < 0 ? 'flat' : 'sharp'}: ${mm.toFixed(1)} mm to ${c < 0 ? 'bridge' : 'scroll'}`)
    }
  }
  if (mode === 'wait' && s.found !== null && s.found > REACTION) bits.push(`found in ${s.found.toFixed(1)} s`)
  if (s.wrong.size) bits.push('played ' + [...s.wrong].sort((a, b) => b[1] - a[1]).map(([m, n]) => midiToName(m) + (n > 1 ? ` ×${n}` : '')).join(', '))
  if (s.sameBow) bits.push('same bow')
  return { grade: s.grade ?? 'miss', title: `${midiToName(s.note.midi!)} · ${fingeringName(s.note.midi!)}`, bits }
}
