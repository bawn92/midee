// Pure geometry for Music Box City: how a note becomes a pin (and the tower
// standing on it) on the rotating drum. No three.js, no Tone — the scene and
// the audio engine both read from here so what you see and what you hear are
// derived from the same numbers.
//
// Frame of reference (world units, the scene mirrors these):
//   · The drum's axis is X. Low pitches sit at -X, high pitches at +X.
//   · Angles are measured around the axis from the crown (top, +Y) towards the
//     back (-Z). The comb sits just behind the crown and the drum's top surface
//     travels back → front, so pins come up to the comb from behind and, once
//     played, roll over the crown towards the viewer: a pin's angle shrinks as
//     music time advances.
//   · The comb's pluck point sits at `combAngle`. A note sounds at the instant
//     its pin's angle equals `combAngle`.

export const TAU = Math.PI * 2

/** Fewest teeth a comb is laid out with. Narrow pieces still get a full-looking comb. */
export const MIN_TEETH = 24

export interface DrumLayout {
  minPitch: number
  maxPitch: number
  /** One tooth per pitch in [minPitch, maxPitch]. */
  teeth: number
  /** Axial extent of all lanes plus avenues. Centred on x = 0. */
  length: number
  /** Axial width of one pitch lane (and one comb tooth). */
  laneWidth: number
  /** Axial width of the street between two octave districts. */
  avenueWidth: number
}

export interface DrumLayoutOptions {
  length: number
  /** Avenue width as a multiple of the lane width. */
  avenueRatio?: number
  minTeeth?: number
}

/** Octave districts start on C, so an avenue sits on the low side of every C after the first lane. */
function avenuesBefore(pitch: number, minPitch: number): number {
  if (pitch <= minPitch) return 0
  const firstC = Math.ceil((minPitch + 1) / 12) * 12
  if (pitch < firstC) return 0
  return Math.floor((pitch - firstC) / 12) + 1
}

export function createDrumLayout(
  minPitch: number,
  maxPitch: number,
  opts: DrumLayoutOptions,
): DrumLayout {
  let lo = Math.round(Math.min(minPitch, maxPitch))
  let hi = Math.round(Math.max(minPitch, maxPitch))
  const minTeeth = opts.minTeeth ?? MIN_TEETH
  // Pad symmetrically (low side first) so a two-note piece doesn't become a
  // comb of two giant teeth.
  while (hi - lo + 1 < minTeeth) {
    if (lo > 0 && (hi - lo) % 2 === 0) lo--
    else if (hi < 127) hi++
    else lo--
  }
  const teeth = hi - lo + 1
  const avenueRatio = opts.avenueRatio ?? 0.7
  const avenues = avenuesBefore(hi, lo)
  const laneWidth = opts.length / (teeth + avenues * avenueRatio)
  return {
    minPitch: lo,
    maxPitch: hi,
    teeth,
    length: opts.length,
    laneWidth,
    avenueWidth: laneWidth * avenueRatio,
  }
}

/** Pitch → centre of its lane along the drum axis. Out-of-range pitches clamp to the end teeth. */
export function pitchToAxis(pitch: number, layout: DrumLayout): number {
  const p = Math.min(layout.maxPitch, Math.max(layout.minPitch, Math.round(pitch)))
  const lane = p - layout.minPitch
  const offset =
    (lane + 0.5) * layout.laneWidth + avenuesBefore(p, layout.minPitch) * layout.avenueWidth
  return offset - layout.length / 2
}

/** Index of the comb tooth for a pitch, or -1 when it falls outside the comb. */
export function toothIndex(pitch: number, layout: DrumLayout): number {
  const p = Math.round(pitch)
  if (p < layout.minPitch || p > layout.maxPitch) return -1
  return p - layout.minPitch
}

/** Centre x of each avenue (one per octave boundary inside the layout). */
export function avenueCentres(layout: DrumLayout): number[] {
  const out: number[] = []
  for (let p = layout.minPitch + 1; p <= layout.maxPitch; p++) {
    if (p % 12 !== 0) continue
    const x = pitchToAxis(p, layout) - layout.laneWidth / 2 - layout.avenueWidth / 2
    out.push(x)
  }
  return out
}

/** Octave number in scientific pitch notation (C4 = middle C = 60). */
export function octaveDistrict(pitch: number): number {
  return Math.floor(pitch / 12) - 1
}

/** Music seconds per full drum revolution. `drumSpeed` 1 = the default turn rate. */
export const BASE_SECONDS_PER_REV = 16

export function secondsPerRevolution(drumSpeed: number): number {
  const s = Number.isFinite(drumSpeed) && drumSpeed > 0 ? drumSpeed : 1
  return BASE_SECONDS_PER_REV / s
}

