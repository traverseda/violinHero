// The importer: a recording in, a draft song out. Basic Pitch transcribes
// the audio in the browser; transcribe.ts cleans the notes up, splits them
// into tracks, finds the tempo and writes the song. This page lets you
// steer each step, listen to the recording against the result, and edit.

import { SongError, parseSong } from './song.ts'
import { saveSong } from './library.ts'
import { Recorder } from './recorder.ts'
import { midiToFreq, midiToName, LOWEST, HIGHEST } from './violin.ts'
import {
  CLEAN_DEFAULTS, autoTranspose, clean, estimateTempo, joinFragments, quantize, splitTracks, toSongText,
  type QNote, type RawNote,
} from './transcribe.ts'

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
const input = <T extends HTMLInputElement | HTMLSelectElement = HTMLInputElement>(id: string) => $(id) as T

const SAMPLE_RATE = 22050 // what Basic Pitch was trained on

let audio: AudioBuffer | null = null
let raw: RawNote[] = []
let fileName = ''
let tracks = { top: [] as RawNote[], below: [] as RawNote[] }
let song: QNote[] = []
let muted = { top: false, below: false }

// ------------------------------------------------------------ transcribing

async function decode(file: Blob) {
  const ctx = new AudioContext()
  const decoded = await ctx.decodeAudioData(await file.arrayBuffer())
  void ctx.close()
  // Mono at 22050 Hz: an offline context mixes down and resamples.
  const off = new OfflineAudioContext(1, Math.ceil(decoded.duration * SAMPLE_RATE), SAMPLE_RATE)
  const src = off.createBufferSource()
  src.buffer = decoded
  src.connect(off.destination)
  src.start()
  return off.startRendering()
}

async function transcribe(buffer: AudioBuffer) {
  status('Loading the transcription model…')
  const bp = await import('@spotify/basic-pitch')
  const model = new bp.BasicPitch(import.meta.env.BASE_URL + 'basic-pitch/model.json')
  const frames: number[][] = [], onsets: number[][] = [], contours: number[][] = []
  status('Listening…')
  await model.evaluateModel(buffer, (f, o, c) => { frames.push(...f); onsets.push(...o); contours.push(...c) }, p => {
    $('progress').style.width = Math.round(p * 100) + '%'
  })
  // Generous thresholds here; the confidence slider filters afterwards.
  const events = bp.noteFramesToTime(bp.addPitchBendsToNoteEvents(contours, bp.outputToNotesPoly(frames, onsets, 0.4, 0.25, 5)))
  return events.map(e => ({ start: e.startTimeSeconds, dur: e.durationSeconds, midi: e.pitchMidi, amp: e.amplitude }))
}

const songText = () => document.getElementById('song') as HTMLTextAreaElement

function status(text: string) {
  $('status').textContent = text
}

/** When a recording was made to the metronome: its tempo, and when the first click fell, in seconds into the recording. */
type Clicks = { bpm: number; meter: number; first: number }

async function load(blob: Blob, name: string, clicks?: Clicks) {
  stop()
  fileName = name
  $('work').hidden = true
  $('progress').style.width = '0'
  try {
    status('Decoding…')
    audio = await decode(blob)
    const t0 = performance.now()
    raw = await transcribe(audio)
    status(`${raw.length} notes heard in ${audio.duration.toFixed(0)} s of audio (took ${((performance.now() - t0) / 1000).toFixed(0)} s).`)
  } catch (e) {
    status(`Could not read that: ${(e as Error).message}`)
    return
  }
  input('title').value = name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ')
  input<HTMLSelectElement>('transpose').value = String(autoTranspose(raw))
  $('work').hidden = false
  if (!clicks) return update(true)
  // The metronome says where the beats and bars are.
  const period = 60 / clicks.bpm
  input('bpm').value = String(clicks.bpm)
  input<HTMLSelectElement>('meter').value = String(clicks.meter)
  input('phase').value = String(((clicks.first % period) / period).toFixed(2))
  update()
  const k0 = Math.round((songOrigin() - clicks.first) / period)
  input<HTMLSelectElement>('downbeat').value = String((((-k0) % clicks.meter) + clicks.meter) % clicks.meter)
  update()
}

input('file').onchange = () => {
  const file = input('file').files?.[0]
  if (file) void load(file, file.name)
}

// ------------------------------------------------------------ recording

let rec: { ctx: AudioContext; stream: MediaStream; recorder: Recorder; analyser: AnalyserNode; timer: number; raf: number; clicks?: Clicks } | null = null
let lastTake: Blob | null = null

