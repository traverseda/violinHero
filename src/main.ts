// Wires the page together: controls <-> URL, microphone -> pitch -> session,
// session -> canvases. The URL query holds every setting, so a link
// reproduces what you were practising and reloading never loses it.

import { Mic, Synth } from './audio.ts'
import { BowView, NoteTraces, drawHighway, flashFor, type Flash } from './draw.ts'
import { Hand3D } from './hand3d.ts'
import { TunerView } from './tunerView.ts'
import { CaptureView } from './capture.ts'
import { RunLog } from './runlog.ts'
import { buildReport, noteLine } from './report.ts'
import { practiceCalendar, progress, skillsOf } from './progress.ts'
import * as pomo from './pomodoro.ts'
import { progressHtml } from './progressView.ts'
import { compare, loadRuns, saveRun, streakDays, type Run } from './history.ts'
import { exportAll, importAll } from './backup.ts'
import { loadLibrary, removeSong, saveSong } from './library.ts'
import { resultsHtml } from './results.ts'
import { ReplayRecorder, loadReplays, saveReplay, tendencies, type Replay } from './replay.ts'
import { ReplayView, replayListHtml } from './replayView.ts'
import { PitchSmoother, detectPitch } from './pitch.ts'
import { Session, type Mode, type NoteState } from './session.ts'
import { SongError, parseSong, type Song } from './song.ts'
import { freqToMidi, midiToName } from './violin.ts'

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T