/** Angular velocity of the drum surface, radians per music second. */
export function angularVelocity(drumSpeed: number): number {
  return TAU / secondsPerRevolution(drumSpeed)
}

/**
 * Time → angle. World angle of a pin whose note sounds at `noteTime`, when the
 * transport reads `musicTime`. Equals `combAngle` exactly at the pluck; pins
 * still to come sit at larger angles (behind the comb), played ones at smaller
 * angles (over the crown, towards the front).
 */
export function noteAngle(
  noteTime: number,
  musicTime: number,
  omega: number,
  combAngle: number,
): number {
  return combAngle + omega * (noteTime - musicTime)
}

/**
 * How far ahead / behind the comb, in music seconds, pins are kept on the
 * drum. Together they make exactly one revolution; the seam where pins are
 * swapped out sits at `seamAngle`, on the hidden underside.
 */
export function drumWindow(
  omega: number,
  combAngle: number,
  seamAngle: number,
): { ahead: number; behind: number } {
  const aheadAngle = (((seamAngle - combAngle) % TAU) + TAU) % TAU
  return { ahead: aheadAngle / omega, behind: (TAU - aheadAngle) / omega }
}

export interface VisibleSpan {
  /** First index (inclusive) into the sorted time array. */
  start: number
  /** Last index (exclusive). */
  end: number
  /** Seconds added to each note time in this span (a whole number of loops). */
  shift: number
}

function lowerBound(times: ArrayLike<number>, value: number): number {
  let lo = 0
  let hi = times.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (times[mid]! < value) lo = mid + 1
    else hi = mid
  }
  return lo
}

/**
 * Index ranges of a time-sorted, looping score whose pins are on the drum at
 * `musicTime`: every note with `-behind <= time + shift - musicTime < ahead`.
 * Loop copies are returned as separate spans with their `shift`, so a short
 * loop can occupy the drum more than once.
 */
export function visibleSpans(
  times: ArrayLike<number>,
  musicTime: number,
  ahead: number,
  behind: number,
  loopLength: number,
): VisibleSpan[] {
  const spans: VisibleSpan[] = []
  if (times.length === 0 || !(loopLength > 0)) return spans
  const from = musicTime - behind
  const to = musicTime + ahead
  const kMin = Math.floor((from - times[times.length - 1]!) / loopLength)
  const kMax = Math.ceil((to - times[0]!) / loopLength)
  for (let k = kMin; k <= kMax; k++) {
    const shift = k * loopLength
    const start = lowerBound(times, from - shift)
    const end = lowerBound(times, to - shift)
    if (end > start) spans.push({ start, end, shift })
  }
  return spans
}

/** Velocity → tower body height (world units). Gentle curve so quiet notes still read. */
export function velocityToHeight(velocity: number, minH: number, maxH: number): number {
  const v = Math.min(1, Math.max(0, velocity))
  return minH + (maxH - minH) * v ** 0.8
}

/** Velocity → pluck brightness multiplier (tooth flash, window flare, overtone level). */
export function velocityToBrightness(velocity: number): number {
  const v = Math.min(1, Math.max(0, velocity))
  return 0.35 + 0.65 * v * v
}

function defaultLift(v: number): number {
  return 0.05 + 0.3 * Math.min(1, Math.max(0, v))
}

export interface ToothPose {
  /** Upward bend in radians (positive lifts the tip). */
  bend: number
  /** 0..1 glow of a fresh pluck. */
  flash: number
}

/**
 * Tooth motion, derived from transport time alone so it survives pause, seek
 * and tempo changes. `untilNext` is music seconds until this tooth's next pin
 * arrives, `sincePrev` seconds since its last pluck. The arriving pin lifts the
 * tooth over `approach` seconds; at the pluck it is released and rings out as
 * a damped spring. `liftFor` maps a pin's velocity to the bend it forces
 * (the scene matches it to the tower's roofline).
 */
export function toothPose(
  untilNext: number,
  nextVelocity: number,
  sincePrev: number,
  prevVelocity: number,
  approach: number,
  liftFor: (velocity: number) => number = defaultLift,
): ToothPose {
  const maxLift = liftFor
  let bend = 0
  if (untilNext >= 0 && untilNext < approach) {
    const r = 1 - untilNext / approach
    bend = maxLift(nextVelocity) * r * r
  }
  let flash = 0
  if (sincePrev >= 0 && sincePrev < 3) {
    const ring = maxLift(prevVelocity) * Math.exp(-sincePrev * 5.5) * Math.cos(TAU * 6 * sincePrev)
    if (bend === 0) bend = ring
    flash = velocityToBrightness(prevVelocity) * Math.exp(-sincePrev * 4.5)
  }
  return { bend, flash }
}
