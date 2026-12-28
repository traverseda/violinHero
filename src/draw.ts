// Canvas drawing. Three views of the same moment in the song:
//   highway – notes falling towards the play line, one lane per string
//   hand    – the fingerboard and left hand, in 3D (hand3d.ts)
//   bow     – the bridge seen from the player, with the bow on the right string
// The views read the Session; only the hand and bow keep animation state.

import { WRONG_NOTE, meanCents, noteFraction, type NoteState, type Session } from './session.ts'
import type { Bow } from './song.ts'
import type { Note } from './song.ts'
import { FINGER_COLORS, STRINGS, fingeringFor, midiToName, wrongNoteHint } from './violin.ts'

export { FINGER_COLORS }
const BG = '#15171d'
const GRADE_COLORS = { perfect: '#80ed99', good: '#4cc9f0', ok: '#ffb703', miss: '#ff5d5d' }

/** Size a canvas to its CSS box at device resolution and return a context in CSS pixels. */
export function fit(canvas: HTMLCanvasElement) {
  const dpr = window.devicePixelRatio || 1
  const w = canvas.clientWidth, h = canvas.clientHeight
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr)
    canvas.height = Math.round(h * dpr)
  }
  const ctx = canvas.getContext('2d')!
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  return { ctx, w, h }
}

function fingerText(finger: number) {
  return finger === 0 ? 'O' : String(finger)
}

/** The note the hand and bow should show: the one sounding, else the next one. */
export function focusNote(session: Session): { state: NoteState; sounding: boolean } | null {
  const cur = session.current()
  if (cur) return { state: cur, sounding: true }
  const up = session.upcoming()
  return up ? { state: up, sounding: false } : null
}

// ---------------------------------------------------------------- highway

/**
 * Inside a note block: where your finger was, as the review shows it. Across
 * the block is pitch against the note, flat (finger towards the scroll) on
 * the left and sharp (towards the bridge) on the right, the pale band the
 * tolerance. Up the block is the note's length, so the trace grows as you
 * play it. A dashed line marks where you tended to be on this note in your
 * last runs.
 */
function drawPlacement(ctx: CanvasRenderingContext2D, session: Session, s: NoteState, x: number, bw: number, top: number, bottom: number,
  yOf: (b: number) => number, extras: HighwayExtras) {
  const tol = session.opts.tolerance
  const range = Math.max(TRACE_EDGE, tol * 1.25)
  const cx = x + bw / 2, half = bw / 2 - 5
  const X = (c: number) => cx + Math.max(-1, Math.min(1, c / range)) * half
  const y0 = top + 3, y1 = bottom - 3
  if (y1 - y0 < 6) return
  ctx.fillStyle = '#ffffff30'
  ctx.fillRect(X(-tol), y0, X(tol) - X(-tol), y1 - y0)
  ctx.strokeStyle = '#10121655'
  ctx.lineWidth = 1
  ctx.beginPath()
  ctx.moveTo(cx, y0)
  ctx.lineTo(cx, y1)
  ctx.stroke()

  const hint = extras.hints?.get(s)
  if (hint !== undefined && Math.abs(hint) >= 8 && !s.done) {
    ctx.save()
    ctx.strokeStyle = '#101216'
    ctx.setLineDash([4, 4])
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.moveTo(X(hint), y0)
    ctx.lineTo(X(hint), y1)
    ctx.stroke()
    ctx.restore()
    ctx.fillStyle = '#101216'
    ctx.font = '10px system-ui, sans-serif'
    ctx.textAlign = hint < 0 ? 'left' : 'right'
    const what = s.note.fingering!.finger === 0 ? 'string was' : 'last time'
    if (y1 - y0 > 40) ctx.fillText(`${what} ${hint < 0 ? '' : '+'}${Math.round(hint)}¢`, X(hint) + (hint < 0 ? 4 : -4), y0 + 24)
  }

  const a = extras.traces?.get(s)
  if (!a || a.length < 4) return
  ctx.save()
  ctx.beginPath()
  ctx.rect(x, top, bw, bottom - top)
  ctx.clip()
  ctx.lineCap = 'round'
  for (const pass of [0, 1]) {
    ctx.lineWidth = pass ? 3 : 6
    for (let i = 2; i < a.length; i += 2) {
      const c0 = a[i - 1], c1 = a[i + 1]
      if (Number.isNaN(c0) || Number.isNaN(c1) || Math.abs(c1 - c0) > 50) continue
      const off = Math.abs(c1)
      ctx.strokeStyle = pass === 0 ? '#101216' : off <= tol ? '#80ed99' : off < WRONG_NOTE * 100 ? '#ffb703' : '#ff5d5d'
      ctx.beginPath()
      ctx.moveTo(X(c0), Math.max(y0, yOf(a[i - 2])))
      ctx.lineTo(X(c1), Math.max(y0, yOf(a[i])))
      ctx.stroke()
    }
  }
  ctx.restore()
}

