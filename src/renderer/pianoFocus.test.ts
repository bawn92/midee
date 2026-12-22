import { describe, expect, it } from 'vitest'
import { isBlackKey, type MidiFile } from '../core/midi/types'
import {
  coveringRange,
  FULL_RANGE,
  focusKeyboardHeight,
  focusRange,
  openFocusRange,
  pieceFocusRange,
  travel,
  windowOf,
} from './pianoFocus'

const piece = (...pitches: number[]): MidiFile =>
  ({
    tracks: [{ notes: pitches.map((pitch) => ({ pitch, time: 0, duration: 1, velocity: 1 })) }],
  }) as unknown as MidiFile

describe('focusRange', () => {
  it('holds every note, on white keys, inside the piano', () => {
    for (let lo = 21; lo <= 108; lo++) {
      for (let hi = lo; hi <= 108; hi++) {
        const { min, max } = focusRange(lo, hi)
        expect(min).toBeLessThanOrEqual(lo)
        expect(max).toBeGreaterThanOrEqual(hi)
        expect(min).toBeGreaterThanOrEqual(21)
        expect(max).toBeLessThanOrEqual(108)
        expect(isBlackKey(min) || isBlackKey(max)).toBe(false)
        expect(max - min).toBeGreaterThanOrEqual(36)
      }
    }
  })

  it('does not reach past what a wide piece needs', () => {
    expect(focusRange(36, 81)).toEqual({ min: 33, max: 83 })
    expect(focusRange(21, 108)).toEqual(FULL_RANGE)
  })
})

describe('pieceFocusRange', () => {
  it('ignores notes off the piano, and has no answer without any on it', () => {
    expect(pieceFocusRange(piece(5, 60, 72, 120))).toEqual(focusRange(60, 72))
    expect(pieceFocusRange(piece())).toBeNull()
    expect(pieceFocusRange(piece(5, 120))).toBeNull()
  })
})

describe('openFocusRange', () => {
  it('keeps the computer keyboard in view at every octave', () => {
    for (let octave = 0; octave <= 7; octave++) {
      const { min, max } = openFocusRange(octave, null)
      expect(min).toBeLessThanOrEqual(Math.max(21, 12 * (octave + 1)))
      expect(max).toBeGreaterThanOrEqual(Math.min(108, 12 * (octave + 1) + 28))
      expect(max - min).toBe(48)
    }
  })

  it('stays put for notes inside it and opens out for notes beyond', () => {
    const home = openFocusRange(4, null)
    expect(openFocusRange(4, { min: 60, max: 72 })).toEqual(home)
    const wide = openFocusRange(4, { min: 30, max: 72 })
    expect(wide.min).toBeLessThanOrEqual(30)
    expect(wide.max).toBe(home.max)
  })
})

describe('focusKeyboardHeight', () => {
  it('grows with the keys, between the bench height and a share of the screen', () => {
    const height = (min: number, max: number) => focusKeyboardHeight({ min, max }, 1440, 900, 120)
    expect(height(21, 108)).toBe(138)
    expect(height(33, 83)).toBeGreaterThan(height(21, 108))
    expect(height(60, 96)).toBe(252)
    expect(focusKeyboardHeight(FULL_RANGE, 390, 844, 169)).toBe(169)
  })
})

describe('camera', () => {
  const near = windowOf({ min: 48, max: 84 })
  const far = windowOf(FULL_RANGE)

  it('starts and ends exactly on its windows', () => {
    expect(far).toEqual({ start: 0, count: 52 })
    expect(travel(far, near, 0)).toEqual(far)
    expect(travel(far, near, 1)).toEqual(near)
  })

  it('zooms in steadily without leaving the wider window', () => {
    let last = far
    for (let u = 0.1; u < 1; u += 0.1) {
      const w = travel(far, near, u)
      expect(w.count).toBeLessThan(last.count)
      expect(w.start).toBeGreaterThan(last.start)
      expect(w.start + w.count).toBeLessThan(last.start + last.count)
      last = w
    }
  })

  it('slides between windows of one size', () => {
    const a = { start: 10, count: 20 }
    expect(travel(a, { start: 14, count: 20 }, 0.5)).toEqual({ start: 12, count: 20 })
  })

  it('covers both ends of a move, including one cut short between keys', () => {
    expect(coveringRange(near, far)).toEqual(FULL_RANGE)
    expect(coveringRange(near, near)).toEqual({ min: 48, max: 84 })
    const between = travel(far, near, 0.5)
    const covering = windowOf(coveringRange(between, near))
    expect(covering.start).toBeLessThanOrEqual(between.start)
    expect(covering.start + covering.count).toBeGreaterThanOrEqual(between.start + between.count)
  })
})
