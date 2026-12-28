// The fingerboard and left hand in 3D, seen roughly from the player's chin:
// the bridge end is near, the nut is far, G is on the left and E on the right.
// A flat drawing cannot show whether a finger is pressing or hovering, or how
// it arches over the strings. In 3D the arch, the lift and the shadow show it.
//
// Units are centimetres. x runs across the strings (G negative, E positive),
// y is up from the fingerboard, z runs along the strings from the nut (z = 0)
// towards the bridge.

import * as THREE from 'three'
import type { Session } from './session.ts'
import { FINGER_COLORS, focusNote, restPositions } from './draw.ts'
import { guideLines, stringXMm, boardWidthMm } from './guide.ts'
import { STRINGS, STRING_LENGTH_MM, fingerOffsetMm, midiToName, stopFraction } from './violin.ts'

const STRING_LEN = STRING_LENGTH_MM / 10
const BOARD_LEN = 16 // how much of the fingerboard to draw
const BOARD_RADIUS = 4.2 // the fingerboard is curved across its width
const TIP_R = 0.42

const boardHalfWidth = (z: number) => 1.2 + (0.9 * z) / 27
const boardTop = (x: number) => -(x * x) / (2 * BOARD_RADIUS)
const stringX = (s: number, z: number) => (s - 1.5) * (0.55 + (0.6 * z) / STRING_LEN)
const stringY = (s: number, z: number) => boardTop(stringX(s, z)) + 0.06 + (0.3 * z) / STRING_LEN
const zOf = (semis: number) => STRING_LEN * stopFraction(semis)

type Finger = {
  pos: THREE.Vector3 // fingertip, animated
  ghost: number
  knuckle: THREE.Vector3
  bones: THREE.Mesh[]
  joints: THREE.Mesh[]
  tip: THREE.Mesh
  label: THREE.Sprite
}

export class Hand3D {
  private renderer: THREE.WebGLRenderer
  private scene = new THREE.Scene()
  private camera = new THREE.PerspectiveCamera(32, 1, 0.1, 200)
  private fingers: Finger[] = []
  private glow: THREE.Mesh
  private ring: THREE.Mesh
  private zone: THREE.Mesh
  private mark: THREE.Mesh
  private started = false
  private canvas: HTMLCanvasElement
  private caption: HTMLElement
  private gauge: HTMLElement