// Songs are files in songs/. songs/local/ is git-ignored, for your own
// transcriptions that should not be published with the site.
const files = {
  ...import.meta.glob<string>('../songs/*.song', { query: '?raw', import: 'default', eager: true }),
  ...import.meta.glob<string>('../songs/local/*.song', { query: '?raw', import: 'default', eager: true }),
}
const songs = new Map<string, Song>()
/** Each song's text, for downloading it. */
const songTexts = new Map<string, string>()
const loadErrors: string[] = []
for (const [path, text] of Object.entries(files).sort()) {
  const id = path.replace(/^.*\/songs\//, '').replace(/\.song$/, '')
  try {
    songs.set(id, parseSong(text, id))
    songTexts.set(id, text)
  } catch (e) {
    loadErrors.push(`${path}: ${(e as Error).message}`)
  }
}

const ui = {
  song: $<HTMLSelectElement>('song'),
  mode: $<HTMLSelectElement>('mode'),
  speed: $<HTMLInputElement>('speed'),
  tol: $<HTMLInputElement>('tol'),
  click: $<HTMLInputElement>('click'),
  demo: $<HTMLInputElement>('demo'),
  bows: $<HTMLInputElement>('bows'),
  start: $<HTMLButtonElement>('start'),
  restart: $<HTMLButtonElement>('restart'),
  tunerBtn: $<HTMLButtonElement>('tuner-open'),
  a4: $<HTMLInputElement>('a4'),
  rec: $<HTMLInputElement>('rec'),
  overlay: $('overlay'),
  replayPanel: $('replay-panel'),
  playlog: $<HTMLOListElement>('playlog'),
  highway: $<HTMLCanvasElement>('highway'),
  hand: $<HTMLCanvasElement>('hand'),
  bow: $<HTMLCanvasElement>('bow'),
  customText: $<HTMLTextAreaElement>('custom-text'),
  customError: $('custom-error'),
}

function fillSongList() {
  ui.song.replaceChildren(...[...songs.values()].map(s => {
    const o = document.createElement('option')
    o.value = s.id
    o.textContent = (s.id.startsWith('local/') ? '★ ' : '') + (s.id.startsWith('my/') ? '♪ ' : '') + (s.id === 'custom' ? '✎ ' : '') + s.title
    return o
  }))
}

// ------------------------------------------------------------ settings <-> URL

function readUrl() {
  const q = new URLSearchParams(location.search)
  if (q.get('song') && songs.has(q.get('song')!)) ui.song.value = q.get('song')!
  if (q.get('mode')) ui.mode.value = q.get('mode')!
  if (q.get('speed')) ui.speed.value = q.get('speed')!
  if (q.get('tol')) ui.tol.value = q.get('tol')!
  ui.click.checked = q.get('click') === '1'
  ui.demo.checked = q.get('demo') === '1'
  ui.bows.checked = q.get('bows') !== '0'
  if (q.get('a4')) ui.a4.value = q.get('a4')!
  // Recording runs is on by default on the dev server, which is the only place it can save to.
  ui.rec.checked = import.meta.env.DEV && q.get('rec') !== '0'
}

function writeUrl() {
  const q = new URLSearchParams({ song: ui.song.value, mode: ui.mode.value, speed: ui.speed.value, tol: ui.tol.value })
  if (ui.click.checked) q.set('click', '1')
  if (ui.demo.checked) q.set('demo', '1')
  if (!ui.bows.checked) q.set('bows', '0')
  if (a4() !== 440) q.set('a4', String(a4()))
  if (import.meta.env.DEV && !ui.rec.checked) q.set('rec', '0')
  history.replaceState(null, '', '?' + q)
  $('speed-out').textContent = Math.round(Number(ui.speed.value) * 100) + '%'
  $('tol-out').textContent = '±' + ui.tol.value + '¢'
}

// ------------------------------------------------------------ game state

let session: Session
let running = false
let flashes: Flash[] = []
let audio: AudioContext | null = null
let mic: Mic | null = null
let synth: Synth | null = null
const smoother = new PitchSmoother(5)
const hand = new Hand3D(ui.hand, $('hand-caption'))
const bow = new BowView()
const tuner = new TunerView($('tuner-panel'), () => synth, () => a4())
const capture = new CaptureView($('capture-panel'), () => $('capture-open').classList.remove('on'))

/** Tuning reference in Hz, from the tuner panel. */
function a4() {
  const v = Number(ui.a4.value)
  return v >= 400 && v <= 480 ? v : 440
}
let runLog: RunLog | null = null
/** Pitch against the song for every run, kept for the replay. */
let replayRec: ReplayRecorder | null = null
let replayView: ReplayView | null = null
/** What you played on each note this run, and how you played them in earlier runs. */
let traces = new NoteTraces()
/** The finished run's replay, for the list beside the highway. */
let lastReplay: Replay | null = null
let hints = new Map<NoteState, number>()

/** Save the run being recorded, if any. Short abandoned runs are not worth keeping. */
function endRunLog(finished: boolean) {
  const log = runLog
  runLog = null
  setRecIndicator(false)
  if (log && (finished || log.seconds > 5)) log.finish(session, finished).then(where => console.info('run recording:', where.replace(/<[^>]+>/g, '')))
}

function setRecIndicator(on: boolean) {
  $('rec-dot').hidden = !on
}

function newSession() {
  endRunLog(false)
  const song = songs.get(ui.song.value) ?? songs.values().next().value!
  session = new Session(song, {
    mode: ui.mode.value as Mode,
    speed: Number(ui.speed.value),
    tolerance: Number(ui.tol.value),
    leadIn: song.meter,
    bowChanges: ui.bows.checked,
  })
  demoNote = null
  running = false
  flashes = []
  replayRec = new ReplayRecorder(session)
  lastReplay = null
  traces = new NoteTraces()
  ui.playlog.replaceChildren()
  $('playlog-count').textContent = ''
  const sounding = session.states.filter(s => s.note.midi !== null)
  const lean = tendencies(loadReplays(localStorage), song.id, sounding.map(s => s.note.midi!))
  hints = new Map(sounding.flatMap((s, i) => (lean[i] === null ? [] : [[s, lean[i]!] as const])))
  ui.start.textContent = 'Start'
  showIntro()
  updateStats()
}

async function ensureAudio(needMic: boolean) {
  audio ??= new AudioContext()
  if (audio.state === 'suspended') await audio.resume()
  synth ??= new Synth(audio)
  synth.a4 = a4()
  if (needMic && !mic) mic = await Mic.open(audio)
  if (mic) await mic.listenForBowChanges()
}

async function start() {
  if (session.finished) newSession()
  const needMic = session.opts.mode !== 'listen' && !ui.demo.checked
  try {
    await ensureAudio(needMic)
  } catch (e) {
    showCard(`<h2>No microphone</h2><p>${escape((e as Error).message)}</p>
      <p>The browser needs permission to use the microphone, and only allows it on
      <code>https://</code> pages or <code>localhost</code>. Tick <b>Demo</b> to try it without one.</p>`)
    return
  }
  // Record from the first start of a run (not on resume), when there is a real microphone.
  if (!runLog && ui.rec.checked && mic && !ui.demo.checked && session.opts.mode !== 'listen' && session.beat <= -session.opts.leadIn) {
    runLog = await RunLog.start(audio!, mic.source, { a4: a4(), tunerCents: tuner.tuner.measured.slice(), mic: mic.settings() })
    setRecIndicator(true)
  }
  running = true
  ui.start.textContent = 'Pause'
  ui.overlay.replaceChildren()
}

function pause() {
  running = false
  ui.start.textContent = 'Resume'
}

async function openTuner() {
  if (running) pause()
  try {
    await ensureAudio(true)
  } catch (e) {
    showCard(`<h2>No microphone</h2><p>${escape((e as Error).message)}</p>
      <p>The tuner needs the microphone. The browser only allows it on <code>https://</code> pages or <code>localhost</code>.</p>`)
    return
  }
  tuner.show()
  ui.tunerBtn.classList.add('on')
}

function closeTuner() {
  tuner.hide()
  ui.tunerBtn.classList.remove('on')
}

async function openCapture() {
  if (capture.open) return
  if (running) pause()
  closeTuner()
  try {
    await ensureAudio(true)
  } catch (e) {
    showCard(`<h2>No microphone</h2><p>${escape((e as Error).message)}</p>`)
    return
  }
  capture.show({ ctx: audio!, source: mic!.source, a4: a4(), tuning: tuner.tuner.measured.slice(), mic: mic!.settings() })
  $('capture-open').classList.add('on')
}

// ------------------------------------------------------------ overlay

function rmsOf(buf: Float32Array) {
  let s = 0
  for (let i = 0; i < buf.length; i++) s += buf[i] * buf[i]
  return Math.sqrt(s / buf.length)
}

function escape(s: string) {
  return s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)
}

