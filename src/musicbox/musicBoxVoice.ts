import { type BaseContext, connect, Filter, Gain, type InputNode, Reverb } from 'tone'
import { velocityToBrightness } from './mapping'
import { hash01 } from './score'

// A cylinder music box, synthesized: each steel tooth is a cantilever, so its
// voice is a pure fundamental with a long, truly exponential decay, an
// inharmonic second bending mode (×6.27 for a clamped-free bar) that dies
// quickly, and a short FM "tine" click where the pin lets go. No samples.
//
// Plucks are raw Web Audio nodes rather than Tone synth voices: every tooth
// gets its own decay time (Tone envelopes share one per synth, and their
// "exponential" decay is log-scaled), and there's no polyphony ceiling to
// drop notes against. Nodes free themselves when they stop.

const OVERTONE_RATIO = 6.27
/** Teeth are tuned by hand; each is a few cents off, consistently. */
const DETUNE_CENTS = 7
/** Above this many ringing teeth, new plucks ring shorter to bound the node count. */
const SOFT_VOICE_LIMIT = 72

export function toothDetuneCents(pitch: number): number {
  return (hash01(pitch, 7, 3) - 0.5) * 2 * DETUNE_CENTS
}

export function toothFrequency(pitch: number): number {
  return 440 * 2 ** ((pitch - 69 + toothDetuneCents(pitch) / 100) / 12)
}

/** Seconds for a tooth to fall 60 dB: bass teeth ring longer. */
export function ringSeconds(pitch: number): number {
  return Math.min(5.5, Math.max(1.3, 4.6 - (pitch - 60) * 0.075))
}

interface Ringing {
  nodes: AudioScheduledSourceNode[]
  gains: GainNode[]
  end: number
}

export class MusicBoxVoice {
  private readonly ctx: BaseContext
  private readonly input: GainNode
  private readonly highpass: Filter
  private readonly reverb: Reverb
  private readonly out: Gain
  private readonly ringing = new Set<Ringing>()

  constructor(ctx: BaseContext, destination: InputNode) {
    this.ctx = ctx
    this.out = new Gain({ gain: 0.5, context: ctx })
    this.reverb = new Reverb({ decay: 3.4, preDelay: 0.012, wet: 0.24, context: ctx })
    this.highpass = new Filter({ type: 'highpass', frequency: 170, Q: 0.4, context: ctx })
    this.input = ctx.createGain()
    connect(this.input, this.highpass)
    this.highpass.chain(this.reverb, this.out)
    this.out.connect(destination)
  }

  get ready(): Promise<void> {
    return this.reverb.ready
  }

  pluck(pitch: number, velocity: number, time: number): void {
    const ctx = this.ctx
    const f = toothFrequency(pitch)
    const v = Math.min(1, Math.max(0.05, velocity))
    const bright = velocityToBrightness(v)
    let busy = 0
    for (const r of this.ringing) if (r.end > time) busy++
    const squeeze = Math.min(
      1,
      Math.max(0.15, 1 - (busy - SOFT_VOICE_LIMIT / 2) / SOFT_VOICE_LIMIT),
    )
    const t60 = ringSeconds(pitch) * squeeze
    const end = time + t60
    const ringing: Ringing = { nodes: [], gains: [], end }

    // Fundamental: 2 ms strike, then exponential decay to -60 dB at t60.
    this.partial(ringing, f, 0.2 * (0.25 + 0.75 * v), time, 0.002, t60 / 6.9, end)
    // Second mode: bright and brief; above ~9 kHz it only aliases.
    if (f * OVERTONE_RATIO < 9000) {
      this.partial(
        ringing,
        f * OVERTONE_RATIO,
        0.07 * bright * bright,
        time,
        0.001,
        0.07,
        time + 0.5,
      )
    }
    // Tine: an FM click where the pin releases the tooth.
    const carrier = ctx.createOscillator()
    const mod = ctx.createOscillator()
    const modDepth = ctx.createGain()
    const tineGain = ctx.createGain()
    const cf = Math.min(f * 2, 4200)
    carrier.frequency.value = cf
    mod.frequency.value = cf * 3.01
    modDepth.gain.setValueAtTime(cf * 9 * bright, time)
    modDepth.gain.setTargetAtTime(0, time, 0.018)
    mod.connect(modDepth)
    modDepth.connect(carrier.frequency)
    tineGain.gain.setValueAtTime(0, time)
    tineGain.gain.linearRampToValueAtTime(0.035 * (0.3 + 0.7 * bright), time + 0.001)
    tineGain.gain.setTargetAtTime(0, time + 0.001, 0.03)
    carrier.connect(tineGain)
    tineGain.connect(this.input)
    for (const node of [carrier, mod]) {
      node.start(time)
      node.stop(time + 0.25)
    }
    ringing.nodes.push(carrier, mod)
    ringing.gains.push(modDepth, tineGain)

    this.ringing.add(ringing)
    // The fundamental stops last; when it does, everything else already has.
    ringing.nodes[0]!.onended = () => this.free(ringing)
  }

  private partial(
    ringing: Ringing,
    freq: number,
    amp: number,
    time: number,
    attack: number,
    tau: number,
    end: number,
  ): void {
    const osc = this.ctx.createOscillator()
    const gain = this.ctx.createGain()
    osc.frequency.value = freq
    gain.gain.setValueAtTime(0, time)
    gain.gain.linearRampToValueAtTime(amp, time + attack)
    gain.gain.setTargetAtTime(0, time + attack, tau)
    osc.connect(gain)
    gain.connect(this.input)
    osc.start(time)
    osc.stop(end)
    ringing.nodes.push(osc)
    ringing.gains.push(gain)
  }

  private free(ringing: Ringing): void {
    if (!this.ringing.delete(ringing)) return
    for (const n of ringing.nodes) {
      n.onended = null
      n.disconnect()
    }
    for (const g of ringing.gains) g.disconnect()
  }

  /** Damps every ringing tooth within ~60 ms (pause, voice switch). */
  releaseAll(): void {
    const now = this.ctx.currentTime
    for (const r of [...this.ringing]) {
      for (const g of r.gains) {
        g.gain.cancelScheduledValues(now)
        g.gain.setTargetAtTime(0, now, 0.015)
      }
      for (const n of r.nodes) n.stop(now + 0.08)
    }
  }

  dispose(): void {
    for (const r of [...this.ringing]) this.free(r)
    this.input.disconnect()
    this.highpass.dispose()
    this.reverb.dispose()
    this.out.dispose()
  }
}
