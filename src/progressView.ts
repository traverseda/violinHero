// The progress screen: your overall level over time, each skill with its
// trend, and the songs you have played. Returns HTML; main.ts shows it.
// Charts are one series each (one colour, no legend: the title names it),
// with a dot per run that shows the run on hover, and a table view below.

import type { practiceCalendar, progress as progressOf } from './progress.ts'
import { CALENDAR_STEPS, SKILLS } from './progress.ts'

type Progress = ReturnType<typeof progressOf>
type Calendar = ReturnType<typeof practiceCalendar>

const LINE = '#4cc9f0'
const GRID = '#2c313c'
const INK = '#8a93a3'
const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)
const pct = (x: number) => Math.round(x * 100) + '%'
const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })

/** Level (0–1) per run as a line, runs evenly spaced, 0/50/100% gridlines. */
function chart(points: { date: string; title: string; level: number; label?: string }[], W: number, H: number) {
  const padL = 30, padR = 8, padT = 8, padB = 18
  const x = (i: number) => padL + (points.length < 2 ? (W - padL - padR) / 2 : (i * (W - padL - padR)) / (points.length - 1))
  const y = (v: number) => padT + (1 - v) * (H - padT - padB)
  const grid = [0, 0.5, 1].map(v =>
    `<line x1="${padL}" x2="${W - padR}" y1="${y(v)}" y2="${y(v)}" stroke="${GRID}" stroke-width="1"/>` +
    `<text x="${padL - 4}" y="${y(v) + 3.5}" fill="${INK}" font-size="10" text-anchor="end">${v * 100}%</text>`).join('')
  const line = points.length > 1
    ? `<polyline points="${points.map((p, i) => `${x(i).toFixed(1)},${y(p.level).toFixed(1)}`).join(' ')}" fill="none" stroke="${LINE}" stroke-width="2" stroke-linejoin="round"/>`
    : ''
  // The hover target is larger than the dot.
  const dots = points.map((p, i) => `<g class="pt"><circle cx="${x(i)}" cy="${y(p.level)}" r="10" fill="transparent"/>` +
    `<circle cx="${x(i)}" cy="${y(p.level)}" r="${i === points.length - 1 ? 4 : 3}" fill="${LINE}" stroke="#1d2028" stroke-width="2"/>` +
    `<title>${esc(`${new Date(p.date).toLocaleString()} · ${p.title} · ${p.label ?? pct(p.level)}`)}</title></g>`).join('')
  const dates = points.length
    ? `<text x="${x(0)}" y="${H - 4}" fill="${INK}" font-size="10" text-anchor="${points.length > 1 ? 'start' : 'middle'}">${day(points[0].date)}</text>` +
      (points.length > 1 ? `<text x="${x(points.length - 1)}" y="${H - 4}" fill="${INK}" font-size="10" text-anchor="end">${day(points.at(-1)!.date)}</text>` : '')
    : ''
  return `<svg class="pchart" viewBox="0 0 ${W} ${H}" width="100%" role="img">${grid}${line}${dots}${dates}</svg>`
}

function trend(now: number | null, before: number | null) {
  if (now === null || before === null) return '<span class="muted">needs 6 runs for a trend</span>'
  const d = Math.round((now - before) * 100)
  if (Math.abs(d) < 3) return '<span class="muted">→ about the same as the 3 runs before</span>'
  return d > 0 ? `<span class="up">▲ +${d} pts vs the 3 runs before</span>` : `<span class="down">▼ ${d} pts vs the 3 runs before</span>`
}

/** Short axis labels for the radar. */
const SHORT: Record<string, string> = {
  inTune: 'In tune', pitchError: 'Intonation', timing: 'Timing', rightNotes: 'Right notes',
  findTime: 'Finding', steadiness: 'Steady', bowChanges: 'Bowing',
}

/**
 * The stat-sheet chart: an axis per skill, 0% at the centre and 100% at the
 * rim. Filled: your level over the last 3 runs. Dashed: the 3 runs before
 * (where a skill has no earlier runs, the dashed line follows the filled one).
 * A skill not measured yet is a dimmed axis and sits at the centre.
 */
