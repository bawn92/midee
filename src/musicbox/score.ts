import type { MidiFile } from '../core/midi/types'

// A drum score is a MIDI file flattened to what a music box can play: pitched
// plucks with a time and a strength. Durations survive only for the piano voice.

export interface DrumNote {
  time: number
  pitch: number
  velocity: number
  /** Notated length; the music-box voice ignores it, the piano voice honours it. */
  duration: number
  /** Stable per-pin random in [0, 1) — tower style, window pattern, palette jitter. */
  seed: number
  /** `performance.now()` when a live-played tower was raised; drives its rise animation. */
  bornAtMs?: number
}

export interface DrumScore {
  name: string
  /** Sorted by time, then pitch. Live scores insert in place to keep the order. */
  notes: DrumNote[]
  /** Note times, parallel to `notes` — the search key for visible spans. */
  times: Float64Array
  /** Seconds after which the score repeats. */
  loopLength: number
  minPitch: number
  maxPitch: number
  /** Bumped on every mutation so the scene knows to rebuild its caches. */
  version: number
  live: boolean
}

/** Silence between the last pluck and the drum coming round to the first pin again. */
export const LOOP_TAIL_SECONDS = 1.8

// Deterministic hash → [0, 1). Same input always yields the same city.
export function hash01(a: number, b = 0, c = 0): number {
  let h = Math.imul(a | 0, 0x9e3779b1) ^ Math.imul(b | 0, 0x85ebca77) ^ Math.imul(c | 0, 0xc2b2ae3d)
  h ^= h >>> 16
  h = Math.imul(h, 0x7feb352d)
  h ^= h >>> 15
  h = Math.imul(h, 0x846ca68b)
  h ^= h >>> 16
  return (h >>> 0) / 4294967296
}

function compareNotes(a: DrumNote, b: DrumNote): number {
  return a.time - b.time || a.pitch - b.pitch
}

function finalize(
  name: string,
  notes: DrumNote[],
  loopLength: number,
  live: boolean,
  range?: { min: number; max: number },
): DrumScore {
  notes.sort(compareNotes)
  let minPitch = range?.min ?? 127
  let maxPitch = range?.max ?? 0
  for (const n of notes) {
    if (n.pitch < minPitch) minPitch = n.pitch
    if (n.pitch > maxPitch) maxPitch = n.pitch
  }
  if (minPitch > maxPitch) {
    minPitch = 60
    maxPitch = 72
  }
  return {
    name,
    notes,
    times: Float64Array.from(notes, (n) => n.time),
    loopLength,
    minPitch,
    maxPitch,
    version: 1,
    live,
  }
}

/**
 * MidiFile → DrumScore. Percussion tracks are dropped (a comb has no drum
 * kit), and simultaneous duplicates of one pitch collapse to the loudest — two
 * pins in one spot would pluck the same tooth once anyway.
 */
export function scoreFromMidi(midi: MidiFile): DrumScore {
  const byKey = new Map<string, DrumNote>()
  for (const track of midi.tracks) {
    if (track.isDrum) continue
    for (const n of track.notes) {
      const time = Math.max(0, n.time)
      const key = `${n.pitch}:${Math.round(time * 1000)}`
      const prev = byKey.get(key)
      if (prev && prev.velocity >= n.velocity) continue
      byKey.set(key, {
        time,
        pitch: n.pitch,
        velocity: n.velocity,
        duration: n.duration,
        seed: hash01(n.pitch, Math.round(time * 1000), byKey.size),
      })
    }
  }
  const notes = [...byKey.values()]
  const last = notes.reduce((m, n) => Math.max(m, n.time), 0)
  return finalize(midi.name, notes, last + LOOP_TAIL_SECONDS, false)
}

/** Default comb for an empty live drum: C3–C6. Grows as you play outside it. */
export const LIVE_RANGE = { min: 48, max: 84 }

export function createLiveScore(loopLength: number): DrumScore {
  return finalize('Your city', [], loopLength, true, LIVE_RANGE)
}

