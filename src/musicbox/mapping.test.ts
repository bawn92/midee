import { describe, expect, it } from 'vitest'
import {
  angularVelocity,
  avenueCentres,
  createDrumLayout,
  drumWindow,
  MIN_TEETH,
  noteAngle,
  octaveDistrict,
  pitchToAxis,
  secondsPerRevolution,
  TAU,
  toothIndex,
  toothPose,
  velocityToHeight,
  visibleSpans,
} from './mapping'

const LENGTH = 6

describe('pitch → drum axis', () => {
  const layout = createDrumLayout(48, 84, { length: LENGTH })

  it('lays out one tooth per pitch in the piece range', () => {
    expect(layout.teeth).toBe(37)
    expect(toothIndex(48, layout)).toBe(0)
    expect(toothIndex(84, layout)).toBe(36)
    expect(toothIndex(47, layout)).toBe(-1)
    expect(toothIndex(85, layout)).toBe(-1)
  })

  it('pads narrow pieces up to a minimum comb', () => {
    const narrow = createDrumLayout(60, 64, { length: LENGTH })
    expect(narrow.teeth).toBe(MIN_TEETH)
    expect(narrow.minPitch).toBeLessThanOrEqual(60)
    expect(narrow.maxPitch).toBeGreaterThanOrEqual(64)
  })

  it('runs low → high along +X, inside the drum, centred', () => {
    const xs = []
    for (let p = layout.minPitch; p <= layout.maxPitch; p++) xs.push(pitchToAxis(p, layout))
    for (let i = 1; i < xs.length; i++) expect(xs[i]!).toBeGreaterThan(xs[i - 1]!)
    const half = layout.laneWidth / 2
    expect(xs[0]! - half).toBeCloseTo(-LENGTH / 2, 9)
    expect(xs[xs.length - 1]! + half).toBeCloseTo(LENGTH / 2, 9)
  })

  it('opens an avenue between octave districts (before every C)', () => {
    const step = (p: number): number => pitchToAxis(p, layout) - pitchToAxis(p - 1, layout)
    expect(step(61)).toBeCloseTo(layout.laneWidth, 9)
    expect(step(60)).toBeCloseTo(layout.laneWidth + layout.avenueWidth, 9)
    expect(step(72)).toBeCloseTo(layout.laneWidth + layout.avenueWidth, 9)
    // C4, C5, C6 lie inside (48, 84] → three avenues.
    expect(avenueCentres(layout)).toHaveLength(3)
    expect(octaveDistrict(60)).toBe(4)
    expect(octaveDistrict(59)).toBe(3)
  })

  it('clamps out-of-range pitches to the end teeth', () => {
    expect(pitchToAxis(20, layout)).toBe(pitchToAxis(48, layout))
    expect(pitchToAxis(120, layout)).toBe(pitchToAxis(84, layout))
  })
})

describe('time → drum angle', () => {
  const comb = 0.4
  const omega = angularVelocity(1)

  it('puts a pin on the comb at the instant its note sounds', () => {
    expect(noteAngle(3.25, 3.25, omega, comb)).toBeCloseTo(comb, 12)
  })

  it('brings upcoming pins up from behind the comb and rolls played ones towards the front', () => {
    expect(noteAngle(5, 3, omega, comb)).toBeGreaterThan(comb)
    expect(noteAngle(1, 3, omega, comb)).toBeLessThan(comb)
  })

  it('turns one full revolution per secondsPerRevolution of music', () => {
    const rev = secondsPerRevolution(1)
    const a0 = noteAngle(10, 0, omega, comb)
    const a1 = noteAngle(10, rev, omega, comb)
    expect(a0 - a1).toBeCloseTo(TAU, 9)
    expect(secondsPerRevolution(2)).toBeCloseTo(rev / 2, 12)
  })

  it('splits one revolution into a window ahead of and behind the comb', () => {
    const w = drumWindow(omega, comb, Math.PI * 0.8)
    expect(w.ahead + w.behind).toBeCloseTo(secondsPerRevolution(1), 9)
    expect(w.ahead * omega).toBeCloseTo(Math.PI * 0.8 - comb, 9)
  })
})

describe('visible pins on a looping drum', () => {
  const times = Float64Array.from([0, 1, 2, 3, 4, 5, 6, 7])

  it('returns the contiguous range around the comb', () => {
    expect(visibleSpans(times, 3, 2, 1, 100)).toEqual([{ start: 2, end: 5, shift: 0 }])
  })

  it('wraps across the loop seam as shifted copies', () => {
    // Loop of 8 s at t = 7.5: pins 6, 7 just behind, and next loop's 0, 1 ahead.
    const spans = visibleSpans(times, 7.5, 2, 2, 8)
    const flat = spans.flatMap((s) =>
      Array.from({ length: s.end - s.start }, (_, i) => times[s.start + i]! + s.shift),
    )
    expect(flat).toEqual([6, 7, 8, 9])
  })

  it('handles an empty score', () => {
    expect(visibleSpans(new Float64Array(), 1, 1, 1, 4)).toEqual([])
  })
})

describe('velocity → tower and pluck', () => {
  it('grows taller with velocity, within bounds', () => {
    expect(velocityToHeight(0, 0.1, 0.5)).toBeCloseTo(0.1)
    expect(velocityToHeight(1, 0.1, 0.5)).toBeCloseTo(0.5)
    expect(velocityToHeight(0.7, 0.1, 0.5)).toBeGreaterThan(velocityToHeight(0.3, 0.1, 0.5))
    expect(velocityToHeight(4, 0.1, 0.5)).toBeCloseTo(0.5)
  })

  it('lifts a tooth as its pin arrives, then rings it down after the pluck', () => {
    const resting = toothPose(1, 0.8, 2.9, 0.8, 0.1)
    const lifting = toothPose(0.02, 0.8, 2.9, 0.8, 0.1)
    const plucked = toothPose(1, 0.8, 0.0, 0.8, 0.1)
    expect(Math.abs(resting.bend)).toBeLessThan(1e-6)
    expect(lifting.bend).toBeGreaterThan(0.1)
    expect(plucked.bend).toBeGreaterThan(0.1)
    expect(plucked.flash).toBeGreaterThan(lifting.flash)
    // Louder plucks flash brighter.
    expect(toothPose(1, 0, 0, 1, 0.1).flash).toBeGreaterThan(toothPose(1, 0, 0, 0.2, 0.1).flash)
  })
})