function radar(skills: Progress['skills']) {
  const S = 300, c = S / 2, R = 96
  const n = skills.length
  const at = (i: number, v: number) => {
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / n
    return [c + Math.cos(a) * R * v, c + Math.sin(a) * R * v] as const
  }
  const ring = (v: number) => skills.map((_, i) => at(i, v).map(q => q.toFixed(1)).join(',')).join(' ')
  const rings = [0.25, 0.5, 0.75, 1].map(v => `<polygon points="${ring(v)}" fill="none" stroke="${GRID}" stroke-width="1"/>`).join('')
  const axes = skills.map((s, i) => {
    const [x, y] = at(i, 1), [lx, ly] = at(i, 1.22)
    const measured = s.now !== null
    const anchor = Math.abs(lx - c) < 8 ? 'middle' : lx < c ? 'end' : 'start'
    return `<line x1="${c}" y1="${c}" x2="${x}" y2="${y}" stroke="${GRID}" stroke-width="1"/>` +
      `<text x="${lx}" y="${ly + 4}" font-size="11" text-anchor="${anchor}" fill="${measured ? '#e8e8e8' : '#5a6170'}">${SHORT[s.key]}</text>` +
      `<text x="${lx}" y="${ly + 17}" font-size="10" text-anchor="${anchor}" fill="${INK}">${measured ? pct(s.now!) : 'not yet'}</text>`
  }).join('')
  const shape = (f: (s: Progress['skills'][number]) => number | null) => skills.map((s, i) => at(i, f(s) ?? 0).map(q => q.toFixed(1)).join(',')).join(' ')
  const hasBefore = skills.some(s => s.before !== null)
  const before = hasBefore
    ? `<polygon points="${shape(s => s.before ?? s.now)}" fill="none" stroke="${INK}" stroke-width="1.5" stroke-dasharray="4 3"/>`
    : ''
  const now = `<polygon points="${shape(s => s.now)}" fill="${LINE}40" stroke="${LINE}" stroke-width="2" stroke-linejoin="round"/>`
  const dots = skills.map((s, i) => {
    if (s.now === null) return ''
    const [x, y] = at(i, s.now)
    return `<g class="pt"><circle cx="${x}" cy="${y}" r="10" fill="transparent"/><circle cx="${x}" cy="${y}" r="4" fill="${LINE}" stroke="#1d2028" stroke-width="2"/>` +
      `<title>${esc(`${s.name}: level ${pct(s.now)}${s.before !== null ? `, was ${pct(s.before)}` : ', no earlier runs to compare'} · latest ${s.latest}`)}</title></g>`
  }).join('')
  const legend = `<p class="legend radar-legend"><span style="--c:${LINE}">last 3 runs</span>${hasBefore ? '<span class="dash">the 3 before</span>' : ''}</p>`
  return `<div class="radar"><svg viewBox="0 0 ${S} ${S}" width="100%" role="img" aria-label="Skill levels">${rings}${axes}${before}${now}${dots}</svg>${legend}</div>`
}

/** Shades for no practice, then each step of CALENDAR_STEPS, light ending at the accent. */
const SHADES = ['#23262e', '#17404e', '#1f6a82', '#2f9bbd', LINE]

const duration = (sec: number) => sec >= 3600 ? `${(sec / 3600).toFixed(1)} h` : sec >= 60 ? `${Math.round(sec / 60)} min` : `${Math.round(sec)} s`

/** The practice calendar, GitHub style: a square per day, a column per week, darker for less time played. */
function calendar(cal: Calendar) {
  const C = 11, G = 3, padL = 28, padT = 16
  const W = padL + cal.columns.length * (C + G), H = padT + 7 * (C + G)
  const parse = (k: string) => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d) }
  let months = '', lastMonth = -1
  const cells = cal.columns.map((col, w) => {
    const first = parse(col[0].day)
    // Label a month over the first week that starts in it, unless it would crowd the left edge.
    if (first.getMonth() !== lastMonth) {
      if (lastMonth !== -1 || first.getDate() <= 7) months += `<text x="${padL + w * (C + G)}" y="10" fill="${INK}" font-size="10">${first.toLocaleDateString(undefined, { month: 'short' })}</text>`
      lastMonth = first.getMonth()
    }
    return col.map((d, i) => {
      if (d.future) return ''
      const when = parse(d.day).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })
      const what = d.runs ? `${duration(d.seconds)} played, ${d.runs} run${d.runs === 1 ? '' : 's'}` : 'no practice'
      return `<rect x="${padL + w * (C + G)}" y="${padT + i * (C + G)}" width="${C}" height="${C}" rx="2" fill="${SHADES[d.step]}"><title>${esc(`${when}: ${what}`)}</title></rect>`
    }).join('')
  }).join('')
  const weekdays = [1, 3, 5].map(i => `<text x="${padL - 5}" y="${padT + i * (C + G) + 9}" fill="${INK}" font-size="10" text-anchor="end">${['', 'Mon', '', 'Wed', '', 'Fri'][i]}</text>`).join('')
  const bounds = ['none', `under ${CALENDAR_STEPS[0]} min`, ...CALENDAR_STEPS.slice(1).map(m => `under ${m} min`), `${CALENDAR_STEPS.at(-1)} min or more`]
  const legend = `<p class="legend cal-legend">${SHADES.map((c, i) => `<span style="--c:${c}">${bounds[i]}</span>`).join('')}</p>`
  return `<div class="calendar"><svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="Days practised in the last year">${months}${weekdays}${cells}</svg></div>
    <p class="muted small">${cal.days} day${cal.days === 1 ? '' : 's'} practised in the last year, ${duration(cal.seconds)} played.</p>${legend}`
}