function showCard(html: string) {
  ui.overlay.innerHTML = `<div class="card">${html}</div>`
}

function showIntro() {
  const mode = {
    wait: 'The song stops on each note until you play it in tune. Good for learning the notes.',
    play: 'The song keeps time. Each note is scored on how much of it you played in tune.',
    listen: 'Hear the melody and watch the fingers and bow. Nothing is scored.',
  }[session.opts.mode]
  const errors = loadErrors.length ? `<p class="error">Some songs did not load:<br>${loadErrors.map(escape).join('<br>')}</p>` : ''
  showCard(`<h2>${escape(session.song.title)}</h2>
    <p>${mode}</p>
    <p>Notes fall in the lane of their string. The number is the finger (O is open).
    The round badge is the bow: <b>⊓ on white</b> is a down bow (pull, frog to tip),
    <b>V on black</b> an up bow (push, tip to frog). A note counts only for the time
    you hold it in tune; the bar along its top fills as you do.</p>
    ${errors}<p><button class="primary" id="go">Start</button> <button id="tune-first">Tune first</button></p>`)
  $('go').onclick = start
  $('tune-first').onclick = openTuner
}

function showResults() {
  if (session.opts.mode === 'listen') {
    showCard(`<h2>${escape(session.song.title)}</h2><p>That was the melody. Try it in <b>Wait for me</b> mode.</p>
      <p><button class="primary" id="again">Again</button></p>`)
    $('again').onclick = () => { newSession(); start() }
    return
  }
  const report = buildReport(session)
  const sum = session.summary()
  const run: Run = {
    song: session.song.id, title: session.song.title, mode: session.opts.mode,
    speed: session.opts.speed, tolerance: session.opts.tolerance, date: new Date().toISOString(),
    score: sum.score, accuracy: report.accuracy, stars: report.stars, bestCombo: sum.bestCombo, seconds: sum.elapsed,
    skills: skillsOf(session, report),
  }
  // The demo is not you playing: show its result, but keep it out of your history.
  const earlier = loadRuns(localStorage)
  const cmp = compare(earlier, run)
  const history = ui.demo.checked ? earlier : saveRun(localStorage, run)
  const replay = replayRec?.finish(run.date) ?? null
  lastReplay = replay
  if (replay && replay.target.length && !ui.demo.checked) saveReplay(localStorage, replay)
  ui.overlay.innerHTML = `<div class="card wide">${resultsHtml(session, report, cmp, history, streakDays(history))}
    ${ui.demo.checked ? '<p class="muted">Demo run: not saved to your history.</p>' : ''}</div>`
  const again = (change: () => void) => () => { change(); writeUrl(); newSession(); start() }
  $('again').onclick = again(() => {})
  document.getElementById('slower')?.addEventListener('click', again(() => { ui.speed.value = String(Math.max(0.4, Number(ui.speed.value) - 0.1)) }))
  document.getElementById('try-play')?.addEventListener('click', again(() => { ui.mode.value = 'play' }))
  document.getElementById('stricter')?.addEventListener('click', again(() => { ui.tol.value = String(Math.max(15, Number(ui.tol.value) - 10)) }))
  document.getElementById('review')?.addEventListener('click', () => replay && openReplay(replay))
  $('export-history').onclick = exportData
}