export type Flash = { text: string; detail: string; color: string; lane: number; age: number }

/**
 * What you played on each note, kept while the run goes so each block can
 * show it: [beat, cents off the note (NaN for silence)] pairs.
 */
export class NoteTraces {
  private m = new WeakMap<NoteState, number[]>()
  push(session: Session, heard: number | null) {
    const cur = session.current()
    if (!cur || session.beat < 0) return
    let a = this.m.get(cur)
    if (!a) this.m.set(cur, (a = []))
    a.push(session.beat, heard === null ? NaN : (heard - cur.note.midi!) * 100)
  }
  get(s: NoteState) {
    return this.m.get(s)
  }
}

export type HighwayExtras = {
  traces?: NoteTraces
  /** Mean cents off on each note in your earlier runs of the song. */
  hints?: Map<NoteState, number>
}

/** Cents off beyond this are drawn at the edge of the block: a different note, not a misplaced finger. */
const TRACE_EDGE = 60

export function drawHighway(canvas: HTMLCanvasElement, session: Session, heard: number | null, flashes: Flash[], extras: HighwayExtras = {}) {
  const { ctx, w, h } = fit(canvas)
  ctx.fillStyle = BG
  ctx.fillRect(0, 0, w, h)

  const hitY = h - Math.max(70, h * 0.14)
  const ppb = hitY / 6 // six beats visible above the line
  const laneW = Math.min(w / 4, 160)
  const left = (w - laneW * 4) / 2
  const laneX = (i: number) => left + laneW * i
  const yOf = (b: number) => hitY - (b - session.beat) * ppb

  // Lanes and string labels
  for (let i = 0; i < 4; i++) {
    ctx.fillStyle = i % 2 ? '#1b1e26' : '#191c23'
    ctx.fillRect(laneX(i), 0, laneW, h)
    ctx.strokeStyle = '#3a3f4b'
    ctx.lineWidth = 1 + (3 - i) * 0.6 // the G string is the thickest
    ctx.beginPath()
    ctx.moveTo(laneX(i) + laneW / 2, 0)
    ctx.lineTo(laneX(i) + laneW / 2, h)
    ctx.stroke()
  }

  // Bar lines
  const { meter, length } = session.song
  const firstBar = barOffset(session)
  ctx.font = '11px system-ui, sans-serif'
  ctx.textAlign = 'left'
  for (let b = firstBar, bar = 1; b <= length; b += meter, bar++) {
    const y = yOf(b)
    if (y < -10 || y > h) continue
    ctx.strokeStyle = '#2c313c'
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.moveTo(left, y)
    ctx.lineTo(left + laneW * 4, y)
    ctx.stroke()
    ctx.fillStyle = '#5a6170'
    ctx.fillText(String(bar), left - 18 < 0 ? left + 2 : left - 18, y - 2)
  }

  // Play line
  ctx.fillStyle = session.waiting ? '#ffb70333' : '#ffffff14'
  ctx.fillRect(left, hitY - 3, laneW * 4, h - hitY + 3)
  ctx.strokeStyle = session.waiting ? '#ffb703' : '#e8e8e8'
  ctx.lineWidth = 3
  ctx.beginPath()
  ctx.moveTo(left, hitY)
  ctx.lineTo(left + laneW * 4, hitY)
  ctx.stroke()

  // Notes
  const cur = session.current()
  for (const s of session.states) {
    const n = s.note
    if (!n.fingering) continue
    const top = yOf(n.start + n.dur), bottom = yOf(n.start)
    if (bottom < -20 || top > h) continue
    const x = laneX(n.fingering.string) + 8, bw = laneW - 16
    const active = s === cur
    const color = FINGER_COLORS[n.fingering.finger]
    ctx.globalAlpha = s.done ? 0.25 : 1
    ctx.fillStyle = s.grade ? GRADE_COLORS[s.grade] + '55' : color + (active ? 'ff' : 'cc')
    roundRect(ctx, x, top + 2, bw, Math.max(8, bottom - top - 4), 8)
    ctx.fill()
    if (active) {
      // White: counting. Amber: in tune, waiting to hear the bow change. Red: out of tune.
      ctx.strokeStyle = session.matching ? '#ffffff' : session.waitingForBow && session.isMatch(n, heard) ? '#ffb703' : '#ff5d5d'
      ctx.lineWidth = 3
      ctx.stroke()
    }
    if (session.opts.mode !== 'listen') drawPlacement(ctx, session, s, x, bw, top, bottom, yOf, extras)
    // Progress bar along the top edge. Wait mode: how much of the note is
    // played (the song only moves while you are in tune). Play mode: how
    // much of it so far was in tune.
    const frac = active
      ? session.opts.mode === 'wait' ? (session.beat - n.start) / n.dur : s.open > 0 ? s.heard / s.open : 0
      : s.done ? noteFraction(s) : 0
    if (frac > 0 && session.opts.mode !== 'listen') {
      ctx.fillStyle = '#101216aa'
      roundRect(ctx, x + 6, top + 6, bw - 12, 6, 3)
      ctx.fill()
      ctx.fillStyle = '#ffffff'
      roundRect(ctx, x + 6, top + 6, Math.max(6, (bw - 12) * Math.min(1, frac)), 6, 3)
      ctx.fill()
    }

    // Label at the bottom of the block, where it meets the line first.
    const ly = Math.max(top + 24, bottom - 12)
    ctx.fillStyle = '#101216'
    ctx.textAlign = 'left'
    ctx.font = 'bold 20px system-ui, sans-serif'
    ctx.fillText(fingerText(n.fingering.finger), x + 8, ly)
    ctx.font = '12px system-ui, sans-serif'
    const extra = n.fingering.label.startsWith('low') ? ' low' : n.fingering.label.startsWith('high') ? ' high' : ''
    ctx.fillText(midiToName(n.midi!) + extra, x + 28, ly)
    drawBowIcon(ctx, x + bw - 20, ly - 6, 15, n.bow)
    if (n.token.endsWith('_')) {
      // Slur: a short tie mark across the top edge into the next note.
      ctx.strokeStyle = '#101216'
      ctx.lineWidth = 2
      ctx.beginPath()
      ctx.arc(x + bw / 2, top + 2, bw / 4, Math.PI * 0.15, Math.PI * 0.85)
      ctx.stroke()
    }
    ctx.globalAlpha = 1
  }

  // What the microphone hears, drawn on the play line.
  if (heard !== null) {
    const f = fingeringFor(Math.round(heard))
    const target = cur?.note.midi ?? session.upcoming()?.note.midi ?? null
    const cents = target === null ? 0 : Math.round((heard - target) * 100)
    const right = target !== null && session.isMatch({ midi: target } as Note, heard)
    const cx = f ? laneX(f.string) + laneW / 2 : left + laneW * 2
    ctx.strokeStyle = right ? '#80ed99' : '#ff5d5d'
    ctx.lineWidth = 3
    ctx.beginPath()
    ctx.arc(cx, hitY, 14, 0, Math.PI * 2)
    ctx.stroke()
    ctx.fillStyle = '#e8e8e8'
    ctx.font = '13px system-ui, sans-serif'
    ctx.textAlign = 'center'
    ctx.fillText(midiToName(heard) + (target !== null && Math.abs(cents) < 100 ? ` ${cents > 0 ? '+' : ''}${cents}¢` : ''), cx, hitY + 34)
  }

  // While the active note sounds and you are near it but not in tune, say which way to go.
  // Only when the pitch itself is out: the song can also hold for a bow change while you are in tune.
  if (cur && heard !== null && !session.isMatch(cur.note, heard) && Math.abs(heard - cur.note.midi!) < 1.5) {
    const cents = Math.round((heard - cur.note.midi!) * 100)
    const x = laneX(cur.note.fingering!.string) + laneW / 2
    ctx.fillStyle = '#ff8a8a'
    ctx.font = 'bold 16px system-ui, sans-serif'
    ctx.textAlign = 'center'
    ctx.fillText(cents < 0 ? `▲ ${-cents}¢ low` : `▼ ${cents}¢ high`, x, hitY - 12 - (yOf(cur.note.start) - yOf(cur.note.start + cur.note.dur)))
  }

  // Wait mode prompts
  if (session.opts.mode === 'wait' && session.waitingForBow && cur) {
    ctx.textAlign = 'center'
    ctx.fillStyle = '#ffb703'
    ctx.font = 'bold 22px system-ui, sans-serif'
    ctx.fillText(`Change bow: ${cur.note.bow === 'down' ? 'down ⊓' : 'up V'} for ${midiToName(cur.note.midi!)}`, w / 2, 40)
    ctx.font = '13px system-ui, sans-serif'
    ctx.fillStyle = '#c9c2b4'
    ctx.fillText('Each new note is a new stroke. If it misses your change, it moves on in a moment, marked "same bow".', w / 2, 60)
  } else if (session.opts.mode === 'wait' && session.waiting && cur) {
    const f = cur.note.fingering!
    const where = f.finger === 0 ? `open ${STRINGS[f.string].name}` : `${f.label} on ${STRINGS[f.string].name}`
    ctx.textAlign = 'center'
    ctx.fillStyle = '#ffb703'
    ctx.font = 'bold 22px system-ui, sans-serif'
    ctx.fillText(cur.found === null ? `Play ${midiToName(cur.note.midi!)} · ${where}` : 'Keep it in tune to move on', w / 2, 40)
    ctx.font = '13px system-ui, sans-serif'
    ctx.fillStyle = '#c9c2b4'
    const off = heard === null ? 0 : heard - cur.note.midi!
    if (heard !== null && Math.abs(off) >= WRONG_NOTE) {
      // A different note: say which, in the terms you would find it by.
      ctx.fillStyle = '#ff8a8a'
      ctx.fillText(wrongNoteHint(heard, cur.note.fingering!), w / 2, 60)
    } else ctx.fillText(cur.found === null ? 'The song waits for you' : 'The song only moves while the note is in tune', w / 2, 60)
  }

  // Song progress along the top
  const total = session.states.filter(s => s.note.midi !== null).length
  const done = session.states.filter(s => s.done && s.note.midi !== null).length
  ctx.fillStyle = '#2c313c'
  ctx.fillRect(left, 0, laneW * 4, 4)
  ctx.fillStyle = '#4cc9f0'
  ctx.fillRect(left, 0, (laneW * 4 * done) / Math.max(1, total), 4)

  // Grade flashes rising from the line
  ctx.textAlign = 'center'
  ctx.font = 'bold 20px system-ui, sans-serif'
  for (const f of flashes) {
    ctx.globalAlpha = Math.max(0, 1 - f.age)
    ctx.fillStyle = f.color
    ctx.font = 'bold 20px system-ui, sans-serif'
    ctx.fillText(f.text, laneX(f.lane) + laneW / 2, hitY - 20 - f.age * 60)
    if (f.detail) {
      ctx.font = '13px system-ui, sans-serif'
      ctx.fillText(f.detail, laneX(f.lane) + laneW / 2, hitY - 2 - f.age * 60)
    }
  }
  ctx.globalAlpha = 1

  // Count-in
  if (session.beat < 0) {
    ctx.fillStyle = '#ffffff'
    ctx.font = 'bold 64px system-ui, sans-serif'
    ctx.textAlign = 'center'
    ctx.fillText(String(Math.ceil(-session.beat)), w / 2, h * 0.4)
  }
}

