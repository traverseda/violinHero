// Going back over a run: a piano roll of what you played against what the
// song wanted, a strip of the whole run coloured by how it went, the list of
// mistakes (click one to hear it), and playback that resynthesises your
// pitch, the song's, or both. The data is a Replay (replay.ts).

import { Tone } from './audio.ts'
import { STEP, breakdown, kindAt, mistakes, type Kind, type Mistake, type Replay } from './replay.ts'
import { fingerOffsetMm, fingeringFor, fingeringName, midiToFreq, midiToName } from './violin.ts'

const COLORS: Record<Kind, string> = { tune: '#80ed99', off: '#ffb703', wrong: '#ff5d5d', silent: '#3a3f4b', rest: '#23262e' }
const WINDOW = 8 // seconds of the roll on screen
const CURSOR = 0.35 // where the cursor sits across the roll

const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)
const clock = (t: number) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`
const named = (m: number) => `${midiToName(m)}${fingeringName(m) ? ` (${fingeringName(m)})` : ''}`

export function describeMistake(m: Mistake): string {
  if (m.kind === 'wrong') return `Wrong note: ${named(m.played!)} instead of ${named(m.wanted)}, ${m.dur.toFixed(1)} s`
  if (m.kind === 'late') return `Still on ${named(m.played!)} when ${named(m.wanted)} came, ${m.dur.toFixed(1)} s`
  if (m.kind === 'searching') return `${m.dur.toFixed(1)} s to start ${named(m.wanted)}`
  const cents = Math.round(Math.abs(m.played! - m.wanted) * 100)
  const f = fingeringFor(m.wanted)
  let fix = ''
  if (f && f.finger > 0) {
    const mm = Math.abs(fingerOffsetMm(f.semis + m.played! - m.wanted, f.semis))
    fix = ` · move ${mm.toFixed(1)} mm towards the ${m.kind === 'flat' ? 'bridge' : 'scroll'}`
  } else if (f) fix = ' · the string needs tuning'
  return `${named(m.wanted)} ${cents}¢ ${m.kind} for ${m.dur.toFixed(1)} s${fix}`
}

export type ReplayOptions = {
  ctx: () => AudioContext
  a4: number
  close: () => void
  /** Shown when there are earlier replays to go back to. */
  list?: () => void
  /** Start at this note (index into replay.notes), a moment before it. */
  note?: number
}

export class ReplayView {
  private host: HTMLElement
  private r: Replay
  private opts: ReplayOptions
  private ms: Mistake[]
  private t = 0
  private playing = false
  private rate = 1
  private hear: 'you' | 'song' | 'both' = 'you'
  private you: Tone | null = null
  private song: Tone | null = null
  private raf = 0
  private last = 0
  private stopAt = Infinity
  private roll: HTMLCanvasElement
  private overview: HTMLCanvasElement
  private lo: number
  private hi: number

  constructor(host: HTMLElement, replay: Replay, opts: ReplayOptions) {
    this.host = host
    this.r = replay
    this.opts = opts
    this.ms = mistakes(replay)
    const pitches = replay.notes.map(n => n[0])
    this.lo = Math.min(...pitches) - 2
    this.hi = Math.max(...pitches) + 2
    const b = breakdown(replay)
    const pct = (x: number) => Math.round(x * 100) + '%'
    const date = new Date(replay.date)
    host.innerHTML = `<div class="card replay">
      <h2>Replay: ${esc(replay.title)}</h2>
      <p class="muted">${isNaN(+date) ? '' : date.toLocaleString()} · ${replay.mode === 'wait' ? 'Wait for me' : 'Play along'} · speed ${pct(replay.speed)} · ±${replay.tolerance}¢</p>
      <p class="legend">
        <span style="--c:${COLORS.tune}">in tune ${pct(b.tune)}</span>
        <span style="--c:${COLORS.off}">out of tune ${pct(b.off)}</span>
        <span style="--c:${COLORS.wrong}">wrong note ${pct(b.wrong)}</span>
        <span style="--c:#6b7280">silent ${pct(b.silent)}</span>
        <span class="target">what the song wanted</span>
      </p>
      <canvas class="roll"></canvas>
      <canvas class="overview" title="The whole run. Click to jump."></canvas>
      <p class="replay-controls">
        <button class="primary rp-play">▶ Play</button>
        <label>Hear <select class="rp-hear"><option value="you">You</option><option value="song">The song</option><option value="both">Both</option></select></label>
        <label>Speed <select class="rp-rate"><option value="1">100%</option><option value="0.5">50%</option></select></label>
        <span class="rp-time muted"></span>
      </p>
      <h3>${this.ms.length ? `What went wrong (${this.ms.length})` : 'Nothing went wrong. Clean run!'}</h3>
      <ol class="mistakes">${this.ms.map((m, i) => `<li data-i="${i}"><span class="muted">${clock(m.t)}</span> <i style="background:${COLORS[m.kind === 'wrong' || m.kind === 'late' ? 'wrong' : m.kind === 'searching' ? 'silent' : 'off']}"></i>${esc(describeMistake(m))}</li>`).join('')}</ol>
      <p class="replay-controls">${opts.list ? '<button class="rp-list">Other replays</button>' : ''}<button class="rp-close">Close</button></p>
    </div>`
    this.roll = host.querySelector('.roll')!
    this.overview = host.querySelector('.overview')!
    const q = <T extends Element>(s: string) => host.querySelector<T & HTMLElement>(s)!
    q('.rp-play').onclick = () => (this.playing ? this.pause() : this.play())
    q<HTMLSelectElement>('.rp-hear').onchange = e => { this.hear = (e.target as HTMLSelectElement).value as typeof this.hear }
    q<HTMLSelectElement>('.rp-rate').onchange = e => { this.rate = Number((e.target as HTMLSelectElement).value) }
    q('.rp-close').onclick = () => { this.destroy(); opts.close() }
    if (opts.list) q('.rp-list').onclick = () => { this.destroy(); opts.list!() }
    host.querySelectorAll<HTMLElement>('.mistakes li').forEach(li => {
      // Play the mistake with a second either side.
      li.onclick = () => {
        const m = this.ms[Number(li.dataset.i)]
        this.t = Math.max(0, m.t - 1)
        this.play(m.t + m.dur + 1)
      }
    })
    this.overview.onpointerdown = e => {
      const seek = (ev: PointerEvent) => {
        const rect = this.overview.getBoundingClientRect()
        this.t = Math.max(0, Math.min(1, (ev.clientX - rect.left) / rect.width)) * this.duration
      }
      seek(e)
      this.overview.setPointerCapture(e.pointerId)
      this.overview.onpointermove = seek
      this.overview.onpointerup = () => { this.overview.onpointermove = null }
    }
    if (opts.note !== undefined) {
      const i = replay.target.indexOf(opts.note)
      if (i >= 0) this.t = Math.max(0, i * STEP - 0.5)
    }
    this.last = performance.now()
    this.raf = requestAnimationFrame(this.tick)
  }

  get duration() {
    return this.r.target.length * STEP
  }

  private play(until = Infinity) {
    if (this.t >= this.duration - STEP) this.t = 0
    const ctx = this.opts.ctx()
    if (ctx.state === 'suspended') void ctx.resume()
    this.you ??= new Tone(ctx, 0.18, 'sawtooth')
    this.song ??= new Tone(ctx, 0.12, 'triangle')
    this.stopAt = until
    this.playing = true
    this.host.querySelector('.rp-play')!.textContent = '❚❚ Pause'
  }

  private pause() {
    this.playing = false
    this.you?.set(null)
    this.song?.set(null)
    this.host.querySelector('.rp-play')!.textContent = '▶ Play'
  }

  destroy() {
    cancelAnimationFrame(this.raf)
    this.you?.stop()
    this.song?.stop()
    this.you = this.song = null
  }

  private tick = (now: number) => {
    const dt = Math.min(0.1, (now - this.last) / 1000)
    this.last = now
    if (this.playing) {
      this.t += dt * this.rate
      if (this.t >= Math.min(this.duration, this.stopAt)) {
        this.t = Math.min(this.t, this.duration)
        this.pause()
      } else {
        const i = Math.min(this.r.target.length - 1, Math.floor(this.t / STEP))
        const h = this.r.heard[i], tg = this.r.target[i]
        this.you!.set(this.hear !== 'song' && h !== null ? midiToFreq(h / 100, this.opts.a4) : null)
        this.song!.set(this.hear !== 'you' && tg >= 0 ? midiToFreq(this.r.notes[tg][0], this.opts.a4) : null)
      }
    }
    this.draw()
    this.raf = requestAnimationFrame(this.tick)
  }

  private draw() {
    const i = Math.floor(this.t / STEP)
    this.host.querySelector('.rp-time')!.textContent = `${clock(this.t)} / ${clock(this.duration)}`
    this.host.querySelectorAll<HTMLElement>('.mistakes li').forEach(li => {
      const m = this.ms[Number(li.dataset.i)]
      li.classList.toggle('now', this.t >= m.t && this.t < m.t + m.dur)
    })
    this.drawRoll()
    this.drawOverview(i)
  }

  private fit(c: HTMLCanvasElement) {
    const dpr = devicePixelRatio || 1
    const w = c.clientWidth, h = c.clientHeight
    if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) {
      c.width = Math.round(w * dpr)
      c.height = Math.round(h * dpr)
    }
    const g = c.getContext('2d')!
    g.setTransform(dpr, 0, 0, dpr, 0, 0)
    return { g, w, h }
  }

  private drawRoll() {
    const { g, w, h } = this.fit(this.roll)
    const r = this.r
    const t0 = this.t - WINDOW * CURSOR
    const X = (t: number) => ((t - t0) / WINDOW) * w
    const rows = this.hi - this.lo
    const Y = (m: number) => h - ((Math.max(this.lo, Math.min(this.hi, m)) - this.lo) / rows) * h
    g.fillStyle = '#15171d'
    g.fillRect(0, 0, w, h)

    // Semitone rows, the song's notes named.
    const inSong = new Set(r.notes.map(n => n[0]))
    g.font = '10px system-ui, sans-serif'
    for (let m = Math.ceil(this.lo); m <= this.hi; m++) {
      g.fillStyle = inSong.has(m) ? '#232733' : '#1a1d24'
      g.fillRect(0, Y(m + 0.5), w, Y(m - 0.5) - Y(m + 0.5))
      if (inSong.has(m)) {
        g.fillStyle = '#8a93a3'
        g.fillText(midiToName(m), 3, Y(m) + 3)
      }
    }

    const first = Math.max(0, Math.floor(t0 / STEP)), end = Math.min(r.target.length, Math.ceil((t0 + WINDOW) / STEP) + 1)
    // What the song wanted: a band as wide as the tolerance, the note named at its start.
    for (let i = first; i < end; ) {
      const tg = r.target[i]
      let j = i
      while (j < end && r.target[j] === tg) j++
      if (tg >= 0) {
        const m = r.notes[tg][0], band = r.tolerance / 100
        g.fillStyle = '#4cc9f033'
        g.fillRect(X(i * STEP), Y(m + band), X(j * STEP) - X(i * STEP), Y(m - band) - Y(m + band))
        g.strokeStyle = '#4cc9f0aa'
        g.lineWidth = 1
        g.strokeRect(X(i * STEP) + 0.5, Y(m + band), X(j * STEP) - X(i * STEP) - 1, Y(m - band) - Y(m + band))
        g.fillStyle = '#cfe9f5'
        g.font = '600 11px system-ui, sans-serif'
        if (i === 0 || r.target[i - 1] !== tg) g.fillText(midiToName(m), X(i * STEP) + 3, Y(m + band) - 3)
      }
      i = j
    }

    // What you played, coloured by how it compared.
    g.lineWidth = 3
    g.lineCap = 'round'
    for (let i = first; i < end - 1; i++) {
      const a = r.heard[i], b = r.heard[i + 1]
      if (a === null) continue
      g.strokeStyle = COLORS[kindAt(r, i)] === COLORS.rest ? '#8a93a3' : COLORS[kindAt(r, i)]
      g.beginPath()
      g.moveTo(X(i * STEP), Y(a / 100))
      g.lineTo(X((i + 1) * STEP), Y(b !== null && Math.abs(b - a) < 50 ? b / 100 : a / 100))
      g.stroke()
    }

    // The cursor.
    g.strokeStyle = '#ffffff'
    g.lineWidth = 1.5
    g.beginPath()
    g.moveTo(X(this.t), 0)
    g.lineTo(X(this.t), h)
    g.stroke()
  }

  private drawOverview(cur: number) {
    const { g, w, h } = this.fit(this.overview)
    const n = this.r.target.length || 1
    g.fillStyle = '#15171d'
    g.fillRect(0, 0, w, h)
    for (let i = 0; i < n; i++) {
      g.fillStyle = COLORS[kindAt(this.r, i)]
      g.fillRect((i / n) * w, 0, w / n + 1, h)
    }
    g.fillStyle = '#ffffff'
    g.fillRect((cur / n) * w - 1, 0, 2, h)
  }
}

/** The list of saved replays, newest first. */
export function replayListHtml(replays: Replay[]) {
  if (!replays.length) return `<div class="card replay"><h2>Replays</h2><p>No replays yet. Every run you finish is kept here.</p><p class="replay-controls"><button class="rp-close">Close</button></p></div>`
  const rows = replays.map((r, i) => {
    const b = breakdown(r)
    const d = new Date(r.date)
    return `<li data-i="${i}"><b>${esc(r.title)}</b> <span class="muted">${isNaN(+d) ? '' : d.toLocaleString()} · ${r.mode === 'wait' ? 'wait' : 'play'} · ${Math.round(b.tune * 100)}% in tune · ${mistakes(r).length} mistakes</span></li>`
  }).reverse().join('')
  return `<div class="card replay"><h2>Replays</h2><p class="muted">Your last ${replays.length} runs, kept in this browser.</p><ol class="replay-list" reversed>${rows}</ol><p class="replay-controls"><button class="rp-close">Close</button></p></div>`
}
