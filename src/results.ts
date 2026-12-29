// The end-of-run screen: how you did, against your past runs, and what to
// practise next. Returns HTML; main.ts puts it in the overlay.

import type { Comparison, Run } from './history.ts'
import type { Report } from './report.ts'
import { meanCents, noteFraction, type Session } from './session.ts'
import { STRINGS, midiToName } from './violin.ts'

const GRADE_COLORS = { perfect: '#80ed99', good: '#4cc9f0', ok: '#ffb703', miss: '#ff5d5d' }

const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)
const pct = (x: number) => Math.round(x * 100) + '%'
const signed = (x: number, unit = '') => (x > 0 ? '+' : x < 0 ? '−' : '±') + Math.abs(Math.round(x)) + unit

export function resultsHtml(session: Session, report: Report, cmp: Comparison, history: Run[], streak: number) {
  const r = session.summary()
  const stars = [1, 2, 3].map(i => `<span class="${i <= report.stars ? 'on' : ''}">★</span>`).join('')

  let headline: string
  if (cmp.runs === 1) headline = 'First run of this song: this is your score to beat.'
  else if (cmp.newBest) headline = `<b class="best">New personal best!</b> Previous best ${cmp.previousBest!.score}.`
  else headline = `Personal best ${cmp.previousBest!.score} · run ${cmp.runs} of this song.`
  const vsLast = cmp.scoreDelta === null ? '' : `<span class="${cmp.scoreDelta >= 0 ? 'up' : 'down'}">${signed(cmp.scoreDelta)} score, ${signed(cmp.accuracyDelta! * 100, ' pts')} accuracy vs last run</span>`

  const tiles = [
    ['Score', String(r.score)],
    ['On pitch', pct(report.accuracy)],
    ['Best streak', String(r.bestCombo)],
    session.opts.mode === 'wait' ? ['Avg time to find', r.findTime.toFixed(1) + ' s'] : ['Perfect', `${r.counts.perfect}/${r.notes}`],
    ['Steadiness', report.wobble === null ? '–' : `±${Math.round(report.wobble)}¢`],
    ['Time', formatTime(r.elapsed)],
  ].map(([k, v]) => `<div><b>${v}</b><small>${k}</small></div>`).join('')

  // One square per note, coloured by grade; hover for detail.
  const strip = session.states.filter(s => s.note.midi !== null).map(s => {
    const f = s.note.fingering!
    const c = meanCents(s)
    const title = `${midiToName(s.note.midi!)} · ${f.finger === 0 ? 'open ' + STRINGS[f.string].name : f.label + ' on ' + STRINGS[f.string].name}` +
      ` · ${s.grade ?? 'not played'} · ${pct(noteFraction(s))} in tune` + (c === null ? '' : ` · ${signed(c, '¢')}`) +
      (s.found !== null && session.opts.mode === 'wait' ? ` · found in ${s.found.toFixed(1)} s` : '')
    return `<i title="${esc(title)}" style="background:${s.grade ? GRADE_COLORS[s.grade] : '#3a3f4b'}"></i>`
  }).join('')

  const tendencies = report.tendencies.length
    ? `<table class="lean"><tr><th>Finger</th><th>Leans</th><th>Move it</th></tr>${report.tendencies.slice(0, 5).map(t => {
        const dir = Math.abs(t.cents) < 8 ? 'in tune' : t.cents < 0 ? `${Math.abs(t.mm).toFixed(1)} mm to bridge` : `${Math.abs(t.mm).toFixed(1)} mm to scroll`
        return `<tr><td>${esc(t.label)}</td><td class="${Math.abs(t.cents) < 8 ? 'ok' : 'off'}">${signed(t.cents, '¢')}</td><td>${dir}</td></tr>`
      }).join('')}</table>`
    : ''

  const hardest = report.hardest.length
    ? `<p class="muted">Hardest: ${report.hardest.map(h => `${h.name} (${esc(h.label)}, ${pct(h.fraction)})`).join(', ')}</p>`
    : ''

  return `<div class="results">
    <h2>${esc(session.song.title)}</h2>
    <div class="stars">${stars}</div>
    <p class="headline">${headline}<br>${vsLast}</p>
    <div class="tiles">${tiles}</div>
    <div class="strip">${strip}</div>
    <h3>What to work on</h3>
    <ul class="tips">${report.tips.map(t => `<li>${esc(t)}</li>`).join('')}</ul>
    ${tendencies}${hardest}
    ${chart(history, session)}
    <p class="muted">${streak > 1 ? `<b>${streak}-day practice streak.</b> ` : ''}Speed ${pct(session.opts.speed)}, tolerance ±${session.opts.tolerance}¢.</p>
    <p class="actions">
      <button class="primary" id="again">Again</button>
      <button id="review" title="Play back your run against the song, and see every mistake">Review this run</button>
      ${report.stars < 2 && session.opts.speed > 0.45 ? '<button id="slower">Again, 10% slower</button>' : ''}
      ${report.stars === 3 && session.opts.mode === 'wait' ? '<button id="try-play">Try Play along</button>' : ''}
      ${report.stars === 3 && session.opts.tolerance > 15 ? '<button id="stricter">Again, stricter</button>' : ''}
      <button id="export-history" title="Download everything the game keeps for you: runs, replays and your songs">Export your data</button>
    </p>
  </div>`
}

/** Score and accuracy over this song's runs in this mode. */
function chart(history: Run[], session: Session) {
  const runs = history.filter(r => r.song === session.song.id && r.mode === session.opts.mode).slice(-20)
  if (runs.length < 2) return ''
  const W = 460, H = 90, pad = 6
  const maxScore = Math.max(...runs.map(r => r.score), 1)
  const x = (i: number) => pad + (i * (W - 2 * pad)) / (runs.length - 1)
  const ys = (v: number) => H - pad - (v / maxScore) * (H - 2 * pad)
  const ya = (v: number) => H - pad - v * (H - 2 * pad)
  const line = (f: (r: Run) => number) => runs.map((r, i) => `${x(i).toFixed(1)},${f(r).toFixed(1)}`).join(' ')
  const best = runs.reduce((b, r, i) => (r.score > runs[b].score ? i : b), 0)
  const dots = runs.map((r, i) => `<circle cx="${x(i)}" cy="${ys(r.score)}" r="${i === runs.length - 1 ? 4 : 2.5}" fill="${i === best ? '#ffd166' : '#4cc9f0'}"><title>${new Date(r.date).toLocaleString()}: ${r.score}, ${pct(r.accuracy)}, speed ${pct(r.speed)}</title></circle>`).join('')
  return `<h3>Your runs</h3>
    <svg class="chart" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">
      <polyline points="${line(r => ya(r.accuracy))}" fill="none" stroke="#80ed99" stroke-width="1.5" stroke-dasharray="4 3"/>
      <polyline points="${line(r => ys(r.score))}" fill="none" stroke="#4cc9f0" stroke-width="2"/>
      ${dots}
    </svg>
    <p class="legend"><span class="s">— score</span> <span class="a">- - on pitch</span> <span class="b">● best</span></p>`
}

function formatTime(s: number) {
  return s < 60 ? Math.round(s) + ' s' : `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`
}