  constructor(canvas: HTMLCanvasElement, caption: HTMLElement) {
    this.canvas = canvas
    this.caption = caption
    // A magnified strip of the string around the target, scroll on the left
    // and bridge on the right: millimetres are too small to read in 3D.
    this.gauge = document.createElement('div')
    this.gauge.className = 'finger-gauge'
    this.gauge.hidden = true
    this.gauge.innerHTML = '<span class="end">scroll</span><div class="track"><div class="zone"></div><div class="mid"></div><div class="dot"></div></div><span class="end">bridge</span>'
    caption.after(this.gauge)
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true })
    this.renderer.setPixelRatio(window.devicePixelRatio || 1)
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap
    this.scene.background = new THREE.Color('#15171d')

    this.camera.position.set(-7, 13, 22)
    this.camera.lookAt(0.6, -0.6, 5.4)

    this.scene.add(new THREE.HemisphereLight('#ffffff', '#3a3028', 1.6))
    const sun = new THREE.DirectionalLight('#ffffff', 2.2)
    sun.position.set(-6, 18, 10)
    sun.target.position.set(0, 0, 6)
    sun.castShadow = true
    sun.shadow.mapSize.set(1024, 1024)
    Object.assign(sun.shadow.camera, { left: -8, right: 8, top: 10, bottom: -10, near: 1, far: 40 })
    sun.shadow.bias = -0.0005
    this.scene.add(sun, sun.target)

    this.buildViolin()
    this.buildHand()

    // The sounding part of the string, from the finger to the bridge.
    this.glow = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1, 8), new THREE.MeshBasicMaterial({ color: '#ffffff' }))
    this.glow.visible = false
    this.scene.add(this.glow)
    // A ring around the pressing fingertip.
    this.ring = new THREE.Mesh(new THREE.TorusGeometry(0.7, 0.05, 8, 32), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.7 }))
    this.ring.rotation.x = Math.PI / 2
    this.ring.visible = false
    this.scene.add(this.ring)
    // Where the playing finger should land: a band along the string, as long
    // as the pitch tolerance, with a bar across it at the exact spot.
    this.zone = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 12), new THREE.MeshBasicMaterial({ color: '#80ed99', transparent: true, opacity: 0.35, depthWrite: false }))
    this.zone.visible = false
    this.scene.add(this.zone)
    this.mark = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.04, 0.05), new THREE.MeshBasicMaterial({ color: '#ffffff' }))
    this.mark.visible = false
    this.scene.add(this.mark)
  }

  private buildViolin() {
    const ebony = new THREE.MeshStandardMaterial({ color: '#211a16', roughness: 0.45 })
    const maple = new THREE.MeshStandardMaterial({ color: '#8a4a22', roughness: 0.6 })

    // Fingerboard: a box whose top and bottom follow the curve across the
    // width and which widens towards the bridge.
    const board = new THREE.BoxGeometry(1, 1, 1, 16, 1, 24)
    const p = board.attributes.position
    for (let i = 0; i < p.count; i++) {
      const z = (p.getZ(i) + 0.5) * BOARD_LEN
      const x = p.getX(i) * 2 * boardHalfWidth(z)
      const y = boardTop(x) + (p.getY(i) > 0 ? 0 : -0.55)
      p.setXYZ(i, x, y, z)
    }
    board.computeVertexNormals()
    // The top face (group 2 of a box) carries the note guide, the same one
    // the printable guide page draws.
    const guide = new THREE.MeshStandardMaterial({ map: guideTexture(), roughness: 0.45 })
    guide.map!.anisotropy = this.renderer.capabilities.getMaxAnisotropy()
    const boardMesh = new THREE.Mesh(board, [ebony, ebony, guide, ebony, ebony, ebony])
    boardMesh.receiveShadow = true
    this.scene.add(boardMesh)

    // Neck below the board, and the pegbox beyond the nut.
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(1.25, 1.25, BOARD_LEN, 24, 1, false, -Math.PI / 2, Math.PI), maple) // the lower half
    neck.rotation.x = Math.PI / 2
    neck.position.set(0, -0.56, BOARD_LEN / 2)
    neck.scale.set(1, 1, 1.3)
    neck.receiveShadow = true
    this.scene.add(neck)
    const pegbox = new THREE.Mesh(new THREE.BoxGeometry(2.2, 1.6, 4), maple)
    pegbox.position.set(0, -0.6, -2.2)
    this.scene.add(pegbox)
    const nut = new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.3, 0.35), new THREE.MeshStandardMaterial({ color: '#e9dcc4' }))
    nut.position.set(0, 0.05, -0.17)
    this.scene.add(nut)

    // Beginner tapes at 1, high 2 and 3, in their finger's colour as on the printed guide.
    for (const line of guideLines().filter(l => l.tape)) {
      const z = zOf(line.semis), hw = boardHalfWidth(z)
      const tape = new THREE.MeshStandardMaterial({ color: FINGER_COLORS[line.finger], roughness: 0.9 })
      const t = new THREE.Mesh(new THREE.BoxGeometry(hw * 2 * 0.98, 0.02, 0.18), tape)
      t.position.set(0, 0.005, z)
      t.receiveShadow = true
      this.scene.add(t)
    }

    // Strings
    const steel = new THREE.MeshStandardMaterial({ color: '#d8d8d8', metalness: 0.9, roughness: 0.3 })
    for (let s = 0; s < 4; s++) {
      const a = new THREE.Vector3(stringX(s, 0), stringY(s, 0), 0)
      const b = new THREE.Vector3(stringX(s, BOARD_LEN + 4), stringY(s, BOARD_LEN + 4), BOARD_LEN + 4)
      const m = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 8), steel)
      placeBetween(m, a, b, 0.025 + (3 - s) * 0.008)
      m.castShadow = true
      this.scene.add(m)
      const label = textSprite(STRINGS[s].name, '#8a93a3', 'transparent')
      label.position.set(stringX(s, 0) * 1.6, 0.9, -0.9)
      label.scale.setScalar(0.7)
      this.scene.add(label)
    }
  }

  private buildHand() {
    // A neutral, see-through hand: it should read as "a hand", for anyone, and
    // never hide the strings and fingertips behind it.
    const skin = new THREE.MeshStandardMaterial({ color: '#cfe0f5', roughness: 0.35, transparent: true, opacity: 0.3, depthWrite: false })
    const add = (m: THREE.Mesh) => { m.castShadow = true; m.renderOrder = 1; this.scene.add(m); return m }

    // Palm under the E-string edge of the neck, forearm running back towards the player.
    const palm = add(new THREE.Mesh(new THREE.SphereGeometry(1, 24, 16), skin))
    palm.scale.set(1.3, 1.4, 3.8)
    palm.position.set(3.4, -2.3, zOf(4.2))
    palm.rotation.z = -0.5
    const wrist = add(new THREE.Mesh(new THREE.CapsuleGeometry(1.5, 8, 6, 16), skin))
    placeBetween(wrist, new THREE.Vector3(3.4, -2.2, zOf(5) + 3), new THREE.Vector3(4.6, -6, zOf(5) + 12), 1)

    // Thumb along the G side of the neck, opposite the first and second fingers.
    const thumb = add(new THREE.Mesh(new THREE.CapsuleGeometry(0.55, 2.6, 6, 12), skin))
    placeBetween(thumb, new THREE.Vector3(-1.2, -2.0, zOf(5)), new THREE.Vector3(-1.85, -0.1, zOf(1.5)), 1)

    for (let k = 1; k <= 4; k++) {
      const knuckle = new THREE.Vector3(2.2 + (k - 2.5) * -0.1, 0.4 - Math.abs(k - 2) * 0.12, zOf([0, 2, 4, 5, 7][k]) * 0.85 + zOf(3.5) * 0.15)
      const radius = k === 4 ? 0.36 : 0.42
      const bones = [0, 1, 2].map(() => add(new THREE.Mesh(new THREE.CapsuleGeometry(radius, 1, 4, 12), skin)))
      const joints = [0, 1].map(() => add(new THREE.Mesh(new THREE.SphereGeometry(radius * 1.05, 12, 8), skin)))
      // Fingertips stay solid: they are what you read.
      const tip = add(new THREE.Mesh(new THREE.SphereGeometry(TIP_R, 16, 12), new THREE.MeshStandardMaterial({ color: FINGER_COLORS[k], roughness: 0.5 })))
      const label = textSprite(String(k), '#101216', FINGER_COLORS[k])
      label.scale.setScalar(0.75)
      label.renderOrder = 2 // over the see-through hand
      this.scene.add(label)
      this.fingers.push({ pos: knuckle.clone(), ghost: 0, knuckle, bones, joints, tip, label })
    }
  }

  /**
   * `heard` is the pitch from the microphone (fractional MIDI) and
   * `openCents` where each open string is actually tuned, from the tuner.
   * While a stopped note sounds, the playing finger is drawn where that
   * pitch puts it on the string, not where it should be.
   */
  draw(session: Session, dt: number, heard: number | null = null, openCents: number[] = [0, 0, 0, 0]) {
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight
    const size = this.renderer.getSize(new THREE.Vector2())
    if (size.x !== w || size.y !== h) {
      this.renderer.setSize(w, h, false)
      this.camera.aspect = w / h
      // Keep the whole width of the board in view on narrow panels.
      this.camera.fov = Math.max(32, 40 / Math.min(1.2, w / h))
      this.camera.updateProjectionMatrix()
    }

    const focus = focusNote(session)
    const f = focus?.state.note.fingering ?? null
    const pressing = focus?.sounding ? f : null
    const string = f?.string ?? 2
    const rest = restPositions(session, focus?.state.note ?? null)

    // Where the finger actually is, from the pitch. Only believed when the
    // pitch is within a semitone and a half of the target: further off, the
    // player is probably on another string or another note altogether.
    let actual: number | null = null
    if (pressing && pressing.finger > 0 && heard !== null) {
      const semis = heard - STRINGS[pressing.string].midi - openCents[pressing.string] / 100
      if (Math.abs(semis - pressing.semis) < 1.5) actual = semis
    }
    const tolerance = session.opts.tolerance / 100

    // Where each fingertip should be: on the string when pressing, a
    // centimetre or so above it when hovering.
    const targets = [1, 2, 3, 4].map(k => {
      if (f && k === f.finger) return tipAt(f.string, actual ?? f.semis, pressing ? 0 : 1)
      if (pressing && k < pressing.finger) return { ...tipAt(pressing.string, rest[k], 0), ghost: 1 }
      return tipAt(string, rest[k], 1)
    })

    const rate = 1 - Math.exp(-dt * 16)
    this.fingers.forEach((fg, i) => {
      const t = targets[i]
      if (!this.started) fg.pos.copy(t.pos)
      fg.pos.lerp(t.pos, rate)
      fg.ghost += ((t.ghost ?? 0) - fg.ghost) * rate
      this.poseFinger(fg, i + 1)
    })
    this.started = true

    // Light the sounding length of the string.
    if (focus?.sounding && f) {
      const z0 = zOf(actual ?? f.semis)
      const a = new THREE.Vector3(stringX(f.string, z0), stringY(f.string, z0) + 0.01, z0)
      const b = new THREE.Vector3(stringX(f.string, BOARD_LEN + 4), stringY(f.string, BOARD_LEN + 4) + 0.01, BOARD_LEN + 4)
      placeBetween(this.glow, a, b, 0.06)
      ;(this.glow.material as THREE.MeshBasicMaterial).color.set(FINGER_COLORS[f.finger])
      this.glow.visible = true
    } else {
      this.glow.visible = false
    }
    if (pressing && pressing.finger > 0) {
      const tip = this.fingers[pressing.finger - 1].pos
      this.ring.position.set(tip.x, boardTop(tip.x) + 0.02, tip.z)
      this.ring.scale.setScalar(1 + Math.sin(performance.now() / 120) * 0.08)
      ;(this.ring.material as THREE.MeshBasicMaterial).color.set(FINGER_COLORS[pressing.finger])
      this.ring.visible = true
    } else {
      this.ring.visible = false
    }

    // The target band and mark.
    const onSpot = actual !== null && Math.abs(actual - pressing!.semis) <= tolerance
    if (pressing && pressing.finger > 0) {
      const s = pressing.string
      const za = zOf(pressing.semis - tolerance), zb = zOf(pressing.semis + tolerance), zt = zOf(pressing.semis)
      placeBetween(this.zone, new THREE.Vector3(stringX(s, za), stringY(s, za), za), new THREE.Vector3(stringX(s, zb), stringY(s, zb), zb), 0.16)
      ;(this.zone.material as THREE.MeshBasicMaterial).color.set(actual === null ? '#ffffff' : onSpot ? '#80ed99' : '#ff5d5d')
      this.zone.visible = true
      this.mark.position.set(stringX(s, zt), stringY(s, zt) + 0.02, zt)
      this.mark.visible = true
    } else {
      this.zone.visible = false
      this.mark.visible = false
    }

    this.renderer.render(this.scene, this.camera)
    this.updateGauge(pressing, actual, onSpot, tolerance)

    if (f && focus) {
      const name = midiToName(focus.state.note.midi!)
      const what = f.finger === 0 ? `open ${STRINGS[f.string].name}` : `${f.label} on ${STRINGS[f.string].name}`
      this.caption.replaceChildren(`${focus.sounding ? '' : 'next: '}${name} — ${what}`)
      const hint = this.hint(pressing, actual, onSpot, f.finger === 0 && focus.sounding ? heard : null, f)
      if (hint) {
        const line = document.createElement('div')
        line.textContent = hint
        line.className = onSpot ? 'good' : 'bad'
        this.caption.append(line)
      }
    } else {
      this.caption.textContent = ''
    }
  }

  private updateGauge(pressing: { semis: number; finger: number } | null, actual: number | null, onSpot: boolean, tolerance: number) {
    this.gauge.hidden = !pressing || pressing.finger === 0
    if (this.gauge.hidden) return
    const RANGE = 12 // mm each side
    const pct = (mm: number) => 50 + (Math.max(-RANGE, Math.min(RANGE, mm)) / RANGE) * 50
    const lo = fingerOffsetMm(pressing!.semis - tolerance, pressing!.semis)
    const hi = fingerOffsetMm(pressing!.semis + tolerance, pressing!.semis)
    const zone = this.gauge.querySelector<HTMLElement>('.zone')!
    zone.style.left = pct(lo) + '%'
    zone.style.width = pct(hi) - pct(lo) + '%'
    const dot = this.gauge.querySelector<HTMLElement>('.dot')!
    dot.style.opacity = actual === null ? '0' : '1'
    if (actual !== null) dot.style.left = pct(fingerOffsetMm(actual, pressing!.semis)) + '%'
    dot.classList.toggle('good', onSpot)
  }

  /** One line of advice: how far to move the finger, and which way. */
  private hint(pressing: { semis: number } | null, actual: number | null, onSpot: boolean, openHeard: number | null, f: { string: number }) {
    if (openHeard !== null) {
      // An open string out of tune is not a finger problem.
      const cents = Math.round((openHeard - STRINGS[f.string].midi) * 100)
      return Math.abs(cents) > 15 ? `open ${STRINGS[f.string].name} is ${cents > 0 ? '+' : ''}${cents}¢: retune it` : null
    }
    if (!pressing || actual === null) return null
    const mm = fingerOffsetMm(actual, pressing.semis)
    if (onSpot) return Math.abs(mm) < 0.5 ? 'on the spot' : `on the spot (${Math.abs(mm).toFixed(1)} mm ${mm > 0 ? 'high' : 'low'})`
    return `${Math.abs(mm).toFixed(1)} mm ${mm > 0 ? 'too close to the bridge: move towards the scroll' : 'too close to the scroll: move towards the bridge'}`
  }

  /**
   * Lay the three finger bones from the knuckle to the tip. The finger
   * arches up over the strings and comes down nearly vertically onto the
   * tip, the curved shape a teacher asks for.
   */
  private poseFinger(fg: Finger, k: number) {
    const K = fg.knuckle, T = fg.pos
    const span = new THREE.Vector3().subVectors(T, K)
    const reach = span.length()
    const arch = 0.9 + reach * 0.32
    const j1 = K.clone().addScaledVector(span, 0.38).add(new THREE.Vector3(0, arch, 0))
    const j2 = K.clone().addScaledVector(span, 0.82).add(new THREE.Vector3(0, arch * 0.72, 0))
    const pts = [K, j1, j2, T]
    fg.bones.forEach((b, i) => placeBetween(b, pts[i], pts[i + 1], 1))
    fg.joints[0].position.copy(j1)
    fg.joints[1].position.copy(j2)
    fg.tip.position.copy(T)
    const mat = fg.tip.material as THREE.MeshStandardMaterial
    mat.color.set(FINGER_COLORS[k]).lerp(new THREE.Color('#9aa4b2'), fg.ghost * 0.6)
    fg.label.position.set(T.x, T.y + 0.75, T.z)
  }
}

