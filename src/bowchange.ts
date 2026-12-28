// Hearing bow changes. When the bow reverses, the string stops for a moment:
// the level drops sharply and comes back. Notes played in one continuous
// bow have no such dip, even when the pitch changes. In the first real
// recording (December 2026, a beginner), the clear bow changes dipped 25 to
// 36 dB, while scratches and pressure changes within a stroke dipped 12 to
// 17 dB. But in a song, changing bow between repeated notes without
// stopping dipped only 15 to 18 dB, and some changes barely dipped at all.
// Missing a change holds the song in wait mode, while hearing a scratch as
// a change only lets a note through, so the threshold leans towards hearing
// them (13 dB: 4 of 7 such changes, still nothing in silence), and the game
// never relies on it alone (BOW_PATIENCE in session.ts).
// A dip of DIP_DB below the level of the last REF_MS, followed by a
// recovery of RECOVER_DB, counts as a change. Stopping and starting again
// counts too, since that is also a new stroke. The level must have been
// sustained (its median above FLOOR_DB), so a click in a silent room is not
// a level to dip from. Dips closer than REFRACTORY_MS are one change: a
// shaky reversal bounces.

export const HOP_MS = 5
export const REF_MS = 250
export const DIP_DB = 13
export const RECOVER_DB = 6
/** Below this, there is no bowed sound to dip from (about the silence gate). */
export const FLOOR_DB = -52
export const REFRACTORY_MS = 300

export class BowChangeDetector {
  private hop: number
  private acc = 0
  private accN = 0
  private hops = 0
  private sampleRate: number
  private window: number[] = []
  private windowSize: number
  private dip: { min: number; at: number; ref: number } | null = null
  private lastEvent = -Infinity
  /** Depth in dB of each event returned, for analysis. */
  depths: number[] = []

  private dipDb: number

  constructor(sampleRate: number, dipDb = DIP_DB) {
    this.dipDb = dipDb
    this.sampleRate = sampleRate
    this.hop = Math.round((sampleRate * HOP_MS) / 1000)
    this.windowSize = Math.round(REF_MS / HOP_MS)
  }

  /** Seconds of audio processed so far. */
  get time() {
    return (this.hops * this.hop + this.accN) / this.sampleRate
  }

  /** Feed high-passed samples. Returns the times (seconds, at the bottom of each dip) of bow changes completed in this block. */
  push(x: Float32Array): number[] {
    const events: number[] = []
    for (let i = 0; i < x.length; i++) {
      this.acc += x[i] * x[i]
      if (++this.accN < this.hop) continue
      const db = 10 * Math.log10(this.acc / this.accN + 1e-12)
      this.acc = 0
      this.accN = 0
      this.hops++
      const t = (this.hops * this.hop) / this.sampleRate
      const ref = this.window.length ? Math.max(...this.window) : db
      const sorted = this.window.slice().sort((a, b) => a - b)
      const sustained = sorted.length >= this.windowSize / 2 && sorted[sorted.length >> 1] > FLOOR_DB
      if (this.dip) {
        if (db < this.dip.min) this.dip = { ...this.dip, min: db, at: t }
        else if (db >= this.dip.min + RECOVER_DB) {
          if (this.dip.at - this.lastEvent >= REFRACTORY_MS / 1000) {
            events.push(this.dip.at)
            this.depths.push(this.dip.ref - this.dip.min)
            this.lastEvent = this.dip.at
          }
          this.dip = null
          this.window = [] // measure the next dip from the new stroke's level
        }
      } else if (sustained && db < ref - this.dipDb) {
        this.dip = { min: db, at: t, ref }
      }
      this.window.push(db)
      if (this.window.length > this.windowSize) this.window.shift()
    }
    return events
  }
}
