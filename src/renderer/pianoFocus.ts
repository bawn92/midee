import { isBlackKey, MIDI_MAX, MIDI_MIN, type MidiFile } from '../core/midi/types'

// Where the view sits when it moves in to the piano: which keys fill the
// screen, how tall they stand, and the path the camera takes to get there.

export interface PitchRange {
  min: number
  max: number
}

// A stretch of the keyboard measured in white keys from the lowest A, so the
// camera can rest between keys while it travels.
export interface KeyWindow {
  start: number
  count: number
}

export const FULL_RANGE: PitchRange = { min: MIDI_MIN, max: MIDI_MAX }

// Room beside the outermost notes, and the least of the keyboard worth showing:
// any closer than three octaves and the keys stop reading as a piano.
const PAD = 2
const MIN_SPAN = 36
const OPEN_SPAN = 48
// Length to width of a white key. A real one is nearer 6; a little less keeps
// more of the screen for the notes.
const KEY_ASPECT = 5
const MAX_KEYS_SHARE = 0.28

/** The keys to show for music between two pitches. Both ends are white keys. */
export function focusRange(lowest: number, highest: number): PitchRange {
  const lo = Math.max(MIDI_MIN, Math.min(lowest, MIDI_MAX))
  const hi = Math.min(MIDI_MAX, Math.max(highest, lo))
  let min = Math.max(MIDI_MIN, lo - PAD)
  let max = Math.min(MIDI_MAX, hi + PAD)
  const short = MIN_SPAN - (max - min)
  if (short > 0) {
    // Grow evenly; at either end of the piano, grow the other way instead.
    min = Math.max(MIDI_MIN, Math.min(min - Math.floor(short / 2), MIDI_MAX - MIN_SPAN))
    max = min + MIN_SPAN
  }
  if (isBlackKey(min)) min--
  if (isBlackKey(max)) max++
  return { min, max }
}

/** The keys a whole piece needs, or null when it has no notes on the piano. */
export function pieceFocusRange(midi: MidiFile): PitchRange | null {
  let lo = MIDI_MAX + 1
  let hi = MIDI_MIN - 1
  for (const track of midi.tracks) {
    for (const { pitch } of track.notes) {
      if (pitch < MIDI_MIN || pitch > MIDI_MAX) continue
      if (pitch < lo) lo = pitch
      if (pitch > hi) hi = pitch
    }
  }
  return hi < lo ? null : focusRange(lo, hi)
}

/**
 * The keys to show while playing freely: four octaves around the ones the
 * computer keyboard reaches, stretched to take in anything already played.
 */
export function openFocusRange(octave: number, played: PitchRange | null): PitchRange {
  const lo = Math.max(MIDI_MIN, Math.min(12 * octave, MIDI_MAX - OPEN_SPAN))
  const hi = lo + OPEN_SPAN
  if (!played || (played.min >= lo && played.max <= hi)) return { min: lo, max: hi }
  return focusRange(Math.min(lo + PAD, played.min), Math.max(hi - PAD, played.max))
}

/** Keys in true proportion to their width, never shorter than at the bench. */
export function focusKeyboardHeight(
  range: PitchRange,
  width: number,
  height: number,
  benchHeight: number,
): number {
  const natural = (width / windowOf(range).count) * KEY_ASPECT
  return Math.round(Math.max(benchHeight, Math.min(natural, height * MAX_KEYS_SHARE)))
}

export function windowOf(range: PitchRange): KeyWindow {
  const start = whitesBelow(range.min)
  return { start, count: whitesBelow(range.max + 1) - start }
}

/** The smallest run of whole keys that covers both windows. */
export function coveringRange(a: KeyWindow, b: KeyWindow): PitchRange {
  const first = Math.floor(Math.min(a.start, b.start) + 1e-6)
  const last = Math.ceil(Math.max(a.start + a.count, b.start + b.count) - 1e-6) - 1
  return { min: whiteKeyAt(first), max: whiteKeyAt(last) }
}

/**
 * The camera between two windows. Width changes by ratio, so the zoom keeps an
 * even speed, and the start follows it, so the move holds one fixed point.
 */
export function travel(from: KeyWindow, to: KeyWindow, u: number): KeyWindow {
  if (u <= 0) return from
  if (u >= 1) return to
  if (Math.abs(from.count - to.count) < 1e-6) {
    return { start: from.start + (to.start - from.start) * u, count: from.count }
  }
  const count = from.count * (to.count / from.count) ** u
  const done = (from.count - count) / (from.count - to.count)
  return { start: from.start + (to.start - from.start) * done, count }
}

function whitesBelow(pitch: number): number {
  let n = 0
  for (let p = MIDI_MIN; p < pitch; p++) if (!isBlackKey(p)) n++
  return n
}

function whiteKeyAt(index: number): number {
  let n = -1
  for (let p = MIDI_MIN; p <= MIDI_MAX; p++) {
    if (!isBlackKey(p) && ++n >= index) return p
  }
  return MIDI_MAX
}