const DATA = `<h3>Your data</h3>
    <p class="muted">Your runs, replays and songs live in this browser. Export them to a file to keep them safe or move them to another computer; importing adds what is new and keeps what is here.</p>
    <p class="replay-controls"><button class="rp-export">Export your data</button>
      <label class="button">Import data… <input class="rp-import" type="file" accept=".json,application/json" hidden></label>
      <span class="rp-data-msg muted"></span></p>`

export function progressHtml(p: Progress, streak: number, cal: Calendar) {
  if (!p.runs) return `<div class="card replay progress"><h2>Progress</h2><p>No runs yet. Finish a song and your progress starts here.</p>${DATA}
    <p class="replay-controls"><button class="rp-close">Close</button></p></div>`

  const hours = p.seconds >= 3600 ? `${(p.seconds / 3600).toFixed(1)} h` : `${Math.round(p.seconds / 60)} min`
  const recent = p.overall.slice(-3), before = p.overall.slice(-6, -3)
  const mean = (xs: { level: number }[]) => xs.reduce((a, b) => a + b.level, 0) / xs.length
  const overallTrend = before.length ? trend(mean(recent), mean(before)) : trend(null, null)

  const cards = p.skills.map(s => {
    const meta = SKILLS.find(k => k.key === s.key)!
    if (!s.points.length) {
      const how = s.key === 'findTime' ? 'Play a song in Wait for me to measure it.'
        : s.key === 'bowChanges' ? 'Play a song in Play along with Bow changes ticked to measure it.'
        : s.key === 'timing' ? 'Play a song in Play along to measure it.'
        : s.key === 'inTune' || s.key === 'pitchError' ? 'Measured on fingered notes: try the D major scale.'
        : 'Measured from your next run.'
      return `<div class="skill empty"><h4>${esc(s.name)}</h4><p class="muted">${how}</p></div>`
    }
    return `<div class="skill">
      <h4>${esc(s.name)} <b>${s.latest}</b></h4>
      <div class="level" title="Level, from your last ${Math.min(3, s.points.length)} runs"><i style="width:${pct(s.now!)}"></i><span>${pct(s.now!)}</span></div>
      <p class="trend">${trend(s.now, s.before)}</p>
      ${chart(s.points.slice(-30).map(pt => ({ ...pt, label: `${meta.show(pt.value)} (level ${pct(pt.level)})` })), 300, 90)}
      <p class="muted small">${esc(s.what)}</p>
    </div>`
  }).join('')

  const songs = p.songs.map(s => `<tr><td>${esc(s.title)}</td><td>${s.runs}</td><td class="stars-cell">${'★'.repeat(s.bestStars)}<span class="off">${'★'.repeat(3 - s.bestStars)}</span></td><td>${s.bestScore}</td><td>${day(s.last)}</td></tr>`).join('')

  const rows = p.overall.slice().reverse().map((o, i) => {
    const r = p.overall.length - 1 - i
    const cells = p.skills.map(s => {
      const pt = s.points.find(q => q.date === o.date)
      return `<td>${pt ? SKILLS.find(k => k.key === s.key)!.show(pt.value) : '–'}</td>`
    }).join('')
    return `<tr><td>${new Date(o.date).toLocaleString()}</td><td>${esc(o.title)}</td><td>${pct(p.overall[r].level)}</td>${cells}</tr>`
  }).join('')

  return `<div class="card replay progress">
    <h2>Progress</h2>
    <p class="muted">${p.runs} runs · ${hours} of playing · ${p.days} day${p.days === 1 ? '' : 's'}${streak > 1 ? ` · <b>${streak}-day streak</b>` : ''}</p>
    <div class="overall">
      <div><b class="big">${p.level === null ? '–' : pct(p.level)}</b><small>overall level, your last 3 runs</small><p class="trend">${overallTrend}</p></div>
      ${radar(p.skills)}
    </div>
    <h3>Practice</h3>
    ${calendar(cal)}
    <h3>Overall level over time</h3>
    ${chart(p.overall.slice(-40), 820, 130)}
    <h3>Skills</h3>
    <div class="skills">${cards}</div>
    <h3>Songs</h3>
    <table class="songs"><tr><th>Song</th><th>Runs</th><th>Best</th><th>Best score</th><th>Last played</th></tr>${songs}</table>
    <details><summary>All runs as a table</summary>
      <div class="table-scroll"><table class="songs"><tr><th>When</th><th>Song</th><th>Overall</th>${p.skills.map(s => `<th>${esc(s.name)}</th>`).join('')}</tr>${rows}</table></div>
    </details>
    ${DATA}
    <p class="replay-controls"><button class="rp-replays">Replays</button><button class="rp-close">Close</button></p>
  </div>`
}
