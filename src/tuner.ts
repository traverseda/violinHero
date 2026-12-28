// Tuning the four open strings. Pure logic; tunerView.ts draws it.

import { STRINGS } from './violin.ts'

/** The open string closest to a (fractional MIDI) pitch. */
export function nearestString(midi: number): number {
  let best = 0
  for (let s = 1; s < STRINGS.length; s++)
    if (Math.abs(midi - STRINGS[s].midi) < Math.abs(midi - STRINGS[best].midi)) best = s
  return best
}

export type TunerReading = {
  string: number
  /** Smoothed cents from the open string's pitch. */
  cents: number
  inTune: boolean
  /** What to do, in words. */
  advice: string
}

/** Within this many cents the string counts as in tune. */
export const IN_TUNE = 5
/** Seconds a string must stay in tune before it is ticked off. */
export const HOLD = 0.6
/** Beyond this many cents the peg is the right tool rather than the fine tuner. */
export const PEG = 30

export class Tuner {
  done = [false, false, false, false]
  /**
   * Where each open string was left, in cents from its nominal pitch: the
   * last reading taken on it. Finger feedback measures from these, so a
   * string left 3 cents flat does not make every finger on it look flat.
   */
  measured = [0, 0, 0, 0]
  /** null: choose the string from the pitch heard. */
  locked: number | null = null
  private smoothed: number | null = null
  private recent: number[][] = [[], [], [], []]
  private lastString = -1
  private held = 0

  update(dt: number, midi: number | null): TunerReading | null {
    if (midi === null) {
      this.smoothed = null
      this.held = 0
      return null
    }
    const string = this.locked ?? nearestString(midi)
    const raw = (midi - STRINGS[string].midi) * 100
    // Ease the needle so it is readable; jump when the string changes or the pitch moves a lot.
    if (this.smoothed === null || string !== this.lastString || Math.abs(raw - this.smoothed) > 60) this.smoothed = raw
    else this.smoothed += (raw - this.smoothed) * (1 - Math.exp(-dt * 10))
    if (string !== this.lastString) this.held = 0
    this.lastString = string

    const cents = this.smoothed
    // Remember the median of the last half second, not the last frame:
    // the last frame is often the bow leaving the string.
    if (Math.abs(raw) <= 50) {
      const r = this.recent[string]
      r.push(raw)
      if (r.length > 30) r.shift()
      const sorted = r.slice().sort((a, b) => a - b)
      this.measured[string] = sorted[sorted.length >> 1]
    }
    const inTune = Math.abs(cents) <= IN_TUNE
    this.held = inTune ? this.held + dt : 0
    if (this.held >= HOLD) this.done[string] = true

    const name = STRINGS[string].name
    let advice: string
    if (Math.abs(cents) > 300) advice = `That is far from ${name}. Is this the ${name} string?`
    else if (inTune) advice = `${name} is in tune`
    else {
      const tool = Math.abs(cents) > PEG ? 'peg' : 'fine tuner'
      advice = cents < 0 ? `Too low: tighten with the ${tool}` : `Too high: loosen with the ${tool}`
    }
    return { string, cents, inTune, advice }
  }

  reset() {
    this.done = [false, false, false, false]
    this.held = 0
  }
}
