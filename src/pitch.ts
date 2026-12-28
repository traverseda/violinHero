// Monophonic pitch detection with the YIN algorithm
// (de Cheveigné & Kawahara, 2002). A violin tone has strong upper partials,
// which fool a plain FFT peak picker into reporting an octave or a fifth
// above. YIN works on the period of the waveform instead, so it is robust to
// that, and it is cheap enough to run on every animation frame.

export type Pitch = {
  /** Hz */
  freq: number
  /** 0..1, how periodic the frame is. Bowed notes are usually above 0.9. */
  clarity: number
  /** Root-mean-square level of the frame. */
  rms: number
}

export type PitchOptions = {
  minFreq?: number
  maxFreq?: number
  /** Frames quieter than this are treated as silence. */
  minRms?: number
  /** YIN absolute threshold; lower is stricter. */
  threshold?: number
}

const scratch = new Map<number, Float32Array>()

export function detectPitch(buf: Float32Array, sampleRate: number, opts: PitchOptions = {}): Pitch | null {
  // maxFreq sits just above B5, the top of first position. Higher candidates
  // are octave errors: a plucked note whose fundamental has faded reads as
  // its own second harmonic (seen in a real recording, December 2026).
  // minRms applies after the high-pass filter in audio.ts. A real room
  // measured about 0.0008; quiet bowing about 0.005.
  const { minFreq = 170, maxFreq = 1100, minRms = 0.003, threshold = 0.15 } = opts

  let sum = 0
  for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i]
  const rms = Math.sqrt(sum / buf.length)
  if (rms < minRms) return null

  const tauMin = Math.max(2, Math.floor(sampleRate / maxFreq))
  const tauMax = Math.min(Math.floor(sampleRate / minFreq), Math.floor(buf.length / 2))
  const window = buf.length - tauMax
  let d = scratch.get(tauMax + 1)
  if (!d) scratch.set(tauMax + 1, (d = new Float32Array(tauMax + 1)))

  // Difference function, then cumulative mean normalised difference.
  d[0] = 1
  let running = 0
  for (let tau = 1; tau <= tauMax; tau++) {
    let s = 0
    for (let i = 0; i < window; i++) {
      const delta = buf[i] - buf[i + tau]
      s += delta * delta
    }
    running += s
    d[tau] = running === 0 ? 1 : (s * tau) / running
  }

  // First dip below the threshold, followed down to its local minimum.
  let tau = -1
  for (let t = tauMin; t <= tauMax; t++) {
    if (d[t] < threshold) {
      while (t + 1 <= tauMax && d[t + 1] < d[t]) t++
      tau = t
      break
    }
  }
  if (tau < 0) return null

  // Parabolic interpolation between neighbouring lags for sub-sample accuracy.
  let better = tau
  if (tau > 1 && tau < tauMax) {
    const a = d[tau - 1], b = d[tau], c = d[tau + 1]
    const denom = a - 2 * b + c
    if (denom !== 0) better = tau + (a - c) / (2 * denom)
  }
  return { freq: sampleRate / better, clarity: 1 - d[tau], rms }
}

/**
 * Median of the last few readings. A single bad frame (a bow change, a
 * scratch) then does not flash a wrong note on screen.
 */
/** About 170 ms at 60 frames a second; the octave glitches measured lasted up to 8 frames. */
const MAX_FOLDS = 10

export class PitchSmoother {
  private history: (number | null)[] = []
  private size: number
  /** Consecutive frames folded back an octave. */
  private folds = 0
  constructor(size = 5) {
    this.size = size
  }

  push(midi: number | null): number | null {
    // A jump of exactly an octave from the running pitch is almost always the
    // detector locking onto the second harmonic, not the player: fold it back.
    // A real octave leap holds steady, so after MAX_FOLDS frames believe it.
    const last = this.history.filter((m): m is number => m !== null).at(-1)
    if (midi !== null && last !== undefined && Math.abs(Math.abs(midi - last) - 12) < 0.5) {
      if (++this.folds <= MAX_FOLDS) midi -= Math.sign(midi - last) * 12
      else { this.folds = 0; this.history = [] }
    } else if (midi !== null) {
      this.folds = 0
    }
    this.history.push(midi)
    if (this.history.length > this.size) this.history.shift()
    const voiced = this.history.filter((m): m is number => m !== null)
    // Need a majority of voiced frames before reporting anything.
    if (voiced.length * 2 <= this.history.length) return null
    voiced.sort((a, b) => a - b)
    return voiced[voiced.length >> 1]
  }

  clear() {
    this.history = []
  }
}