/** Pins a live note onto the drum in time order. Returns true when the comb range grew. */
export function addLiveNote(score: DrumScore, note: DrumNote): boolean {
  let lo = 0
  let hi = score.notes.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (compareNotes(score.notes[mid]!, note) <= 0) lo = mid + 1
    else hi = mid
  }
  score.notes.splice(lo, 0, note)
  score.times = Float64Array.from(score.notes, (n) => n.time)
  let grew = false
  if (note.pitch < score.minPitch) {
    score.minPitch = note.pitch
    grew = true
  }
  if (note.pitch > score.maxPitch) {
    score.maxPitch = note.pitch
    grew = true
  }
  score.version++
  return grew
}

/** Oldest live towers are demolished past this many, keeping the city (and the voice count) bounded. */
export const MAX_LIVE_NOTES = 600

export function trimLiveScore(score: DrumScore): void {
  if (score.notes.length <= MAX_LIVE_NOTES) return
  const keep = [...score.notes]
    .sort((a, b) => (b.bornAtMs ?? 0) - (a.bornAtMs ?? 0))
    .slice(0, MAX_LIVE_NOTES)
  score.notes = keep.sort(compareNotes)
  score.times = Float64Array.from(score.notes, (n) => n.time)
  score.version++
}

/** Rescale a live score to a new revolution length; pins keep their place on the drum. */
export function rescaleLiveScore(score: DrumScore, loopLength: number): void {
  if (!(loopLength > 0) || loopLength === score.loopLength) return
  const k = loopLength / score.loopLength
  for (const n of score.notes) n.time *= k
  score.times = Float64Array.from(score.notes, (n) => n.time)
  score.loopLength = loopLength
  score.version++
}

/**
 * Per-pitch pluck times, for tooth motion. Indexed by `pitch - minPitch`;
 * each array ascending. Velocities share the same indices.
 */
export interface PitchIndex {
  minPitch: number
  times: Float64Array[]
  velocities: Float32Array[]
}

export function buildPitchIndex(score: DrumScore): PitchIndex {
  const span = score.maxPitch - score.minPitch + 1
  const buckets: { t: number[]; v: number[] }[] = Array.from({ length: span }, () => ({
    t: [],
    v: [],
  }))
  for (const n of score.notes) {
    const b = buckets[n.pitch - score.minPitch]
    if (!b) continue
    b.t.push(n.time)
    b.v.push(n.velocity)
  }
  return {
    minPitch: score.minPitch,
    times: buckets.map((b) => Float64Array.from(b.t)),
    velocities: buckets.map((b) => Float32Array.from(b.v)),
  }
}

/**
 * Seconds until the next pluck and since the previous one for one pitch at
 * `musicTime`, treating the score as looping. Infinity when the pitch never plays.
 */
export function neighbourPlucks(
  times: Float64Array,
  velocities: Float32Array,
  musicTime: number,
  loopLength: number,
): { untilNext: number; nextVelocity: number; sincePrev: number; prevVelocity: number } {
  const n = times.length
  if (n === 0 || !(loopLength > 0)) {
    return { untilNext: Infinity, nextVelocity: 0, sincePrev: Infinity, prevVelocity: 0 }
  }
  const t = ((musicTime % loopLength) + loopLength) % loopLength
  let lo = 0
  let hi = n
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (times[mid]! <= t) lo = mid + 1
    else hi = mid
  }
  const nextIdx = lo < n ? lo : 0
  const nextTime = lo < n ? times[lo]! : times[0]! + loopLength
  const prevIdx = lo > 0 ? lo - 1 : n - 1
  const prevTime = lo > 0 ? times[lo - 1]! : times[n - 1]! - loopLength
  return {
    untilNext: nextTime - t,
    nextVelocity: velocities[nextIdx]!,
    sincePrev: t - prevTime,
    prevVelocity: velocities[prevIdx]!,
  }
}
