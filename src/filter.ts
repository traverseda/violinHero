// A second-order high-pass filter (RBJ cookbook, Butterworth Q). The game
// uses the browser's BiquadFilterNode with the same design; this copy lets
// tests and offline analysis of recordings see what the game sees.

export class HighPass {
  private b0: number; private b1: number; private b2: number; private a1: number; private a2: number
  private x1 = 0; private x2 = 0; private y1 = 0; private y2 = 0

  constructor(cutoff: number, sampleRate: number, q = Math.SQRT1_2) {
    const w = (2 * Math.PI * cutoff) / sampleRate
    const alpha = Math.sin(w) / (2 * q)
    const cos = Math.cos(w)
    const a0 = 1 + alpha
    this.b0 = (1 + cos) / 2 / a0
    this.b1 = -(1 + cos) / a0
    this.b2 = (1 + cos) / 2 / a0
    this.a1 = (-2 * cos) / a0
    this.a2 = (1 - alpha) / a0
  }

  /** Filter in place, keeping state across calls. */
  process(x: Float32Array) {
    for (let i = 0; i < x.length; i++) {
      const y = this.b0 * x[i] + this.b1 * this.x1 + this.b2 * this.x2 - this.a1 * this.y1 - this.a2 * this.y2
      this.x2 = this.x1; this.x1 = x[i]
      this.y2 = this.y1; this.y1 = y
      x[i] = y
    }
    return x
  }
}
