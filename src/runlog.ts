// Records every run while you play (dev server only, and only while
// "Record runs" is ticked): the raw microphone, what the detector heard each
// frame, what the game did with it, and the result of every note. The game's
// feedback can then be checked against what was really played.

import { Recorder, saveRecording, stamp } from './recorder.ts'
import type { Pitch } from './pitch.ts'
import { meanCents, noteFraction, wobbleCents, type Session } from './session.ts'

/** [t, rms, hz, clarity, smoothed midi, song beat, matching, waiting] */
type Frame = [number, number, number | null, number | null, number | null, number, 0 | 1, 0 | 1]

export type RunMeta = {
  a4: number
  tunerCents: number[]
  mic: MediaTrackSettings
}

export class RunLog {
  private rec: Recorder
  private ctx: AudioContext
  private frames: Frame[] = []
  private started = new Date()
  private meta: RunMeta

  private constructor(ctx: AudioContext, rec: Recorder, meta: RunMeta) {
    this.ctx = ctx
    this.rec = rec
    this.meta = meta
  }

  static async start(ctx: AudioContext, source: AudioNode, meta: RunMeta) {
    return new RunLog(ctx, await Recorder.start(ctx, source), meta)
  }

  get seconds() {
    return this.rec.seconds
  }

  frame(rms: number, p: Pitch | null, smoothed: number | null, session: Session) {
    const r = (x: number, k: number) => Math.round(x * 10 ** k) / 10 ** k
    this.frames.push([
      r(this.ctx.currentTime - this.rec.startTime, 4), r(rms, 5),
      p ? r(p.freq, 2) : null, p ? r(p.clarity, 3) : null, smoothed === null ? null : r(smoothed, 3),
      r(session.beat, 4), session.matching ? 1 : 0, session.waiting ? 1 : 0,
    ])
  }

  /** Stop and save. `finished` is false for a run abandoned part way. */
  async finish(session: Session, finished: boolean) {
    const wav = this.rec.stop()
    const log = {
      format: 'violinhero-run/1',
      startedAt: this.started.toISOString(),
      finished,
      song: { id: session.song.id, title: session.song.title, tempo: session.song.tempo, meter: session.song.meter },
      options: session.opts,
      ...this.meta,
      sampleRate: this.rec.sampleRate,
      summary: session.summary(),
      notes: session.states.filter(s => s.note.midi !== null).map(s => ({
        token: s.note.token, start: s.note.start, dur: s.note.dur, midi: s.note.midi,
        fingering: s.note.fingering, bow: s.note.bow,
        grade: s.grade, heard: s.heard, open: s.open, found: s.found, fraction: noteFraction(s),
        meanCents: meanCents(s), wobble: wobbleCents(s),
      })),
      frameColumns: ['t', 'rms', 'hz', 'clarity', 'smoothedMidi', 'beat', 'matching', 'waiting'],
      frames: this.frames,
    }
    return saveRecording(`run-${stamp(this.started)}-${session.song.id.replace(/[^\w-]/g, '_')}`, wav, log)
  }
}