async function startRecording() {
  let stream: MediaStream
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } })
  } catch (e) {
    status(`No microphone: ${(e as Error).message}`)
    return
  }
  const c = new AudioContext()
  const src = c.createMediaStreamSource(stream)
  const recorder = await Recorder.start(c, src)
  const analyser = c.createAnalyser()
  analyser.fftSize = 1024
  src.connect(analyser)
  let clicks: Clicks | undefined
  let timer = 0
  if (input('rec-click').checked) {
    const bpm = Math.min(200, Math.max(40, Number(input('rec-bpm').value) || 80))
    const meter = Number(input<HTMLSelectElement>('rec-meter').value)
    const period = 60 / bpm
    const first = c.currentTime + 0.4
    clicks = { bpm, meter, first: first - recorder.startTime }
    // Schedule clicks a little ahead, for as long as the recording runs.
    let k = 0
    const ahead = () => {
      while (first + k * period < c.currentTime + 0.5) click(c, first + k * period, k % meter === 0, k < meter), k++
    }
    ahead()
    timer = window.setInterval(ahead, 100)
  }
  const buf = new Float32Array(analyser.fftSize)
  const meterTick = () => {
    if (!rec) return
    analyser.getFloatTimeDomainData(buf)
    const rms = Math.sqrt(buf.reduce((a, x) => a + x * x, 0) / buf.length)
    $('rec-level').style.width = Math.min(100, Math.max(0, (20 * Math.log10(rms + 1e-9) + 60) * (100 / 54))) + '%'
    status(`Recording… ${recorder.seconds.toFixed(0)} s. Press Stop when you are done.`)
    rec.raf = requestAnimationFrame(meterTick)
  }
  rec = { ctx: c, stream, recorder, analyser, timer, raf: requestAnimationFrame(meterTick), clicks }
  $('rec').textContent = '■ Stop'
  $('rec').classList.add('on')
  $('rec-save').hidden = true
}

/** A short high click: accented on the bar, and louder in the count-in bar. */
function click(c: AudioContext, at: number, bar: boolean, countIn: boolean) {
  const o = c.createOscillator()
  const g = c.createGain()
  o.frequency.value = bar ? 2000 : 1500
  const level = (countIn ? 0.5 : 0.3) * (bar ? 1 : 0.7)
  g.gain.setValueAtTime(level, at)
  g.gain.exponentialRampToValueAtTime(0.001, at + 0.03)
  o.connect(g).connect(c.destination)
  o.start(at)
  o.stop(at + 0.04)
}

async function stopRecording() {
  if (!rec) return
  const r = rec
  rec = null
  cancelAnimationFrame(r.raf)
  clearInterval(r.timer)
  lastTake = r.recorder.stop()
  for (const t of r.stream.getTracks()) t.stop()
  void r.ctx.close()
  $('rec').textContent = '● Record'
  $('rec').classList.remove('on')
  $('rec-level').style.width = '0'
  $('rec-save').hidden = false
  const name = `Recording ${new Date().toLocaleString()}`
  await load(lastTake, name, r.clicks)
}

$('rec').onclick = () => (rec ? stopRecording() : startRecording())
$('rec-save').onclick = () => {
  if (!lastTake) return
  const a = document.createElement('a')
  a.href = URL.createObjectURL(lastTake)
  a.download = `violinhero-recording-${new Date().toISOString().slice(0, 19).replace(/:/g, '-')}.wav`
  a.click()
}

// ------------------------------------------------------------ the pipeline

function update(detectTempo = false) {
  const opts = {
    ...CLEAN_DEFAULTS,
    transpose: Number(input<HTMLSelectElement>('transpose').value),
    minAmp: Number(input('min-amp').value),
    minDur: Number(input('min-dur').value),
  }
  $('min-amp-out').textContent = opts.minAmp.toFixed(2)
  $('min-dur-out').textContent = Math.round(opts.minDur * 1000) + ' ms'
  tracks = splitTracks(clean(raw, opts))
  $('n-top').textContent = `(${tracks.top.length} notes)`
  $('n-below').textContent = `(${tracks.below.length} notes)`
  const chosen = chosenLine()
  $('join-out').textContent = Number(input('join').value) ? Math.round(Number(input('join').value) * 1000) + ' ms' : 'off'

  if (detectTempo) {
    const t = estimateTempo(chosen.map(n => n.start))
    input('bpm').value = String(t.bpm)
    input('phase').value = String((t.phase / (60 / t.bpm)).toFixed(2))
  }
  const bpm = Math.max(30, Number(input('bpm').value) || 100)
  const meter = Number(input<HTMLSelectElement>('meter').value)
  const down = input<HTMLSelectElement>('downbeat')
  if (down.options.length !== meter) {
    const keep = Math.min(Number(down.value) || 0, meter - 1)
    down.replaceChildren(...Array.from({ length: meter }, (_, i) => new Option(String(i + 1), String(i))))
    down.value = String(keep)
  }
  const phase = Number(input('phase').value) * (60 / bpm)
  song = quantize(chosen, { bpm, phase, grid: Number(input<HTMLSelectElement>('grid').value) })
  const text = toSongText(song, { title: input('title').value || 'Imported', bpm, meter, downbeat: Number(down.value), source: fileName })
  songText().value = text
  checkSong()
  draw()
}

