import { getContext, getTransport, start as startTone } from 'tone'
import { createInstrument, type InstrumentRuntime, midiToNoteName } from '../audio/instruments'
import { getMasterBus, setMasterVolume } from '../audio/masterBus'
import { MusicBoxVoice } from './musicBoxVoice'
import type { DrumNote, DrumScore } from './score'

// Transport ownership for the page. Every pin is a Transport event placed in
// ticks, so the score is fixed in musical time: tempo changes move the BPM,
// never the events, and the drum (which reads ticks back) can't drift from
// what you hear. The transport loops over the score; events re-fire each lap.

/** Ticks ↔ score seconds are converted at this BPM; actual tempo = NOMINAL × tempo. */
export const NOMINAL_BPM = 120

export type VoiceId = 'musicbox' | 'piano'

export class MusicBoxAudio {
  private readonly transport = getTransport()
  private readonly ppq: number
  private readonly voice: MusicBoxVoice
  private piano: InstrumentRuntime | null = null
  private pianoLoading: Promise<InstrumentRuntime> | null = null
  private voiceId: VoiceId = 'musicbox'
  private eventIds: number[] = []
  private disposed = false
  /** Pins sounded since the page opened. */
  plucks = 0

  private constructor() {
    this.ppq = this.transport.PPQ
    this.voice = new MusicBoxVoice(getContext(), getMasterBus())
    this.transport.stop()
    this.transport.cancel(0)
    this.transport.bpm.value = NOMINAL_BPM
    this.transport.loop = true
    this.transport.loopStart = 0
  }

  /** Must be called from a user gesture (it resumes the AudioContext). */
  static async create(): Promise<MusicBoxAudio> {
    await startTone()
    const audio = new MusicBoxAudio()
    await audio.voice.ready
    return audio
  }

  get playing(): boolean {
    return this.transport.state === 'started'
  }

  private toTicks(seconds: number): number {
    return Math.round((seconds * NOMINAL_BPM * this.ppq) / 60)
  }

  /**
   * Score time (seconds at nominal tempo) of what is reaching the speakers
   * now: the transport position at the context's current time, pulled back by
   * the output latency so the pluck you see is the pluck you hear.
   */
  musicTime(): number {
    const ctx = getContext()
    const raw = ctx.rawContext as AudioContext
    const latency = (raw.outputLatency || 0) + (raw.baseLatency || 0)
    const ticks = this.transport.getTicksAtTime(Math.max(0, ctx.currentTime - latency))
    return (ticks / this.ppq) * (60 / NOMINAL_BPM)
  }

  setScore(score: DrumScore, opts: { restart?: boolean } = {}): void {
    for (const id of this.eventIds) this.transport.clear(id)
    this.eventIds = []
    for (const note of score.notes) this.scheduleNote(note)
    this.transport.loopEnd = `${Math.max(1, this.toTicks(score.loopLength))}i`
    if (opts.restart) {
      const wasPlaying = this.playing
      this.voice.releaseAll()
      this.piano?.releaseAll()
      this.transport.stop()
      if (wasPlaying) this.transport.start()
    }
  }

  /**
   * Adds one pin to the running score. A pin that was just played live
   * (`justPlayed`) may sit on a tick the transport hasn't reached yet; it is
   * held back until the next lap so it doesn't sound twice.
   */
  scheduleNote(note: DrumNote, justPlayed = false): void {
    const armedAt = justPlayed ? getContext().currentTime + 0.3 : 0
    const id = this.transport.schedule(
      (time) => {
        if (time >= armedAt) this.sound(note, time)
      },
      `${this.toTicks(note.time)}i`,
    )
    this.eventIds.push(id)
  }

  private sound(note: DrumNote, time: number): void {
    if (this.disposed) return
    this.plucks++
    if (this.voiceId === 'piano' && this.piano) {
      const dur =
        Math.min(Math.max(note.duration, 0.12), 4) * (NOMINAL_BPM / this.transport.bpm.value)
      this.piano.triggerAttackRelease(midiToNoteName(note.pitch), dur, time, note.velocity)
    } else {
      this.voice.pluck(note.pitch, note.velocity, time)
    }
  }

  /** Sounds a pin right now (live input). Returns the music time it lands at on the drum. */
  playNow(pitch: number, velocity: number): number {
    const at = getContext().currentTime + 0.004
    const note: DrumNote = { time: 0, pitch, velocity, duration: 0.6, seed: 0 }
    this.sound(note, at)
    return this.musicTime()
  }

  /** Scales the transport position, for when a live loop is stretched to a new drum speed. */
  scalePosition(k: number): void {
    this.transport.ticks = Math.round(this.transport.ticks * k)
  }

  play(): void {
    if (this.playing) return
    this.transport.start('+0.03')
  }

  pause(): void {
    if (!this.playing) return
    this.transport.pause()
    this.voice.releaseAll()
    this.piano?.releaseAll()
  }

  setTempo(k: number): void {
    this.transport.bpm.rampTo(NOMINAL_BPM * k, 0.08)
  }

  setMuted(muted: boolean): void {
    setMasterVolume(muted ? 0 : 1)
  }

  get voiceName(): VoiceId {
    return this.voiceId
  }

  /** Switches voice; the piano's samples load on first use. */
  async setVoice(id: VoiceId): Promise<void> {
    if (id === 'piano' && !this.piano) {
      this.pianoLoading ??= createInstrument('piano')
      const piano = await this.pianoLoading
      if (this.disposed) {
        piano.dispose()
        return
      }
      this.piano = piano
    }
    this.voice.releaseAll()
    this.piano?.releaseAll()
    this.voiceId = id
  }

  dispose(): void {
    this.disposed = true
    this.transport.stop()
    this.transport.cancel(0)
    this.transport.loop = false
    this.eventIds = []
    this.voice.dispose()
    this.piano?.dispose()
    if (!this.piano && this.pianoLoading) void this.pianoLoading.then((p) => p.dispose())
  }
}