// ------------------------------------------------------------ your data

function download(name: string, text: string, type = 'text/plain') {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([text], { type }))
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}

function exportData() {
  download(`violinhero-backup-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(exportAll(localStorage)), 'application/json')
}

async function importData(file: File): Promise<string> {
  try {
    const sum = importAll(localStorage, JSON.parse(await file.text()))
    loadLibrarySongs()
    fillSongList()
    ui.song.value = session.song.id
    const parts = [`${sum.runs} run${sum.runs === 1 ? '' : 's'}`, `${sum.replays} replay${sum.replays === 1 ? '' : 's'}`, `${sum.songs} song${sum.songs === 1 ? '' : 's'}`]
    return `Imported ${parts.join(', ')}${sum.custom ? ', and the song editor text' : ''}. Anything already here was kept.`
  } catch (e) {
    return `Could not import that file: ${(e as Error).message}`
  }
}

/** Songs from your library are "my/<id>" in the song list. */
function loadLibrarySongs() {
  for (const id of [...songs.keys()]) if (id.startsWith('my/')) { songs.delete(id); songTexts.delete(id) }
  for (const s of loadLibrary(localStorage)) {
    try {
      songs.set('my/' + s.id, parseSong(s.text, 'my/' + s.id))
      songTexts.set('my/' + s.id, s.text)
    } catch (e) {
      loadErrors.push(`your song "${s.id}": ${(e as Error).message}`)
    }
  }
}

// ------------------------------------------------------------ replays

function openReplay(replay: Replay, fromList = false, note?: number) {
  if (running) pause()
  replayView?.destroy()
  ui.replayPanel.hidden = false
  replayView = new ReplayView(ui.replayPanel, replay, {
    note,
    ctx: () => (audio ??= new AudioContext()),
    a4: a4(),
    close: closeReplay,
    list: fromList || loadReplays(localStorage).length > 1 ? openReplayList : undefined,
  })
}

function openReplayList() {
  if (running) pause()
  replayView?.destroy()
  replayView = null
  const replays = loadReplays(localStorage)
  ui.replayPanel.hidden = false
  ui.replayPanel.innerHTML = replayListHtml(replays)
  ui.replayPanel.querySelector<HTMLElement>('.rp-close')!.onclick = closeReplay
  ui.replayPanel.querySelectorAll<HTMLElement>('.replay-list li').forEach(li => {
    li.onclick = () => openReplay(replays[Number(li.dataset.i)], true)
  })
}

function openProgress() {
  if (running) pause()
  replayView?.destroy()
  replayView = null
  const runs = loadRuns(localStorage)
  ui.replayPanel.hidden = false
  ui.replayPanel.innerHTML = progressHtml(progress(runs), streakDays(runs), practiceCalendar(runs))
  ui.replayPanel.querySelector<HTMLElement>('.rp-close')!.onclick = closeReplay
  const rp = ui.replayPanel.querySelector<HTMLElement>('.rp-replays')
  if (rp) rp.onclick = openReplayList
  ui.replayPanel.querySelector<HTMLElement>('.rp-export')!.onclick = exportData
  const file = ui.replayPanel.querySelector<HTMLInputElement>('.rp-import')!
  file.onchange = async () => {
    if (!file.files?.[0]) return
    const msg = await importData(file.files[0])
    openProgress()
    ui.replayPanel.querySelector('.rp-data-msg')!.textContent = msg
  }
}

/** A line in the list beside the highway for a note just graded. Click it to see that note in the replay. */
function logNote(s: NoteState) {
  const line = noteLine(s, session.opts.mode)
  const index = session.states.filter(x => x.note.midi !== null).indexOf(s)
  const li = document.createElement('li')
  li.className = 'g-' + line.grade
  li.innerHTML = `<b>${escape(line.title)}</b> <span class="grade">${line.grade}</span><br><small>${line.bits.map(escape).join(' · ')}</small>`
  li.title = 'Open the replay at this note'
  li.onclick = () => {
    const r = lastReplay ?? replayRec?.finish()
    if (r && r.target.length) openReplay(r, false, index)
  }
  ui.playlog.prepend(li)
  $('playlog-count').textContent = String(ui.playlog.children.length)
}

function closeReplay() {
  replayView?.destroy()
  replayView = null
  ui.replayPanel.hidden = true
  ui.replayPanel.replaceChildren()
}

function updateStats() {
  const r = session.summary()
  $('score').textContent = String(r.score)
  $('combo').textContent = session.combo > 1 ? `${session.combo} ×${session.multiplier.toFixed(2).replace(/0$/, '')}` : String(session.combo)
  $('accuracy').textContent = r.accuracy > 0 ? Math.round(r.accuracy * 100) + '%' : '–'
}

function updateTuner(heard: number | null, freq: number | null) {
  const needle = $('tuner-needle')
  if (heard === null) {
    $('tuner-note').textContent = '–'
    $('tuner-hz').textContent = ''
    needle.style.opacity = '0'
    return
  }
  // Against the target note when there is one, else the nearest semitone.
  const target = session.current()?.note.midi ?? (running ? session.upcoming()?.note.midi : null) ?? Math.round(heard)
  const cents = (heard - target) * 100
  $('tuner-note').textContent = midiToName(heard) + (Math.round(heard) !== target ? ` (want ${midiToName(target)})` : '')
  $('tuner-hz').textContent = freq ? `${freq.toFixed(1)} Hz, ${cents > 0 ? '+' : ''}${Math.round(cents)}¢` : ''
  needle.style.opacity = '1'
  needle.style.left = 50 + Math.max(-50, Math.min(50, cents)) + '%'
  needle.style.background = Math.abs(cents) <= session.opts.tolerance ? '#80ed99' : '#ff5d5d'
}

// ------------------------------------------------------------ main loop

let last = performance.now()
/** Demo: the note it was last playing, to change bow when it moves on. */
let demoNote: unknown = null

function frame(now: number) {
  const dt = Math.min(0.1, (now - last) / 1000)
  last = now

  let heard: number | null = null
  let freq: number | null = null
  let pitch: ReturnType<typeof detectPitch> = null
  let level = 0
  let bowChange = false
  if (ui.demo.checked && running) {
    // Demo: play the note under the line, slightly out of tune, like a person, changing bow for each new stroke.
    const cur = session.current()
    const target = cur?.note.midi ?? (session.waiting ? session.upcoming()?.note.midi : null)
    heard = target == null ? null : target + Math.sin(now / 300) * 0.12
    if (cur && cur !== demoNote) {
      bowChange = cur.needsChange
      demoNote = cur
    }
  } else if (mic) {
    const buf = mic.read()
    const p = detectPitch(buf, mic.ctx.sampleRate)
    pitch = p
    level = p?.rms ?? rmsOf(buf)
    freq = p?.freq ?? null
    heard = smoother.push(p ? freqToMidi(p.freq, a4()) : null)
    if (capture.open) capture.update(p?.rms ?? rmsOf(buf), p, heard)
    bowChange = mic.takeBowChanges() > 0
  }

  if (running) {
    const before = session.beat
    const graded = session.update(dt, session.opts.mode === 'listen' ? null : heard, bowChange)
    runLog?.frame(level, pitch, heard, session)
    if (session.opts.mode !== 'listen') {
      replayRec?.push(dt, heard, session)
      traces.push(session, heard)
    }
    for (const s of graded) {
      flashes.push(flashFor(s))
      logNote(s)
    }
    // Clicks on beat boundaries crossed in this step.
    if (synth && Math.floor(session.beat) > Math.floor(before) && (before < 0 || ui.click.checked))
      synth.click(Math.floor(session.beat) % session.song.meter === 0)
    if (synth && session.opts.mode === 'listen')
      for (const n of session.song.notes)
        if (n.midi !== null && before < n.start && n.start <= session.beat)
          synth.note(n.midi, n.dur / session.beatsPerSecond)
    if (graded.length || session.finished) updateStats()
    if (session.finished) {
      running = false
      ui.start.textContent = 'Start'
      endRunLog(true)
      showResults()
    }
  }
  flashes = flashes.filter(f => (f.age += dt * 1.5) < 1)

  if (tuner.open) tuner.update(dt, heard, freq)
  updateTuner(heard, freq)
  drawHighway(ui.highway, session, heard, flashes, { traces, hints })
  hand.draw(session, dt, session.opts.mode === 'listen' ? null : heard, tuner.tuner.measured)
  bow.draw(ui.bow, session, dt)
  requestAnimationFrame(frame)
}

// ------------------------------------------------------------ custom songs

const CUSTOM_KEY = 'violinhero.custom'
const CUSTOM_EXAMPLE = `title: My tune
tempo: 90
meter: 4
---
# Note names with an optional length in beats. r is a rest, _ slurs into the next note.
D4 E4 F#4 G4 | A4:2 A4:2 | B4 B4 B4 B4 | A4:4 |`

function useCustom(text: string) {
  try {
    const song = parseSong(text, 'custom')
    localStorage.setItem(CUSTOM_KEY, text)
    songs.set('custom', song)
    songTexts.set('custom', text)
    fillSongList()
    ui.song.value = 'custom'
    ui.customError.textContent = ''
    writeUrl()
    newSession()
  } catch (e) {
    ui.customError.textContent = e instanceof SongError ? e.message : String(e)
  }
}

ui.customText.value = localStorage.getItem(CUSTOM_KEY) ?? CUSTOM_EXAMPLE
$('custom-play').onclick = () => useCustom(ui.customText.value)
$<HTMLInputElement>('custom-file').onchange = async e => {
  const file = (e.target as HTMLInputElement).files?.[0]
  if (!file) return
  ui.customText.value = await file.text()
  useCustom(ui.customText.value)
}
const saved = localStorage.getItem(CUSTOM_KEY)
if (saved) try { songs.set('custom', parseSong(saved, 'custom')); songTexts.set('custom', saved) } catch { /* shown when they press the button */ }
loadLibrarySongs()

$('custom-save').onclick = () => {
  try {
    const id = 'my/' + saveSong(localStorage, ui.customText.value)
    loadLibrarySongs()
    fillSongList()
    ui.song.value = id
    ui.customError.textContent = ''
    writeUrl()
    newSession()
  } catch (e) {
    ui.customError.textContent = e instanceof SongError ? e.message : String(e)
  }
}
$('song-download').onclick = () => {
  const id = ui.song.value
  download(id.replace(/^.*\//, '') + '.song', songTexts.get(id) ?? '')
}
$('song-edit').onclick = () => {
  ui.customText.value = songTexts.get(ui.song.value) ?? ''
  ;($('custom-details') as HTMLDetailsElement).open = true
}
$('song-remove').onclick = () => {
  const id = ui.song.value
  if (!id.startsWith('my/') || !confirm(`Remove "${songs.get(id)?.title}" from your songs? Download it first to keep a copy.`)) return
  removeSong(localStorage, id.slice(3))
  loadLibrarySongs()
  fillSongList()
  writeUrl()
  newSession()
}
function showSongButtons() {
  $('song-remove').hidden = !ui.song.value.startsWith('my/')
}
ui.song.addEventListener('input', showSongButtons)

// ------------------------------------------------------------ practice timer

// The timer's state is kept in the browser so a reload does not lose a block in progress.
const TIMER_KEY = 'violinhero.timer'
let timer = pomo.parseTimer(localStorage.getItem(TIMER_KEY), Date.now())
/** A chime that waits for the run to end, so the microphone does not hear it mid-song. */
let chimePending: 'practice-done' | 'break-done' | null = null

function saveTimer() {
  localStorage.setItem(TIMER_KEY, JSON.stringify(timer))
}

function chime(kind: 'practice-done' | 'break-done') {
  if (!synth) return
  // Down for a break, up to start again.
  const notes = kind === 'practice-done' ? [88, 84, 81] : [81, 84, 88]
  notes.forEach((m, i) => setTimeout(() => synth?.note(m, 0.25), i * 180))
}

function notice(text: string, button?: { label: string; action: () => void }) {
  const n = $('notice')
  n.innerHTML = `<span>${escape(text)}</span>${button ? `<button class="primary">${escape(button.label)}</button>` : ''}<button class="close" title="Dismiss">×</button>`
  n.hidden = false
  if (button) n.querySelector<HTMLElement>('.primary')!.onclick = () => { n.hidden = true; button.action() }
  n.querySelector<HTMLElement>('.close')!.onclick = () => { n.hidden = true }
}

function showTimer() {
  const now = Date.now()
  const b = $('pomo')
  const paused = timer.pausedLeft !== null
  const label = timer.phase === 'break' ? 'Break' : 'Practice'
  b.textContent = `${label} ${pomo.clockText(pomo.left(timer, now))}${paused ? ' ❚❚' : ''}`
  b.className = timer.phase === 'idle' ? '' : timer.phase + (paused ? ' paused' : '')
  b.title = timer.phase === 'idle' ? 'Start a practice block' : paused ? 'Resume' : 'Pause'
  $('pomo-reset').hidden = timer.phase === 'idle'
  $('pomo-done').textContent = timer.done ? `${timer.done} today` : ''
  $<HTMLSelectElement>('pomo-len').value = String(timer.minutes)
  document.title = timer.phase === 'idle' ? 'Violin Hero' : `${pomo.clockText(pomo.left(timer, now))} ${label.toLowerCase()} · Violin Hero`
}

function tickTimer() {
  const r = pomo.tick(timer, Date.now())
  timer = r.state
  if (r.event) {
    saveTimer()
    if (r.event === 'practice-done') {
      const mins = pomo.breakMinutes(timer.done)
      notice(`${timer.done === 1 ? 'One block' : `${timer.done} blocks`} of practice done today. ${running ? 'Finish this run, then take' : 'Take'} a ${mins}-minute break: put the violin down, rest your arms.`)
    } else {
      notice('Break over.', { label: `Practice ${timer.minutes} min`, action: () => { timer = pomo.start(timer, Date.now()); saveTimer(); showTimer() } })
    }
    if (running) chimePending = r.event
    else chime(r.event)
  }
  if (chimePending && !running) {
    chime(chimePending)
    chimePending = null
  }
  showTimer()
}

$('pomo').onclick = () => {
  const now = Date.now()
  // The click is a user gesture: the browser lets the chime play from now on.
  if (!audio) audio = new AudioContext()
  synth ??= new Synth(audio)
  if (timer.phase === 'idle') timer = pomo.start(timer, now)
  else timer = timer.pausedLeft !== null ? pomo.resume(timer, now) : pomo.pause(timer, now)
  saveTimer()
  showTimer()
}
$('pomo-reset').onclick = () => { timer = pomo.reset(timer, Date.now()); saveTimer(); showTimer() }
$<HTMLSelectElement>('pomo-len').onchange = e => {
  timer = { ...timer, minutes: Number((e.target as HTMLSelectElement).value) }
  // A new length applies to the next block, or now if none is running.
  saveTimer()
  showTimer()
}
// A reload after a phase ended: catch up quietly.
for (let r = pomo.tick(timer, Date.now()); r.event; r = pomo.tick(timer, Date.now())) timer = r.state
saveTimer()
showTimer()
setInterval(tickTimer, 1000)

// ------------------------------------------------------------ boot

fillSongList()
readUrl()
writeUrl()
newSession()
showSongButtons()
for (const el of [ui.song, ui.mode, ui.speed, ui.tol, ui.bows]) el.addEventListener('input', () => { writeUrl(); newSession() })
for (const el of [ui.click, ui.demo]) el.addEventListener('input', writeUrl)
ui.rec.addEventListener('input', () => { writeUrl(); if (!ui.rec.checked) endRunLog(false) })
if (!import.meta.env.DEV) $('rec-label').hidden = true
$('replays-open').onclick = openReplayList
$('progress-open').onclick = openProgress
ui.start.onclick = () => { if (capture.open || !ui.replayPanel.hidden) return; closeTuner(); running ? pause() : start() }
ui.tunerBtn.onclick = () => (tuner.open ? closeTuner() : openTuner())
$('tuner-close').onclick = closeTuner
$('capture-open').onclick = openCapture
ui.a4.addEventListener('input', () => { if (synth) synth.a4 = a4(); tuner.silence(); writeUrl() })
ui.restart.onclick = () => { newSession(); start() }
addEventListener('keydown', e => {
  if (capture.open) return // keys would interrupt a recording
  if (!ui.replayPanel.hidden) { if (e.code === 'Escape') closeReplay(); return }
  if (e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLInputElement && e.target.type !== 'range') return
  if (e.code === 'Space') { e.preventDefault(); closeTuner(); running ? pause() : start() }
  if (e.code === 'KeyR') { closeTuner(); newSession(); start() }
  if (e.code === 'KeyT') tuner.open ? closeTuner() : openTuner()
  if (e.code === 'Escape' && tuner.open) closeTuner()
})
requestAnimationFrame(frame)