function checkSong() {
  try {
    parseSong(songText().value, 'custom')
    $('song-error').textContent = ''
    return true
  } catch (e) {
    $('song-error').textContent = e instanceof SongError ? e.message : String(e)
    return false
  }
}

for (const id of ['min-amp', 'min-dur', 'join', 'transpose', 'use-top', 'use-below', 'bpm', 'phase', 'meter', 'downbeat', 'grid', 'title'])
  $(id).addEventListener('input', () => update())
$('detect').onclick = () => update(true)
$('half').onclick = () => { input('bpm').value = String(Number(input('bpm').value) / 2); update() }
$('double').onclick = () => { input('bpm').value = String(Number(input('bpm').value) * 2); update() }
$('song').addEventListener('input', checkSong)
for (const k of ['top', 'below'] as const)
  $('mute-' + k).onclick = () => {
    muted[k] = !muted[k]
    $('mute-' + k).textContent = muted[k] ? '🔇' : '🔊'
    $('mute-' + k).classList.toggle('off', muted[k])
  }

$('use').onclick = () => {
  if (!checkSong()) return
  const id = saveSong(localStorage, songText().value)
  location.href = './?song=' + encodeURIComponent('my/' + id)
}
$('download').onclick = () => {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([songText().value], { type: 'text/plain' }))
  a.download = (input('title').value || 'imported').replace(/[^\w-]+/g, '-').toLowerCase() + '.song'
  a.click()
}

// ------------------------------------------------------------ the roll

const PX_PER_SEC = 90
const roll = $<HTMLCanvasElement>('roll')
let playhead = 0

/** Pitch range on screen: first position, widened to show what was dropped nearby. */
const LO = LOWEST - 5, HI = HIGHEST + 5

function draw() {
  if (!audio) return
  const W = Math.ceil(audio.duration * PX_PER_SEC) + 40, H = 320
  const dpr = devicePixelRatio || 1
  roll.style.width = W + 'px'
  roll.width = W * dpr
  roll.height = H * dpr
  const g = roll.getContext('2d')!
  g.setTransform(dpr, 0, 0, dpr, 0, 0)
  const X = (t: number) => 30 + t * PX_PER_SEC
  const rowH = H / (HI - LO + 1)
  const Y = (m: number) => H - (m - LO + 1) * rowH
  g.fillStyle = '#15171d'
  g.fillRect(0, 0, W, H)
  // Rows: first position shaded, note names on the C and the open strings.
  for (let m = LO; m <= HI; m++) {
    const inRange = m >= LOWEST && m <= HIGHEST
    g.fillStyle = inRange ? (m % 12 === 0 ? '#20242d' : '#1a1d24') : '#121419'
    g.fillRect(0, Y(m), W, rowH - 0.5)
    if (inRange && [55, 62, 69, 76, 60, 72].includes(m)) {
      g.fillStyle = '#8a93a3'
      g.font = '10px system-ui, sans-serif'
      g.fillText(midiToName(m), 2, Y(m) + rowH - 2)
    }
  }
  // Beats and bars.
  const bpm = Number(input('bpm').value) || 100, period = 60 / bpm
  const phase = Number(input('phase').value) * period
  const meter = Number(input<HTMLSelectElement>('meter').value)
  const origin = song.length ? songOrigin() : phase
  for (let k = Math.floor((0 - origin) / period); origin + k * period < audio.duration; k++) {
    const t = origin + k * period
    if (t < 0) continue
    const bar = ((k - Number(input<HTMLSelectElement>('downbeat').value)) % meter + meter) % meter === 0
    g.fillStyle = bar ? '#4a5060' : '#262a33'
    g.fillRect(X(t), 0, bar ? 2 : 1, H)
  }
  // Everything heard, then the tracks.
  const box = (n: RawNote, fill: string) => {
    g.fillStyle = fill
    g.fillRect(X(n.start), Y(n.midi) + 1, Math.max(2, n.dur * PX_PER_SEC), rowH - 2)
  }
  const shown = Number(input<HTMLSelectElement>('transpose').value)
  for (const n of raw) if (n.midi + shown >= LO && n.midi + shown <= HI) box({ ...n, midi: n.midi + shown }, '#3a3f4b')
  for (const n of tracks.below) box(n, input('use-below').checked ? '#ffb703cc' : '#ffb70355')
  for (const n of tracks.top) box(n, input('use-top').checked ? '#4cc9f0cc' : '#4cc9f055')
  // The song, snapped: outlines on the beat grid.
  g.strokeStyle = '#ffffff'
  g.lineWidth = 1.5
  for (const q of song) {
    if (q.midi === null) continue
    const t = origin + q.beat * period
    g.strokeRect(X(t) + 0.5, Y(q.midi) + 0.5, q.dur * period * PX_PER_SEC - 1, rowH - 1)
  }
  // Playhead.
  g.fillStyle = '#ff5d5d'
  g.fillRect(X(playhead) - 1, 0, 2, H)
}

