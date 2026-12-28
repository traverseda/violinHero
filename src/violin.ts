// Facts about the instrument: note names, the open strings, and which finger
// plays a note in first position. Everything here is pure so it can be tested.

export const STRINGS = [
  { name: 'G', midi: 55 },
  { name: 'D', midi: 62 },
  { name: 'A', midi: 69 },
  { name: 'E', midi: 76 },
] as const

/** Open string, then fingers 1–4: the same colours everywhere, on screen and on the printed guide. */
export const FINGER_COLORS = ['#9aa4b2', '#4cc9f0', '#80ed99', '#ffb703', '#f75c9d']

/** Lowest and highest notes reachable in first position (open G to 4th finger on E). */
export const LOWEST = 55
export const HIGHEST = 83

const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']
const LETTER: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }

export function midiToName(midi: number): string {
  const m = Math.round(midi)
  return NAMES[((m % 12) + 12) % 12] + (Math.floor(m / 12) - 1)
}

/** Parse "A4", "F#5", "Bb3". Returns null for anything else. */
export function nameToMidi(name: string): number | null {
  const m = /^([A-Ga-g])([#b]?)(-?\d)$/.exec(name)
  if (!m) return null
  const accidental = m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0
  return LETTER[m[1].toUpperCase()] + accidental + (Number(m[3]) + 1) * 12
}

/**
 * `a4` is the tuning reference. Most orchestras use 440 Hz; some tune to
 * 442 or 443, and a teacher may ask you to match a piano that is a little off.
 */
export function midiToFreq(midi: number, a4 = 440): number {
  return a4 * 2 ** ((midi - 69) / 12)
}

/** Fractional MIDI number, so 69.1 is A4 ten cents sharp. */
export function freqToMidi(freq: number, a4 = 440): number {
  return 69 + 12 * Math.log2(freq / a4)
}

export type Fingering = {
  /** 0 = G, 1 = D, 2 = A, 3 = E */
  string: number
  /** 0 = open string, 1–4 = finger */
  finger: number
  /** Semitones above the open string. */
  semis: number
  /** What a teacher would say: "open", "1", "low 2", "high 2" ... */
  label: string
}

// Semitones above the open string -> finger, in first position.
const FINGER_FOR_SEMIS = [0, 1, 1, 2, 2, 3, 3, 4]
const LABEL_FOR_SEMIS = ['open', 'low 1', '1', 'low 2', 'high 2', '3', 'high 3', '4']

/**
 * First-position fingering for a note. Open strings are preferred over the
 * 4th finger unless `finger` asks for it. Returns null when the note is out
 * of first position or the requested finger cannot play it.
 */
export function fingeringFor(midi: number, finger?: number): Fingering | null {
  if (finger === 4) {
    const s = STRINGS.findIndex(st => midi - st.midi === 7)
    return s < 0 ? null : { string: s, finger: 4, semis: 7, label: '4' }
  }
  if (finger === 0) {
    const s = STRINGS.findIndex(st => st.midi === midi)
    return s < 0 ? null : { string: s, finger: 0, semis: 0, label: 'open' }
  }
  for (let s = STRINGS.length - 1; s >= 0; s--) {
    const semis = midi - STRINGS[s].midi
    // Only the E string needs its 4th finger: on the others the same note is the next open string.
    const max = s === STRINGS.length - 1 ? 7 : 6
    if (semis >= 0 && semis <= max) {
      const f = { string: s, finger: FINGER_FOR_SEMIS[semis], semis, label: LABEL_FOR_SEMIS[semis] }
      if (finger !== undefined && finger !== f.finger) return null
      return f
    }
  }
  return null
}

/** How a teacher would say where a note is played: "open A", "high 2 on D". Empty outside first position. */
export function fingeringName(midi: number): string {
  const f = fingeringFor(Math.round(midi))
  return f ? (f.finger === 0 ? `open ${STRINGS[f.string].name}` : `${f.label} on ${STRINGS[f.string].name}`) : ''
}

/**
 * Where a stopped note sits along the string, as a fraction of the string
 * length measured from the nut. Each semitone shortens the sounding length
 * by a factor of 2^(1/12).
 */
export function stopFraction(semis: number): number {
  return 1 - 2 ** (-semis / 12)
}

/** Nut to bridge on a full-size (4/4) violin. */
export const STRING_LENGTH_MM = 325

/**
 * How far a finger is from where it should be, in mm along the string,
 * given the pitch it produces. Positive means too close to the bridge
 * (sharp), negative too close to the scroll (flat). Both arguments are
 * semitones above the open string, as actually tuned. This is exact for an
 * ideal string: the sounding length is proportional to 1/frequency.
 */
export function fingerOffsetMm(actualSemis: number, targetSemis: number, stringMm = STRING_LENGTH_MM): number {
  return (stopFraction(actualSemis) - stopFraction(targetSemis)) * stringMm
}

/**
 * What to say when you are on a different note. On another string, that is
 * the bow arm's job: the G string is played with the arm highest, the E
 * lowest. On the right string, it is the finger.
 */
export function wrongNoteHint(heard: number, want: Fingering) {
  const name = `${midiToName(heard)}${fingeringName(heard) ? ` (${fingeringName(heard)})` : ''}`
  const played = fingeringFor(Math.round(heard))
  // An open string ringing, or a note that is only on another string.
  if (played && played.string !== want.string && (played.finger === 0 || want.finger === 0)) {
    const to = STRINGS[want.string].name
    return `That is the ${STRINGS[played.string].name} string: ${played.string > want.string ? 'raise' : 'lower'} your bow arm to the ${to}`
  }
  const off = heard - (STRINGS[want.string].midi + want.semis)
  return `You are playing ${name}, ${Math.abs(off) < 1.5 ? (off < 0 ? 'a little low' : 'a little high') : off < 0 ? 'too low' : 'too high'}`
}
