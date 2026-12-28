// Guided recording of test exercises on a real violin. It records the raw
// microphone and logs what the detector made of every frame, then saves
// both for offline analysis. No playing ability is needed: the exercises
// only ask for open strings, plucks and a finger slide.

import { Recorder, saveRecording, stamp } from './recorder.ts'
import type { Pitch } from './pitch.ts'
import { freqToMidi, midiToName } from './violin.ts'

type Step = { id: string; title: string; html: string; seconds: number; auto?: boolean }

export const STEPS: Step[] = [
  {
    id: 'silence', title: 'Room silence', seconds: 10, auto: true,
    html: `<p>Sit still and keep quiet for ten seconds. This measures the room's background noise.
      The next step starts by itself.</p>`,
  },
  {
    id: 'open-bowed', title: 'Bowed open strings', seconds: 70,
    html: `<p>Draw the bow slowly across one string at a time, without pressing any fingers down.
      Take about three seconds for each bow, alternating away from you and back.</p>
      <ol><li>Four bows on <b>G</b>, the thickest string</li><li>Four on <b>D</b></li><li>Four on <b>A</b></li><li>Four on <b>E</b>, the thinnest</li></ol>
      <p>Bow halfway between the bridge and the end of the fingerboard. Scratchy sound is fine. That is part of what we are measuring.</p>`,
  },
  {
    id: 'pizzicato', title: 'Plucked open strings', seconds: 40,
    html: `<p>Pluck each open string with the side of a right-hand finger, over the end of the fingerboard.
      Do three plucks per string, G, D, A, then E, and let each one fade away before the next.</p>`,
  },
  {
    id: 'slide', title: 'Finger slide on the A string', seconds: 45,
    html: `<p>Use the <b>A</b> string, the second thinnest. Press one left-hand fingertip on it close to the nut,
      the top end of the fingerboard near the pegs.</p>
      <p>Keep bowing steadily, and slowly slide the finger about 10 cm towards the bridge and back, taking
      about five seconds each way. Do it three times. If the bow runs out, change direction and carry on.</p>`,
  },
  {
    id: 'spots', title: 'Finger spots on the A string', seconds: 50,
    html: `<p>Still on the <b>A</b> string, press a finger at each spot and bow for about three seconds:</p>
      <ol><li><b>3.4 cm</b> from the nut (where the 1st finger goes, the note B)</li>
      <li><b>6.7 cm</b> (2nd finger, C♯)</li><li><b>8.2 cm</b> (3rd finger, D)</li></ol>
      <p>Measure roughly, or use the tapes if your violin has them. Do the set twice. Being off is fine: the recording shows
      how far off, and whether the game noticed.</p>`,
  },
]

/** One logged frame: [seconds since start, rms, raw Hz or null, clarity or null, smoothed MIDI or null] */
type Frame = [number, number, number | null, number | null, number | null]

export type CaptureContext = {
  ctx: AudioContext
  source: AudioNode
  a4: number
  tuning: number[]
  mic: MediaTrackSettings
}

export class CaptureView {
  private root: HTMLElement
  private rec: Recorder | null = null
  private context: CaptureContext | null = null
  private step = -1 // -1: the preparation card
  private stepStart = 0
  private marks: { id: string; start: number; end: number | null }[] = []
  private frames: Frame[] = []
  private startedAt = ''
  private saving = false
  private onDone: () => void

  constructor(root: HTMLElement, onDone: () => void) {
    this.root = root
    this.onDone = onDone
    this.q('.cap-next').onclick = () => this.next()
    this.q('.cap-cancel').onclick = () => this.cancel()
    this.render()
  }

  get open() {
    return !this.root.hidden
  }

  get recording() {
    return this.rec !== null
  }

  private q(sel: string) {
    return this.root.querySelector(sel) as HTMLElement
  }

  show(context: CaptureContext) {
    this.context = context
    this.step = -1
    this.root.hidden = false
    this.render()
  }

  private now() {
    return this.context!.ctx.currentTime - (this.rec?.startTime ?? 0)
  }

  private async next() {
    if (this.saving) return
    if (this.step === -1) {
      this.rec = await Recorder.start(this.context!.ctx, this.context!.source)
      this.frames = []
      this.marks = []
      this.startedAt = new Date().toISOString()
    } else {
      this.marks[this.marks.length - 1].end = this.now()
    }
    this.step++
    if (this.step >= STEPS.length) return this.finish()
    this.stepStart = this.now()
    this.marks.push({ id: STEPS[this.step].id, start: this.stepStart, end: null })
    this.render()
  }

