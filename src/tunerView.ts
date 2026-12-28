// The tuner panel: four string buttons, a big needle and advice in words.

import { IN_TUNE, Tuner } from './tuner.ts'
import type { Synth } from './audio.ts'
import { STRINGS, midiToFreq, midiToName } from './violin.ts'

export class TunerView {
  readonly tuner = new Tuner()
  private root: HTMLElement
  private buttons: HTMLButtonElement[]
  private stopDrone: (() => void) | null = null
  private droneString: number | null = null
  private getSynth: () => Synth | null
  private getA4: () => number

  constructor(root: HTMLElement, getSynth: () => Synth | null, getA4: () => number) {
    this.root = root
    this.getSynth = getSynth
    this.getA4 = getA4
    const strings = root.querySelector('.tuner-strings')!
    this.buttons = STRINGS.map((st, i) => {
      const b = document.createElement('button')
      b.innerHTML = `<b>${st.name}</b><small>${midiToName(st.midi)}</small><i>✓</i>`
      b.title = `Tune the ${st.name} string only. Click again to go back to automatic.`
      b.onclick = () => {
        this.tuner.locked = this.tuner.locked === i ? null : i
        if (this.stopDrone) this.drone(this.tuner.locked ?? i)
      }
      strings.append(b)
      return b
    })
    this.q('.tuner-ref').onclick = () => (this.stopDrone ? this.silence() : this.drone(this.tuner.locked ?? this.lastString))
    // Tick marks every 10 cents, numbered every 25.
    const ticks = this.q('.tuner-ticks')
    for (let c = -50; c <= 50; c += 5) {
      const t = document.createElement('span')
      t.style.left = 50 + c + '%'
      t.className = c % 25 === 0 ? 'major' : c % 10 === 0 ? 'minor' : 'tiny'
      if (c % 25 === 0) t.dataset.label = c === 0 ? '0' : (c > 0 ? '+' : '') + c
      ticks.append(t)
    }
    this.q('.tuner-zone').style.cssText = `left:${50 - IN_TUNE}%;width:${2 * IN_TUNE}%`
  }

  private lastString = 2 // the A string, which orchestras tune first

  private q(sel: string) {
    return this.root.querySelector(sel) as HTMLElement
  }

  get open() {
    return !this.root.hidden
  }

  show() {
    this.root.hidden = false
    this.tuner.reset()
  }

  hide() {
    this.root.hidden = true
    this.silence()
  }

  private drone(string: number) {
    const synth = this.getSynth()
    if (!synth) return
    this.stopDrone?.()
    this.stopDrone = synth.drone(STRINGS[string].midi)
    this.droneString = string
    this.q('.tuner-ref').textContent = `Stop ${STRINGS[string].name}`
  }

  silence() {
    this.stopDrone?.()
    this.stopDrone = null
    this.droneString = null
    this.q('.tuner-ref').textContent = 'Play reference'
  }

  update(dt: number, heard: number | null, freq: number | null) {
    const r = this.tuner.update(dt, heard)
    if (r) this.lastString = r.string
    const shown = r?.string ?? this.tuner.locked ?? this.lastString
    this.buttons.forEach((b, i) => {
      b.classList.toggle('active', i === shown)
      b.classList.toggle('locked', i === this.tuner.locked)
      b.classList.toggle('done', this.tuner.done[i])
    })
    const needle = this.q('.tuner-big-needle')
    const target = STRINGS[shown]
    this.q('.tuner-target').textContent = `${target.name} string, ${midiToFreq(target.midi, this.getA4()).toFixed(1)} Hz` +
      (this.droneString !== null ? ' · reference playing' : '')
    if (!r || heard === null) {
      this.q('.tuner-note').textContent = '–'
      this.q('.tuner-cents').textContent = this.tuner.locked === null ? 'Play an open string' : `Play the ${target.name} string`
      this.q('.tuner-advice').textContent = this.tuner.done.every(Boolean) ? 'All four strings are in tune.' : ''
      needle.style.opacity = '0.2'
      return
    }
    const c = Math.round(r.cents)
    this.q('.tuner-note').textContent = midiToName(heard)
    this.q('.tuner-cents').textContent = `${c > 0 ? '+' : ''}${c}¢` + (freq ? ` · ${freq.toFixed(1)} Hz` : '')
    this.q('.tuner-advice').textContent = r.advice
    this.q('.tuner-advice').classList.toggle('good', r.inTune)
    needle.style.opacity = '1'
    needle.style.left = 50 + Math.max(-50, Math.min(50, r.cents)) + '%'
    needle.classList.toggle('good', r.inTune)
  }
}