export function flashFor(s: NoteState): Flash {
  const g = s.grade!
  const c = meanCents(s)
  // Say why, when the note leaned one way: that is the thing to fix next time.
  let detail = c === null ? (g === 'miss' ? 'not heard' : '') : Math.abs(c) >= 8 ? `${Math.abs(Math.round(c))}¢ ${c < 0 ? 'flat' : 'sharp'}` : 'in tune'
  if (s.sameBow) detail = 'same bow' + (detail && detail !== 'in tune' ? ' · ' + detail : '')
  return { text: g === 'ok' ? 'OK' : g[0].toUpperCase() + g.slice(1), detail, color: GRADE_COLORS[g], lane: s.note.fingering!.string, age: 0 }
}

/**
 * The standard bowing marks, drawn rather than typed so they read at any size:
 * down bow ⊓ (from the frog, pulling) and up bow V (from the tip, pushing).
 * Down bow sits on a light badge and up bow on a dark one, so the two can
 * also be told apart by colour at a glance. The arrow shows which way the
 * bow hand moves, matching the bow view (frog on the right).
 */
export function drawBowIcon(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, bow: Bow) {
  const down = bow === 'down'
  ctx.save()
  ctx.fillStyle = down ? '#f4f1ea' : '#101216'
  ctx.strokeStyle = down ? '#101216' : '#f4f1ea'
  ctx.lineWidth = Math.max(1.5, r * 0.16)
  ctx.beginPath()
  ctx.arc(cx, cy, r, 0, Math.PI * 2)
  ctx.fill()
  ctx.lineCap = 'square'
  ctx.lineJoin = 'miter'
  const s = r * 0.5
  ctx.beginPath()
  if (down) {
    // ⊓: a bracket open at the bottom, top bar thick
    ctx.moveTo(cx - s, cy + s * 0.55)
    ctx.lineTo(cx - s, cy - s * 0.55)
    ctx.lineTo(cx + s, cy - s * 0.55)
    ctx.lineTo(cx + s, cy + s * 0.55)
    ctx.stroke()
    ctx.fillStyle = ctx.strokeStyle
    ctx.fillRect(cx - s, cy - s * 0.55 - ctx.lineWidth / 2, 2 * s, ctx.lineWidth * 1.6)
  } else {
    ctx.moveTo(cx - s * 0.8, cy - s * 0.7)
    ctx.lineTo(cx, cy + s * 0.6)
    ctx.lineTo(cx + s * 0.8, cy - s * 0.7)
    ctx.stroke()
  }
  // Direction of travel under the mark
  const ay = cy + r * 0.72, aw = r * 0.55, dir = down ? 1 : -1
  ctx.lineWidth = Math.max(1, r * 0.1)
  ctx.beginPath()
  ctx.moveTo(cx - aw * dir, ay)
  ctx.lineTo(cx + aw * dir, ay)
  ctx.moveTo(cx + aw * dir - dir * r * 0.22, ay - r * 0.15)
  ctx.lineTo(cx + aw * dir, ay)
  ctx.lineTo(cx + aw * dir - dir * r * 0.22, ay + r * 0.15)
  ctx.stroke()
  ctx.restore()
}

