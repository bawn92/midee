import { describe, expect, it } from 'vitest'
import { FULL_PIANO_RANGE } from '../core/keyboardRange'
import type { MidiFile, MidiTrack } from '../core/midi/types'
import { nominalTempoMap } from '../core/midi/types'
import { untitledGSharpMinor } from '../songGuide/untitledGSharpMinor'
import { dueFingers, fingeringPlan } from './fingerGuide'
import { highwayTheme } from './scenes/highway'

const range = {
  ...FULL_PIANO_RANGE,
  followMidi: false,
  controllerLow: null,
  calibrated: false,
  fitToRange: true,
}

function track(id: string, hand: 'left' | 'right', notes: MidiTrack['notes']): MidiTrack {
  return {
    id,
    name: id,
    channel: 0,
    instrument: 0,
    isDrum: false,
    hand,
    notes,
    colorIndex: 0,
  }
}

function midi(tracks: MidiTrack[]): MidiFile {
  return {
    name: 'fingers.mid',
    duration: 4,
    bpm: 120,
    timeSignature: [4, 4],
    ...nominalTempoMap(120, [4, 4]),
    tracks,
  }
}

describe('finger guide', () => {
  it('estimates a finger for each hand from the notes around it', () => {
    const file = midi([
      track('lh', 'left', [{ pitch: 48, time: 0, duration: 0.5, velocity: 0.8 }]),
      track('rh', 'right', [
        { pitch: 60, time: 0, duration: 0.4, velocity: 0.8 },
        { pitch: 64, time: 0, duration: 0.4, velocity: 0.8 },
        { pitch: 67, time: 0, duration: 0.4, velocity: 0.8 },
      ]),
    ])
    const plan = fingeringPlan(file.tracks, range, null)
    const due = dueFingers(file, 0, range, highwayTheme, plan)
    expect(due.some((item) => item.hand === 'left')).toBe(true)
    const right = due.filter((item) => item.hand === 'right').map((item) => item.finger)
    expect(new Set(right).size).toBe(3)
    expect(right.every((finger) => finger >= 1 && finger <= 5)).toBe(true)
  })

  it('uses the song guide fingering when the piece has one', () => {
    const guide = untitledGSharpMinor
    const rule = guide.fingerings.find(
      (item) => item.pitches && Object.keys(item.pitches).length > 0,
    )
    expect(rule?.pitches).toBeTruthy()
    const pitch = Number(Object.keys(rule!.pitches!)[0])
    const finger = rule!.pitches![pitch]!
    const time = rule!.startBar * guide.secondsPerBar + 0.01
    const file = midi([
      track('rh', rule!.hand === 'left' ? 'left' : 'right', [
        { pitch, time, duration: 0.4, velocity: 0.8 },
      ]),
    ])
    const plan = fingeringPlan(file.tracks, range, guide)
    const hand = rule!.hand === 'left' ? 'left' : 'right'
    expect(plan.get(`${hand}:${time.toFixed(4)}:${pitch}`)).toBe(finger)
  })
})
