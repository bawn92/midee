import { describe, expect, it } from 'vitest'
import type { MidiFile } from '../core/midi/types'
import { createDemoWaltz } from './demoWaltz'
import {
  addLiveNote,
  buildPitchIndex,
  createLiveScore,
  LIVE_RANGE,
  LOOP_TAIL_SECONDS,
  neighbourPlucks,
  rescaleLiveScore,
  scoreFromMidi,
} from './score'

function midiOf(tracks: MidiFile['tracks']): MidiFile {
  return {
    name: 'test',
    duration: 4,
    bpm: 120,
    timeSignature: [4, 4],
    tempos: [{ time: 0, bpm: 120 }],
    timeSignatures: [{ time: 0, numerator: 4, denominator: 4 }],
    tracks,
  }
}

describe('scoreFromMidi', () => {
  it('flattens tracks, drops percussion and collapses duplicate pins', () => {
    const score = scoreFromMidi(
      midiOf([
        {
          id: 'a',
          name: 'a',
          channel: 0,
          instrument: 0,
          isDrum: false,
          colorIndex: 0,
          notes: [
            { pitch: 64, time: 1, duration: 0.5, velocity: 0.5 },
            { pitch: 60, time: 0, duration: 0.5, velocity: 0.5 },
          ],
        },
        {
          id: 'b',
          name: 'b',
          channel: 1,
          instrument: 0,
          isDrum: false,
          colorIndex: 1,
          notes: [{ pitch: 64, time: 1, duration: 0.5, velocity: 0.9 }],
        },
        {
          id: 'd',
          name: 'drums',
          channel: 9,
          instrument: 0,
          isDrum: true,
          colorIndex: 2,
          notes: [{ pitch: 36, time: 0.5, duration: 0.1, velocity: 1 }],
        },
      ]),
    )
    expect(score.notes.map((n) => [n.time, n.pitch, n.velocity])).toEqual([
      [0, 60, 0.5],
      [1, 64, 0.9],
    ])
    expect(score.minPitch).toBe(60)
    expect(score.maxPitch).toBe(64)
    expect(score.loopLength).toBeCloseTo(1 + LOOP_TAIL_SECONDS)
    expect(Array.from(score.times)).toEqual([0, 1])
  })
})

describe('demo waltz', () => {
  const midi = createDemoWaltz()
  const score = scoreFromMidi(midi)

  it('is a 3/4 waltz with a playable comb range', () => {
    expect(midi.timeSignature).toEqual([3, 4])
    expect(score.notes.length).toBeGreaterThan(150)
    expect(score.minPitch).toBeGreaterThanOrEqual(36)
    expect(score.maxPitch).toBeLessThanOrEqual(96)
    expect(score.loopLength).toBeGreaterThan(25)
    expect(score.loopLength).toBeLessThan(45)
  })

  it('is deterministic', () => {
    expect(scoreFromMidi(createDemoWaltz()).notes).toEqual(score.notes)
  })
})

describe('live scores', () => {
  it('keeps pins time-sorted and grows the comb when you leave its range', () => {
    const live = createLiveScore(12)
    expect(live.minPitch).toBe(LIVE_RANGE.min)
    expect(addLiveNote(live, { time: 5, pitch: 60, velocity: 0.7, duration: 1, seed: 0.1 })).toBe(
      false,
    )
    addLiveNote(live, { time: 2, pitch: 62, velocity: 0.7, duration: 1, seed: 0.2 })
    expect(addLiveNote(live, { time: 3, pitch: 30, velocity: 0.7, duration: 1, seed: 0.3 })).toBe(
      true,
    )
    expect(Array.from(live.times)).toEqual([2, 3, 5])
    expect(live.minPitch).toBe(30)
  })

  it('rescales with the drum so pins keep their place', () => {
    const live = createLiveScore(12)
    addLiveNote(live, { time: 6, pitch: 60, velocity: 0.7, duration: 1, seed: 0.1, bornAtMs: 6 })
    rescaleLiveScore(live, 6)
    expect(live.notes[0]!.time).toBe(3)
    expect(live.notes[0]!.bornAtMs).toBe(6)
    expect(live.loopLength).toBe(6)
  })
})

describe('neighbourPlucks', () => {
  it('finds the previous and next pluck of a tooth across the loop seam', () => {
    const live = createLiveScore(10)
    addLiveNote(live, { time: 2, pitch: 60, velocity: 0.4, duration: 1, seed: 0 })
    addLiveNote(live, { time: 8, pitch: 60, velocity: 0.9, duration: 1, seed: 0 })
    const idx = buildPitchIndex(live)
    const k = 60 - idx.minPitch
    const mid = neighbourPlucks(idx.times[k]!, idx.velocities[k]!, 5, 10)
    expect(mid.untilNext).toBeCloseTo(3)
    expect(mid.sincePrev).toBeCloseTo(3)
    expect(mid.nextVelocity).toBeCloseTo(0.9)
    const wrapped = neighbourPlucks(idx.times[k]!, idx.velocities[k]!, 9, 10)
    expect(wrapped.untilNext).toBeCloseTo(3)
    expect(wrapped.sincePrev).toBeCloseTo(1)
  })
})