function tipAt(string: number, semis: number, lift: number): { pos: THREE.Vector3; ghost?: number } {
  const z = zOf(semis)
  const x = stringX(string, z)
  // Pressed: the string is pushed down to the board under the fingertip.
  const y = boardTop(x) + TIP_R * 0.85 + lift * 1.1
  return { pos: new THREE.Vector3(x, y, z) }
}

/**
 * The fingerboard's top as a texture: a dashed line at every semitone that
 * has no tape, and the note each string plays at each line. The texture's u
 * runs across the board's width wherever you are along it (the box is
 * stretched to the tapering board), v from the nut (top) to BOARD_LEN.
 */
function guideTexture() {
  const PX = 10 // pixels per mm along the board
  const W = 256, H = BOARD_LEN * 10 * PX
  const c = document.createElement('canvas')
  c.width = W
  c.height = H
  const g = c.getContext('2d')!
  g.fillStyle = '#211a16'
  g.fillRect(0, 0, W, H)
  const u = (xMm: number, mm: number) => (xMm / boardWidthMm(mm) + 0.5) * W
  g.textAlign = 'center'
  for (const l of guideLines()) {
    const y = l.mm * PX
    if (!l.tape) {
      g.strokeStyle = '#6b625a'
      g.lineWidth = 3
      g.setLineDash([10, 8])
      g.beginPath()
      g.moveTo(0, y)
      g.lineTo(W, y)
      g.stroke()
    }
    g.font = `${l.tape ? 700 : 400} ${l.tape ? 30 : 24}px system-ui, sans-serif`
    g.fillStyle = l.tape ? '#e8e8e8' : '#9a9088'
    l.notes.forEach((n, i) => g.fillText(n, u(stringXMm(i, l.mm), l.mm) + (i < 2 ? -14 : 14), y - (l.tape ? 13 : 8)))
  }
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  return t
}

