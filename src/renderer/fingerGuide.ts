import { fingerKey, planFingering } from '../core/fingering'
import type { KeyboardRangePrefs } from '../core/keyboardRange'
import { placedPitch } from '../core/keyboardRange'
import { noteHandOf } from '../core/midi/hands'
import type { MidiFile, MidiTrack } from '../core/midi/types'
import { guideForMidi } from '../songGuide'
import { barAt, fingerFor } from '../songGuide/query'
import type { SongGuide } from '../songGuide/types'
import { screenNoteColor } from './noteColor'
import { getTrackColor, type Theme } from './theme'

export interface DueFinger {
  hand: 'left' | 'right'
  finger: number
  color: number
  pitch: number
}

// Song-guide fingering wins when that piece has a rule for the note.
// Everything else uses the hand, the key, and the neighbouring notes.
export function fingeringPlan(
  tracks: readonly MidiTrack[],
  range: KeyboardRangePrefs,
  guide: SongGuide | null,
): Map<string, number> {
  const plan = planFingering(tracks, range)
  if (!guide) return plan
  for (const track of tracks) {
    if (track.isDrum) continue
    for (const note of track.notes) {
      const hand = noteHandOf(track, note.pitch)
      const cluster = track.notes.filter((other) => Math.abs(other.time - note.time) <= 0.06)
      const prev = previousPitch(track.notes, note.time, note.pitch)
      const resolved = fingerFor(
        guide,
        barAt(note.time, guide.secondsPerBar),
        note.pitch,
        cluster.map((item) => ({ pitch: item.pitch, time: item.time, duration: item.duration })),
        prev,
      )
      if (!resolved || resolved.finger < 1 || resolved.finger > 5) continue
      plan.set(fingerKey(hand, note), resolved.finger)
    }
  }
  return plan
}

function previousPitch(
  notes: readonly { pitch: number; time: number }[],
  time: number,
  pitch: number,
): number | null {
  let best: { pitch: number; time: number } | null = null
  for (const note of notes) {
    if (note.pitch === pitch) continue
    if (note.time >= time || time - note.time > 1.5) continue
    if (!best || note.time > best.time) best = note
  }
  return best?.pitch ?? null
}

// Notes the player should be pressing now: sounding notes, and in wait mode
// the chord sitting on the hit line while the clock is paused.
export function dueFingers(
  midi: MidiFile,
  time: number,
  range: KeyboardRangePrefs,
  theme: Theme,
  plan: Map<string, number>,
): DueFinger[] {
  const guide = guideForMidi(midi)
  const resolved = plan.size > 0 ? plan : fingeringPlan(midi.tracks, range, guide)
  const due: DueFinger[] = []
  const seen = new Set<string>()
  for (const track of midi.tracks) {
    if (track.isDrum) continue
    const trackColor = getTrackColor(track, theme)
    for (const note of track.notes) {
      if (note.time > time + 0.04) break
      if (note.time + note.duration <= time - 0.02 && Math.abs(note.time - time) > 0.04) continue
      const atHit = Math.abs(note.time - time) <= 0.05
      const sounding = note.time <= time + 0.02 && note.time + note.duration > time
      if (!atHit && !sounding) continue
      const hand = noteHandOf(track, note.pitch)
      const finger = resolved.get(fingerKey(hand, note))
      if (!finger) continue
      const placed = placedPitch(note.pitch, range)
      const drawPitch = placed?.pitch ?? note.pitch
      const key = `${hand}:${finger}`
      if (seen.has(key)) continue
      seen.add(key)
      due.push({
        hand,
        finger,
        pitch: drawPitch,
        color: screenNoteColor(theme, drawPitch, hand, trackColor),
      })
    }
  }
  return due
}
