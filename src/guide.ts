// The note guide: where every first-position note is on the fingerboard, at
// real size, to print and slip under the strings or to place tapes by. The
// 3D fingerboard draws the same lines, so what is on the screen matches what
// is on the violin. Pure: it returns numbers and SVG text, and draws nothing.
//
// Lengths are millimetres from the nut. The guide is drawn the way you see
// the violin from the front with the scroll up: nut at the top, G on the left.

import { FINGER_COLORS, STRINGS, STRING_LENGTH_MM, midiToName, stopFraction } from './violin.ts'

const LABELS = ['open', 'low 1', '1', 'low 2', 'high 2', '3', 'high 3', '4']
const FINGERS = [0, 1, 1, 2, 2, 3, 3, 4]

/** The beginner tapes: 1st finger, high 2nd and 3rd, the notes of D and A major. */
export const TAPES = [2, 4, 5]
/** Semitones above the open string the guide covers: first position, up to the 4th finger. */
export const GUIDE_SEMIS = 7

export type GuideLine = {
  semis: number
  /** Distance from the nut. */
  mm: number
  label: string
  finger: number
  tape: boolean
  /** The note each string plays here, G to E. */
  notes: string[]
}

export function guideLines(lengthMm = STRING_LENGTH_MM): GuideLine[] {
  const lines: GuideLine[] = []
  for (let semis = 1; semis <= GUIDE_SEMIS; semis++)
    lines.push({
      semis,
      mm: lengthMm * stopFraction(semis),
      label: LABELS[semis],
      finger: FINGERS[semis],
      tape: TAPES.includes(semis),
      notes: STRINGS.map(s => midiToName(s.midi + semis)),
    })
  return lines
}

// A full-size fingerboard is about 24 mm wide at the nut and 42 mm at its
// end, 270 mm along. The strings are about 16.5 mm apart (G to E) at the
// nut and 34.5 mm at the bridge. Smaller violins are scaled by string length.

/** Width of the fingerboard at `mm` from the nut. */
export function boardWidthMm(mm: number, lengthMm = STRING_LENGTH_MM) {
  const k = lengthMm / STRING_LENGTH_MM
  return 24 * k + (18 * mm) / 270
}

/** Where string `s` (0 = G) crosses, from the centre of the board, at `mm` from the nut. */
export function stringXMm(s: number, mm: number, lengthMm = STRING_LENGTH_MM) {
  const k = lengthMm / STRING_LENGTH_MM
  return (s - 1.5) * (5.5 * k + (6 * mm) / lengthMm)
}

const f = (x: number) => +x.toFixed(2)
const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)

/**
 * The printable sheet: the guide cut-out (board outline, strings, a line for
 * every semitone, tapes in their finger's colour, the note on each string),
 * a ruler for placing tapes along the side of the board, and a 100 mm bar
 * to check the printer did not scale it. The SVG is sized in mm, so it
 * prints at real size when printed at 100%.
 */