// Bar lines fall after the pickup, if any. Every other bar is full (the parser
// checks), so the pickup is whatever the total length leaves over.
function barOffset(session: Session) {
  const { meter, length } = session.song
  return ((length % meter) + meter) % meter
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  r = Math.min(r, h / 2, w / 2)
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
}

// ---------------------------------------------------------------- hand
// The hand itself is drawn in 3D by hand3d.ts.

const REST_SEMIS = [0, 2, 4, 5, 7]

/**
 * Where each finger sits when it is not the one playing: the last place the
 * song used it, so in a key with low 2 the second finger rests low.
 */
export function restPositions(session: Session, upTo: Note | null): number[] {
  const rest = REST_SEMIS.slice()
  for (const n of session.song.notes) {
    if (upTo && n.start > upTo.start) break
    if (n.fingering && n.fingering.finger > 0) rest[n.fingering.finger] = n.fingering.semis
  }
  return rest
}

// ---------------------------------------------------------------- bow

/**
 * The bridge seen from the player's chin, G on the left. The bow lies across
 * the bridge tangent to the arch at the string being played, which is why
 * changing string means changing the arm's height. The frog is on the right
 * (the bow hand); a down bow pulls the bow towards the right so the contact
 * point moves from the frog towards the tip.
 */
export class BowView {
  private angle = 0
  private pos = 0.15
  private heard = 0
  private heardAge = Infinity

