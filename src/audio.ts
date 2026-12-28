// Microphone input and a small synth for the reference melody and the click.

import { midiToFreq } from './violin.ts'
import { BowChangeDetector } from './bowchange.ts'
import { startTap } from './recorder.ts'

export class Mic {
  readonly ctx: AudioContext
  private analyser: AnalyserNode
  private stream: MediaStream
  readonly buf: Float32Array<ArrayBuffer>
  /** The microphone as an audio node, for the recorder to tap. */
  readonly source: MediaStreamAudioSourceNode
  /** After the high-pass: what the pitch detector and the bow-change detector hear. */
  readonly filtered: BiquadFilterNode
  private bowChanges = 0
  private stopBows: (() => void) | null = null

  private constructor(ctx: AudioContext, stream: MediaStream) {
    this.ctx = ctx
    this.stream = stream
    this.analyser = ctx.createAnalyser()
    this.analyser.fftSize = 2048 // ~43 ms at 48 kHz: three periods of the open G
    this.buf = new Float32Array(this.analyser.fftSize)
    this.source = ctx.createMediaStreamSource(stream)
    // High-pass at 80 Hz, well below open G (196 Hz). Some microphones carry
    // a large DC offset (one measured -0.10 of full scale, ten times the
    // violin), and rooms carry mains hum and rumble. Recordings tap the
    // unfiltered source, so they keep the raw signal.
    const hp = ctx.createBiquadFilter()
    hp.type = 'highpass'
    hp.frequency.value = 80
    hp.Q.value = Math.SQRT1_2
    this.source.connect(hp).connect(this.analyser)
    this.filtered = hp
  }

  /** Start listening for bow changes (bowchange.ts). Count them with takeBowChanges(). */
  async listenForBowChanges() {
    if (this.stopBows) return
    const det = new BowChangeDetector(this.ctx.sampleRate)
    this.stopBows = await startTap(this.ctx, this.filtered, x => { this.bowChanges += det.push(x).length })
  }

  /** Bow changes heard since the last call. */
  takeBowChanges() {
    const n = this.bowChanges
    this.bowChanges = 0
    return n
  }

  /**
   * Browsers clean up voice for calls by default. Those filters treat a
   * sustained violin tone as noise and pump its level, so they are all off.
   */
  static async open(ctx: AudioContext): Promise<Mic> {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    })
    return new Mic(ctx, stream)
  }

  /** Settings the browser actually applied, for the recording log. */
  settings() {
    return this.stream.getAudioTracks()[0]?.getSettings() ?? {}
  }

  read() {
    this.analyser.getFloatTimeDomainData(this.buf)
    return this.buf
  }

  close() {
    for (const t of this.stream.getTracks()) t.stop()
  }
}

export class Synth {
  private ctx: AudioContext
  private out: GainNode
  /** Tuning reference in Hz. */
  a4 = 440

  constructor(ctx: AudioContext) {
    this.ctx = ctx
    this.out = ctx.createGain()
    this.out.gain.value = 0.25
    this.out.connect(ctx.destination)
  }

  /** A bowed-ish tone: sawtooth through a low-pass, with a soft attack. */
  note(midi: number, seconds: number) {
    const t = this.ctx.currentTime
    const osc = this.ctx.createOscillator()
    const filter = this.ctx.createBiquadFilter()
    const env = this.ctx.createGain()
    osc.type = 'sawtooth'
    osc.frequency.value = midiToFreq(midi, this.a4)
    filter.type = 'lowpass'
    filter.frequency.value = 2500
    env.gain.setValueAtTime(0, t)
    env.gain.linearRampToValueAtTime(0.6, t + 0.05)
    env.gain.setValueAtTime(0.6, t + Math.max(0.06, seconds - 0.06))
    env.gain.linearRampToValueAtTime(0, t + seconds)
    osc.connect(filter).connect(env).connect(this.out)
    osc.start(t)
    osc.stop(t + seconds + 0.05)
  }

  /** A steady reference tone until the returned function is called. */
  drone(midi: number): () => void {
    const t = this.ctx.currentTime
    const osc = this.ctx.createOscillator()
    const filter = this.ctx.createBiquadFilter()
    const env = this.ctx.createGain()
    osc.type = 'sawtooth'
    osc.frequency.value = midiToFreq(midi, this.a4)
    filter.type = 'lowpass'
    filter.frequency.value = 1800
    env.gain.setValueAtTime(0, t)
    env.gain.linearRampToValueAtTime(0.4, t + 0.1)
    osc.connect(filter).connect(env).connect(this.out)
    osc.start(t)
    return () => {
      const now = this.ctx.currentTime
      env.gain.cancelScheduledValues(now)
      env.gain.setValueAtTime(env.gain.value, now)
      env.gain.linearRampToValueAtTime(0, now + 0.1)
      osc.stop(now + 0.15)
    }
  }

  click(accent: boolean) {
    const t = this.ctx.currentTime
    const osc = this.ctx.createOscillator()
    const env = this.ctx.createGain()
    osc.frequency.value = accent ? 1600 : 1100
    env.gain.setValueAtTime(0.5, t)
    env.gain.exponentialRampToValueAtTime(0.001, t + 0.05)
    osc.connect(env).connect(this.out)
    osc.start(t)
    osc.stop(t + 0.06)
  }
}

/** One continuous tone whose pitch can follow a line: the replay's playback and the guide tone. */
export class Tone {
  private osc: OscillatorNode
  private gain: GainNode
  private ctx: AudioContext
  constructor(ctx: AudioContext, level: number, type: OscillatorType) {
    this.ctx = ctx
    this.osc = ctx.createOscillator()
    this.osc.type = type
    const filter = ctx.createBiquadFilter()
    filter.type = 'lowpass'
    filter.frequency.value = 2200
    this.gain = ctx.createGain()
    this.gain.gain.value = 0
    const out = ctx.createGain()
    out.gain.value = level
    this.osc.connect(filter).connect(this.gain).connect(out).connect(ctx.destination)
    this.osc.start()
  }
  set(freq: number | null) {
    const t = this.ctx.currentTime
    if (freq) this.osc.frequency.setTargetAtTime(freq, t, 0.01)
    this.gain.gain.setTargetAtTime(freq ? 1 : 0, t, 0.02)
  }
  stop() {
    this.gain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.02)
    this.osc.stop(this.ctx.currentTime + 0.2)
  }
}