export function guideSvg(lengthMm = STRING_LENGTH_MM) {
  const lines = guideLines(lengthMm)
  const len = Math.ceil(lines.at(-1)!.mm + 14) // the cut-out runs a little past the 4th finger
  const W = 190, top = 22, cx = 48, rulerX = 112
  const H = top + len + 40
  const out: string[] = []
  const add = (s: string) => out.push(s)

  // Cut-out: the board outline, with the nut end at the top.
  const w0 = boardWidthMm(0, lengthMm) / 2, w1 = boardWidthMm(len, lengthMm) / 2
  add(`<polygon points="${f(cx - w0)},${top} ${f(cx + w0)},${top} ${f(cx + w1)},${top + len} ${f(cx - w1)},${top + len}" fill="#fff" stroke="#000" stroke-width="0.25" stroke-dasharray="1.5 1"/>`)
  add(`<text x="${cx}" y="${top + len + 4}" class="small" text-anchor="middle">✂ cut along the dashed line</text>`)
  add(`<rect x="${f(cx - w0)}" y="${top - 1.2}" width="${f(2 * w0)}" height="1.2" fill="#000"/>`)
  add(`<text x="${cx}" y="${top - 6.5}" class="small" text-anchor="middle">nut: this edge against it</text>`)
  STRINGS.forEach((s, i) => {
    add(`<line x1="${f(cx + stringXMm(i, 0, lengthMm))}" y1="${top}" x2="${f(cx + stringXMm(i, len, lengthMm))}" y2="${top + len}" stroke="#999" stroke-width="${0.35 - i * 0.05}"/>`)
    add(`<text x="${f(cx + stringXMm(i, 0, lengthMm))}" y="${top - 2.2}" class="name" text-anchor="middle">${s.name}</text>`)
  })
  for (const l of lines) {
    const y = top + l.mm, hw = boardWidthMm(l.mm, lengthMm) / 2
    const color = FINGER_COLORS[l.finger]
    if (l.tape) add(`<rect x="${f(cx - hw)}" y="${f(y - 0.9)}" width="${f(2 * hw)}" height="1.8" fill="${color}" stroke="#000" stroke-width="0.15"/>`)
    else add(`<line x1="${f(cx - hw)}" y1="${f(y)}" x2="${f(cx + hw)}" y2="${f(y)}" stroke="#666" stroke-width="0.2" stroke-dasharray="0.8 0.6"/>`)
    l.notes.forEach((n, i) =>
      add(`<text x="${f(cx + stringXMm(i, l.mm, lengthMm))}" y="${f(y - (l.tape ? 1.4 : 0.8))}" class="${l.tape ? 'note' : 'note dim'}" text-anchor="middle">${esc(n)}</text>`))
    // The finger, outside the cut-out: on the left the number, on the right what a teacher calls it.
    add(`<circle cx="${f(cx - w1 - 6)}" cy="${f(y)}" r="2.4" fill="${color}" stroke="#000" stroke-width="0.2"/>`)
    add(`<text x="${f(cx - w1 - 6)}" y="${f(y + 1)}" class="fnum" text-anchor="middle">${l.finger}</text>`)
    add(`<text x="${f(cx + w1 + 3)}" y="${f(y + 1)}" class="small">${l.label}</text>`)
  }

  // The ruler: lay it along the side of the board, top edge at the nut, and put tapes at the marks.
  add(`<rect x="${rulerX}" y="${top}" width="14" height="${len}" fill="#fff" stroke="#000" stroke-width="0.25"/>`)
  for (let mm = 0; mm <= len; mm++) {
    const t = mm % 10 === 0 ? 4 : mm % 5 === 0 ? 2.6 : 1.5
    add(`<line x1="${rulerX}" y1="${top + mm}" x2="${rulerX + t}" y2="${top + mm}" stroke="#000" stroke-width="0.15"/>`)
    if (mm % 10 === 0 && mm > 0) add(`<text x="${rulerX + 4.6}" y="${top + mm + 1}" class="tiny">${mm}</text>`)
  }
  for (const l of lines.filter(l => l.tape || l.semis === GUIDE_SEMIS)) {
    const y = top + l.mm
    add(`<line x1="${rulerX}" y1="${f(y)}" x2="${rulerX + 14}" y2="${f(y)}" stroke="#000" stroke-width="0.4"/>`)
    add(`<rect x="${rulerX + 14}" y="${f(y - 0.9)}" width="4" height="1.8" fill="${FINGER_COLORS[l.finger]}" stroke="#000" stroke-width="0.15"/>`)
    add(`<text x="${rulerX + 20}" y="${f(y + 1)}" class="small">${l.label}: ${l.mm.toFixed(1)} mm</text>`)
  }
  add(`<text x="${rulerX}" y="${top - 2.2}" class="small">tape ruler: nut end</text>`)
  add(`<text x="${rulerX}" y="${top + len + 4}" class="small">✂ cut out, lay along the board</text>`)

  // Scale check.
  const by = top + len + 18
  add(`<line x1="10" y1="${by}" x2="110" y2="${by}" stroke="#000" stroke-width="0.6"/>`)
  for (const x of [10, 110]) add(`<line x1="${x}" y1="${by - 2}" x2="${x}" y2="${by + 2}" stroke="#000" stroke-width="0.4"/>`)
  add(`<text x="60" y="${by + 5.5}" class="small" text-anchor="middle">This bar must measure 100 mm. If not, print again at 100% (“actual size”).</text>`)
  add(`<text x="10" y="${by + 12}" class="small">String length ${Math.round(lengthMm)} mm (nut to bridge). Violin Hero · first position · A = 440.</text>`)

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}mm" height="${H}mm" viewBox="0 0 ${W} ${H}" font-family="system-ui, sans-serif">
<style>.note{font-size:2.3px;font-weight:700}.dim{font-weight:400;fill:#555;font-size:1.9px}.name{font-size:3.2px;font-weight:700}.small{font-size:2.6px}.tiny{font-size:2px}.fnum{font-size:2.8px;font-weight:700}</style>
${out.join('\n')}
</svg>`
}