  draw(canvas: HTMLCanvasElement, session: Session, dt: number) {
    const { ctx, w, h } = fit(canvas)
    ctx.fillStyle = BG
    ctx.fillRect(0, 0, w, h)

    const focus = focusNote(session)
    const n = focus?.state.note ?? null
    const step = 0.42 // radians between strings on the arch, exaggerated so it reads
    const targetAngle = n?.fingering ? (n.fingering.string - 1.5) * step : this.angle
    let targetPos = this.pos
    if (n && focus!.sounding) {
      const t = Math.min(1, Math.max(0, (session.beat - n.start) / n.dur))
      targetPos = n.bowFrom + (n.bowTo - n.bowFrom) * t
    } else if (n) {
      targetPos = n.bowFrom
    }
    const rate = 1 - Math.exp(-dt * 12)
    this.angle += (targetAngle - this.angle) * rate
    this.pos += (targetPos - this.pos) * Math.min(1, rate * 2)

    // Bridge
    const R = Math.min(w, h) * 0.5
    const cx = w / 2, cy = h * 0.42 + R
    ctx.fillStyle = '#c8a77a'
    ctx.beginPath()
    ctx.arc(cx, cy, R, Math.PI * 1.5 - 0.9, Math.PI * 1.5 + 0.9)
    ctx.lineTo(cx + R * Math.sin(0.9) * 0.8, h)
    ctx.lineTo(cx - R * Math.sin(0.9) * 0.8, h)
    ctx.closePath()
    ctx.fill()

    // Strings on the arch
    for (let s = 0; s < 4; s++) {
      const a = (s - 1.5) * step
      const x = cx + R * Math.sin(a), y = cy - R * Math.cos(a)
      const lit = n?.fingering?.string === s && focus?.sounding
      ctx.fillStyle = lit ? '#ffffff' : '#555'
      ctx.beginPath()
      ctx.arc(x, y - 4, 3 + (3 - s) * 0.6, 0, Math.PI * 2)
      ctx.fill()
      ctx.fillStyle = '#8a93a3'
      ctx.font = 'bold 12px system-ui, sans-serif'
      ctx.textAlign = 'center'
      ctx.fillText(STRINGS[s].name, x, y + 16)
    }

    // The bow: a tangent line touching the arch at `angle`
    const a = this.angle
    const px = cx + (R + 10) * Math.sin(a), py = cy - (R + 10) * Math.cos(a)
    const ux = Math.cos(a), uy = Math.sin(a) // along the bow, towards the frog
    const L = w * 1.3
    const frog = { x: px + ux * L * this.pos, y: py + uy * L * this.pos }
    const tip = { x: px - ux * L * (1 - this.pos), y: py - uy * L * (1 - this.pos) }
    ctx.lineCap = 'round'
    ctx.strokeStyle = '#efe6d2' // hair
    ctx.lineWidth = 4
    ctx.beginPath()
    ctx.moveTo(tip.x, tip.y)
    ctx.lineTo(frog.x, frog.y)
    ctx.stroke()
    ctx.strokeStyle = '#6b3f1f' // stick
    ctx.lineWidth = 3
    ctx.beginPath()
    ctx.moveTo(tip.x + uy * 9, tip.y - ux * 9)
    ctx.lineTo(frog.x + uy * 12, frog.y - ux * 12)
    ctx.stroke()
    ctx.save()
    ctx.translate(frog.x, frog.y)
    ctx.rotate(a)
    ctx.fillStyle = '#222'
    ctx.fillRect(-22, -16, 26, 16)
    ctx.restore()

    // Direction and position along the bow
    ctx.textAlign = 'left'
    ctx.fillStyle = '#e8e8e8'
    ctx.font = 'bold 30px system-ui, sans-serif'
    if (n?.fingering) {
      // A backing panel so the label reads over the bow.
      ctx.fillStyle = '#15171de6'
      roundRect(ctx, 4, 6, 172, 48, 10)
      ctx.fill()
      drawBowIcon(ctx, 28, 30, 20, n.bow)
      ctx.font = 'bold 15px system-ui, sans-serif'
      ctx.fillStyle = '#e8e8e8'
      ctx.textAlign = 'left'
      ctx.fillText((focus!.sounding ? '' : 'next: ') + (n.bow === 'down' ? 'down bow' : 'up bow'), 56, 26)
      ctx.font = '12px system-ui, sans-serif'
      ctx.fillStyle = '#8a93a3'
      ctx.fillText(n.bow === 'down' ? 'frog → tip, pull' : 'tip → frog, push', 56, 42)
    }
    // Where on the bow you are: a small bow sliding under a fixed mark for
    // the string, so it moves the same way as your right hand (a down bow
    // slides it right). Reading the contact point off a fixed scale instead
    // runs against the hand, which looked like a left-handed bow.
    const cx2 = w / 2, by = h - 14, Lb = w * 0.8
    const frogX = cx2 + Lb * this.pos, tipX = cx2 - Lb * (1 - this.pos)
    ctx.save()
    ctx.lineCap = 'round'
    ctx.strokeStyle = '#efe6d2'
    ctx.lineWidth = 3
    ctx.beginPath()
    ctx.moveTo(tipX, by)
    ctx.lineTo(frogX, by)
    ctx.stroke()
    ctx.strokeStyle = '#6b3f1f'
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.moveTo(tipX, by - 5)
    ctx.lineTo(frogX, by - 6)
    ctx.stroke()
    ctx.fillStyle = '#222'
    ctx.fillRect(frogX - 14, by - 10, 16, 10)
    ctx.restore()
    ctx.fillStyle = '#8a93a3'
    ctx.font = '11px system-ui, sans-serif'
    ctx.textAlign = 'center'
    ctx.fillText('tip', tipX, by - 9)
    ctx.fillText('frog', frogX - 6, by - 13)
    // The string, fixed
    ctx.strokeStyle = '#ffffff'
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.moveTo(cx2, by - 14)
    ctx.lineTo(cx2, by + 8)
    ctx.stroke()

    ctx.textAlign = 'right'
    ctx.fillStyle = '#5a6170'
    ctx.font = '11px system-ui, sans-serif'
    ctx.fillText('seen from your chin · bow in your right hand', w - 8, 16)

    // A tick when a bow change is heard, so you can see the game hears yours.
    if (session.bowChangesHeard > this.heard) this.heardAge = 0
    this.heard = session.bowChangesHeard
    this.heardAge += dt
    if (session.opts.bowChanges !== false && this.heardAge < 0.8) {
      ctx.globalAlpha = 1 - this.heardAge / 0.8
      ctx.fillStyle = '#80ed99'
      ctx.font = 'bold 14px system-ui, sans-serif'
      ctx.fillText('bow change ✓', w - 8, 34)
      ctx.globalAlpha = 1
    }
  }
}
