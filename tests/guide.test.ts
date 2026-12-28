import { test } from 'node:test'
import assert from 'node:assert/strict'
import { boardWidthMm, guideLines, guideSvg, stringXMm } from '../src/guide.ts'

test('guide lines are where the notes are, for a 325 mm string', () => {
  const lines = guideLines(325)
  assert.equal(lines.length, 7)
  const one = lines.find(l => l.label === '1')!
  assert.ok(Math.abs(one.mm - 35.4) < 0.1, String(one.mm))
  assert.deepEqual(one.notes, ['A3', 'E4', 'B4', 'F#5'])
  assert.ok(Math.abs(lines.at(-1)!.mm - 108.1) < 0.1) // 4th finger, a third of the way down
  assert.deepEqual(lines.filter(l => l.tape).map(l => l.label), ['1', 'high 2', '3'])
})

test('a smaller violin moves the notes closer to the nut', () => {
  assert.ok(guideLines(280)[1].mm < guideLines(325)[1].mm)
})

test('the strings stay on the board', () => {
  for (const mm of [0, 60, 120]) {
    assert.ok(Math.abs(stringXMm(0, mm)) < boardWidthMm(mm) / 2)
    assert.ok(Math.abs(stringXMm(3, mm)) < boardWidthMm(mm) / 2)
  }
})

test('the sheet is sized in millimetres so it prints at real size', () => {
  const svg = guideSvg()
  assert.match(svg, /^<svg[^>]* width="190mm" height="\d+mm" viewBox="0 0 190 \d+"/)
  assert.match(svg, /F#5/)
  assert.match(svg, /must measure 100 mm/)
})
