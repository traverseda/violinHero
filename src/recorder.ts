// Records the raw microphone signal, exactly what the pitch detector sees,
// to a 16-bit mono WAV. An AudioWorklet copies every block of samples; the
// analyser the game reads from is not touched.

const WORKLET = `
class Tap extends AudioWorkletProcessor {
  process(inputs) {
    const ch = inputs[0] && inputs[0][0]
    if (ch) this.port.postMessage(ch.slice(0))
    return true
  }
}
registerProcessor('violinhero-tap', Tap)
`

/** Call `onBlock` with every block of samples from `source` (128 at a time). Returns a function that stops it. */
export async function startTap(ctx: AudioContext, source: AudioNode, onBlock: (x: Float32Array) => void) {
  const url = URL.createObjectURL(new Blob([WORKLET], { type: 'text/javascript' }))
  try {
    await ctx.audioWorklet.addModule(url)
  } catch {
    // Already registered.
  } finally {
    URL.revokeObjectURL(url)
  }
  const node = new AudioWorkletNode(ctx, 'violinhero-tap')
  node.port.onmessage = e => onBlock(e.data as Float32Array)
  source.connect(node)
  // A worklet only runs while connected towards the output; send it there silently.
  const sink = ctx.createGain()
  sink.gain.value = 0
  node.connect(sink).connect(ctx.destination)
  return () => {
    node.port.onmessage = null
    node.disconnect()
    sink.disconnect()
  }
}

export class Recorder {
  private chunks: Float32Array[] = []
  private stopTap: () => void
  readonly sampleRate: number
  /** AudioContext time of the first sample. */
  readonly startTime: number

  private constructor(ctx: AudioContext, chunks: Float32Array[], stop: () => void) {
    this.chunks = chunks
    this.stopTap = stop
    this.sampleRate = ctx.sampleRate
    this.startTime = ctx.currentTime
  }

  static async start(ctx: AudioContext, source: AudioNode) {
    const chunks: Float32Array[] = []
    return new Recorder(ctx, chunks, await startTap(ctx, source, x => chunks.push(x)))
  }

  get seconds() {
    return this.chunks.reduce((n, c) => n + c.length, 0) / this.sampleRate
  }

  stop(): Blob {
    this.stopTap()
    return encodeWav(this.chunks, this.sampleRate)
  }
}

export function encodeWav(chunks: Float32Array[], sampleRate: number): Blob {
  const samples = chunks.reduce((n, c) => n + c.length, 0)
  const buf = new ArrayBuffer(44 + samples * 2)
  const v = new DataView(buf)
  const str = (o: number, s: string) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)))
  str(0, 'RIFF'); v.setUint32(4, 36 + samples * 2, true); str(8, 'WAVE')
  str(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true)
  v.setUint32(24, sampleRate, true); v.setUint32(28, sampleRate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true)
  str(36, 'data'); v.setUint32(40, samples * 2, true)
  let o = 44
  for (const c of chunks) for (let i = 0; i < c.length; i++, o += 2) v.setInt16(o, Math.max(-1, Math.min(1, c[i])) * 0x7fff, true)
  return new Blob([buf], { type: 'audio/wav' })
}

/**
 * Save a recording and its log. On the dev server they go to recordings/
 * (the server turns the WAV into FLAC); elsewhere the browser downloads them.
 * Returns a sentence saying where they went.
 */
export async function saveRecording(name: string, wav: Blob, log: unknown): Promise<string> {
  const json = new Blob([JSON.stringify(log)], { type: 'application/json' })
  try {
    if (!import.meta.env.DEV) throw new Error('no dev server')
    for (const [file, blob] of [[name + '.wav', wav], [name + '.json', json]] as const) {
      const res = await fetch(`${import.meta.env.BASE_URL}__recordings/${file}`, { method: 'POST', body: blob })
      if (!res.ok) throw new Error(await res.text())
    }
    return `Saved to <code>recordings/${name}</code> in the project.`
  } catch {
    download(wav, name + '.wav')
    download(json, name + '.json')
    return `Downloaded <code>${name}.wav</code> and <code>.json</code>. Put them in the project's <code>recordings/</code> folder.`
  }
}

function download(blob: Blob, name: string) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 10000)
}

/** A file-name-safe timestamp. */
export function stamp(d = new Date()) {
  return d.toISOString().replace(/[:.]/g, '-').slice(0, 19)
}