/** The line that becomes the song: the ticked tracks, one note at a time, fragments joined. */
function chosenLine() {
  const notes = [...(input('use-top').checked ? tracks.top : []), ...(input('use-below').checked ? tracks.below : [])]
  return joinFragments(notes, Number(input('join').value))
}

/** When beat 0 of the song falls, in seconds: the beat at or before the first note. */
function songOrigin() {
  const bpm = Number(input('bpm').value) || 100, period = 60 / bpm
  const phase = Number(input('phase').value) * period
  const first = chosenLine()[0]
  if (!first) return phase
  const grid = Number(input<HTMLSelectElement>('grid').value)
  const b = Math.round((first.start - phase) / period / grid) * grid
  return phase + Math.floor(b) * period
}

roll.onclick = e => {
  const r = roll.getBoundingClientRect()
  playhead = Math.max(0, (e.clientX - r.left - 30) / PX_PER_SEC)
  if (player) play()
  else draw()
}

// ------------------------------------------------------------ playback

let ctx: AudioContext | null = null
let player: { out: GainNode; startedAt: number; from: number; raf: number } | null = null

function tone(c: AudioContext, out: AudioNode, midi: number, at: number, dur: number, level: number, type: OscillatorType) {
  const o = c.createOscillator()
  const env = c.createGain()
  o.type = type
  o.frequency.value = midiToFreq(midi)
  env.gain.setValueAtTime(0, at)
  env.gain.linearRampToValueAtTime(level, at + 0.02)
  env.gain.setValueAtTime(level, at + Math.max(0.03, dur - 0.05))
  env.gain.linearRampToValueAtTime(0, at + dur)
  o.connect(env).connect(out)
  o.start(at)
  o.stop(at + dur + 0.05)
}

function play() {
  stop()
  if (!audio) return
  ctx ??= new AudioContext()
  const c = ctx
  const out = c.createGain()
  out.connect(c.destination)
  const at = c.currentTime + 0.05, from = playhead
  if (input('hear-audio').checked) {
    const src = c.createBufferSource()
    src.buffer = audio
    src.connect(out)
    src.start(at, from)
  }
  const lp = c.createBiquadFilter()
  lp.type = 'lowpass'
  lp.frequency.value = 2500
  lp.connect(out)
  const sched = (notes: { start: number; dur: number; midi: number }[], level: number, type: OscillatorType) => {
    for (const n of notes) {
      if (n.start + n.dur <= from) continue
      const s = Math.max(n.start, from)
      tone(c, lp, n.midi, at + s - from, n.start + n.dur - s, level, type)
    }
  }
  if (input('hear-tracks').checked) {
    if (!muted.top) sched(tracks.top, 0.12, 'triangle')
    if (!muted.below) sched(tracks.below, 0.08, 'triangle')
  }
  if (input('hear-song').checked) {
    const period = 60 / (Number(input('bpm').value) || 100), origin = songOrigin()
    sched(song.filter(q => q.midi !== null).map(q => ({ start: origin + q.beat * period, dur: q.dur * period * 0.95, midi: q.midi! })), 0.14, 'sawtooth')
  }
  const tick = () => {
    if (!player) return
    playhead = player.from + (c.currentTime - player.startedAt)
    $('time').textContent = `${playhead.toFixed(1)} s`
    if (playhead >= audio!.duration) { stop(); return }
    draw()
    // Keep the playhead in view.
    const wrap = $('roll-wrap'), x = 30 + playhead * PX_PER_SEC
    if (x > wrap.scrollLeft + wrap.clientWidth - 80 || x < wrap.scrollLeft) wrap.scrollLeft = x - 80
    player.raf = requestAnimationFrame(tick)
  }
  player = { out, startedAt: at, from, raf: requestAnimationFrame(tick) }
  $('play').textContent = '■ Stop'
}

function stop() {
  if (!player) return
  cancelAnimationFrame(player.raf)
  player.out.disconnect()
  player = null
  $('play').textContent = '▶ Play'
  draw()
}

$('play').onclick = () => (player ? stop() : play())
addEventListener('keydown', e => {
  if (e.code === 'Space' && !(e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLInputElement)) {
    e.preventDefault()
    player ? stop() : play()
  }
})