  private cancel() {
    this.rec?.stop()
    this.rec = null
    this.root.hidden = true
    this.onDone()
  }

  private async finish() {
    this.saving = true
    this.render()
    const wav = this.rec!.stop()
    const sampleRate = this.rec!.sampleRate
    this.rec = null
    const log = {
      format: 'violinhero-capture/1',
      startedAt: this.startedAt,
      userAgent: navigator.userAgent,
      sampleRate,
      a4: this.context!.a4,
      tunerCents: this.context!.tuning,
      micSettings: this.context!.mic,
      steps: this.marks,
      frameColumns: ['t', 'rms', 'hz', 'clarity', 'smoothedMidi'],
      frames: this.frames,
    }
    const where = await saveRecording('capture-' + stamp(new Date(this.startedAt)), wav, log)
    this.saving = false
    this.q('.cap-body').innerHTML = `<h3>Done, thank you</h3><p>${where}</p><p>Tell Claude the recording is there.</p>`
    this.q('.cap-next').hidden = true
    this.q('.cap-cancel').textContent = 'Close'
  }

  /** Called every frame while open, with the detector's raw and smoothed output. */
  update(rms: number, p: Pitch | null, smoothed: number | null) {
    if (!this.open) return
    const level = Math.min(1, Math.sqrt(rms) * 2.5)
    this.q('.cap-level').style.width = level * 100 + '%'
    this.q('.cap-hear').textContent = p
      ? `Hearing ${midiToName(freqToMidi(p.freq, this.context!.a4))}, ${p.freq.toFixed(1)} Hz, clarity ${p.clarity.toFixed(2)}`
      : rms > 0.01 ? 'Hearing sound, but no clear pitch' : 'Quiet'
    if (!this.rec) return
    const t = this.now()
    this.frames.push([round(t, 4), round(rms, 5), p ? round(p.freq, 2) : null, p ? round(p.clarity, 3) : null, smoothed === null ? null : round(smoothed, 3)])
    const s = STEPS[this.step]
    if (!s) return
    const elapsed = t - this.stepStart
    this.q('.cap-progress').style.width = Math.min(100, (elapsed / s.seconds) * 100) + '%'
    this.q('.cap-time').textContent = `${Math.floor(elapsed)} s of about ${s.seconds} s · recording ${Math.floor(this.rec.seconds)} s in total`
    if (s.auto && elapsed >= s.seconds) this.next()
  }

  private render() {
    const body = this.q('.cap-body')
    const next = this.q('.cap-next')
    next.hidden = false
    this.q('.cap-cancel').textContent = 'Cancel'
    if (this.saving) {
      body.innerHTML = '<p>Saving…</p>'
      next.hidden = true
      return
    }
    if (this.step === -1) {
      body.innerHTML = `<h3>Before you start</h3>
        <ul>
          <li><b>Tighten the bow.</b> Turn the screw at the end of the bow, by the frog, clockwise until the hair is about a
            pencil's width from the wooden stick at its middle. Loosen it again when you put the bow away.</li>
          <li><b>Rosin.</b> If the bow is new, rub the rosin cake along the hair 10 to 20 times. A bow with no rosin makes almost no sound.</li>
          <li><b>Tune</b> with the Tuner first if you can. Turn the pegs only a little at a time, and be gentle with the E string, which breaks easily.</li>
          <li><b>Hold it however is comfortable:</b> under the chin, or upright on your knee like a small cello. It does not matter for this.</li>
          <li>Keep this computer about a metre away. There are ${STEPS.length} short steps, about four minutes in all.</li>
        </ul>
        <p class="muted">This records the microphone until you finish or cancel. The recording stays on this computer.</p>`
      next.textContent = 'Start recording'
      this.q('.cap-steps').innerHTML = ''
      return
    }
    const s = STEPS[this.step]
    this.q('.cap-steps').innerHTML = STEPS.map((x, i) => `<span class="${i < this.step ? 'done' : i === this.step ? 'now' : ''}">${i + 1}. ${x.title}</span>`).join('')
    body.innerHTML = `<h3>${this.step + 1}. ${s.title}</h3>${s.html}`
    next.textContent = this.step === STEPS.length - 1 ? 'Finish and save' : s.auto ? 'Skip' : 'Next step'
  }
}

function round(x: number, places: number) {
  const k = 10 ** places
  return Math.round(x * k) / k
}