const UP = new THREE.Vector3(0, 1, 0)

/** Stretch a unit-height cylinder or capsule so it runs from a to b. */
function placeBetween(m: THREE.Mesh, a: THREE.Vector3, b: THREE.Vector3, radius: number) {
  const d = new THREE.Vector3().subVectors(b, a)
  const len = d.length()
  m.position.copy(a).addScaledVector(d, 0.5)
  m.quaternion.setFromUnitVectors(UP, d.divideScalar(len || 1))
  const g = m.geometry
  if (g instanceof THREE.CapsuleGeometry) {
    // Stretch the capsule's full length, ends included, to span a to b.
    const { radius: r, height } = g.parameters
    m.scale.set(1, len / (height + 2 * r), 1)
  } else {
    m.scale.set(radius, len, radius)
  }
}

function textSprite(text: string, color: string, bg: string) {
  const c = document.createElement('canvas')
  c.width = c.height = 64
  const g = c.getContext('2d')!
  if (bg !== 'transparent') {
    g.fillStyle = bg
    g.beginPath()
    g.arc(32, 32, 28, 0, Math.PI * 2)
    g.fill()
  }
  g.fillStyle = color
  g.font = 'bold 40px system-ui, sans-serif'
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.fillText(text, 32, 34)
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  return new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false }))
}
